(function () {
  'use strict';

  var VIDEO_SAFE_MAX_PIXELS = 2073600; // 1920 x 1080
  var MAX_INPUT_VIDEO_BYTES = 80 * 1024 * 1024; // 80 MiB
  var MAX_AUDIO_DECODE_BYTES = 45 * 1024 * 1024; // 45 MiB 音频解码内存保护
  var MAX_TEMPFILE_FALLBACK_BYTES = 8 * 1024 * 1024; // 8 MiB
  var FILESYSTEM_MIN_VERSION = 9490;
  var KEEP_SCREEN_ON_MIN_VERSION = 9550;

  var B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  function uint8ToBase64(bytes) {
    var len = bytes.byteLength;
    var out = [];
    var i = 0;
    while (i + 2 < len) {
      var n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
      out.push(
        B64_CHARS[(n >>> 18) & 63],
        B64_CHARS[(n >>> 12) & 63],
        B64_CHARS[(n >>> 6) & 63],
        B64_CHARS[n & 63]
      );
      i += 3;
    }
    var rem = len - i;
    if (rem === 1) {
      var n1 = bytes[i];
      out.push(B64_CHARS[(n1 >>> 2) & 63], B64_CHARS[(n1 << 4) & 63], '==');
    } else if (rem === 2) {
      var n2 = (bytes[i] << 8) | bytes[i + 1];
      out.push(
        B64_CHARS[(n2 >>> 10) & 63],
        B64_CHARS[(n2 >>> 4) & 63],
        B64_CHARS[(n2 << 2) & 63],
        '='
      );
    }
    return out.join('');
  }

  function yieldToUi() {
    return new Promise(function (resolve) {
      setTimeout(resolve, 0);
    });
  }

  function clamp(val, min, max) {
    if (!Number.isFinite(val)) return min;
    return Math.min(max, Math.max(min, val));
  }

  function makeEvenDim(val) {
    var rounded = Math.round(val / 2) * 2;
    return Math.max(2, rounded);
  }

  function makeAlignedDim(val, align) {
    var step = align || 16;
    var floored = Math.floor(val / step) * step;
    return Math.max(step, floored);
  }

  function calcVideoOutputSize(aspectRatio, maxEdge) {
    var ar = (Number.isFinite(aspectRatio) && aspectRatio > 0) ? aspectRatio : (3 / 4);
    var w;
    var h;
    if (ar >= 1) {
      w = maxEdge;
      h = Math.max(16, maxEdge / ar);
    } else {
      h = maxEdge;
      w = Math.max(16, maxEdge * ar);
    }
    if (w * h > VIDEO_SAFE_MAX_PIXELS) {
      var scale = Math.sqrt(VIDEO_SAFE_MAX_PIXELS / (w * h));
      w *= scale;
      h *= scale;
    }
    // 16 像素宏块对齐，避免 iOS VideoToolbox / Android MediaCodec 因非对齐分辨率失败
    var outW = makeAlignedDim(w, 16);
    var outH = makeAlignedDim(h, 16);
    while (outW * outH > VIDEO_SAFE_MAX_PIXELS && (outW > 16 || outH > 16)) {
      if (outW >= outH && outW > 16) {
        outW -= 16;
      } else if (outH > 16) {
        outH -= 16;
      } else {
        break;
      }
    }
    return {
      w: makeEvenDim(outW),
      h: makeEvenDim(outH)
    };
  }

  function copyBufferSource(src) {
    if (!src) return null;
    if (src instanceof ArrayBuffer) {
      return new Uint8Array(src.slice(0));
    }
    if (ArrayBuffer.isView(src)) {
      return new Uint8Array(src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength));
    }
    return new Uint8Array(src);
  }

  function getClientVersion(buildVersion) {
    return Number.isSafeInteger(buildVersion) && buildVersion > 0
      ? Math.floor(buildVersion / 1000)
      : null;
  }

  function isClientVersionAtLeast(buildVersion, minVer) {
    var cv = getClientVersion(buildVersion);
    return cv !== null && cv >= minVer;
  }

  async function setKeepScreenOnSafe(miniTool, buildVersion, on) {
    if (!miniTool || typeof miniTool.setKeepScreenOn !== 'function') return;
    if (buildVersion !== null && !isClientVersionAtLeast(buildVersion, KEEP_SCREEN_ON_MIN_VERSION)) {
      return;
    }
    try {
      await miniTool.setKeepScreenOn({ keepScreenOn: !!on });
    } catch (err) {
      // 忽略低版本或模拟器不支持
    }
  }

  function readBlobSliceAsUint8(blob) {
    if (blob && typeof blob.arrayBuffer === 'function') {
      return blob.arrayBuffer().then(function (buf) {
        return new Uint8Array(buf);
      });
    }
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        resolve(new Uint8Array(reader.result));
      };
      reader.onerror = function () {
        reject(new Error('读取视频数据分片失败'));
      };
      reader.readAsArrayBuffer(blob);
    });
  }

  function readBlobAsDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        resolve(reader.result);
      };
      reader.onerror = function () {
        reject(new Error('读取媒体数据失败'));
      };
      reader.readAsDataURL(blob);
    });
  }

  async function getUserDataPath(miniTool) {
    var xhs = window.xhs;
    var syncPath = xhs && xhs.launchOptions && xhs.launchOptions.miniToolEnv && xhs.launchOptions.miniToolEnv.userDataPath;
    if (syncPath) return syncPath;
    if (miniTool && typeof miniTool.getLaunchOptions === 'function') {
      try {
        var opts = await miniTool.getLaunchOptions();
        return (opts && opts.miniToolEnv && opts.miniToolEnv.userDataPath) || '';
      } catch (err) {
        return '';
      }
    }
    return '';
  }

  function canUseFileSystem(miniTool, buildVersion) {
    if (!miniTool) return false;
    if (buildVersion !== null && !isClientVersionAtLeast(buildVersion, FILESYSTEM_MIN_VERSION)) {
      return false;
    }
    return typeof miniTool.writeFile === 'function' && typeof miniTool.appendFile === 'function';
  }

  async function cleanupContainerFile(miniTool, filePath) {
    if (!miniTool || !filePath || typeof miniTool.unlink !== 'function') return;
    try {
      await miniTool.unlink({ filePath: filePath });
    } catch (err) {
      // 忽略清理失败
    }
  }

  async function writeSourceToContainerPath(miniTool, buildVersion, fileOrUint8, extName, prefix, onProgress) {
    var isUint8 = fileOrUint8 instanceof Uint8Array;
    var totalSize = isUint8 ? fileOrUint8.byteLength : (fileOrUint8.size || 0);
    if (!totalSize) {
      throw new Error('视频文件为空');
    }

    var userDataPath = await getUserDataPath(miniTool);
    if (userDataPath && canUseFileSystem(miniTool, buildVersion)) {
      var chunkRawBytes = 256 * 1024;
      if (typeof miniTool.getFileStorageInfo === 'function') {
        try {
          var fsInfo = await miniTool.getFileStorageInfo();
          if (fsInfo && Number.isFinite(fsInfo.writeChunkMaxBytes) && fsInfo.writeChunkMaxBytes > 0) {
            chunkRawBytes = Math.max(32768, Math.min(393216, Math.floor(fsInfo.writeChunkMaxBytes * 0.62)));
          }
        } catch (err) {
          // 沿用保守默认分片
        }
      }
      // 对齐为 3 的倍数
      chunkRawBytes = Math.max(3072, Math.floor(chunkRawBytes / 3) * 3);

      var cleanExt = (extName || '.mp4').replace(/[^a-zA-Z0-9.]/g, '') || '.mp4';
      if (cleanExt.charAt(0) !== '.') cleanExt = '.' + cleanExt;
      var targetPath = userDataPath + '/' + prefix + '_' + Date.now() + cleanExt;

      var offset = 0;
      var partIndex = 0;
      while (offset < totalSize) {
        var end = Math.min(totalSize, offset + chunkRawBytes);
        var sliceBytes = isUint8
          ? fileOrUint8.subarray(offset, end)
          : await readBlobSliceAsUint8(fileOrUint8.slice(offset, end));

        var b64 = uint8ToBase64(sliceBytes);
        if (partIndex === 0) {
          await miniTool.writeFile({ filePath: targetPath, data: b64, encoding: 'base64' });
        } else {
          await miniTool.appendFile({ filePath: targetPath, data: b64, encoding: 'base64' });
        }
        offset = end;
        partIndex += 1;
        if (typeof onProgress === 'function') {
          onProgress(Math.min(1, offset / totalSize));
        }
        await yieldToUi();
      }

      return {
        filePath: targetPath,
        isPersistentFile: true
      };
    }

    // 回退 writeTempFile（仅限小文件）
    if (typeof miniTool.writeTempFile === 'function' && totalSize <= MAX_TEMPFILE_FALLBACK_BYTES) {
      var dataUri;
      if (isUint8) {
        dataUri = 'data:video/mp4;base64,' + uint8ToBase64(fileOrUint8);
      } else {
        dataUri = await readBlobAsDataUrl(fileOrUint8);
      }
      var res = await miniTool.writeTempFile({ data: dataUri });
      if (res && res.filePath) {
        if (typeof onProgress === 'function') onProgress(1);
        return {
          filePath: res.filePath,
          isPersistentFile: false
        };
      }
    }

    throw new Error('当前小红书客户端版本不支持视频文件写入，请升级至 9.49 及以上版本');
  }

  function loadVideoMetadata(videoEl, src) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('加载视频元数据超时，请尝试更换 MP4/MOV 短视频'));
      }, 16000);

      function cleanup() {
        clearTimeout(timer);
        videoEl.removeEventListener('loadedmetadata', onMeta);
        videoEl.removeEventListener('loadeddata', onData);
        videoEl.removeEventListener('error', onError);
      }

      function finishIfReady() {
        if (settled) return;
        var vw = videoEl.videoWidth || 0;
        var vh = videoEl.videoHeight || 0;
        var dur = videoEl.duration;
        if (vw > 0 && vh > 0 && Number.isFinite(dur) && dur > 0) {
          settled = true;
          cleanup();
          resolve({
            width: vw,
            height: vh,
            duration: dur
          });
        }
      }

      function onMeta() {
        if (videoEl.readyState >= 2) {
          finishIfReady();
        }
      }

      function onData() {
        finishIfReady();
      }

      function onError() {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('无法解码所选视频，请选择标准 MP4 / MOV 视频'));
      }

      videoEl.addEventListener('loadedmetadata', onMeta);
      videoEl.addEventListener('loadeddata', onData);
      videoEl.addEventListener('error', onError);

      videoEl.pause();
      videoEl.muted = true;
      videoEl.playsInline = true;
      videoEl.setAttribute('playsinline', '');
      videoEl.setAttribute('webkit-playsinline', '');
      videoEl.src = src;
      try {
        videoEl.load();
      } catch (err) {
        // 某些 WebView 自动开始加载
      }
    });
  }

  function seekVideoTo(videoEl, timeSec) {
    return new Promise(function (resolve) {
      var target = Math.max(0, timeSec);
      if (Math.abs((videoEl.currentTime || 0) - target) < 0.008 && videoEl.readyState >= 2) {
        resolve();
        return;
      }

      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        videoEl.removeEventListener('seeked', onSeeked);
        resolve();
      }, 2200);

      function onSeeked() {
        if (done) return;
        done = true;
        clearTimeout(timer);
        videoEl.removeEventListener('seeked', onSeeked);
        resolve();
      }

      videoEl.addEventListener('seeked', onSeeked);
      try {
        videoEl.currentTime = target;
      } catch (err) {
        if (!done) {
          done = true;
          clearTimeout(timer);
          videoEl.removeEventListener('seeked', onSeeked);
          resolve();
        }
      }
    });
  }

  async function prepareVideoSource(file, videoEl, prevContainerPath, prevObjectUrl, buildVersion, onProgress) {
    if (!file) throw new Error('未选择视频文件');
    if (file.size > MAX_INPUT_VIDEO_BYTES) {
      throw new Error('视频文件超过 80MB 上限，请先裁剪后再试');
    }

    var miniTool = window.xhs && window.xhs.miniTool;
    if (prevObjectUrl) {
      try { URL.revokeObjectURL(prevObjectUrl); } catch (err) {}
    }
    if (prevContainerPath && miniTool) {
      await cleanupContainerFile(miniTool, prevContainerPath);
    }

    var srcForVideo = '';
    var newContainerPath = '';
    var newObjectUrl = '';

    if (miniTool) {
      var name = file.name || 'video.mp4';
      var dotIdx = name.lastIndexOf('.');
      var ext = dotIdx >= 0 ? name.slice(dotIdx) : '.mp4';
      var written = await writeSourceToContainerPath(
        miniTool,
        buildVersion,
        file,
        ext,
        'sport_vid_in',
        onProgress
      );
      srcForVideo = written.filePath;
      if (written.isPersistentFile) {
        newContainerPath = written.filePath;
      }
    } else {
      if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
        throw new Error('当前环境不支持本地视频预览');
      }
      newObjectUrl = URL.createObjectURL(file);
      srcForVideo = newObjectUrl;
    }

    var meta = await loadVideoMetadata(videoEl, srcForVideo);
    await seekVideoTo(videoEl, Math.min(0.02, meta.duration * 0.1));

    return {
      width: meta.width,
      height: meta.height,
      duration: meta.duration,
      containerPath: newContainerPath,
      objectUrl: newObjectUrl
    };
  }

  function findSupportedMediaRecorderMp4Mime() {
    if (typeof window.MediaRecorder === 'undefined') return '';
    if (typeof window.MediaRecorder.isTypeSupported !== 'function') return '';
    if (typeof HTMLCanvasElement === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
      return '';
    }
    var candidates = [
      'video/mp4;codecs=avc1.42E01F',
      'video/mp4;codecs=h264',
      'video/mp4'
    ];
    for (var i = 0; i < candidates.length; i += 1) {
      try {
        if (window.MediaRecorder.isTypeSupported(candidates[i])) {
          return candidates[i];
        }
      } catch (err) {
        // 忽略不支持格式检测异常
      }
    }
    return '';
  }

  function getVideoCodecCandidates(width, height, fps) {
    var f = fps || 24;
    var macroblocks = Math.ceil(width / 16) * Math.ceil(height / 16);
    var mbps = macroblocks * f;
    // H.264 Level 3.1: <= 3600 MB 且 <= 108000 MB/s；Level 4.0: <= 8192 MB 且 <= 245760 MB/s；1080P@60fps 需 Level 4.2 (2a)+
    if (macroblocks <= 3600 && mbps <= 108000) {
      return ['avc1.42001f', 'avc1.42E01F', 'avc1.420028', 'avc1.4d0028', 'avc1.640028', 'avc1.42002a'];
    }
    if (macroblocks <= 8192 && mbps <= 245760) {
      return ['avc1.420028', 'avc1.42E028', 'avc1.4d0028', 'avc1.640028', 'avc1.42002a', 'avc1.4d002a'];
    }
    if (macroblocks <= 8704 && mbps <= 522240) {
      return ['avc1.42002a', 'avc1.42E02A', 'avc1.4d002a', 'avc1.64002a', 'avc1.420032', 'avc1.640032'];
    }
    return ['avc1.420032', 'avc1.4d0032', 'avc1.640032', 'avc1.42002a'];
  }

  async function findWebCodecsConfigs(width, height, bitrate, fps) {
    if (typeof window.VideoEncoder === 'undefined' || typeof window.VideoFrame === 'undefined') {
      return [];
    }
    if (typeof window.VideoEncoder.isConfigSupported !== 'function') {
      return [];
    }
    if (!window.SportMp4Muxer) {
      return [];
    }

    var codecs = getVideoCodecCandidates(width, height, fps);
    var tiers = [
      { hw: 'prefer-hardware', avc: { format: 'avc' }, maxCodecs: 4 },
      { hw: 'no-preference', avc: { format: 'avc' }, maxCodecs: 3 },
      { hw: 'no-preference', avc: { format: 'annexb' }, maxCodecs: 3 },
      { hw: 'no-preference', avc: null, maxCodecs: 2 },
      { hw: 'prefer-hardware', avc: { format: 'annexb' }, maxCodecs: 2 },
      { hw: 'prefer-software', avc: { format: 'avc' }, maxCodecs: 2 },
      { hw: 'prefer-software', avc: { format: 'annexb' }, maxCodecs: 2 }
    ];
    var found = [];
    var seen = {};

    for (var t = 0; t < tiers.length; t += 1) {
      var tier = tiers[t];
      var limit = Math.min(codecs.length, tier.maxCodecs);
      for (var c = 0; c < limit; c += 1) {
        var cfg = {
          codec: codecs[c],
          width: width,
          height: height,
          bitrate: bitrate,
          framerate: fps,
          hardwareAcceleration: tier.hw
        };
        if (tier.avc) {
          cfg.avc = tier.avc;
        }
        try {
          var res = await window.VideoEncoder.isConfigSupported(cfg);
          if (res && res.supported) {
            var resolved = res.config || cfg;
            var avcFmt = (resolved.avc && resolved.avc.format) ? resolved.avc.format : 'default';
            var key = [resolved.codec, resolved.hardwareAcceleration || 'no-preference', avcFmt].join('|');
            if (!seen[key]) {
              seen[key] = true;
              found.push(resolved);
              if (found.length >= 16) return found;
            }
          }
        } catch (err) {
          // 尝试下一组参数
        }
      }
    }
    return found;
  }

  async function findWebCodecsConfig(width, height, bitrate, fps) {
    var list = await findWebCodecsConfigs(width, height, bitrate, fps);
    return list.length ? list[0] : null;
  }

  async function findAacAudioConfig(preferRate, preferChannels) {
    if (typeof window.AudioEncoder === 'undefined' || typeof window.AudioData === 'undefined') {
      return null;
    }
    if (typeof window.AudioEncoder.isConfigSupported !== 'function') {
      return null;
    }
    var rateList = [];
    var r0 = preferRate || 48000;
    rateList.push(r0);
    if (rateList.indexOf(48000) === -1) rateList.push(48000);
    if (rateList.indexOf(44100) === -1) rateList.push(44100);

    var ch0 = Math.max(1, Math.min(2, preferChannels || 2));
    var chList = [ch0];
    if (chList.indexOf(2) === -1) chList.push(2);
    if (chList.indexOf(1) === -1) chList.push(1);

    var aacOpts = [null, { format: 'aac' }];
    for (var i = 0; i < rateList.length; i += 1) {
      for (var j = 0; j < chList.length; j += 1) {
        for (var k = 0; k < aacOpts.length; k += 1) {
          var cfg = {
            codec: 'mp4a.40.2',
            sampleRate: rateList[i],
            numberOfChannels: chList[j],
            bitrate: 128000
          };
          if (aacOpts[k]) {
            cfg.aac = aacOpts[k];
          }
          try {
            var res = await window.AudioEncoder.isConfigSupported(cfg);
            if (res && res.supported) {
              return res.config || cfg;
            }
          } catch (err) {
            // 尝试下一组参数
          }
        }
      }
    }
    return null;
  }

  async function detectExportCapability() {
    var wcCfg = await findWebCodecsConfig(720, 960, 3200000, 30);
    var aacCfg = wcCfg ? await findAacAudioConfig(48000, 2) : null;
    if (wcCfg) {
      return {
        supported: true,
        mode: 'webcodecs',
        audioSupported: true,
        label: aacCfg
          ? 'WebCodecs H.264 + AAC 音画合成'
          : 'WebCodecs H.264 + MP4/MOV 原声直通'
      };
    }
    var mrMime = findSupportedMediaRecorderMp4Mime();
    if (mrMime) {
      return {
        supported: true,
        mode: 'mediarecorder',
        audioSupported: true,
        mimeType: mrMime,
        label: 'MediaRecorder MP4 兼容导出'
      };
    }
    return {
      supported: false,
      mode: 'unsupported',
      audioSupported: false,
      label: '当前内核暂不支持端内编码 MP4'
    };
  }

  async function resampleAudioSlice(srcBuffer, startSec, durationSec, targetRate, targetChannels) {
    var OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineCtx) return null;
    var length = Math.max(1, Math.round(durationSec * targetRate));
    var offCtx = new OfflineCtx(targetChannels, length, targetRate);
    var src = offCtx.createBufferSource();
    src.buffer = srcBuffer;
    src.connect(offCtx.destination);
    src.start(0, startSec, durationSec);
    return await offCtx.startRendering();
  }

  // ===== MP4 / QuickTime MOV 纯 JS AAC 音轨直通提取（兼容无 AudioEncoder 的 iOS WKWebView）=====
  function readU16BE(buf, off) {
    return ((buf[off] << 8) | buf[off + 1]) >>> 0;
  }

  function readU32BE(buf, off) {
    return ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0;
  }

  function readU64BE(buf, off) {
    return readU32BE(buf, off) * 4294967296 + readU32BE(buf, off + 4);
  }

  function readFourCCStr(buf, off) {
    return String.fromCharCode(buf[off], buf[off + 1], buf[off + 2], buf[off + 3]);
  }

  function iterChildBoxes(buf, start, end, visitor) {
    var pos = start;
    while (pos + 8 <= end) {
      var size = readU32BE(buf, pos);
      var type = readFourCCStr(buf, pos + 4);
      var hdr = 8;
      if (size === 1) {
        if (pos + 16 > end) break;
        size = readU64BE(buf, pos + 8);
        hdr = 16;
      } else if (size === 0) {
        size = end - pos;
      }
      if (size < hdr || pos + size > end) break;
      var stop = visitor(type, pos + hdr, pos + size, pos);
      if (stop === true) return true;
      pos += size;
    }
    return false;
  }

  function findFirstChildBox(buf, start, end, targetType) {
    var hit = null;
    iterChildBoxes(buf, start, end, function (type, pStart, pEnd) {
      if (type === targetType) {
        hit = { start: pStart, end: pEnd };
        return true;
      }
    });
    return hit;
  }

  function parseEsdsAudioSpecificConfig(buf, start, end) {
    if (start + 4 > end) return null;
    var p = start + 4; // skip FullBox version+flags

    function readDesc(pos) {
      if (pos >= end) return null;
      var tag = buf[pos];
      pos += 1;
      var len = 0;
      for (var k = 0; k < 4 && pos < end; k += 1) {
        var b = buf[pos];
        pos += 1;
        len = (len << 7) | (b & 0x7f);
        if ((b & 0x80) === 0) break;
      }
      if (pos + len > end) len = Math.max(0, end - pos);
      return { tag: tag, dataStart: pos, dataEnd: pos + len };
    }

    while (p < end) {
      var d = readDesc(p);
      if (!d) break;
      if (d.tag === 0x03) {
        var esPos = d.dataStart + 2;
        if (esPos >= d.dataEnd) break;
        var flags = buf[esPos];
        esPos += 1;
        if (flags & 0x80) esPos += 2;
        if (flags & 0x40) {
          if (esPos < d.dataEnd) esPos += 1 + buf[esPos];
        }
        if (flags & 0x20) esPos += 2;
        p = esPos;
        continue;
      }
      if (d.tag === 0x04) {
        var objType = d.dataStart < d.dataEnd ? buf[d.dataStart] : 0;
        if (objType !== 0x40 && objType !== 0x67) return null;
        p = d.dataStart + 13;
        continue;
      }
      if (d.tag === 0x05 && d.dataEnd > d.dataStart) {
        return buf.slice(d.dataStart, d.dataEnd);
      }
      p = d.dataEnd;
    }
    return null;
  }

  function decodeAscInfo(asc) {
    if (!asc || asc.byteLength < 2) return null;
    var b0 = asc[0];
    var b1 = asc[1];
    var freqIdx = ((b0 & 0x07) << 1) | ((b1 >>> 7) & 0x01);
    var ch = (b1 >>> 3) & 0x0f;
    var rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
    return {
      sampleRate: (freqIdx >= 0 && freqIdx < rates.length) ? rates[freqIdx] : 0,
      channels: ch > 0 ? Math.min(2, ch) : 0
    };
  }

  function parseMp4aFromStsd(buf, stsdStart, stsdEnd) {
    if (stsdStart + 8 > stsdEnd) return null;
    var entryCount = readU32BE(buf, stsdStart + 4);
    if (!entryCount) return null;
    var pos = stsdStart + 8;
    for (var i = 0; i < entryCount && pos + 8 <= stsdEnd; i += 1) {
      var size = readU32BE(buf, pos);
      var type = readFourCCStr(buf, pos + 4);
      if (size < 8 || pos + size > stsdEnd) break;
      if (type === 'mp4a' && pos + 36 <= pos + size) {
        var entryEnd = pos + size;
        var version = readU16BE(buf, pos + 16);
        var channels = readU16BE(buf, pos + 24) || 2;
        var sampleRate = (readU32BE(buf, pos + 32) >>> 16) || 48000;
        var childOff = pos + 36;
        if (version === 1 && pos + 52 <= entryEnd) {
          childOff = pos + 52;
        } else if (version === 2 && pos + 72 <= entryEnd) {
          channels = readU32BE(buf, pos + 48) || channels;
          childOff = pos + 72;
        }

        var asc = null;
        var esdsBox = findFirstChildBox(buf, childOff, entryEnd, 'esds');
        if (esdsBox) {
          asc = parseEsdsAudioSpecificConfig(buf, esdsBox.start, esdsBox.end);
        } else {
          var waveBox = findFirstChildBox(buf, childOff, entryEnd, 'wave');
          if (waveBox) {
            var waveEsds = findFirstChildBox(buf, waveBox.start, waveBox.end, 'esds');
            if (waveEsds) {
              asc = parseEsdsAudioSpecificConfig(buf, waveEsds.start, waveEsds.end);
            }
          }
        }
        if (asc && asc.byteLength >= 2) {
          var ascInfo = decodeAscInfo(asc);
          return {
            asc: asc,
            sampleRate: (ascInfo && ascInfo.sampleRate) ? ascInfo.sampleRate : sampleRate,
            channels: (ascInfo && ascInfo.channels) ? ascInfo.channels : Math.max(1, Math.min(2, channels))
          };
        }
      }
      pos += size;
    }
    return null;
  }

  async function findMoovBytesInFile(file) {
    var total = file.size || 0;
    var pos = 0;
    var steps = 0;
    while (pos + 8 <= total && steps < 64) {
      steps += 1;
      var hdr = await readBlobSliceAsUint8(file.slice(pos, Math.min(total, pos + 16)));
      if (hdr.byteLength < 8) break;
      var size = readU32BE(hdr, 0);
      var type = readFourCCStr(hdr, 4);
      var hdrLen = 8;
      if (size === 1) {
        if (hdr.byteLength < 16) break;
        size = readU64BE(hdr, 8);
        hdrLen = 16;
      } else if (size === 0) {
        size = total - pos;
      }
      if (size < hdrLen || pos + size > total) break;
      if (type === 'moov') {
        if (size > 16 * 1024 * 1024) return null;
        return await readBlobSliceAsUint8(file.slice(pos + hdrLen, pos + size));
      }
      pos += size;
    }
    return null;
  }

  async function extractAacTrackFromMp4Mov(sourceFile, startSec, durationSec, shouldCancel) {
    if (!sourceFile || typeof sourceFile.slice !== 'function') return null;
    var name = (sourceFile.name || '').toLowerCase();
    var mime = (sourceFile.type || '').toLowerCase();
    if (mime && mime.indexOf('mp4') === -1 && mime.indexOf('quicktime') === -1 &&
        name.indexOf('.mp4') === -1 && name.indexOf('.mov') === -1 && name.indexOf('.m4v') === -1) {
      return null;
    }

    var moov = await findMoovBytesInFile(sourceFile);
    if (!moov || !moov.byteLength) return null;
    if (typeof shouldCancel === 'function' && shouldCancel()) {
      throw new Error('EXPORT_CANCELLED');
    }

    var parsedTrack = null;
    iterChildBoxes(moov, 0, moov.byteLength, function (type, trakStart, trakEnd) {
      if (type !== 'trak') return;
      var mdia = findFirstChildBox(moov, trakStart, trakEnd, 'mdia');
      if (!mdia) return;
      var hdlr = findFirstChildBox(moov, mdia.start, mdia.end, 'hdlr');
      if (!hdlr || hdlr.start + 12 > hdlr.end) return;
      if (readFourCCStr(moov, hdlr.start + 8) !== 'soun') return;

      var mdhd = findFirstChildBox(moov, mdia.start, mdia.end, 'mdhd');
      if (!mdhd || mdhd.start + 20 > mdhd.end) return;
      var mdhdVer = moov[mdhd.start];
      var mdhdTimescale = mdhdVer === 1
        ? (mdhd.start + 24 <= mdhd.end ? readU32BE(moov, mdhd.start + 20) : 0)
        : readU32BE(moov, mdhd.start + 12);
      if (!mdhdTimescale) return;

      var minf = findFirstChildBox(moov, mdia.start, mdia.end, 'minf');
      if (!minf) return;
      var stbl = findFirstChildBox(moov, minf.start, minf.end, 'stbl');
      if (!stbl) return;

      var stsd = findFirstChildBox(moov, stbl.start, stbl.end, 'stsd');
      var stts = findFirstChildBox(moov, stbl.start, stbl.end, 'stts');
      var stsz = findFirstChildBox(moov, stbl.start, stbl.end, 'stsz');
      var stsc = findFirstChildBox(moov, stbl.start, stbl.end, 'stsc');
      var stco = findFirstChildBox(moov, stbl.start, stbl.end, 'stco');
      var co64 = stco ? null : findFirstChildBox(moov, stbl.start, stbl.end, 'co64');
      if (!stsd || !stts || !stsz || !stsc || (!stco && !co64)) return;

      var mp4aInfo = parseMp4aFromStsd(moov, stsd.start, stsd.end);
      if (!mp4aInfo) return;

      parsedTrack = {
        mdhdTimescale: mdhdTimescale,
        mp4aInfo: mp4aInfo,
        stts: stts,
        stsz: stsz,
        stsc: stsc,
        stco: stco,
        co64: co64
      };
      return true;
    });

    if (!parsedTrack) return null;

    var ts = parsedTrack.mdhdTimescale;
    var startTick = Math.max(0, Math.floor(startSec * ts));
    var endTick = Math.max(startTick + 1, Math.ceil((startSec + durationSec) * ts));

    // 解析 stts 定位与 [startTick, endTick] 重叠的样本区间
    var sttsStart = parsedTrack.stts.start;
    var sttsCount = readU32BE(moov, sttsStart + 4);
    var curTick = 0;
    var sampleIdx = 0;
    var selectedIndices = [];
    var selectedDeltas = [];
    for (var i = 0; i < sttsCount && sttsStart + 8 + (i + 1) * 8 <= parsedTrack.stts.end; i += 1) {
      var runCount = readU32BE(moov, sttsStart + 8 + i * 8);
      var runDelta = Math.max(1, readU32BE(moov, sttsStart + 12 + i * 8));
      for (var r = 0; r < runCount; r += 1) {
        var nextTick = curTick + runDelta;
        if (nextTick > startTick && curTick < endTick) {
          selectedIndices.push(sampleIdx);
          selectedDeltas.push(runDelta);
        }
        curTick = nextTick;
        sampleIdx += 1;
        if (curTick >= endTick) break;
      }
      if (curTick >= endTick) break;
    }

    if (!selectedIndices.length) return null;
    var firstIdx = selectedIndices[0];
    var lastIdx = selectedIndices[selectedIndices.length - 1];

    // 解析 stsz 获取样本字节大小
    var stszStart = parsedTrack.stsz.start;
    var uniformSize = readU32BE(moov, stszStart + 4);
    var stszTotal = readU32BE(moov, stszStart + 8);
    if (lastIdx >= stszTotal) return null;

    function getSampleSize(idx) {
      if (uniformSize > 0) return uniformSize;
      var pos = stszStart + 12 + idx * 4;
      return pos + 4 <= parsedTrack.stsz.end ? readU32BE(moov, pos) : 0;
    }

    // 解析 chunk offsets (stco / co64)
    var chunkOffsets = [];
    if (parsedTrack.stco) {
      var cStart = parsedTrack.stco.start;
      var cCount = readU32BE(moov, cStart + 4);
      for (var ci = 0; ci < cCount && cStart + 8 + (ci + 1) * 4 <= parsedTrack.stco.end; ci += 1) {
        chunkOffsets.push(readU32BE(moov, cStart + 8 + ci * 4));
      }
    } else {
      var c64Start = parsedTrack.co64.start;
      var c64Count = readU32BE(moov, c64Start + 4);
      for (var c64i = 0; c64i < c64Count && c64Start + 8 + (c64i + 1) * 8 <= parsedTrack.co64.end; c64i += 1) {
        chunkOffsets.push(readU64BE(moov, c64Start + 8 + c64i * 8));
      }
    }
    if (!chunkOffsets.length) return null;

    // 解析 stsc 映射每个样本的精确文件偏移
    var stscStart = parsedTrack.stsc.start;
    var stscCount = readU32BE(moov, stscStart + 4);
    var stscEntries = [];
    for (var si = 0; si < stscCount && stscStart + 8 + (si + 1) * 12 <= parsedTrack.stsc.end; si += 1) {
      stscEntries.push({
        firstChunk: readU32BE(moov, stscStart + 8 + si * 12),
        spc: readU32BE(moov, stscStart + 12 + si * 12)
      });
    }
    if (!stscEntries.length) return null;

    var sampleLocs = [];
    var curSample = 0;
    var entryIdx = 0;
    for (var chunkNum = 1; chunkNum <= chunkOffsets.length && curSample <= lastIdx; chunkNum += 1) {
      while (entryIdx + 1 < stscEntries.length && chunkNum >= stscEntries[entryIdx + 1].firstChunk) {
        entryIdx += 1;
      }
      var spc = stscEntries[entryIdx].spc;
      var offsetInFile = chunkOffsets[chunkNum - 1];
      for (var s = 0; s < spc && curSample <= lastIdx; s += 1) {
        var sz = getSampleSize(curSample);
        if (curSample >= firstIdx) {
          sampleLocs.push({
            offset: offsetInFile,
            size: sz,
            delta: selectedDeltas[curSample - firstIdx] || 1024
          });
        }
        offsetInFile += sz;
        curSample += 1;
      }
    }

    if (!sampleLocs.length) return null;

    // 合并相邻音频块分段读取，避免读取中间视频帧字节
    var runs = [];
    for (var li = 0; li < sampleLocs.length; li += 1) {
      var loc = sampleLocs[li];
      if (!loc.size || loc.offset + loc.size > sourceFile.size) continue;
      if (runs.length && loc.offset >= runs[runs.length - 1].end && loc.offset - runs[runs.length - 1].end <= 4096) {
        runs[runs.length - 1].end = loc.offset + loc.size;
        runs[runs.length - 1].items.push(loc);
      } else {
        runs.push({ start: loc.offset, end: loc.offset + loc.size, items: [loc] });
      }
    }

    var outSampleRate = parsedTrack.mp4aInfo.sampleRate || ts;
    var outChannels = parsedTrack.mp4aInfo.channels || 2;
    var asc = parsedTrack.mp4aInfo.asc;
    var samples = [];

    for (var ri = 0; ri < runs.length; ri += 1) {
      if (typeof shouldCancel === 'function' && shouldCancel()) {
        throw new Error('EXPORT_CANCELLED');
      }
      var run = runs[ri];
      var sliceData = await readBlobSliceAsUint8(sourceFile.slice(run.start, run.end));
      for (var ii = 0; ii < run.items.length; ii += 1) {
        var it = run.items[ii];
        var relStart = it.offset - run.start;
        var bytes = sliceData.slice(relStart, relStart + it.size);
        var ticks = ts === outSampleRate
          ? it.delta
          : Math.max(1, Math.round((it.delta / ts) * outSampleRate));
        samples.push({
          bytes: bytes,
          durationTicks: ticks,
          desc: samples.length === 0 ? asc : null
        });
      }
    }

    if (!samples.length) return null;
    return {
      encoded: true,
      sampleRate: outSampleRate,
      numberOfChannels: outChannels,
      bitrate: 128000,
      samples: samples,
      method: 'passthrough'
    };
  }

  async function encodeSourceAudioTrack(opts) {
    var sourceFile = opts.sourceFile;
    var startSec = Math.max(0, opts.startTime || 0);
    var durationSec = opts.duration;
    var shouldCancel = opts.shouldCancel;

    if (!sourceFile) {
      return { encoded: false, reason: '缺少原视频文件引用' };
    }

    // 优先尝试纯 JS 直通提取 MP4/MOV 原生 AAC 音轨（无需 AudioEncoder，iOS 16~18 也支持保留原声）
    try {
      var passthrough = await extractAacTrackFromMp4Mov(sourceFile, startSec, durationSec, shouldCancel);
      if (passthrough && passthrough.encoded) {
        return passthrough;
      }
    } catch (ptErr) {
      if (ptErr && ptErr.message === 'EXPORT_CANCELLED') throw ptErr;
    }

    if (sourceFile.size > MAX_AUDIO_DECODE_BYTES) {
      return { encoded: false, reason: '原视频超过 45MB 且非标准 AAC 音轨，已导成无声 MP4' };
    }

    var AudioCtx = window.AudioContext || window.webkitAudioContext;
    var OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!AudioCtx && !OfflineCtx) {
      return { encoded: false, reason: '当前内核不支持音频解码' };
    }

    var aacTest = await findAacAudioConfig(48000, 2);
    if (!aacTest) {
      return { encoded: false, reason: '未检测到可直通 AAC 音轨且内核不支持 AAC 编码，已导成无声 MP4' };
    }

    var audioCtx = null;
    var decoded = null;
    try {
      var rawBytes = await readBlobSliceAsUint8(sourceFile);
      if (typeof shouldCancel === 'function' && shouldCancel()) {
        throw new Error('EXPORT_CANCELLED');
      }
      var decodeBuf = (rawBytes.byteOffset === 0 && rawBytes.byteLength === rawBytes.buffer.byteLength)
        ? rawBytes.buffer
        : rawBytes.buffer.slice(rawBytes.byteOffset, rawBytes.byteOffset + rawBytes.byteLength);
      rawBytes = null;
      if (OfflineCtx) {
        try {
          var offDecodeCtx = new OfflineCtx(1, 1, 44100);
          decoded = await offDecodeCtx.decodeAudioData(decodeBuf);
        } catch (offErr) {
          decoded = null;
        }
      }
      if (!decoded && AudioCtx) {
        audioCtx = new AudioCtx();
        decoded = await audioCtx.decodeAudioData(decodeBuf);
      }
      decodeBuf = null;
    } catch (err) {
      if (err && err.message === 'EXPORT_CANCELLED') throw err;
      return { encoded: false, reason: '原视频无音轨或音频格式暂不支持解码' };
    } finally {
      if (audioCtx) {
        try { await audioCtx.close(); } catch (err) {}
      }
    }

    if (!decoded || !decoded.numberOfChannels || decoded.duration <= startSec + 0.02) {
      return { encoded: false, reason: '所选片段无有效音轨' };
    }

    var actualDur = Math.min(durationSec, Math.max(0.1, decoded.duration - startSec));
    var targetCfg = await findAacAudioConfig(decoded.sampleRate, Math.min(2, decoded.numberOfChannels));
    if (!targetCfg) {
      return { encoded: false, reason: '当前内核不支持该采样率 AAC 编码' };
    }

    var workBuffer = decoded;
    var sliceStartSample = Math.floor(startSec * decoded.sampleRate);
    var sliceEndSample = Math.min(decoded.length, Math.floor((startSec + actualDur) * decoded.sampleRate));

    if (decoded.sampleRate !== targetCfg.sampleRate || decoded.numberOfChannels !== targetCfg.numberOfChannels) {
      var resampled = await resampleAudioSlice(decoded, startSec, actualDur, targetCfg.sampleRate, targetCfg.numberOfChannels);
      if (!resampled) {
        return { encoded: false, reason: '音频重采样失败，已回退无声 MP4' };
      }
      workBuffer = resampled;
      sliceStartSample = 0;
      sliceEndSample = resampled.length;
    }

    var totalSamples = sliceEndSample - sliceStartSample;
    if (totalSamples <= 0) {
      return { encoded: false, reason: '音频裁切长度为空' };
    }

    var sampleRate = targetCfg.sampleRate;
    var channels = targetCfg.numberOfChannels;
    var samples = [];
    var audioError = null;
    var audioEncoder = new window.AudioEncoder({
      output: function (chunk, meta) {
        var bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        var desc = meta && meta.decoderConfig && meta.decoderConfig.description
          ? copyBufferSource(meta.decoderConfig.description)
          : null;
        samples.push({
          bytes: bytes,
          durationTicks: chunk.duration
            ? Math.max(1, Math.round((chunk.duration / 1000000) * sampleRate))
            : 1024,
          desc: desc
        });
      },
      error: function (err) {
        audioError = err || new Error('AAC 编码异常');
      }
    });

    try {
      audioEncoder.configure(targetCfg);
      await yieldToUi();
      if (audioError || audioEncoder.state !== 'configured') {
        return { encoded: false, reason: 'AAC 编码器初始化失败，已回退无声 MP4' };
      }
      var chunkFrames = 1024;
      var offset = 0;
      while (offset < totalSamples) {
        if (audioError || audioEncoder.state !== 'configured') {
          throw (audioError || new Error('AudioEncoder 未就绪'));
        }
        if (typeof shouldCancel === 'function' && shouldCancel()) {
          throw new Error('EXPORT_CANCELLED');
        }
        var count = Math.min(chunkFrames, totalSamples - offset);
        var planar = new Float32Array(count * channels);
        for (var ch = 0; ch < channels; ch += 1) {
          var srcChannel = workBuffer.getChannelData(Math.min(ch, workBuffer.numberOfChannels - 1));
          planar.set(srcChannel.subarray(sliceStartSample + offset, sliceStartSample + offset + count), ch * count);
        }
        var audioData = new window.AudioData({
          format: 'f32-planar',
          sampleRate: sampleRate,
          numberOfFrames: count,
          numberOfChannels: channels,
          timestamp: Math.round((offset / sampleRate) * 1000000),
          data: planar
        });
        try {
          if (audioError || audioEncoder.state !== 'configured') {
            throw (audioError || new Error('AudioEncoder 状态异常'));
          }
          audioEncoder.encode(audioData);
        } finally {
          audioData.close();
        }
        while (audioEncoder.encodeQueueSize > 8) {
          if (audioError || audioEncoder.state !== 'configured') {
            throw (audioError || new Error('AudioEncoder 状态异常'));
          }
          if (typeof shouldCancel === 'function' && shouldCancel()) {
            throw new Error('EXPORT_CANCELLED');
          }
          await new Promise(function (r) { setTimeout(r, 8); });
        }
        offset += count;
        if (offset % (chunkFrames * 24) === 0) {
          await yieldToUi();
        }
      }
      await audioEncoder.flush();
      if (audioError || !samples.length) {
        return { encoded: false, reason: '音频编码未产出样本，已回退无声 MP4' };
      }
      return {
        encoded: true,
        sampleRate: sampleRate,
        numberOfChannels: channels,
        bitrate: targetCfg.bitrate || 128000,
        samples: samples
      };
    } catch (err) {
      if (err && err.message === 'EXPORT_CANCELLED') throw err;
      return { encoded: false, reason: 'AAC 编码失败，已自动回退无声 MP4' };
    } finally {
      try {
        if (audioEncoder.state !== 'closed') audioEncoder.close();
      } catch (err) {}
    }
  }

  function buildVideoFrameFromCanvas(canvas, ctx, outW, outH, timestampUs, durationUs, useRgbaBuffer) {
    if (!useRgbaBuffer) {
      return new window.VideoFrame(canvas, {
        timestamp: timestampUs,
        duration: durationUs
      });
    }
    var imgData = ctx.getImageData(0, 0, outW, outH);
    return new window.VideoFrame(imgData.data, {
      format: 'RGBA',
      codedWidth: outW,
      codedHeight: outH,
      timestamp: timestampUs,
      duration: durationUs
    });
  }

  function hasAnnexBSpsInBytes(bytes) {
    if (!bytes || bytes.byteLength < 5) return false;
    for (var i = 0; i < bytes.byteLength - 4; i += 1) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) {
        var sc = 0;
        if (bytes[i + 2] === 1) sc = 3;
        else if (i + 4 < bytes.byteLength && bytes[i + 2] === 0 && bytes[i + 3] === 1) sc = 4;
        if (sc > 0 && i + sc < bytes.byteLength && (bytes[i + sc] & 0x1f) === 7) {
          return true;
        }
      }
    }
    return false;
  }

  async function probeVideoEncoderConfig(cfg, probeCanvas, probeCtx, outW, outH, frameDurationUs, useRgbaBuffer) {
    var probeErr = null;
    var chunkCount = 0;
    var gotConfig = false;
    var encoder = new window.VideoEncoder({
      output: function (chunk, meta) {
        chunkCount += 1;
        if (meta && meta.decoderConfig && meta.decoderConfig.description && meta.decoderConfig.description.byteLength > 0) {
          gotConfig = true;
        } else if (chunk && chunk.byteLength > 4) {
          var tmp = new Uint8Array(chunk.byteLength);
          chunk.copyTo(tmp);
          if (hasAnnexBSpsInBytes(tmp)) {
            gotConfig = true;
          }
        }
      },
      error: function (err) {
        probeErr = err || new Error('VideoEncoder probe error');
      }
    });

    try {
      encoder.configure(cfg);
      await yieldToUi();
      if (probeErr || encoder.state !== 'configured') {
        return { ok: false, error: probeErr || new Error('VideoEncoder 未进入 configured 状态') };
      }
      // 预检 1 个关键帧 + 1 个普通帧，提前暴露 delta 帧阶段错误
      for (var k = 0; k < 2; k += 1) {
        var frame = buildVideoFrameFromCanvas(probeCanvas, probeCtx, outW, outH, k * frameDurationUs, frameDurationUs, useRgbaBuffer);
        try {
          if (probeErr || encoder.state !== 'configured') {
            return { ok: false, error: probeErr || new Error('VideoEncoder 状态失效') };
          }
          encoder.encode(frame, { keyFrame: k === 0 });
        } finally {
          frame.close();
        }
      }
      await encoder.flush();
      if (probeErr || chunkCount < 1 || !gotConfig) {
        return { ok: false, error: probeErr || new Error('VideoEncoder 未输出有效编码帧') };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: probeErr || err };
    } finally {
      try {
        if (encoder.state !== 'closed') encoder.close();
      } catch (err) {}
    }
  }

  async function runSingleWebCodecsAttempt(opts, cfg, useRgbaBuffer, audioResult) {
    var videoEl = opts.videoEl;
    var outW = opts.width;
    var outH = opts.height;
    var fps = opts.fps || 24;
    var startSec = Math.max(0, opts.startTime || 0);
    var durationSec = opts.duration;
    var renderCompositeFn = opts.renderCompositeFn;
    var onProgress = opts.onProgress;
    var shouldCancel = opts.shouldCancel;

    var videoTimescale = 90000;
    var frameDurationUs = Math.round(1000000 / fps);
    var frameDurationTicks = Math.round(videoTimescale / fps);
    var totalFrames = Math.max(1, Math.round(durationSec * fps));

    var muxer = window.SportMp4Muxer.createMp4Muxer({
      width: outW,
      height: outH,
      timescale: videoTimescale,
      audio: audioResult.encoded
        ? {
            sampleRate: audioResult.sampleRate,
            numberOfChannels: audioResult.numberOfChannels,
            bitrate: audioResult.bitrate
          }
        : null
    });

    if (audioResult.encoded) {
      for (var a = 0; a < audioResult.samples.length; a += 1) {
        var as = audioResult.samples[a];
        muxer.addAudioSample(as.bytes, as.durationTicks, as.desc, audioResult.sampleRate, audioResult.numberOfChannels);
      }
    }

    var encoderError = null;
    var workCanvas = document.createElement('canvas');
    workCanvas.width = outW;
    workCanvas.height = outH;
    var workCtx = workCanvas.getContext('2d', {
      alpha: false,
      willReadFrequently: !!useRgbaBuffer
    });

    var encoder = new window.VideoEncoder({
      output: function (chunk, meta) {
        var bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        var desc = meta && meta.decoderConfig && meta.decoderConfig.description
          ? copyBufferSource(meta.decoderConfig.description)
          : null;
        var durTicks = chunk.duration
          ? Math.max(1, Math.round((chunk.duration / 1000000) * videoTimescale))
          : frameDurationTicks;
        muxer.addSample(bytes, durTicks, chunk.type === 'key', desc);
      },
      error: function (err) {
        encoderError = err || new Error('VideoEncoder 编码错误');
      }
    });

    try {
      encoder.configure(cfg);
      await yieldToUi();
      if (encoderError || encoder.state !== 'configured') {
        throw (encoderError || new Error('VideoEncoder 配置未生效'));
      }
      videoEl.pause();

      var keyInterval = fps * 2;
      var maxSourceTime = Math.max(0, (videoEl.duration || (startSec + durationSec)) - 0.01);
      for (var i = 0; i < totalFrames; i += 1) {
        if (encoderError) throw encoderError;
        if (typeof shouldCancel === 'function' && shouldCancel()) {
          throw new Error('EXPORT_CANCELLED');
        }

        var t = Math.min(maxSourceTime, startSec + i / fps);
        await seekVideoTo(videoEl, t);

        if (encoderError) throw encoderError;
        if (typeof shouldCancel === 'function' && shouldCancel()) {
          throw new Error('EXPORT_CANCELLED');
        }

        renderCompositeFn(workCanvas, outW, outH);

        if (encoderError || encoder.state !== 'configured') {
          throw (encoderError || new Error('VideoEncoder 状态已关闭'));
        }

        var frame = buildVideoFrameFromCanvas(
          workCanvas,
          workCtx,
          outW,
          outH,
          i * frameDurationUs,
          frameDurationUs,
          useRgbaBuffer
        );
        try {
          if (encoderError || encoder.state !== 'configured') {
            throw (encoderError || new Error('VideoEncoder 未处于就绪状态'));
          }
          encoder.encode(frame, { keyFrame: (i % keyInterval === 0) });
        } finally {
          frame.close();
        }

        while (encoder.encodeQueueSize > 4) {
          if (encoderError || encoder.state !== 'configured') {
            throw (encoderError || new Error('VideoEncoder 队列异常中止'));
          }
          if (typeof shouldCancel === 'function' && shouldCancel()) {
            throw new Error('EXPORT_CANCELLED');
          }
          await new Promise(function (r) { setTimeout(r, 14); });
        }

        if (typeof onProgress === 'function' && (i % 2 === 0 || i === totalFrames - 1)) {
          onProgress({
            pct: 5 + Math.round(((i + 1) / totalFrames) * 85),
            stage: '正在逐帧合成与编码 (' + (i + 1) + ' / ' + totalFrames + ' 帧 · ' + fps + 'fps)'
          });
        }
        if (i % 4 === 3 || i === totalFrames - 1) {
          await yieldToUi();
        }
      }

      if (typeof onProgress === 'function') {
        onProgress({ pct: 92, stage: '正在封装标准 MP4 文件…' });
      }
      if (encoderError || encoder.state !== 'configured') {
        throw (encoderError || new Error('VideoEncoder 刷新前状态异常'));
      }
      await encoder.flush();
      if (encoderError) throw encoderError;

      var mp4Bytes = muxer.finalize();
      return {
        bytes: mp4Bytes,
        mimeType: 'video/mp4',
        width: outW,
        height: outH,
        startTime: startSec,
        duration: totalFrames / fps,
        hasAudio: !!audioResult.encoded,
        audioNote: audioResult.encoded ? '含原视频声音 (AAC)' : (audioResult.reason || '无声 MP4'),
        method: 'webcodecs'
      };
    } finally {
      try {
        if (encoder.state !== 'closed') encoder.close();
      } catch (err) {}
      workCanvas.width = 0;
      workCanvas.height = 0;
    }
  }

  async function exportWithWebCodecs(opts) {
    var videoEl = opts.videoEl;
    var outW = opts.width;
    var outH = opts.height;
    var fps = opts.fps || 24;
    var startSec = Math.max(0, opts.startTime || 0);
    var bitrate = opts.bitrate;
    var renderCompositeFn = opts.renderCompositeFn;
    var shouldCancel = opts.shouldCancel;

    var configs = await findWebCodecsConfigs(outW, outH, bitrate, fps);
    if (!configs.length) return null;

    var audioResult = opts.audioResult || { encoded: false, reason: '已设为静音导出' };

    // 先渲染首帧并用单帧预检筛选当前内核真正在运行时可用的编码参数（防止 isConfigSupported 误报）
    var probeCanvas = document.createElement('canvas');
    probeCanvas.width = outW;
    probeCanvas.height = outH;
    var probeCtx = probeCanvas.getContext('2d', { alpha: false, willReadFrequently: true });
    var verifiedPlans = [];
    var lastProbeErr = null;
    try {
      videoEl.pause();
      await seekVideoTo(videoEl, startSec);
      if (typeof shouldCancel === 'function' && shouldCancel()) {
        throw new Error('EXPORT_CANCELLED');
      }
      renderCompositeFn(probeCanvas, outW, outH);
      var frameDurationUs = Math.round(1000000 / fps);
      var frameModes = [false, true];
      var rgbaAdded = false;
      for (var m = 0; m < frameModes.length; m += 1) {
        for (var c = 0; c < configs.length; c += 1) {
          if (typeof shouldCancel === 'function' && shouldCancel()) {
            throw new Error('EXPORT_CANCELLED');
          }
          var probe = await probeVideoEncoderConfig(
            configs[c],
            probeCanvas,
            probeCtx,
            outW,
            outH,
            frameDurationUs,
            frameModes[m]
          );
          if (probe.ok) {
            verifiedPlans.push({ cfg: configs[c], useRgbaBuffer: frameModes[m] });
            if (frameModes[m]) {
              rgbaAdded = true;
              break;
            }
            if (verifiedPlans.length >= 2) break;
          } else {
            lastProbeErr = probe.error;
          }
        }
        if (rgbaAdded) break;
      }
    } finally {
      probeCanvas.width = 0;
      probeCanvas.height = 0;
    }

    if (!verifiedPlans.length) {
      throw (lastProbeErr || new Error('当前视频参数未通过编码器预检'));
    }

    var lastErr = null;
    for (var p = 0; p < verifiedPlans.length; p += 1) {
      try {
        return await runSingleWebCodecsAttempt(
          opts,
          verifiedPlans[p].cfg,
          verifiedPlans[p].useRgbaBuffer,
          audioResult
        );
      } catch (err) {
        if (err && err.message === 'EXPORT_CANCELLED') throw err;
        lastErr = err;
      }
    }
    throw (lastErr || new Error('WebCodecs 视频编码失败'));
  }

  function ensureVideoAudioRouting(videoEl) {
    if (!videoEl) return null;
    if (videoEl._sportAudioRoute) return videoEl._sportAudioRoute;
    var AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      var ctx = new AudioCtx();
      var source = ctx.createMediaElementSource(videoEl);
      var speakerGain = ctx.createGain();
      speakerGain.gain.value = 0;
      source.connect(speakerGain);
      speakerGain.connect(ctx.destination);
      var dest = ctx.createMediaStreamDestination();
      source.connect(dest);
      videoEl._sportAudioRoute = {
        ctx: ctx,
        speakerGain: speakerGain,
        dest: dest
      };
      return videoEl._sportAudioRoute;
    } catch (err) {
      return null;
    }
  }

  async function setPreviewVideoMutedSafe(videoEl, muted) {
    if (!videoEl) return;
    if (videoEl._sportAudioRoute) {
      var route = videoEl._sportAudioRoute;
      if (!muted && route.ctx && route.ctx.state === 'suspended') {
        try { await route.ctx.resume(); } catch (err) {}
      }
      if (route.speakerGain) {
        route.speakerGain.gain.value = muted ? 0 : 1;
      }
      videoEl.muted = false;
      return;
    }
    videoEl.muted = !!muted;
  }

  async function exportWithMediaRecorder(opts) {
    var mimeType = findSupportedMediaRecorderMp4Mime();
    if (!mimeType) return null;

    var videoEl = opts.videoEl;
    var outW = opts.width;
    var outH = opts.height;
    var fps = opts.fps || 24;
    var startSec = Math.max(0, opts.startTime || 0);
    var durationSec = opts.duration;
    var endSec = startSec + durationSec;
    var bitrate = opts.bitrate;
    var renderCompositeFn = opts.renderCompositeFn;
    var onProgress = opts.onProgress;
    var shouldCancel = opts.shouldCancel;

    var workCanvas = document.createElement('canvas');
    workCanvas.width = outW;
    workCanvas.height = outH;

    var canvasStream = workCanvas.captureStream(fps);
    var stream = canvasStream;
    var usedAudioTrack = false;

    if (opts.keepAudio !== false) {
      var route = ensureVideoAudioRouting(videoEl);
      if (route && route.dest && route.dest.stream) {
        try {
          if (route.ctx && route.ctx.state === 'suspended') {
            await route.ctx.resume();
          }
          if (route.speakerGain) route.speakerGain.gain.value = 0;
          videoEl.muted = false;
          var audioTracks = route.dest.stream.getAudioTracks();
          if (audioTracks.length && typeof window.MediaStream === 'function') {
            var tracks = canvasStream.getVideoTracks().concat(audioTracks);
            stream = new window.MediaStream(tracks);
            usedAudioTrack = true;
          }
        } catch (err) {
          stream = canvasStream;
          usedAudioTrack = false;
        }
      }
    }

    var recorder;
    try {
      recorder = new window.MediaRecorder(stream, {
        mimeType: mimeType,
        videoBitsPerSecond: bitrate
      });
    } catch (err) {
      stream = canvasStream;
      usedAudioTrack = false;
      recorder = new window.MediaRecorder(stream, { mimeType: mimeType });
    }

    var chunks = [];
    var rafId = 0;
    var stopped = false;

    return new Promise(function (resolve, reject) {
      function cleanup() {
        stopped = true;
        if (rafId) cancelAnimationFrame(rafId);
        try { videoEl.pause(); } catch (err) {}
        setPreviewVideoMutedSafe(videoEl, true);
        try {
          var vTracks = canvasStream.getTracks();
          for (var i = 0; i < vTracks.length; i += 1) vTracks[i].stop();
        } catch (err) {}
        workCanvas.width = 0;
        workCanvas.height = 0;
      }

      recorder.ondataavailable = function (e) {
        if (e.data && e.data.size > 0) {
          chunks.push(e.data);
        }
      };

      recorder.onerror = function () {
        cleanup();
        reject(new Error('视频录制失败，请重试'));
      };

      recorder.onstop = function () {
        cleanup();
        if (typeof shouldCancel === 'function' && shouldCancel()) {
          reject(new Error('EXPORT_CANCELLED'));
          return;
        }
        var outBlob = new Blob(chunks, { type: mimeType });
        var actualType = (outBlob.type || mimeType || '').toLowerCase();
        if (actualType.indexOf('mp4') === -1 || actualType.indexOf('webm') !== -1) {
          reject(new Error('当前内核未生成标准 MP4 容器，已跳过不兼容格式'));
          return;
        }
        readBlobSliceAsUint8(outBlob).then(function (bytes) {
          resolve({
            bytes: bytes,
            blob: outBlob,
            mimeType: 'video/mp4',
            width: outW,
            height: outH,
            startTime: startSec,
            duration: durationSec,
            hasAudio: usedAudioTrack,
            audioNote: usedAudioTrack ? '已保留原视频声音' : '无声 MP4',
            method: 'mediarecorder'
          });
        }, reject);
      };

      function pumpFrame() {
        if (stopped) return;
        if (typeof shouldCancel === 'function' && shouldCancel()) {
          try { recorder.stop(); } catch (err) {}
          return;
        }
        renderCompositeFn(workCanvas, outW, outH);
        var cur = videoEl.currentTime || startSec;
        var elapsed = Math.max(0, Math.min(durationSec, cur - startSec));
        if (typeof onProgress === 'function') {
          var pct = Math.min(92, Math.round((elapsed / durationSec) * 90));
          onProgress({
            pct: pct,
            stage: '正在实时录制合成 (' + elapsed.toFixed(1) + 's / ' + durationSec.toFixed(1) + 's)'
          });
        }
        if (cur >= endSec - 0.03 || videoEl.ended) {
          try { recorder.stop(); } catch (err) {}
          return;
        }
        rafId = requestAnimationFrame(pumpFrame);
      }

      seekVideoTo(videoEl, startSec).then(function () {
        if (typeof shouldCancel === 'function' && shouldCancel()) {
          cleanup();
          reject(new Error('EXPORT_CANCELLED'));
          return;
        }
        renderCompositeFn(workCanvas, outW, outH);
        recorder.start(200);
        var playRet = videoEl.play();
        if (playRet && typeof playRet.catch === 'function') {
          playRet.catch(function () {});
        }
        rafId = requestAnimationFrame(pumpFrame);
      }, function (err) {
        cleanup();
        reject(err);
      });
    });
  }

  async function exportCompositedVideo(opts) {
    var miniTool = window.xhs && window.xhs.miniTool;
    var buildVersion = opts.buildVersion;
    var videoEl = opts.videoEl;
    var aspectRatio = opts.aspectRatio;
    var maxEdge = opts.maxEdge || 1280;
    var maxSeconds = opts.maxSeconds || 15;
    var fps = opts.fps || 24;

    if (!videoEl || !videoEl.videoWidth || !videoEl.duration) {
      throw new Error('请先选择有效视频底图');
    }

    var totalDur = videoEl.duration;
    var minClip = Math.min(0.4, totalDur);
    var startTime = clamp(opts.startTime || 0, 0, Math.max(0, totalDur - minClip));
    var reqEnd = Number.isFinite(opts.endTime) ? opts.endTime : (startTime + maxSeconds);
    var endTime = clamp(reqEnd, Math.min(totalDur, startTime + minClip), Math.min(totalDur, startTime + maxSeconds));
    var duration = Math.max(minClip, endTime - startTime);

    var dim = calcVideoOutputSize(aspectRatio, maxEdge);
    var bitrate = Math.round(clamp(dim.w * dim.h * Math.min(fps, 42) * 0.13, 1800000, 8000000));

    await setKeepScreenOnSafe(miniTool, buildVersion, true);
    try {
      var audioResult = { encoded: false, reason: '已设为静音导出' };
      var hasWebCodecs = typeof window.VideoEncoder !== 'undefined' && typeof window.VideoFrame !== 'undefined' && !!window.SportMp4Muxer;
      if (hasWebCodecs && opts.keepAudio !== false) {
        if (typeof opts.onProgress === 'function') {
          opts.onProgress({ pct: 3, stage: '正在处理原视频音轨…' });
        }
        audioResult = await encodeSourceAudioTrack({
          sourceFile: opts.sourceFile,
          startTime: startTime,
          duration: duration,
          shouldCancel: opts.shouldCancel
        });
      }

      var exportOpts = {
        videoEl: videoEl,
        sourceFile: opts.sourceFile || null,
        keepAudio: opts.keepAudio !== false,
        audioResult: audioResult,
        width: dim.w,
        height: dim.h,
        fps: fps,
        startTime: startTime,
        duration: duration,
        bitrate: bitrate,
        renderCompositeFn: opts.renderCompositeFn,
        onProgress: opts.onProgress,
        shouldCancel: opts.shouldCancel
      };

      var result = null;
      var lastWcErr = null;
      if (hasWebCodecs) {
        var tierList = [{ edge: maxEdge, fps: fps, tag: '' }];
        if (maxEdge > 1280) {
          tierList.push({ edge: 1280, fps: fps, tag: '720P' });
        }
        if (fps > 30) {
          tierList.push({ edge: 1280, fps: 30, tag: '720P 30fps' });
        }

        for (var ti = 0; ti < tierList.length && !result; ti += 1) {
          var tier = tierList[ti];
          var tierDim = calcVideoOutputSize(aspectRatio, tier.edge);
          if (ti > 0 && typeof opts.onProgress === 'function') {
            opts.onProgress({ pct: 4, stage: '当前高规格受限，自动切换 ' + tier.tag + ' 重试…' });
          }
          var tierBitrate = Math.round(clamp(tierDim.w * tierDim.h * Math.min(tier.fps, 42) * 0.13, 1800000, tier.edge > 1280 ? 8000000 : 5500000));
          var tierOpts = ti === 0 ? exportOpts : {
            videoEl: videoEl,
            sourceFile: opts.sourceFile || null,
            keepAudio: opts.keepAudio !== false,
            audioResult: audioResult,
            width: tierDim.w,
            height: tierDim.h,
            fps: tier.fps,
            startTime: startTime,
            duration: duration,
            bitrate: tierBitrate,
            renderCompositeFn: opts.renderCompositeFn,
            onProgress: opts.onProgress,
            shouldCancel: opts.shouldCancel
          };
          try {
            result = await exportWithWebCodecs(tierOpts);
            if (result) {
              result.fps = tier.fps;
              if (ti > 0) {
                if (tier.edge < maxEdge) result.downgradedFrom1080p = true;
                if (tier.fps < fps) result.downgradedFps = tier.fps;
                result.audioNote = (result.audioNote ? result.audioNote + ' · ' : '') + '已兼容降级 ' + tier.tag;
              }
            }
          } catch (wcTierErr) {
            if (wcTierErr && wcTierErr.message === 'EXPORT_CANCELLED') throw wcTierErr;
            lastWcErr = wcTierErr;
          }
        }
      }

      if (!result) {
        var mrOpts = exportOpts;
        if (maxEdge > 1280 || fps > 30) {
          var mrDim = calcVideoOutputSize(aspectRatio, 1280);
          mrOpts = {
            videoEl: videoEl,
            sourceFile: opts.sourceFile || null,
            keepAudio: opts.keepAudio !== false,
            width: mrDim.w,
            height: mrDim.h,
            fps: Math.min(fps, 30),
            startTime: startTime,
            duration: duration,
            bitrate: Math.round(clamp(mrDim.w * mrDim.h * Math.min(fps, 30) * 0.13, 1800000, 5000000)),
            renderCompositeFn: opts.renderCompositeFn,
            onProgress: opts.onProgress,
            shouldCancel: opts.shouldCancel
          };
        }
        result = await exportWithMediaRecorder(mrOpts);
        if (result) result.fps = mrOpts.fps;
      }

      if (!result) {
        if (lastWcErr) throw lastWcErr;
        throw new Error('UNSUPPORTED_VIDEO_ENCODER');
      }

      return result;
    } finally {
      try {
        await seekVideoTo(videoEl, startTime);
      } catch (err) {}
      await setKeepScreenOnSafe(miniTool, buildVersion, false);
    }
  }

  window.SportVideoEngine = {
    calcVideoOutputSize: calcVideoOutputSize,
    prepareVideoSource: prepareVideoSource,
    cleanupContainerFile: cleanupContainerFile,
    writeSourceToContainerPath: writeSourceToContainerPath,
    detectExportCapability: detectExportCapability,
    exportCompositedVideo: exportCompositedVideo,
    seekVideoTo: seekVideoTo,
    setPreviewVideoMutedSafe: setPreviewVideoMutedSafe,
    uint8ToBase64: uint8ToBase64
  };
}());
