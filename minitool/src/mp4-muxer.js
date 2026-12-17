(function () {
  'use strict';

  function writeU16(buf, offset, val) {
    buf[offset] = (val >>> 8) & 0xff;
    buf[offset + 1] = val & 0xff;
  }

  function writeU32(buf, offset, val) {
    buf[offset] = (val >>> 24) & 0xff;
    buf[offset + 1] = (val >>> 16) & 0xff;
    buf[offset + 2] = (val >>> 8) & 0xff;
    buf[offset + 3] = val & 0xff;
  }

  function writeFourCC(buf, offset, str) {
    buf[offset] = str.charCodeAt(0) & 0xff;
    buf[offset + 1] = str.charCodeAt(1) & 0xff;
    buf[offset + 2] = str.charCodeAt(2) & 0xff;
    buf[offset + 3] = str.charCodeAt(3) & 0xff;
  }

  function concatArrays(list) {
    var total = 0;
    var i;
    for (i = 0; i < list.length; i += 1) {
      total += list[i].byteLength;
    }
    var out = new Uint8Array(total);
    var pos = 0;
    for (i = 0; i < list.length; i += 1) {
      out.set(list[i], pos);
      pos += list[i].byteLength;
    }
    return out;
  }

  function makeBox(type, children) {
    var payload = Array.isArray(children) ? concatArrays(children) : children;
    var size = 8 + payload.byteLength;
    var out = new Uint8Array(size);
    writeU32(out, 0, size);
    writeFourCC(out, 4, type);
    out.set(payload, 8);
    return out;
  }

  function makeFullBox(type, version, flags, payload) {
    var size = 12 + payload.byteLength;
    var out = new Uint8Array(size);
    writeU32(out, 0, size);
    writeFourCC(out, 4, type);
    out[8] = version & 0xff;
    out[9] = (flags >>> 16) & 0xff;
    out[10] = (flags >>> 8) & 0xff;
    out[11] = flags & 0xff;
    out.set(payload, 12);
    return out;
  }

  function isValidAvccSample(bytes) {
    if (!bytes || bytes.byteLength < 5) return false;
    var pos = 0;
    var count = 0;
    while (pos + 4 <= bytes.byteLength) {
      var naluLen = ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
      pos += 4;
      if (naluLen === 0 || pos + naluLen > bytes.byteLength) {
        return false;
      }
      pos += naluLen;
      count += 1;
    }
    return pos === bytes.byteLength && count > 0;
  }

  function hasAnnexBStartCode(bytes) {
    if (!bytes || bytes.byteLength < 4) return false;
    if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 0 && bytes[3] === 1) return true;
    if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1) return true;
    return false;
  }

  function splitAnnexBNalus(bytes) {
    var nalus = [];
    var len = bytes.byteLength;
    var i = 0;
    var start = -1;

    while (i < len) {
      var scLen = 0;
      if (i + 3 < len && bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 0 && bytes[i + 3] === 1) {
        scLen = 4;
      } else if (i + 2 < len && bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 1) {
        scLen = 3;
      }
      if (scLen > 0) {
        if (start >= 0 && i > start) {
          nalus.push(bytes.subarray(start, i));
        }
        i += scLen;
        start = i;
      } else {
        i += 1;
      }
    }
    if (start >= 0 && start < len) {
      nalus.push(bytes.subarray(start, len));
    }
    return nalus;
  }

  function buildAvcCFromSpsPps(spsList, ppsList) {
    if (!spsList.length || !ppsList.length) return null;
    var sps0 = spsList[0];
    var profile = sps0.byteLength > 1 ? sps0[1] : 0x42;
    var compat = sps0.byteLength > 2 ? sps0[2] : 0xe0;
    var level = sps0.byteLength > 3 ? sps0[3] : 0x1f;

    var parts = [new Uint8Array([
      1, profile, compat, level,
      0xff,
      0xe0 | (spsList.length & 0x1f)
    ])];

    var i;
    for (i = 0; i < spsList.length && i < 31; i += 1) {
      var sps = spsList[i];
      var sLen = new Uint8Array(2);
      writeU16(sLen, 0, sps.byteLength);
      parts.push(sLen, sps);
    }

    parts.push(new Uint8Array([ppsList.length & 0xff]));
    for (i = 0; i < ppsList.length && i < 255; i += 1) {
      var pps = ppsList[i];
      var pLen = new Uint8Array(2);
      writeU16(pLen, 0, pps.byteLength);
      parts.push(pLen, pps);
    }
    return concatArrays(parts);
  }

  function normalizeSampleToAvcc(rawBytes, stateObj) {
    if (!rawBytes || !rawBytes.byteLength) return new Uint8Array(0);
    if (!hasAnnexBStartCode(rawBytes) && isValidAvccSample(rawBytes)) {
      return rawBytes;
    }

    var nalus = splitAnnexBNalus(rawBytes);
    if (!nalus.length) {
      return rawBytes;
    }

    var outParts = [];
    var spsFound = [];
    var ppsFound = [];
    for (var i = 0; i < nalus.length; i += 1) {
      var nalu = nalus[i];
      if (!nalu.byteLength) continue;
      var nalType = nalu[0] & 0x1f;
      if (nalType === 7) {
        spsFound.push(nalu);
        continue;
      }
      if (nalType === 8) {
        ppsFound.push(nalu);
        continue;
      }
      var lenPrefix = new Uint8Array(4);
      writeU32(lenPrefix, 0, nalu.byteLength);
      outParts.push(lenPrefix, nalu);
    }

    if (!stateObj.avcC && spsFound.length && ppsFound.length) {
      stateObj.avcC = buildAvcCFromSpsPps(spsFound, ppsFound);
    }
    return outParts.length ? concatArrays(outParts) : new Uint8Array(0);
  }

  function makeFtypBox() {
    var payload = new Uint8Array(20);
    writeFourCC(payload, 0, 'isom');
    writeU32(payload, 4, 512);
    writeFourCC(payload, 8, 'isom');
    writeFourCC(payload, 12, 'iso2');
    writeFourCC(payload, 16, 'avc1');
    return makeBox('ftyp', payload);
  }

  function writeIdentityMatrix(buf, offset) {
    writeU32(buf, offset, 0x00010000);
    writeU32(buf, offset + 16, 0x00010000);
    writeU32(buf, offset + 32, 0x40000000);
  }

  function makeMvhdBox(timescale, duration) {
    var p = new Uint8Array(96);
    writeU32(p, 8, timescale);
    writeU32(p, 12, duration);
    writeU32(p, 16, 0x00010000); // rate 1.0
    writeU16(p, 20, 0x0100);     // volume 1.0
    writeIdentityMatrix(p, 32);
    writeU32(p, 92, 2);          // next_track_ID
    return makeFullBox('mvhd', 0, 0, p);
  }

  function makeTkhdBox(trackId, durationMvhd, width, height) {
    var p = new Uint8Array(80);
    writeU32(p, 8, trackId);
    writeU32(p, 16, durationMvhd);
    writeIdentityMatrix(p, 36);
    writeU32(p, 72, (width * 65536) >>> 0);
    writeU32(p, 76, (height * 65536) >>> 0);
    // flags: track_enabled (1) | track_in_movie (2) = 3
    return makeFullBox('tkhd', 0, 3, p);
  }

  function makeMdhdBox(timescale, duration) {
    var p = new Uint8Array(20);
    writeU32(p, 8, timescale);
    writeU32(p, 12, duration);
    writeU16(p, 16, 0x55c4); // 'und'
    return makeFullBox('mdhd', 0, 0, p);
  }

  function makeHdlrBox() {
    var name = 'VideoHandler';
    var p = new Uint8Array(20 + name.length + 1);
    writeFourCC(p, 4, 'vide');
    for (var i = 0; i < name.length; i += 1) {
      p[20 + i] = name.charCodeAt(i) & 0xff;
    }
    return makeFullBox('hdlr', 0, 0, p);
  }

  function makeVmhdBox() {
    var p = new Uint8Array(8);
    return makeFullBox('vmhd', 0, 1, p);
  }

  function makeDinfBox() {
    var urlBox = makeFullBox('url ', 0, 1, new Uint8Array(0));
    var drefPayload = new Uint8Array(4 + urlBox.byteLength);
    writeU32(drefPayload, 0, 1);
    drefPayload.set(urlBox, 4);
    var drefBox = makeFullBox('dref', 0, 0, drefPayload);
    return makeBox('dinf', drefBox);
  }

  function makeSmhdBox() {
    return makeFullBox('smhd', 0, 0, new Uint8Array(4));
  }

  function makeSounHdlrBox() {
    var name = 'SoundHandler';
    var p = new Uint8Array(20 + name.length + 1);
    writeFourCC(p, 4, 'soun');
    for (var i = 0; i < name.length; i += 1) {
      p[20 + i] = name.charCodeAt(i) & 0xff;
    }
    return makeFullBox('hdlr', 0, 0, p);
  }

  function buildFallbackAudioSpecificConfig(sampleRate, channels) {
    var rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
    var freqIdx = 3; // 48000 default
    for (var i = 0; i < rates.length; i += 1) {
      if (rates[i] === sampleRate) {
        freqIdx = i;
        break;
      }
    }
    var ch = Math.max(1, Math.min(7, channels || 2));
    // AAC-LC (objectType = 2): 5 bits objType | 4 bits freqIdx | 4 bits channelConfig | 3 bits 0
    var b0 = (2 << 3) | ((freqIdx >>> 1) & 0x07);
    var b1 = ((freqIdx & 1) << 7) | ((ch & 0x0f) << 3);
    return new Uint8Array([b0, b1]);
  }

  function stripAdtsHeaderIfPresent(bytes) {
    if (!bytes || bytes.byteLength < 8) return bytes;
    if (bytes[0] === 0xff && (bytes[1] & 0xf0) === 0xf0) {
      var hasCrc = (bytes[1] & 0x01) === 0;
      var headerLen = hasCrc ? 9 : 7;
      var frameLen = ((bytes[3] & 0x03) << 11) | (bytes[4] << 3) | ((bytes[5] >>> 5) & 0x07);
      if (frameLen === bytes.byteLength && headerLen < bytes.byteLength) {
        return bytes.subarray(headerLen);
      }
    }
    return bytes;
  }

  function makeEsdsBox(ascBytes, bitrate) {
    var ascLen = ascBytes.byteLength;
    var br = bitrate || 128000;
    var payload = new Uint8Array(25 + ascLen);
    var p = 0;
    payload[p++] = 0x03; // ES_Descriptor
    payload[p++] = 23 + ascLen;
    payload[p++] = 0x00;
    payload[p++] = 0x02; // ES_ID = 2
    payload[p++] = 0x00; // flags
    payload[p++] = 0x04; // DecoderConfigDescriptor
    payload[p++] = 15 + ascLen;
    payload[p++] = 0x40; // Audio ISO/IEC 14496-3
    payload[p++] = 0x15; // streamType = audio (5 << 2 | 1)
    payload[p++] = 0x00;
    payload[p++] = 0x00;
    payload[p++] = 0x00;
    writeU32(payload, p, br);
    p += 4;
    writeU32(payload, p, br);
    p += 4;
    payload[p++] = 0x05; // DecoderSpecificInfo
    payload[p++] = ascLen;
    payload.set(ascBytes, p);
    p += ascLen;
    payload[p++] = 0x06; // SLConfigDescriptor
    payload[p++] = 0x01;
    payload[p++] = 0x02;
    return makeFullBox('esds', 0, 0, payload);
  }

  function makeAudioStsdBox(sampleRate, channels, ascBytes, bitrate) {
    var esdsBox = makeEsdsBox(ascBytes, bitrate);
    var entryHeader = new Uint8Array(28);
    writeU16(entryHeader, 6, 1);                      // data_reference_index = 1
    writeU16(entryHeader, 16, channels);              // channelCount
    writeU16(entryHeader, 18, 16);                    // sampleSize = 16
    writeU32(entryHeader, 24, (sampleRate * 65536) >>> 0);
    var mp4aBox = makeBox('mp4a', [entryHeader, esdsBox]);
    var stsdPayload = new Uint8Array(4 + mp4aBox.byteLength);
    writeU32(stsdPayload, 0, 1);
    stsdPayload.set(mp4aBox, 4);
    return makeFullBox('stsd', 0, 0, stsdPayload);
  }

  function makeAudioTkhdBox(trackId, durationMvhd) {
    var p = new Uint8Array(80);
    writeU32(p, 8, trackId);
    writeU32(p, 16, durationMvhd);
    writeU16(p, 28, 0x0100); // volume 1.0
    writeIdentityMatrix(p, 36);
    return makeFullBox('tkhd', 0, 3, p);
  }

  function makeStsdBox(width, height, avcCBytes) {
    var avcCBox = makeBox('avcC', avcCBytes);
    var entryHeader = new Uint8Array(78);
    writeU16(entryHeader, 6, 1);            // data_reference_index = 1
    writeU16(entryHeader, 24, width);
    writeU16(entryHeader, 26, height);
    writeU32(entryHeader, 28, 0x00480000);  // 72 dpi
    writeU32(entryHeader, 32, 0x00480000);  // 72 dpi
    writeU16(entryHeader, 40, 1);           // frame_count = 1
    writeU16(entryHeader, 74, 0x0018);      // depth = 24
    writeU16(entryHeader, 76, 0xffff);      // pre_defined = -1

    var avc1Box = makeBox('avc1', [entryHeader, avcCBox]);
    var stsdPayload = new Uint8Array(4 + avc1Box.byteLength);
    writeU32(stsdPayload, 0, 1);
    stsdPayload.set(avc1Box, 4);
    return makeFullBox('stsd', 0, 0, stsdPayload);
  }

  function makeSttsBox(samples) {
    var runs = [];
    for (var i = 0; i < samples.length; i += 1) {
      var d = Math.max(1, Math.round(samples[i].duration));
      if (runs.length && runs[runs.length - 1].delta === d) {
        runs[runs.length - 1].count += 1;
      } else {
        runs.push({ count: 1, delta: d });
      }
    }
    var p = new Uint8Array(4 + runs.length * 8);
    writeU32(p, 0, runs.length);
    for (var r = 0; r < runs.length; r += 1) {
      writeU32(p, 4 + r * 8, runs[r].count);
      writeU32(p, 8 + r * 8, runs[r].delta);
    }
    return makeFullBox('stts', 0, 0, p);
  }

  function makeStssBox(samples) {
    var keyIndices = [];
    for (var i = 0; i < samples.length; i += 1) {
      if (samples[i].isKey) {
        keyIndices.push(i + 1);
      }
    }
    if (!keyIndices.length) {
      keyIndices.push(1);
    }
    var p = new Uint8Array(4 + keyIndices.length * 4);
    writeU32(p, 0, keyIndices.length);
    for (var k = 0; k < keyIndices.length; k += 1) {
      writeU32(p, 4 + k * 4, keyIndices[k]);
    }
    return makeFullBox('stss', 0, 0, p);
  }

  function makeStscBox(sampleCount) {
    var p = new Uint8Array(16);
    writeU32(p, 0, 1);
    writeU32(p, 4, 1);            // first_chunk
    writeU32(p, 8, sampleCount);  // samples_per_chunk
    writeU32(p, 12, 1);           // sample_description_index
    return makeFullBox('stsc', 0, 0, p);
  }

  function makeStszBox(samples) {
    var p = new Uint8Array(8 + samples.length * 4);
    writeU32(p, 0, 0);
    writeU32(p, 4, samples.length);
    for (var i = 0; i < samples.length; i += 1) {
      writeU32(p, 8 + i * 4, samples[i].data.byteLength);
    }
    return makeFullBox('stsz', 0, 0, p);
  }

  function makeStcoBox(chunkOffset) {
    var p = new Uint8Array(8);
    writeU32(p, 0, 1);
    writeU32(p, 4, chunkOffset);
    return makeFullBox('stco', 0, 0, p);
  }

  function createMp4Muxer(options) {
    var width = Math.max(2, Math.round(options.width));
    var height = Math.max(2, Math.round(options.height));
    var videoTimescale = options.timescale || 90000;
    var mvhdTimescale = 1000;

    var audioCfg = options.audio || null;
    var audioTimescale = (audioCfg && audioCfg.sampleRate) ? audioCfg.sampleRate : 48000;
    var audioChannels = (audioCfg && audioCfg.numberOfChannels) ? audioCfg.numberOfChannels : 2;
    var audioBitrate = (audioCfg && audioCfg.bitrate) ? audioCfg.bitrate : 128000;

    var stateObj = {
      avcC: null,
      audioAsc: null
    };
    var samples = [];
    var totalVideoTicks = 0;
    var audioSamples = [];
    var totalAudioTicks = 0;

    return {
      addSample: function (chunkBytes, durationTicks, isKey, decoderConfigDescription) {
        if (decoderConfigDescription && decoderConfigDescription.byteLength > 0 && !stateObj.avcC) {
          stateObj.avcC = new Uint8Array(decoderConfigDescription);
        }
        var data = normalizeSampleToAvcc(new Uint8Array(chunkBytes), stateObj);
        if (!data.byteLength) return;
        var dur = Math.max(1, Math.round(durationTicks));
        samples.push({
          data: data,
          duration: dur,
          isKey: !!isKey
        });
        totalVideoTicks += dur;
      },

      addAudioSample: function (chunkBytes, durationTicks, decoderConfigDescription, metaSampleRate, metaChannels) {
        if (decoderConfigDescription && decoderConfigDescription.byteLength > 0 && !stateObj.audioAsc) {
          stateObj.audioAsc = new Uint8Array(decoderConfigDescription);
        }
        if (metaSampleRate) audioTimescale = metaSampleRate;
        if (metaChannels) audioChannels = metaChannels;
        var raw = stripAdtsHeaderIfPresent(new Uint8Array(chunkBytes));
        if (!raw.byteLength) return;
        var dur = Math.max(1, Math.round(durationTicks || 1024));
        audioSamples.push({
          data: raw,
          duration: dur
        });
        totalAudioTicks += dur;
      },

      finalize: function () {
        if (!samples.length) {
          throw new Error('没有可用的视频编码帧');
        }
        if (!stateObj.avcC || !stateObj.avcC.byteLength) {
          throw new Error('缺少 H.264 解码配置信息 (avcC)');
        }

        var hasAudio = audioSamples.length > 0;
        if (hasAudio && (!stateObj.audioAsc || !stateObj.audioAsc.byteLength)) {
          stateObj.audioAsc = buildFallbackAudioSpecificConfig(audioTimescale, audioChannels);
        }

        var videoDurationMs = Math.max(1, Math.round((totalVideoTicks / videoTimescale) * mvhdTimescale));
        var audioDurationMs = hasAudio
          ? Math.max(1, Math.round((totalAudioTicks / audioTimescale) * mvhdTimescale))
          : 0;
        var movieDurationMs = Math.max(videoDurationMs, audioDurationMs);
        var ftypBox = makeFtypBox();

        var mdatPayloadList = [];
        var videoDataBytes = 0;
        var i;
        for (i = 0; i < samples.length; i += 1) {
          mdatPayloadList.push(samples[i].data);
          videoDataBytes += samples[i].data.byteLength;
        }
        if (hasAudio) {
          for (i = 0; i < audioSamples.length; i += 1) {
            mdatPayloadList.push(audioSamples[i].data);
          }
        }

        function buildMoov(videoOffset, audioOffset) {
          var vStbl = makeBox('stbl', [
            makeStsdBox(width, height, stateObj.avcC),
            makeSttsBox(samples),
            makeStssBox(samples),
            makeStscBox(samples.length),
            makeStszBox(samples),
            makeStcoBox(videoOffset)
          ]);
          var vMinf = makeBox('minf', [makeVmhdBox(), makeDinfBox(), vStbl]);
          var vMdia = makeBox('mdia', [makeMdhdBox(videoTimescale, totalVideoTicks), makeHdlrBox(), vMinf]);
          var vTrak = makeBox('trak', [makeTkhdBox(1, videoDurationMs, width, height), vMdia]);

          var moovChildren = [makeMvhdBox(mvhdTimescale, movieDurationMs), vTrak];
          if (hasAudio) {
            var aStbl = makeBox('stbl', [
              makeAudioStsdBox(audioTimescale, audioChannels, stateObj.audioAsc, audioBitrate),
              makeSttsBox(audioSamples),
              makeStscBox(audioSamples.length),
              makeStszBox(audioSamples),
              makeStcoBox(audioOffset)
            ]);
            var aMinf = makeBox('minf', [makeSmhdBox(), makeDinfBox(), aStbl]);
            var aMdia = makeBox('mdia', [makeMdhdBox(audioTimescale, totalAudioTicks), makeSounHdlrBox(), aMinf]);
            var aTrak = makeBox('trak', [makeAudioTkhdBox(2, audioDurationMs), aMdia]);
            moovChildren.push(aTrak);
          }

          var moovBox = makeBox('moov', moovChildren);
          if (hasAudio) {
            // 修正 mvhd next_track_ID 为 3
            var mvhdSizeOffset = 8;
            writeU32(moovBox, mvhdSizeOffset + 12 + 92, 3);
          }
          return moovBox;
        }

        // 先用占位偏移算出精确 moov 大小，再回填真实音视频 chunk 偏移（Fast-Start MP4）
        var draftMoov = buildMoov(0, 0);
        var videoOffset = ftypBox.byteLength + draftMoov.byteLength + 8;
        var audioOffset = videoOffset + videoDataBytes;
        var finalMoov = buildMoov(videoOffset, audioOffset);
        var mdatBox = makeBox('mdat', mdatPayloadList);

        return concatArrays([ftypBox, finalMoov, mdatBox]);
      }
    };
  }

  window.SportMp4Muxer = {
    createMp4Muxer: createMp4Muxer
  };
}());
