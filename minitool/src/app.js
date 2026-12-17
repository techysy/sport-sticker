(function () {
  'use strict';

  var PREVIEW_MAX_EDGE = 960;
  var SAFE_MAX_TOTAL_PIXELS = 10240000;
  var SAVE_ALBUM_MIN_VERSION = 9420;
  var SAVE_MEDIA_MIN_VERSION = 9560;
  var VIBRATE_MIN_VERSION = 9500;
  var WINDOW_INFO_MIN_VERSION = 9490;

  var state = {
    theme: 'light',
    activeTab: 'source',
    bgType: 'image',
    ratio: '3:4',
    maxEdge: 2160,
    videoMaxEdge: 1280,
    videoFps: 30,
    videoMaxSeconds: 15,
    isDemoBg: true,
    isDemoSticker: true,
    bgCanvas: null,
    bgName: '示例日出山路',
    videoName: '',
    videoWidth: 0,
    videoHeight: 0,
    videoDuration: 0,
    videoClipStart: 0,
    videoClipEnd: 0,
    videoSourceFile: null,
    videoKeepAudio: true,
    videoPreviewMuted: true,
    fullPreviewMode: '',
    videoContainerInPath: '',
    videoContainerOutPath: '',
    videoObjectUrl: '',
    videoPlaying: false,
    videoLoopRaf: 0,
    videoExportCap: null,
    videoExportCancelled: false,
    modalVideoObjectUrl: '',
    stickerCanvas: null,
    stickerName: '示例运动贴图',
    stickerHasAlpha: true,
    keyedStickerCanvas: null,
    whiteOutlineCanvas: null,
    keyCacheSignature: '',
    stickerX: 0,
    stickerY: 16,
    stickerScale: 0.82,
    stickerRotate: 0,
    opacity: 100,
    blendMode: 'normal',
    keyThreshold: 28,
    backdropMode: 'shadow',
    vignette: 18,
    activeLayer: 'sticker',
    wmEnabled: false,
    wmMode: 'corner',
    wmPreset: 'badge',
    wmLogoCanvas: null,
    wmLogoName: '',
    wmKeyMode: 'normal',
    wmText: '',
    wmColor: 'light',
    wmPos: 'br',
    wmCustomX: 30,
    wmCustomY: 36,
    wmScale: 0.24,
    wmOpacity: 85,
    wmMargin: 5,
    wmTileSpacing: 10,
    wmStampCanvas: null,
    wmCacheSignature: '',
    buildVersion: null,
    exporting: false,
    renderQueued: false,
    lastSnapX: false,
    lastSnapY: false,
    toastTimer: 0
  };

  function $(id) {
    return document.getElementById(id);
  }

  function clamp(val, min, max) {
    if (!Number.isFinite(val)) return min;
    return Math.min(max, Math.max(min, val));
  }

  function normalizeAngle(deg) {
    var a = deg % 360;
    if (a > 180) a -= 360;
    if (a < -180) a += 360;
    return Math.round(a);
  }

  function showToast(msg, type) {
    var el = $('toast');
    if (!el) return;
    clearTimeout(state.toastTimer);
    el.textContent = msg;
    el.className = 'toast show' + (type ? ' ' + type : '');
    state.toastTimer = setTimeout(function () {
      el.classList.remove('show');
    }, 2600);
  }

  // ===== 小红书端能力与版本检测（按 2026-12-02 在线文档 §3.6 实现）=====
  function readBuildVersion(launchOptions) {
    var miniToolEnv = launchOptions && launchOptions.miniToolEnv;
    var value = miniToolEnv && miniToolEnv.buildVersion;
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (!/^[1-9]\d{6,}$/.test(String(value))) return null;
    var version = Number(value);
    return Number.isSafeInteger(version) ? version : null;
  }

  async function getBuildVersion() {
    var xhs = window.xhs;
    var syncVer = readBuildVersion(xhs && xhs.launchOptions);
    if (syncVer !== null) return syncVer;

    var miniTool = xhs && xhs.miniTool;
    if (!miniTool || typeof miniTool.getLaunchOptions !== 'function') return null;

    try {
      var opts = await miniTool.getLaunchOptions();
      return readBuildVersion(opts);
    } catch (err) {
      return null;
    }
  }

  function getClientVersion(buildVersion) {
    return Number.isSafeInteger(buildVersion) && buildVersion > 0
      ? Math.floor(buildVersion / 1000)
      : null;
  }

  function isClientVersionAtLeast(buildVersion, minimumClientVersion) {
    var clientVersion = getClientVersion(buildVersion);
    return clientVersion !== null && clientVersion >= minimumClientVersion;
  }

  function triggerLightHaptic() {
    var miniTool = window.xhs && window.xhs.miniTool;
    if (!miniTool || typeof miniTool.vibrateShort !== 'function') return;
    if (state.buildVersion !== null && !isClientVersionAtLeast(state.buildVersion, VIBRATE_MIN_VERSION)) {
      return;
    }
    try {
      var ret = miniTool.vibrateShort({ type: 'light' });
      if (ret && typeof ret.catch === 'function') {
        ret.catch(function () {});
      }
    } catch (err) {
      // 忽略震动失败
    }
  }

  async function syncContainerEnv() {
    var badge = $('envBadge');
    var xhs = window.xhs;
    var miniTool = xhs && xhs.miniTool;

    state.buildVersion = await getBuildVersion();

    if (miniTool) {
      var verText = state.buildVersion ? (' · v' + getClientVersion(state.buildVersion)) : '';
      if (badge) {
        badge.textContent = '小红书容器已就绪' + verText + ' · 支持存相册与发笔记';
      }

      if (typeof miniTool.getWindowInfo === 'function' &&
          (state.buildVersion === null || isClientVersionAtLeast(state.buildVersion, WINDOW_INFO_MIN_VERSION))) {
        try {
          var info = await miniTool.getWindowInfo();
          if (info && info.safeArea) {
            var menuButtons = info.menuButtons || {};
            var capsule = menuButtons.capsule;
            var isRect = function (r) { return r && r.width > 0 && r.height > 0; };
            var rects = isRect(capsule)
              ? [capsule]
              : [menuButtons.back, menuButtons.me, menuButtons.share].filter(isRect);
            var safeTop = Number(info.safeArea.top) || 0;
            var contentTop = rects.reduce(function (top, rect) {
              return Math.max(top, Number(rect.bottom) || 0);
            }, safeTop);
            if (contentTop > 0) {
              document.documentElement.style.setProperty('--content-top', Math.round(contentTop + 6) + 'px');
              scheduleLayoutAndRender();
            }
          }
        } catch (err) {
          // 非支持环境跳过
        }
      }
    } else if (badge) {
      badge.textContent = '浏览器预览模式 · 打包后可在小红书直接存相册/发笔记';
    }
  }

  // ===== 视口高度同步（兼容旧版 WebView）=====
  function syncViewportHeight() {
    var h = window.innerHeight || document.documentElement.clientHeight || 0;
    if (h > 0) {
      document.documentElement.style.setProperty('--app-height', h + 'px');
    } else {
      document.documentElement.style.removeProperty('--app-height');
    }
  }

  // ===== 尺寸与构图计算 =====
  function getTargetAspectRatio() {
    if (state.ratio === '3:4') return 3 / 4;
    if (state.ratio === '4:5') return 4 / 5;
    if (state.ratio === '1:1') return 1;
    if (state.bgType === 'video' && state.videoWidth > 0 && state.videoHeight > 0) {
      return state.videoWidth / state.videoHeight;
    }
    if (state.bgCanvas && state.bgCanvas.width > 0 && state.bgCanvas.height > 0) {
      return state.bgCanvas.width / state.bgCanvas.height;
    }
    return 3 / 4;
  }

  function calcOutputSize(maxEdge) {
    var ar = getTargetAspectRatio();
    var w;
    var h;
    if (ar >= 1) {
      w = maxEdge;
      h = Math.max(2, Math.round(maxEdge / ar));
    } else {
      h = maxEdge;
      w = Math.max(2, Math.round(maxEdge * ar));
    }
    var pixels = w * h;
    if (pixels > SAFE_MAX_TOTAL_PIXELS) {
      var scale = Math.sqrt(SAFE_MAX_TOTAL_PIXELS / pixels);
      w = Math.max(2, Math.round(w * scale));
      h = Math.max(2, Math.round(h * scale));
    }
    return { w: w, h: h };
  }

  // ===== 图片加载与贴图透明通道检测 =====
  function readFileAsImage(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var objectUrl = '';
      var useObjectUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';

      function cleanup() {
        if (objectUrl) {
          try { URL.revokeObjectURL(objectUrl); } catch (err) {}
          objectUrl = '';
        }
      }

      img.onload = function () {
        cleanup();
        if (!img.naturalWidth || !img.naturalHeight) {
          reject(new Error('图片尺寸无效'));
          return;
        }
        resolve(img);
      };

      img.onerror = function () {
        cleanup();
        reject(new Error('无法解码图片，请选择常见图片格式（JPG/PNG/WebP）'));
      };

      if (useObjectUrl) {
        try {
          objectUrl = URL.createObjectURL(file);
          img.src = objectUrl;
          return;
        } catch (err) {
          cleanup();
        }
      }

      var reader = new FileReader();
      reader.onload = function () {
        img.src = reader.result;
      };
      reader.onerror = function () {
        reject(new Error('读取图片文件失败'));
      };
      reader.readAsDataURL(file);
    });
  }

  function imageToCappedCanvas(img, maxEdge) {
    var sw = img.naturalWidth || img.width;
    var sh = img.naturalHeight || img.height;
    var scale = 1;
    var longEdge = Math.max(sw, sh);
    if (longEdge > maxEdge) {
      scale = maxEdge / longEdge;
    }
    if (sw * scale * sh * scale > SAFE_MAX_TOTAL_PIXELS) {
      scale = Math.min(scale, Math.sqrt(SAFE_MAX_TOTAL_PIXELS / (sw * sh)));
    }
    var dw = Math.max(1, Math.round(sw * scale));
    var dh = Math.max(1, Math.round(sh * scale));

    var canvas = document.createElement('canvas');
    canvas.width = dw;
    canvas.height = dh;
    var ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, dw, dh);
    return canvas;
  }

  function detectCanvasTransparency(canvas) {
    var w = canvas.width;
    var h = canvas.height;
    var ctx = canvas.getContext('2d');
    var data = ctx.getImageData(0, 0, w, h).data;
    var stepX = Math.max(1, Math.floor(w / 48));
    var stepY = Math.max(1, Math.floor(h / 48));
    var hasAlpha = false;

    for (var y = 0; y < h; y += stepY) {
      for (var x = 0; x < w; x += stepX) {
        var idx = (y * w + x) * 4;
        if (data[idx + 3] < 245) {
          hasAlpha = true;
          break;
        }
      }
      if (hasAlpha) break;
    }

    // 采样四角亮度，辅助判断黑底/白底
    var corners = [
      [0, 0],
      [w - 1, 0],
      [0, h - 1],
      [w - 1, h - 1]
    ];
    var lumSum = 0;
    for (var c = 0; c < corners.length; c += 1) {
      var ci = (corners[c][1] * w + corners[c][0]) * 4;
      var lum = 0.299 * data[ci] + 0.587 * data[ci + 1] + 0.114 * data[ci + 2];
      lumSum += lum;
    }
    var avgCornerLum = lumSum / corners.length;
    return {
      hasAlpha: hasAlpha,
      avgCornerLum: avgCornerLum
    };
  }

  // ===== 去底与描边离线缓存 =====
  function keyCanvasByLuminance(srcCanvas, keyMode, threshold) {
    if (!srcCanvas || (keyMode !== 'key-black' && keyMode !== 'key-white')) {
      return srcCanvas;
    }
    var w = srcCanvas.width;
    var h = srcCanvas.height;
    var out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    var octx = out.getContext('2d');
    octx.drawImage(srcCanvas, 0, 0);
    var imgData = octx.getImageData(0, 0, w, h);
    var px = imgData.data;
    var low = threshold * 0.45;
    var high = Math.max(low + 8, threshold * 1.9);
    var span = high - low;
    var isBlack = keyMode === 'key-black';

    for (var i = 0; i < px.length; i += 4) {
      var r = px[i];
      var g = px[i + 1];
      var b = px[i + 2];
      var a = px[i + 3];
      if (a === 0) continue;

      var metric = isBlack
        ? Math.max(r, g, b)
        : (255 - Math.min(r, g, b));

      if (metric <= low) {
        px[i + 3] = 0;
      } else if (metric < high) {
        var factor = (metric - low) / span;
        px[i + 3] = Math.round(a * factor);
        if (isBlack) {
          px[i] = Math.min(255, Math.round(r / factor));
          px[i + 1] = Math.min(255, Math.round(g / factor));
          px[i + 2] = Math.min(255, Math.round(b / factor));
        } else {
          px[i] = Math.max(0, Math.round(255 - (255 - r) / factor));
          px[i + 1] = Math.max(0, Math.round(255 - (255 - g) / factor));
          px[i + 2] = Math.max(0, Math.round(255 - (255 - b) / factor));
        }
      }
    }
    octx.putImageData(imgData, 0, 0);
    return out;
  }

  function buildKeyedStickerIfNeeded() {
    if (!state.stickerCanvas) return null;
    var sig = [
      state.stickerName,
      state.stickerCanvas.width,
      state.stickerCanvas.height,
      state.blendMode,
      state.keyThreshold,
      state.backdropMode
    ].join('|');

    if (state.keyCacheSignature === sig && state.keyedStickerCanvas) {
      return state.keyedStickerCanvas;
    }

    var src = state.stickerCanvas;
    var resultCanvas = keyCanvasByLuminance(src, state.blendMode, state.keyThreshold);

    state.keyedStickerCanvas = resultCanvas;

    if (state.backdropMode === 'outline') {
      var sw = resultCanvas.width;
      var sh = resultCanvas.height;
      var sil = document.createElement('canvas');
      sil.width = sw;
      sil.height = sh;
      var sctx = sil.getContext('2d');
      sctx.drawImage(resultCanvas, 0, 0);
      sctx.globalCompositeOperation = 'source-in';
      sctx.fillStyle = '#ffffff';
      sctx.fillRect(0, 0, sw, sh);
      state.whiteOutlineCanvas = sil;
    } else {
      state.whiteOutlineCanvas = null;
    }

    state.keyCacheSignature = sig;
    return resultCanvas;
  }

  function getWatermarkColorHex() {
    if (state.wmColor === 'dark') return '#16181d';
    if (state.wmColor === 'accent') return '#ff5a1a';
    return '#ffffff';
  }

  function buildWatermarkStampIfNeeded() {
    if (!state.wmEnabled) return null;
    var text = String(state.wmText || '').trim();
    var sig = [
      state.wmLogoName,
      state.wmLogoCanvas ? state.wmLogoCanvas.width : 0,
      state.wmLogoCanvas ? state.wmLogoCanvas.height : 0,
      state.wmPreset,
      state.wmKeyMode,
      text,
      state.wmColor
    ].join('|');

    if (state.wmCacheSignature === sig && state.wmStampCanvas) {
      return state.wmStampCanvas;
    }

    var iconCanvas = null;
    if (state.wmLogoCanvas) {
      iconCanvas = keyCanvasByLuminance(state.wmLogoCanvas, state.wmKeyMode, 30);
    } else if (state.wmPreset !== 'none' && window.SportDemo && typeof window.SportDemo.createWatermarkPresetCanvas === 'function') {
      iconCanvas = window.SportDemo.createWatermarkPresetCanvas(state.wmPreset, state.wmColor);
    }

    if (!iconCanvas && !text) {
      state.wmStampCanvas = null;
      state.wmCacheSignature = sig;
      return null;
    }

    var pad = 12;
    var fontStr = '700 42px -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif';
    var stamp = document.createElement('canvas');
    var sctx = stamp.getContext('2d');

    var iconDrawW = 0;
    var iconDrawH = 0;
    if (iconCanvas) {
      if (text) {
        iconDrawH = 72;
        iconDrawW = Math.max(24, Math.round((iconCanvas.width / iconCanvas.height) * iconDrawH));
      } else {
        var maxIconH = 180;
        var ratio = iconCanvas.width / iconCanvas.height;
        iconDrawH = maxIconH;
        iconDrawW = Math.max(24, Math.round(maxIconH * ratio));
      }
    }

    var textW = 0;
    var textH = 48;
    if (text) {
      sctx.font = fontStr;
      textW = Math.ceil(sctx.measureText(text).width);
    }

    var gap = (iconCanvas && text) ? 16 : 0;
    var contentW = iconDrawW + gap + textW;
    var contentH = Math.max(iconDrawH, text ? textH : 0);

    stamp.width = Math.max(4, contentW + pad * 2);
    stamp.height = Math.max(4, contentH + pad * 2);

    sctx = stamp.getContext('2d');
    sctx.clearRect(0, 0, stamp.width, stamp.height);

    var curX = pad;
    if (iconCanvas) {
      var iy = pad + (contentH - iconDrawH) * 0.5;
      sctx.drawImage(iconCanvas, curX, iy, iconDrawW, iconDrawH);
      curX += iconDrawW + gap;
    }

    if (text) {
      sctx.font = fontStr;
      sctx.fillStyle = getWatermarkColorHex();
      sctx.textBaseline = 'middle';
      sctx.fillText(text, curX, pad + contentH * 0.52);
    }

    state.wmStampCanvas = stamp;
    state.wmCacheSignature = sig;
    return stamp;
  }

  function calcWatermarkBox(outW, outH, stamp) {
    var sw = stamp.width;
    var sh = stamp.height;
    var baseFit = Math.min(outW / sw, (outH * 0.65) / sh);
    var drawW = sw * baseFit * state.wmScale;
    var drawH = sh * baseFit * state.wmScale;
    var margin = Math.min(outW, outH) * (state.wmMargin / 100);

    var cx = outW * 0.5;
    var cy = outH * 0.5;
    if (state.wmPos === 'custom') {
      cx = outW * (0.5 + state.wmCustomX / 100);
      cy = outH * (0.5 + state.wmCustomY / 100);
    } else if (state.wmPos === 'tl') {
      cx = margin + drawW * 0.5;
      cy = margin + drawH * 0.5;
    } else if (state.wmPos === 'tr') {
      cx = outW - margin - drawW * 0.5;
      cy = margin + drawH * 0.5;
    } else if (state.wmPos === 'bl') {
      cx = margin + drawW * 0.5;
      cy = outH - margin - drawH * 0.5;
    } else if (state.wmPos === 'br') {
      cx = outW - margin - drawW * 0.5;
      cy = outH - margin - drawH * 0.5;
    }
    return { cx: cx, cy: cy, w: drawW, h: drawH };
  }

  function renderWatermarkLayer(ctx, outW, outH) {
    if (!state.wmEnabled) return;
    var stamp = buildWatermarkStampIfNeeded();
    if (!stamp) return;

    var alpha = clamp(state.wmOpacity / 100, 0.05, 1);
    var scaleRef = Math.max(0.5, outW / 900);

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = alpha;

    if (state.wmColor !== 'dark') {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = Math.round(8 * scaleRef);
      ctx.shadowOffsetY = Math.round(2 * scaleRef);
    }

    if (state.wmMode === 'tile') {
      var baseTileFit = Math.min(outW / stamp.width, (outH * 0.45) / stamp.height);
      var tw = stamp.width * baseTileFit * state.wmScale;
      var th = stamp.height * baseTileFit * state.wmScale;
      var gapMult = 0.6 + (state.wmTileSpacing / 10) * 0.9;
      var stepX = Math.max(tw * 1.15, tw + outW * 0.14 * gapMult);
      var stepY = Math.max(th * 1.6, th + outH * 0.12 * gapMult);
      var diag = Math.hypot(outW, outH);

      ctx.translate(outW * 0.5, outH * 0.5);
      ctx.rotate(-28 * Math.PI / 180);

      var rowIdx = 0;
      for (var y = -diag * 0.65; y <= diag * 0.65; y += stepY) {
        var rowShift = (rowIdx % 2 === 1) ? stepX * 0.5 : 0;
        for (var x = -diag * 0.65 - rowShift; x <= diag * 0.65; x += stepX) {
          ctx.drawImage(stamp, x - tw * 0.5, y - th * 0.5, tw, th);
        }
        rowIdx += 1;
      }
    } else {
      var box = calcWatermarkBox(outW, outH, stamp);
      ctx.drawImage(stamp, box.cx - box.w * 0.5, box.cy - box.h * 0.5, box.w, box.h);
    }

    ctx.restore();
  }

  // ===== 核心 Canvas 2D 合成渲染（预览与高清导出共用同一逻辑）=====
  function renderCompositeToCanvas(targetCanvas, outW, outH) {
    if (targetCanvas.width !== outW) targetCanvas.width = outW;
    if (targetCanvas.height !== outH) targetCanvas.height = outH;
    var ctx = targetCanvas.getContext('2d');
    ctx.clearRect(0, 0, outW, outH);

    // 1. 绘制底图（视频帧或照片底图，均采用 Cover 居中裁切铺满画幅）
    var sourceVideo = $('sourceVideo');
    if (state.bgType === 'video' && sourceVideo && sourceVideo.videoWidth > 0 && sourceVideo.videoHeight > 0) {
      var vw = sourceVideo.videoWidth;
      var vh = sourceVideo.videoHeight;
      var vScale = Math.max(outW / vw, outH / vh);
      var vdw = vw * vScale;
      var vdh = vh * vScale;
      var vdx = (outW - vdw) * 0.5;
      var vdy = (outH - vdh) * 0.5;
      ctx.drawImage(sourceVideo, vdx, vdy, vdw, vdh);
    } else if (state.bgCanvas && state.bgCanvas.width > 0 && state.bgCanvas.height > 0) {
      var bw = state.bgCanvas.width;
      var bh = state.bgCanvas.height;
      var coverScale = Math.max(outW / bw, outH / bh);
      var dw = bw * coverScale;
      var dh = bh * coverScale;
      var dx = (outW - dw) * 0.5;
      var dy = (outH - dh) * 0.5;
      ctx.drawImage(state.bgCanvas, dx, dy, dw, dh);
    } else {
      ctx.fillStyle = '#11131a';
      ctx.fillRect(0, 0, outW, outH);
    }

    // 2. 底图暗角 Vignette
    if (state.vignette > 0) {
      var cx = outW * 0.5;
      var cy = outH * 0.5;
      var innerR = Math.min(outW, outH) * 0.25;
      var outerR = Math.hypot(cx, cy);
      var vig = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
      vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vig.addColorStop(1, 'rgba(0, 0, 0, ' + (state.vignette / 100).toFixed(3) + ')');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, outW, outH);
    }

    // 3. 绘制贴图
    var stickerSrc = buildKeyedStickerIfNeeded();
    if (!stickerSrc) return;

    var sw = stickerSrc.width;
    var sh = stickerSrc.height;
    var baseFit = Math.min(outW / sw, (outH * 0.85) / sh);
    var drawW = sw * baseFit * state.stickerScale;
    var drawH = sh * baseFit * state.stickerScale;

    var centerX = outW * (0.5 + state.stickerX / 100);
    var centerY = outH * (0.5 + state.stickerY / 100);
    var rad = (state.stickerRotate * Math.PI) / 180;

    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.rotate(rad);
    ctx.globalAlpha = clamp(state.opacity / 100, 0.05, 1);

    if (state.blendMode === 'screen') {
      ctx.globalCompositeOperation = 'screen';
    } else if (state.blendMode === 'multiply') {
      ctx.globalCompositeOperation = 'multiply';
    } else {
      ctx.globalCompositeOperation = 'source-over';
    }

    var scaleRef = Math.max(0.5, outW / 900);

    // 投影 / 衬底 / 描边（仅在非滤色/正片叠底、或按安全模式渲染）
    if (state.backdropMode === 'glow') {
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      var rMax = Math.max(drawW, drawH) * 0.65;
      ctx.scale(drawW / (rMax * 2) * 1.18, drawH / (rMax * 2) * 1.32);
      var glowGrad = ctx.createRadialGradient(0, 0, rMax * 0.15, 0, 0, rMax);
      glowGrad.addColorStop(0, 'rgba(8, 10, 16, 0.56)');
      glowGrad.addColorStop(0.65, 'rgba(8, 10, 16, 0.28)');
      glowGrad.addColorStop(1, 'rgba(8, 10, 16, 0)');
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(0, 0, rMax, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (state.backdropMode === 'outline' && state.whiteOutlineCanvas) {
      var off = Math.max(2, Math.round(3.2 * scaleRef));
      var dirs = [
        [-1, 0], [1, 0], [0, -1], [0, 1],
        [-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]
      ];
      for (var d = 0; d < dirs.length; d += 1) {
        ctx.drawImage(
          state.whiteOutlineCanvas,
          -drawW * 0.5 + dirs[d][0] * off,
          -drawH * 0.5 + dirs[d][1] * off,
          drawW,
          drawH
        );
      }
    } else if (state.backdropMode === 'shadow') {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.68)';
      ctx.shadowBlur = Math.round(18 * scaleRef);
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.round(4 * scaleRef);
    }

    ctx.drawImage(stickerSrc, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
    ctx.restore();

    // 4. 绘制品牌 Logo / 水印层
    renderWatermarkLayer(ctx, outW, outH);
  }

  function layoutCanvasFrame() {
    var viewport = $('stageViewport');
    var frame = $('canvasFrame');
    if (!viewport || !frame) return { w: 300, h: 400 };

    var vw = Math.max(120, viewport.clientWidth - 4);
    var vh = Math.max(120, viewport.clientHeight - 4);
    var ar = getTargetAspectRatio();

    var frameW = vw;
    var frameH = frameW / ar;
    if (frameH > vh) {
      frameH = vh;
      frameW = frameH * ar;
    }

    frame.style.width = Math.round(frameW) + 'px';
    frame.style.height = Math.round(frameH) + 'px';
    return { w: Math.round(frameW), h: Math.round(frameH) };
  }

  function renderPreviewNow() {
    state.renderQueued = false;
    var canvas = $('previewCanvas');
    if (!canvas) return;

    var box = layoutCanvasFrame();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var targetEdge = Math.min(PREVIEW_MAX_EDGE, Math.max(box.w, box.h) * dpr);
    var size = calcOutputSize(Math.max(360, Math.round(targetEdge)));
    renderCompositeToCanvas(canvas, size.w, size.h);

    var placeholder = $('bootPlaceholder');
    if (placeholder) placeholder.style.display = 'none';
  }

  function scheduleLayoutAndRender() {
    if (state.renderQueued) return;
    state.renderQueued = true;
    requestAnimationFrame(renderPreviewNow);
  }

  // ===== UI 状态同步 =====
  function syncUiControls() {
    var scalePct = Math.round(state.stickerScale * 100);
    if ($('rangeScale')) $('rangeScale').value = String(scalePct);
    if ($('valScale')) $('valScale').textContent = scalePct + '%';

    if ($('rangeRotate')) $('rangeRotate').value = String(state.stickerRotate);
    if ($('valRotate')) $('valRotate').textContent = state.stickerRotate + '°';

    if ($('rangeOpacity')) $('rangeOpacity').value = String(state.opacity);
    if ($('valOpacity')) $('valOpacity').textContent = state.opacity + '%';

    if ($('rangeKeyThreshold')) $('rangeKeyThreshold').value = String(state.keyThreshold);
    if ($('valKeyThreshold')) $('valKeyThreshold').textContent = String(state.keyThreshold);

    if ($('rangeVignette')) $('rangeVignette').value = String(state.vignette);
    if ($('valVignette')) $('valVignette').textContent = state.vignette + '%';

    var keyRow = $('keyStrengthRow');
    if (keyRow) {
      keyRow.style.display = (state.blendMode === 'key-black' || state.blendMode === 'key-white')
        ? 'flex'
        : 'none';
    }

    syncGroupActive('ratioGroup', 'data-ratio', state.ratio);
    syncGroupActive('qualityGroup', 'data-maxedge', String(state.maxEdge));
    syncGroupActive('videoQualityGroup', 'data-vedge', String(state.videoMaxEdge));
    syncGroupActive('videoFpsGroup', 'data-vfps', String(state.videoFps));
    syncGroupActive('videoLimitGroup', 'data-vsec', String(state.videoMaxSeconds));
    syncGroupActive('videoAudioGroup', 'data-vaudio', state.videoKeepAudio ? '1' : '0');
    syncGroupActive('blendGroup', 'data-blend', state.blendMode);
    syncGroupActive('backdropGroup', 'data-backdrop', state.backdropMode);

    var isVideoMode = state.bgType === 'video';
    if ($('photoQualityRow')) $('photoQualityRow').style.display = isVideoMode ? 'none' : 'flex';
    if ($('videoQualityRow')) $('videoQualityRow').style.display = isVideoMode ? 'flex' : 'none';
    if ($('videoFpsRow')) $('videoFpsRow').style.display = isVideoMode ? 'flex' : 'none';
    if ($('videoLimitRow')) $('videoLimitRow').style.display = isVideoMode ? 'flex' : 'none';
    if ($('videoAudioRow')) $('videoAudioRow').style.display = isVideoMode ? 'flex' : 'none';
    if ($('videoTrimRow')) $('videoTrimRow').style.display = isVideoMode ? 'flex' : 'none';
    if ($('videoBar')) $('videoBar').style.display = isVideoMode ? 'flex' : 'none';
    updateTrimControlsUi();
    updateVideoBarUi();

    // 水印 UI 同步
    if (!state.wmEnabled || state.wmMode !== 'corner') {
      state.activeLayer = 'sticker';
    }
    var layerSwitch = $('layerSwitchGroup');
    if (layerSwitch) {
      layerSwitch.style.display = (state.wmEnabled && state.wmMode === 'corner') ? 'inline-flex' : 'none';
      syncGroupActive('layerSwitchGroup', 'data-layer', state.activeLayer);
    }

    syncGroupActive('wmToggleGroup', 'data-wm-enabled', state.wmEnabled ? '1' : '0');
    syncGroupActive('wmModeGroup', 'data-wm-mode', state.wmMode);
    syncGroupActive('wmPresetGroup', 'data-wm-preset', state.wmPreset);
    syncGroupActive('wmKeyGroup', 'data-wm-key', state.wmKeyMode);
    syncGroupActive('wmColorGroup', 'data-wm-color', state.wmColor);
    syncGroupActive('wmPosGroup', 'data-wm-pos', state.wmPos);

    if ($('wmControlsBody')) $('wmControlsBody').style.display = state.wmEnabled ? 'block' : 'none';
    if ($('wmOffHint')) $('wmOffHint').style.display = state.wmEnabled ? 'none' : 'flex';
    if ($('btnPickWmLogo')) {
      $('btnPickWmLogo').textContent = state.wmLogoCanvas ? ('Logo: ' + state.wmLogoName) : '上传Logo';
    }
    if ($('btnClearWmLogo')) {
      $('btnClearWmLogo').style.display = state.wmLogoCanvas ? 'inline-flex' : 'none';
    }
    if ($('wmPresetRow')) $('wmPresetRow').style.display = state.wmLogoCanvas ? 'none' : 'flex';
    if ($('wmKeyRow')) $('wmKeyRow').style.display = state.wmLogoCanvas ? 'flex' : 'none';
    if ($('wmPosRow')) $('wmPosRow').style.display = state.wmMode === 'corner' ? 'flex' : 'none';

    var wmScalePct = Math.round(state.wmScale * 100);
    if ($('rangeWmScale')) $('rangeWmScale').value = String(wmScalePct);
    if ($('valWmScale')) $('valWmScale').textContent = wmScalePct + '%';

    if ($('rangeWmOpacity')) $('rangeWmOpacity').value = String(state.wmOpacity);
    if ($('valWmOpacity')) $('valWmOpacity').textContent = state.wmOpacity + '%';

    if ($('lblWmSpacing')) {
      $('lblWmSpacing').textContent = state.wmMode === 'tile' ? '斜铺间距' : '边缘间距';
    }
    if ($('rangeWmSpacing')) {
      $('rangeWmSpacing').value = String(state.wmMode === 'tile' ? state.wmTileSpacing : state.wmMargin);
    }
    if ($('valWmSpacing')) {
      $('valWmSpacing').textContent = state.wmMode === 'tile'
        ? (state.wmTileSpacing + '档')
        : (state.wmMargin + '%');
    }

    var demoTag = $('demoTag');
    if (demoTag) {
      if (state.bgType === 'video') {
        demoTag.classList.remove('hidden');
        var clipWin = getClipWindow();
        demoTag.textContent = '裁剪片段 · ' + clipWin.start.toFixed(1) + 's-' + clipWin.end.toFixed(1) + 's (' + clipWin.duration.toFixed(1) + 's)';
      } else if (state.isDemoBg || state.isDemoSticker) {
        demoTag.classList.remove('hidden');
        demoTag.textContent = (state.isDemoBg && state.isDemoSticker)
          ? '内置示例 · 可拖动或换图'
          : (state.isDemoBg ? '底图为示例 · 可换底图' : '贴图为示例 · 可换贴图');
      } else {
        demoTag.classList.add('hidden');
      }
    }

    var bgLabel = $('bgStatusLabel');
    if (bgLabel) {
      if (state.bgType === 'video' && state.videoName) {
        bgLabel.textContent = '视频: ' + state.videoName;
      } else if (state.bgType === 'image' && !state.isDemoBg) {
        bgLabel.textContent = '照片: ' + state.bgName;
      } else {
        bgLabel.textContent = '换底图(照片/视频)';
      }
    }

    var stkLabel = $('stickerStatusLabel');
    if (stkLabel) {
      stkLabel.textContent = state.isDemoSticker ? '换透明贴图' : '贴图: ' + state.stickerName;
    }

    var outDim;
    if (state.bgType === 'video' && window.SportVideoEngine) {
      outDim = window.SportVideoEngine.calcVideoOutputSize(getTargetAspectRatio(), state.videoMaxEdge);
    } else {
      outDim = calcOutputSize(state.maxEdge);
    }
    var metaText = $('stageMetaText');
    if (metaText) {
      var ratioLabel = state.ratio === 'orig' ? '原比例' : state.ratio;
      metaText.textContent = state.bgType === 'video'
        ? (ratioLabel + ' · ' + outDim.w + '×' + outDim.h + ' · ' + state.videoFps + 'fps')
        : (ratioLabel + ' · 导出 ' + outDim.w + '×' + outDim.h + ' · 单指拖 / 双指缩放旋转');
    }

    updateAlphaHint();
  }

  function syncGroupActive(groupId, attrName, value) {
    var group = $(groupId);
    if (!group) return;
    var btns = group.querySelectorAll('button[' + attrName + ']');
    for (var i = 0; i < btns.length; i += 1) {
      if (btns[i].getAttribute(attrName) === value) {
        btns[i].classList.add('active');
      } else {
        btns[i].classList.remove('active');
      }
    }
  }

  function getClipWindow() {
    var total = (state.videoDuration && Number.isFinite(state.videoDuration)) ? state.videoDuration : 0;
    if (total <= 0) {
      return { start: 0, end: 0, duration: 0, total: 0 };
    }
    var minLen = Math.min(0.5, total);
    var maxLen = Math.min(total, state.videoMaxSeconds || 15);
    var start = clamp(state.videoClipStart || 0, 0, Math.max(0, total - minLen));
    var rawEnd = (state.videoClipEnd && state.videoClipEnd > start)
      ? state.videoClipEnd
      : Math.min(total, start + maxLen);
    var end = clamp(rawEnd, Math.min(total, start + minLen), Math.min(total, start + maxLen));
    return {
      start: start,
      end: end,
      duration: Math.max(0.1, end - start),
      total: total
    };
  }

  function updateTrimControlsUi() {
    if (state.bgType !== 'video' || !state.videoDuration) return;
    var clip = getClipWindow();
    state.videoClipStart = clip.start;
    state.videoClipEnd = clip.end;
    var total = clip.total;
    var startRatio = total > 0 ? (clip.start / total) : 0;
    var endRatio = total > 0 ? (clip.end / total) : 1;

    var startEl = $('rangeTrimStart');
    var endEl = $('rangeTrimEnd');
    var fillEl = $('trimTrackFill');
    var valEl = $('valTrimRange');

    if (startEl) {
      startEl.value = String(Math.round(startRatio * 1000));
      startEl.style.zIndex = startRatio > 0.85 ? '3' : '2';
    }
    if (endEl) {
      endEl.value = String(Math.round(endRatio * 1000));
      endEl.style.zIndex = startRatio > 0.85 ? '2' : '3';
    }
    if (fillEl) {
      fillEl.style.left = (startRatio * 100).toFixed(2) + '%';
      fillEl.style.width = Math.max(2, (endRatio - startRatio) * 100).toFixed(2) + '%';
    }
    if (valEl) {
      valEl.textContent = clip.start.toFixed(1) + '-' + clip.end.toFixed(1) + 's (' + clip.duration.toFixed(1) + 's)';
    }
  }

  function formatSec(sec) {
    var s = Math.max(0, Math.floor(sec || 0));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m < 10 ? '0' + m : String(m)) + ':' + (r < 10 ? '0' + r : String(r));
  }

  function updateVideoBarUi() {
    var videoEl = $('sourceVideo');
    var playBtn = $('btnVideoPlay');
    var seekEl = $('videoSeekRange');
    var timeEl = $('videoTimeLabel');
    var muteBtn = $('btnVideoMute');
    var clip = getClipWindow();
    var rawCur = (videoEl && Number.isFinite(videoEl.currentTime)) ? videoEl.currentTime : clip.start;
    var relCur = clip.duration > 0 ? clamp(rawCur - clip.start, 0, clip.duration) : 0;

    if (playBtn) {
      playBtn.textContent = state.videoPlaying ? '❚❚' : '▶';
    }
    if (seekEl && clip.duration > 0) {
      seekEl.value = String(Math.round(clamp(relCur / clip.duration, 0, 1) * 1000));
    }
    if (timeEl) {
      var prefix = clip.total > clip.duration + 0.15 ? (clip.start.toFixed(1) + 's起 · ') : '';
      timeEl.textContent = prefix + formatSec(relCur) + ' / ' + formatSec(clip.duration);
    }
    if (muteBtn) {
      muteBtn.textContent = state.videoPreviewMuted ? '静音' : '原声';
      muteBtn.classList.toggle('on', !state.videoPreviewMuted);
    }

    if (state.fullPreviewMode === 'stage-video') {
      if ($('btnFullPlay')) $('btnFullPlay').textContent = state.videoPlaying ? '❚❚' : '▶';
      if ($('fullSeekRange') && clip.duration > 0) {
        $('fullSeekRange').value = String(Math.round(clamp(relCur / clip.duration, 0, 1) * 1000));
      }
      if ($('fullTimeLabel')) {
        $('fullTimeLabel').textContent = formatSec(relCur) + ' / ' + formatSec(clip.duration);
      }
      if ($('btnFullMute')) {
        $('btnFullMute').textContent = state.videoPreviewMuted ? '静音' : '原声';
        $('btnFullMute').classList.toggle('on', !state.videoPreviewMuted);
      }
    }
  }

  function renderFullPreviewCanvasNow() {
    var fullCanvas = $('fullPreviewCanvas');
    var wrap = $('fullStageWrap');
    if (!fullCanvas || !wrap) return;
    if (state.fullPreviewMode !== 'stage-image' && state.fullPreviewMode !== 'stage-video') return;
    var vw = Math.max(240, wrap.clientWidth - 24);
    var vh = Math.max(240, wrap.clientHeight - 16);
    var ar = getTargetAspectRatio();
    var dispW = vw;
    var dispH = dispW / ar;
    if (dispH > vh) {
      dispH = vh;
      dispW = dispH * ar;
    }
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var maxEdge = state.fullPreviewMode === 'stage-video' ? 1080 : 1600;
    var targetEdge = Math.min(maxEdge, Math.max(dispW, dispH) * dpr);
    var size = calcOutputSize(Math.max(480, Math.round(targetEdge)));
    renderCompositeToCanvas(fullCanvas, size.w, size.h);
    fullCanvas.style.width = Math.round(dispW) + 'px';
    fullCanvas.style.height = Math.round(dispH) + 'px';
  }

  function openFullPreview(mode) {
    hideToast();
    var overlay = $('fullPreviewOverlay');
    var fullCanvas = $('fullPreviewCanvas');
    var fullImg = $('fullPreviewImg');
    var fullVid = $('fullPreviewVideo');
    var fullBottom = $('fullBottomBar');
    var metaPill = $('fullMetaPill');
    if (!overlay) return;

    if (fullCanvas) fullCanvas.style.display = 'none';
    if (fullImg) {
      fullImg.removeAttribute('src');
      fullImg.style.display = 'none';
    }
    if (fullVid) {
      try { fullVid.pause(); } catch (err) {}
      fullVid.removeAttribute('src');
      fullVid.style.display = 'none';
    }
    if (fullBottom) fullBottom.style.display = 'none';

    if (mode === 'modal') {
      var modalImg = $('modalPreviewImg');
      var modalVid = $('modalPreviewVideo');
      if (modalVid && modalVid.style.display !== 'none' && modalVid.src) {
        try { modalVid.pause(); } catch (err) {}
        state.fullPreviewMode = 'modal-video';
        if (metaPill) metaPill.textContent = $('modalMeta') ? $('modalMeta').textContent : '成品视频全屏预览';
        if (fullVid) {
          fullVid.style.display = 'block';
          fullVid.muted = false;
          fullVid.src = modalVid.src;
          try { fullVid.load(); } catch (err) {}
          var vp = fullVid.play();
          if (vp && typeof vp.catch === 'function') vp.catch(function () {});
        }
      } else if (modalImg && modalImg.src) {
        state.fullPreviewMode = 'modal-image';
        if (metaPill) metaPill.textContent = $('modalMeta') ? $('modalMeta').textContent : '合成成图全屏预览';
        if (fullImg) {
          fullImg.style.display = 'block';
          fullImg.src = modalImg.src;
        }
      }
      overlay.classList.add('show');
      return;
    }

    if (state.bgType === 'video') {
      state.fullPreviewMode = 'stage-video';
      var clip = getClipWindow();
      if (metaPill) {
        metaPill.textContent = '片段 ' + clip.start.toFixed(1) + '-' + clip.end.toFixed(1) + 's · 全屏预览';
      }
      if (fullCanvas) fullCanvas.style.display = 'block';
      if (fullBottom) fullBottom.style.display = 'flex';
      if (state.videoKeepAudio && window.SportVideoEngine) {
        state.videoPreviewMuted = false;
        window.SportVideoEngine.setPreviewVideoMutedSafe($('sourceVideo'), false);
      }
      overlay.classList.add('show');
      renderFullPreviewCanvasNow();
      startVideoPlayback();
      updateVideoBarUi();
      return;
    }

    state.fullPreviewMode = 'stage-image';
    var dim = calcOutputSize(state.maxEdge);
    if (metaPill) metaPill.textContent = '合成效果全屏 · ' + dim.w + '×' + dim.h;
    if (fullCanvas) fullCanvas.style.display = 'block';
    overlay.classList.add('show');
    renderFullPreviewCanvasNow();
  }

  function closeFullPreview() {
    var overlay = $('fullPreviewOverlay');
    if (overlay) overlay.classList.remove('show');
    var wasStageVideo = state.fullPreviewMode === 'stage-video';
    state.fullPreviewMode = '';

    var fullCanvas = $('fullPreviewCanvas');
    if (fullCanvas) {
      fullCanvas.style.display = 'none';
      fullCanvas.width = 0;
      fullCanvas.height = 0;
    }
    var fullImg = $('fullPreviewImg');
    if (fullImg) {
      fullImg.removeAttribute('src');
      fullImg.style.display = 'none';
    }
    var fullVid = $('fullPreviewVideo');
    if (fullVid) {
      try { fullVid.pause(); } catch (err) {}
      fullVid.removeAttribute('src');
      fullVid.style.display = 'none';
    }
    if (wasStageVideo) {
      stopVideoPlayback();
      state.videoPreviewMuted = true;
      if (window.SportVideoEngine) {
        window.SportVideoEngine.setPreviewVideoMutedSafe($('sourceVideo'), true);
      }
      renderPreviewNow();
      updateVideoBarUi();
    }
  }

  function stopVideoPlayback() {
    state.videoPlaying = false;
    if (state.videoLoopRaf) {
      cancelAnimationFrame(state.videoLoopRaf);
      state.videoLoopRaf = 0;
    }
    var videoEl = $('sourceVideo');
    if (videoEl) {
      try { videoEl.pause(); } catch (err) {}
    }
    updateVideoBarUi();
  }

  function startVideoPlayback() {
    var videoEl = $('sourceVideo');
    if (!videoEl || state.bgType !== 'video' || !state.videoDuration) return;
    var clip = getClipWindow();
    var cur = videoEl.currentTime || 0;
    if (cur < clip.start - 0.05 || cur >= clip.end - 0.06) {
      try { videoEl.currentTime = clip.start; } catch (err) {}
    }
    state.videoPlaying = true;
    updateVideoBarUi();
    var p = videoEl.play();
    if (p && typeof p.catch === 'function') {
      p.catch(function () {
        stopVideoPlayback();
      });
    }

    function tick() {
      if (!state.videoPlaying || state.bgType !== 'video') return;
      var win = getClipWindow();
      var nowT = videoEl.currentTime || 0;
      if (nowT < win.start - 0.08 || nowT >= win.end - 0.03 || videoEl.ended) {
        try { videoEl.currentTime = win.start; } catch (err) {}
      }
      renderPreviewNow();
      if (state.fullPreviewMode === 'stage-video') {
        renderFullPreviewCanvasNow();
      }
      updateVideoBarUi();
      state.videoLoopRaf = requestAnimationFrame(tick);
    }
    if (state.videoLoopRaf) cancelAnimationFrame(state.videoLoopRaf);
    state.videoLoopRaf = requestAnimationFrame(tick);
  }

  function updateAlphaHint() {
    var hint = $('alphaDetectHint');
    if (!hint) return;
    if (state.bgType === 'video') {
      var cap = state.videoExportCap;
      var capText = !cap
        ? '正在检测视频编码能力…'
        : (cap.supported ? ('支持 ' + cap.label) : '当前内核暂不支持端内编码 MP4（仍可预览排版）');
      var clip = getClipWindow();
      var soundModeText = state.videoKeepAudio ? '保留原声' : '静音';
      var cutTip = '原片 ' + state.videoDuration.toFixed(1) + 's，已选 ' + clip.start.toFixed(1) + 's-' + clip.end.toFixed(1) + 's（' + clip.duration.toFixed(1) + 's · ' + soundModeText + ' MP4）';
      hint.className = (cap && !cap.supported) ? 'source-note warn' : 'source-note';
      hint.textContent = cutTip + ' · ' + capText + '。';
      return;
    }
    if (state.isDemoBg && state.isDemoSticker) {
      hint.className = 'source-note';
      hint.textContent = '当前使用内置示范图，点击上方「换底图(照片/视频) / 换透明贴图」即可选择手机素材。';
      return;
    }
    if (!state.isDemoSticker && !state.stickerHasAlpha && state.blendMode === 'normal') {
      hint.className = 'source-note warn';
      hint.textContent = '检测到贴图不含透明通道（可能被相册保存成实底图），请切到「效果去底」选用「滤色去黑 / 黑底转透明 / 白底转透明」。';
      return;
    }
    hint.className = 'source-note';
    hint.textContent = '提示：贴图可在画布中单指拖动、双指捏合缩放和双指旋转；接近中心会自动吸附。';
  }

  // ===== 吸附辅助线 =====
  function updateSnapGuides(snapX, snapY) {
    var gV = $('snapGuideV');
    var gH = $('snapGuideH');
    var badge = $('snapBadge');
    if (gV) gV.classList.toggle('on', !!snapX);
    if (gH) gH.classList.toggle('on', !!snapY);
    if (badge) {
      if (snapX && snapY) {
        badge.textContent = '水平 + 垂直居中';
        badge.classList.add('on');
      } else if (snapX) {
        badge.textContent = '水平居中';
        badge.classList.add('on');
      } else if (snapY) {
        badge.textContent = '垂直居中';
        badge.classList.add('on');
      } else {
        badge.classList.remove('on');
      }
    }

    if ((snapX && !state.lastSnapX) || (snapY && !state.lastSnapY)) {
      triggerLightHaptic();
    }
    state.lastSnapX = !!snapX;
    state.lastSnapY = !!snapY;
  }

  // ===== 手势系统：Pointer Events + Touch Events 降级 =====
  function bindCanvasGestures() {
    var frame = $('canvasFrame');
    if (!frame) return;

    var dragState = null;
    var pinchState = null;
    var pointers = new Map();

    function getPointerPairMetrics() {
      var pts = Array.from(pointers.values());
      if (pts.length < 2) return null;
      var dx = pts[1].x - pts[0].x;
      var dy = pts[1].y - pts[0].y;
      return {
        dist: Math.max(12, Math.hypot(dx, dy)),
        angle: Math.atan2(dy, dx) * (180 / Math.PI)
      };
    }

    function isDraggingWatermark() {
      return state.wmEnabled && state.wmMode === 'corner' && state.activeLayer === 'watermark';
    }

    function ensureCustomWmCoords(rectW, rectH) {
      if (state.wmPos === 'custom') return;
      var stamp = buildWatermarkStampIfNeeded();
      if (!stamp) {
        state.wmPos = 'custom';
        state.wmCustomX = 0;
        state.wmCustomY = 0;
        return;
      }
      var box = calcWatermarkBox(rectW, rectH, stamp);
      state.wmCustomX = Math.round(((box.cx / rectW) - 0.5) * 1000) / 10;
      state.wmCustomY = Math.round(((box.cy / rectH) - 0.5) * 1000) / 10;
      state.wmPos = 'custom';
      syncUiControls();
    }

    function beginPinch() {
      var m = getPointerPairMetrics();
      if (!m) return;
      dragState = null;
      updateSnapGuides(false, false);
      var wmMode = isDraggingWatermark();
      pinchState = {
        layer: wmMode ? 'watermark' : 'sticker',
        startDist: m.dist,
        startAngle: m.angle,
        baseScale: wmMode ? state.wmScale : state.stickerScale,
        baseRotate: state.stickerRotate
      };
      frame.classList.add('dragging');
    }

    function beginDrag(id, clientX, clientY) {
      var rect = frame.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var wmMode = isDraggingWatermark();
      if (wmMode) {
        ensureCustomWmCoords(rect.width, rect.height);
      }
      dragState = {
        layer: wmMode ? 'watermark' : 'sticker',
        id: id,
        startX: clientX,
        startY: clientY,
        baseX: wmMode ? state.wmCustomX : state.stickerX,
        baseY: wmMode ? state.wmCustomY : state.stickerY,
        rectW: rect.width,
        rectH: rect.height
      };
      frame.classList.add('dragging');
    }

    function handleMove(id, clientX, clientY) {
      if (pointers.has(id)) {
        pointers.set(id, { x: clientX, y: clientY });
      }
      if (pinchState && pointers.size >= 2) {
        var m = getPointerPairMetrics();
        if (!m) return;
        var scaleRatio = m.dist / pinchState.startDist;
        if (pinchState.layer === 'watermark') {
          state.wmScale = Math.round(clamp(pinchState.baseScale * scaleRatio, 0.1, 0.8) * 100) / 100;
        } else {
          state.stickerScale = Math.round(clamp(pinchState.baseScale * scaleRatio, 0.15, 2.2) * 100) / 100;
          var deltaAngle = m.angle - pinchState.startAngle;
          if (deltaAngle > 180) deltaAngle -= 360;
          if (deltaAngle < -180) deltaAngle += 360;
          var nextRot = normalizeAngle(pinchState.baseRotate + deltaAngle);
          if (Math.abs(nextRot) <= 3) nextRot = 0;
          state.stickerRotate = nextRot;
        }

        syncUiControls();
        scheduleLayoutAndRender();
        return;
      }

      if (!dragState || id !== dragState.id) return;
      var dxPct = ((clientX - dragState.startX) / dragState.rectW) * 100;
      var dyPct = ((clientY - dragState.startY) / dragState.rectH) * 100;
      var rawX = clamp(dragState.baseX + dxPct, -60, 60);
      var rawY = clamp(dragState.baseY + dyPct, -60, 60);

      var SNAP_PX = 8;
      var tolX = Math.min(4, Math.max(0.8, (SNAP_PX / dragState.rectW) * 100));
      var tolY = Math.min(4, Math.max(0.8, (SNAP_PX / dragState.rectH) * 100));

      var snapX = Math.abs(rawX) <= tolX;
      var snapY = Math.abs(rawY) <= tolY;
      var nextX = snapX ? 0 : Math.round(rawX * 10) / 10;
      var nextY = snapY ? 0 : Math.round(rawY * 10) / 10;

      if (dragState.layer === 'watermark') {
        state.wmCustomX = nextX;
        state.wmCustomY = nextY;
      } else {
        state.stickerX = nextX;
        state.stickerY = nextY;
      }

      updateSnapGuides(snapX, snapY);
      scheduleLayoutAndRender();
    }

    function handleEnd(id) {
      pointers.delete(id);
      if (pointers.size < 2) pinchState = null;
      if (dragState && dragState.id === id) dragState = null;
      if (pointers.size === 0) {
        frame.classList.remove('dragging');
        updateSnapGuides(false, false);
      }
    }

    if ('PointerEvent' in window) {
      frame.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (typeof frame.setPointerCapture === 'function') {
          try { frame.setPointerCapture(e.pointerId); } catch (err) {}
        }
        if (pointers.size === 2) {
          beginPinch();
        } else if (pointers.size === 1) {
          beginDrag(e.pointerId, e.clientX, e.clientY);
        }
      });

      frame.addEventListener('pointermove', function (e) {
        handleMove(e.pointerId, e.clientX, e.clientY);
      });

      frame.addEventListener('pointerup', function (e) { handleEnd(e.pointerId); });
      frame.addEventListener('pointercancel', function (e) { handleEnd(e.pointerId); });
    } else {
      frame.addEventListener('touchstart', function (e) {
        e.preventDefault();
        for (var i = 0; i < e.changedTouches.length; i += 1) {
          var t = e.changedTouches[i];
          pointers.set(t.identifier, { x: t.clientX, y: t.clientY });
        }
        if (pointers.size >= 2) {
          beginPinch();
        } else if (pointers.size === 1 && e.changedTouches[0]) {
          beginDrag(e.changedTouches[0].identifier, e.changedTouches[0].clientX, e.changedTouches[0].clientY);
        }
      }, { passive: false });

      frame.addEventListener('touchmove', function (e) {
        e.preventDefault();
        for (var i = 0; i < e.changedTouches.length; i += 1) {
          var t = e.changedTouches[i];
          handleMove(t.identifier, t.clientX, t.clientY);
        }
      }, { passive: false });

      frame.addEventListener('touchend', function (e) {
        for (var i = 0; i < e.changedTouches.length; i += 1) {
          handleEnd(e.changedTouches[i].identifier);
        }
      });

      frame.addEventListener('touchcancel', function (e) {
        for (var i = 0; i < e.changedTouches.length; i += 1) {
          handleEnd(e.changedTouches[i].identifier);
        }
      });
    }

    frame.addEventListener('wheel', function (e) {
      e.preventDefault();
      var delta = e.deltaY < 0 ? 0.04 : -0.04;
      if (isDraggingWatermark()) {
        state.wmScale = Math.round(clamp(state.wmScale + delta, 0.1, 0.8) * 100) / 100;
      } else {
        state.stickerScale = Math.round(clamp(state.stickerScale + delta, 0.15, 2.2) * 100) / 100;
      }
      syncUiControls();
      scheduleLayoutAndRender();
    }, { passive: false });
  }

  // ===== 导出与小红书端能力调用 =====
  function buildHdExportDataUrl() {
    var dim = calcOutputSize(state.maxEdge);
    var outCanvas = document.createElement('canvas');
    try {
      renderCompositeToCanvas(outCanvas, dim.w, dim.h);
      var dataUrl = outCanvas.toDataURL('image/jpeg', 0.94);
      return {
        dataUrl: dataUrl,
        width: dim.w,
        height: dim.h
      };
    } finally {
      outCanvas.width = 0;
      outCanvas.height = 0;
    }
  }

  async function resolveTempOrDataUrl(miniTool, dataUrl) {
    if (miniTool && typeof miniTool.writeTempFile === 'function') {
      try {
        var res = await miniTool.writeTempFile({ data: dataUrl });
        if (res && res.filePath) return res.filePath;
      } catch (err) {
        // 写入临时文件失败时回退为 data URI
      }
    }
    return dataUrl;
  }

  function hideToast() {
    clearTimeout(state.toastTimer);
    var el = $('toast');
    if (el) el.classList.remove('show');
  }

  function openPreviewModal(title, dataUrl, metaText, tipText) {
    hideToast();
    var mask = $('exportModalMask');
    if (!mask) return;
    if ($('exportModalTitle')) $('exportModalTitle').textContent = title;
    var img = $('modalPreviewImg');
    var vid = $('modalPreviewVideo');
    if (vid) {
      vid.pause();
      vid.removeAttribute('src');
      vid.style.display = 'none';
    }
    if (img) {
      img.style.display = 'block';
      img.src = dataUrl;
    }
    if ($('modalMeta')) $('modalMeta').textContent = metaText;
    if ($('modalTip')) $('modalTip').textContent = tipText;
    mask.classList.add('show');
  }

  function openVideoPreviewModal(title, videoSrc, metaText, tipText) {
    hideToast();
    var mask = $('exportModalMask');
    if (!mask) return;
    if ($('exportModalTitle')) $('exportModalTitle').textContent = title;
    var img = $('modalPreviewImg');
    var vid = $('modalPreviewVideo');
    if (img) {
      img.removeAttribute('src');
      img.style.display = 'none';
    }
    if (vid) {
      vid.style.display = 'block';
      vid.src = videoSrc;
      try { vid.load(); } catch (err) {}
    }
    if ($('modalMeta')) $('modalMeta').textContent = metaText;
    if ($('modalTip')) $('modalTip').textContent = tipText;
    mask.classList.add('show');
  }

  function closePreviewModal() {
    var mask = $('exportModalMask');
    if (mask) mask.classList.remove('show');
    var img = $('modalPreviewImg');
    if (img) img.removeAttribute('src');
    var vid = $('modalPreviewVideo');
    if (vid) {
      try { vid.pause(); } catch (err) {}
      vid.removeAttribute('src');
      vid.style.display = 'none';
    }
    if (state.modalVideoObjectUrl) {
      try { URL.revokeObjectURL(state.modalVideoObjectUrl); } catch (err) {}
      state.modalVideoObjectUrl = '';
    }
  }

  function openVideoProgressModal() {
    var mask = $('videoProgressModalMask');
    if (!mask) return;
    updateVideoProgressModal(0, '正在准备视频逐帧合成…');
    mask.classList.add('show');
  }

  function updateVideoProgressModal(pct, stageText) {
    var bar = $('videoProgressBar');
    var pctEl = $('videoProgressPct');
    var stageEl = $('videoProgressStage');
    var v = Math.round(clamp(pct || 0, 0, 100));
    if (bar) bar.value = v;
    if (pctEl) pctEl.textContent = v + '%';
    if (stageEl && stageText) stageEl.textContent = stageText;
  }

  function closeVideoProgressModal() {
    var mask = $('videoProgressModalMask');
    if (mask) mask.classList.remove('show');
  }

  function openDemoConfirmModal() {
    var mask = $('confirmModalMask');
    if (!mask) return;
    var parts = [];
    if (state.bgType === 'video') parts.push('底图视频');
    else if (!state.isDemoBg) parts.push('底图照片');
    if (!state.isDemoSticker) parts.push('透明贴图');
    var label = parts.length ? parts.join('和') : '素材';
    if ($('confirmModalDesc')) {
      $('confirmModalDesc').textContent = '你已手动选用了自己的' + label + '，切换为内置示例将会覆盖当前素材与贴图位置调节，确认要恢复吗？';
    }
    mask.classList.add('show');
  }

  function closeDemoConfirmModal() {
    var mask = $('confirmModalMask');
    if (mask) mask.classList.remove('show');
  }

  function setExportButtonsBusy(busy) {
    state.exporting = busy;
    var saveBtn = $('btnSaveAlbum');
    var postBtn = $('btnPostNote');
    if (saveBtn) saveBtn.disabled = busy;
    if (postBtn) postBtn.disabled = busy;
  }

  function buildVideoCoverDataUrl(width, height) {
    var coverW = Math.max(2, Math.min(1080, width));
    var coverH = Math.max(2, Math.round((coverW / width) * height));
    var coverCanvas = document.createElement('canvas');
    try {
      renderCompositeToCanvas(coverCanvas, coverW, coverH);
      return coverCanvas.toDataURL('image/jpeg', 0.9);
    } finally {
      coverCanvas.width = 0;
      coverCanvas.height = 0;
    }
  }

  async function runVideoExportPipeline(actionType) {
    if (!window.SportVideoEngine) {
      throw new Error('视频合成模块未就绪');
    }
    if (!state.videoExportCap) {
      state.videoExportCap = await window.SportVideoEngine.detectExportCapability();
      updateAlphaHint();
    }
    if (!state.videoExportCap.supported) {
      var clipFallback = getClipWindow();
      if ($('sourceVideo') && window.SportVideoEngine) {
        await window.SportVideoEngine.seekVideoTo($('sourceVideo'), clipFallback.start);
      }
      var fallbackCover = buildVideoCoverDataUrl(720, Math.round(720 / getTargetAspectRatio()));
      openPreviewModal(
        '当前内核暂不支持端内编码 MP4',
        fallbackCover,
        '需较新系统内核（支持 WebCodecs H.264 或 MediaRecorder MP4）',
        '当前浏览器或旧版 WebView 内核无法在本地编码标准 MP4 视频。请在最新版小红书 App 或现代移动端浏览器中使用视频导出；您也可点击上方「照片底图」合成高清图片。'
      );
      return;
    }

    var miniTool = window.xhs && window.xhs.miniTool;
    if (miniTool && actionType === 'save') {
      if (state.buildVersion !== null && !isClientVersionAtLeast(state.buildVersion, SAVE_MEDIA_MIN_VERSION)) {
        var clipLowVer = getClipWindow();
        if ($('sourceVideo') && window.SportVideoEngine) {
          await window.SportVideoEngine.seekVideoTo($('sourceVideo'), clipLowVer.start);
        }
        var lowVerCover = buildVideoCoverDataUrl(720, Math.round(720 / getTargetAspectRatio()));
        openPreviewModal(
          '请升级小红书客户端',
          lowVerCover,
          '保存视频至系统相册需要小红书 9.56 及以上版本',
          '当前客户端版本较低（saveMediaToPhotosAlbum 需 9.56+）。请升级小红书 App 后重试保存视频。'
        );
        return;
      }
      if (typeof miniTool.saveMediaToPhotosAlbum !== 'function') {
        var clipNoApi = getClipWindow();
        if ($('sourceVideo') && window.SportVideoEngine) {
          await window.SportVideoEngine.seekVideoTo($('sourceVideo'), clipNoApi.start);
        }
        var noApiCover = buildVideoCoverDataUrl(720, Math.round(720 / getTargetAspectRatio()));
        openPreviewModal(
          '当前容器暂不支持保存视频到相册',
          noApiCover,
          '未检测到 saveMediaToPhotosAlbum 接口',
          '请升级小红书 App 至 9.56+ 后再试。'
        );
        return;
      }
    }

    stopVideoPlayback();
    state.videoExportCancelled = false;
    openVideoProgressModal();

    try {
      var videoEl = $('sourceVideo');
      var clip = getClipWindow();
      var exported = await window.SportVideoEngine.exportCompositedVideo({
        videoEl: videoEl,
        sourceFile: state.videoSourceFile,
        keepAudio: state.videoKeepAudio,
        buildVersion: state.buildVersion,
        aspectRatio: getTargetAspectRatio(),
        maxEdge: state.videoMaxEdge,
        maxSeconds: state.videoMaxSeconds,
        startTime: clip.start,
        endTime: clip.end,
        fps: state.videoFps || 30,
        renderCompositeFn: renderCompositeToCanvas,
        onProgress: function (info) {
          updateVideoProgressModal(info.pct, info.stage);
        },
        shouldCancel: function () {
          return state.videoExportCancelled;
        }
      });

      // 导出结束时视频已停留在裁剪起点 clip.start，截取区间内首帧作为封面
      var coverDataUrl = buildVideoCoverDataUrl(exported.width, exported.height);
      var sizeMb = (exported.bytes.byteLength / (1024 * 1024)).toFixed(2);
      var rangeSummary = clip.start.toFixed(1) + '-' + clip.end.toFixed(1) + 's';
      var audioSummary = exported.audioNote ? (' · ' + exported.audioNote) : '';

      if (!miniTool) {
        closeVideoProgressModal();
        var blob = exported.blob || new Blob([exported.bytes], { type: 'video/mp4' });
        if (state.modalVideoObjectUrl) {
          try { URL.revokeObjectURL(state.modalVideoObjectUrl); } catch (err) {}
        }
        state.modalVideoObjectUrl = URL.createObjectURL(blob);
        openVideoPreviewModal(
          actionType === 'save' ? '合成视频预览（浏览器模式）' : '合成视频预览（未检测到小红书发笔记能力）',
          state.modalVideoObjectUrl,
          '输出：' + exported.width + ' × ' + exported.height + ' MP4 · 片段 ' + rangeSummary + '（' + exported.duration.toFixed(1) + 's）· ' + sizeMb + ' MB' + audioSummary,
          '当前环境未注入 window.xhs.miniTool（普通浏览器预览）。打包上传至小红书真机扫码后，点击即可直接保存视频至相册或一键拉起视频笔记发布页。'
        );
        return;
      }

      if (actionType === 'save') {
        updateVideoProgressModal(94, '正在写入容器视频文件…');
        if (state.videoContainerOutPath) {
          await window.SportVideoEngine.cleanupContainerFile(miniTool, state.videoContainerOutPath);
          state.videoContainerOutPath = '';
        }

        var written = await window.SportVideoEngine.writeSourceToContainerPath(
          miniTool,
          state.buildVersion,
          exported.bytes,
          '.mp4',
          'sport_vid_out',
          function (frac) {
            updateVideoProgressModal(94 + Math.round(frac * 5), '正在保存至小工具本地空间…');
          }
        );
        if (written.isPersistentFile) {
          state.videoContainerOutPath = written.filePath;
        }

        updateVideoProgressModal(99, '正在写入系统相册…');
        var saveRes = await miniTool.saveMediaToPhotosAlbum({
          items: [{ type: 'video', filePath: written.filePath }]
        });
        closeVideoProgressModal();
        var itemRes = saveRes && saveRes.results && saveRes.results[0];
        if (itemRes && itemRes.errCode !== 0) {
          throw new Error(itemRes.errMsg || ('保存视频失败（errCode ' + itemRes.errCode + '）'));
        }
        var saveNote = exported.hasAudio
          ? ' · 含原声'
          : (state.videoKeepAudio ? ' · 无声兜底' : '');
        var specNote = '';
        if (exported.downgradedFrom1080p) specNote += ' · 兼容720P';
        if (exported.downgradedFps) specNote += ' · ' + exported.downgradedFps + 'fps';
        showToast('视频已保存到系统相册（' + exported.width + '×' + exported.height + saveNote + specNote + '）', 'ok');
        return;
      }

      if (typeof miniTool.postNote !== 'function') {
        closeVideoProgressModal();
        openPreviewModal(
          '当前容器暂不支持发视频笔记',
          coverDataUrl,
          '输出：' + exported.width + ' × ' + exported.height + ' MP4 · ' + exported.duration.toFixed(1) + 's',
          '未检测到 window.xhs.miniTool.postNote 接口。'
        );
        return;
      }

      updateVideoProgressModal(95, '正在准备发布视频与封面…');
      var coverPath = await resolveTempOrDataUrl(miniTool, coverDataUrl);
      var videoDataUri = '';
      var tempVideoPath = '';
      var canUseTemp = typeof miniTool.writeTempFile === 'function' && exported.bytes.byteLength <= 18 * 1024 * 1024;
      if (canUseTemp && typeof window.SportVideoEngine.uint8ToBase64 === 'function') {
        try {
          videoDataUri = 'data:video/mp4;base64,' + window.SportVideoEngine.uint8ToBase64(exported.bytes);
          var tmpRes = await miniTool.writeTempFile({ data: videoDataUri });
          if (tmpRes && tmpRes.filePath) {
            tempVideoPath = tmpRes.filePath;
          }
        } catch (tmpErr) {
          tempVideoPath = '';
        }
      }

      var usrVideoPath = '';
      if (!tempVideoPath) {
        if (state.videoContainerOutPath) {
          await window.SportVideoEngine.cleanupContainerFile(miniTool, state.videoContainerOutPath);
          state.videoContainerOutPath = '';
        }
        var writtenPost = await window.SportVideoEngine.writeSourceToContainerPath(
          miniTool,
          state.buildVersion,
          exported.bytes,
          '.mp4',
          'sport_vid_out',
          function (frac) {
            updateVideoProgressModal(95 + Math.round(frac * 4), '正在写入发布视频文件…');
          }
        );
        if (writtenPost.isPersistentFile) {
          state.videoContainerOutPath = writtenPost.filePath;
        }
        usrVideoPath = writtenPost.filePath;
      }

      updateVideoProgressModal(99, '正在拉起视频笔记发布页…');
      var postCandidates = [];
      if (tempVideoPath) {
        postCandidates.push({ video_url: tempVideoPath, cover_url: coverPath });
        if (coverPath !== coverDataUrl) {
          postCandidates.push({ video_url: tempVideoPath, cover_url: coverDataUrl });
        }
        postCandidates.push({ video_url: tempVideoPath });
      }
      if (usrVideoPath) {
        postCandidates.push({ video_url: usrVideoPath, cover_url: coverPath });
        postCandidates.push({ video_url: usrVideoPath });
      }

      var lastPostErr = null;
      var posted = false;
      for (var ci = 0; ci < postCandidates.length; ci += 1) {
        try {
          await miniTool.postNote({
            title: '运动打卡',
            content: '',
            pageType: 'video_publish',
            mediaInfo: {
              video_resources: postCandidates[ci]
            }
          });
          posted = true;
          break;
        } catch (postErr) {
          lastPostErr = postErr;
          var pMsg = String((postErr && postErr.errMsg) || (postErr && postErr.message) || '').toLowerCase();
          if (pMsg.indexOf('cancel') !== -1) {
            throw postErr;
          }
          var isPathError = pMsg.indexOf('file') !== -1 || pMsg.indexOf('not found') !== -1 || pMsg.indexOf('exist') !== -1 || pMsg.indexOf('path') !== -1;
          if (!isPathError) {
            throw postErr;
          }
          // 若临时路径仍报 file not found 且尚未写入持久目录，尝试补充写入 usr 路径再试
          if (ci === postCandidates.length - 1 && !usrVideoPath) {
            try {
              if (state.videoContainerOutPath) {
                await window.SportVideoEngine.cleanupContainerFile(miniTool, state.videoContainerOutPath);
                state.videoContainerOutPath = '';
              }
              var fallbackWritten = await window.SportVideoEngine.writeSourceToContainerPath(
                miniTool, state.buildVersion, exported.bytes, '.mp4', 'sport_vid_out'
              );
              if (fallbackWritten && fallbackWritten.filePath) {
                usrVideoPath = fallbackWritten.filePath;
                if (fallbackWritten.isPersistentFile) state.videoContainerOutPath = fallbackWritten.filePath;
                postCandidates.push({ video_url: usrVideoPath, cover_url: coverPath });
              }
            } catch (fwErr) {}
            if (exported.bytes.byteLength <= 10 * 1024 * 1024 && videoDataUri) {
              postCandidates.push({ video_url: videoDataUri, cover_url: coverDataUrl });
            }
          }
        }
      }

      closeVideoProgressModal();
      if (!posted && lastPostErr) {
        throw lastPostErr;
      }
      showToast('已唤起视频笔记发布页' + (exported.hasAudio ? '（含原声）' : ''), 'ok');
    } catch (err) {
      closeVideoProgressModal();
      if (err && err.message === 'EXPORT_CANCELLED') {
        showToast('已取消视频导出');
        return;
      }
      if (err && err.message === 'UNSUPPORTED_VIDEO_ENCODER') {
        var fallbackImg = buildVideoCoverDataUrl(720, Math.round(720 / getTargetAspectRatio()));
        openPreviewModal(
          '当前内核暂不支持端内编码 MP4',
          fallbackImg,
          '需支持 WebCodecs H.264 或 MediaRecorder MP4 的内核',
          '请升级客户端/系统版本后重试，或切回「照片底图」合成高清图片。'
        );
        return;
      }
      var rawErr = (err && err.errMsg) || (err && err.message) || '视频合成导出失败';
      var lowerErr = String(rawErr).toLowerCase();
      var errMsg = rawErr;
      if (lowerErr.indexOf('encoding task failed') !== -1 || lowerErr.indexOf('not configured') !== -1) {
        errMsg = '视频编码失败（' + rawErr + '），可尝试切换 720P 或静音导出后重试';
      }
      showToast(errMsg, 'err');
    } finally {
      scheduleLayoutAndRender();
      updateVideoBarUi();
    }
  }

  async function handleSaveAlbum() {
    if (state.exporting) return;
    setExportButtonsBusy(true);
    try {
      if (state.bgType === 'video') {
        await runVideoExportPipeline('save');
        return;
      }

      var result = buildHdExportDataUrl();
      var miniTool = window.xhs && window.xhs.miniTool;

      if (!miniTool || typeof miniTool.saveImageToPhotosAlbum !== 'function') {
        openPreviewModal(
          '合成图预览（未检测到小红书相册能力）',
          result.dataUrl,
          '输出尺寸：' + result.width + ' × ' + result.height + ' px（JPEG 高清合图）',
          '当前环境未注入 window.xhs.miniTool.saveImageToPhotosAlbum（例如普通浏览器预览）。小工具打包上传至小红书或真机扫码后，点击即可直接保存至系统相册；您也可在普通浏览器中长按上方图片查看保存选项。'
        );
        return;
      }

      if (state.buildVersion !== null && !isClientVersionAtLeast(state.buildVersion, SAVE_ALBUM_MIN_VERSION)) {
        openPreviewModal(
          '请升级小红书客户端',
          result.dataUrl,
          '当前客户端版本较低（需小红书 9.42 及以上支持直接保存到相册）',
          '已为您生成高清合成预览图。请升级小红书 App 至 9.42+ 后重试保存到系统相册。'
        );
        return;
      }

      showToast('正在保存高清成图…');
      var fileOrData = await resolveTempOrDataUrl(miniTool, result.dataUrl);
      await miniTool.saveImageToPhotosAlbum({ filePath: fileOrData });
      showToast('已保存到系统相册（' + result.width + '×' + result.height + '）', 'ok');
    } catch (err) {
      var msg = (err && err.errMsg) || (err && err.message) || '保存失败，请检查相册权限';
      showToast(msg, 'err');
    } finally {
      setExportButtonsBusy(false);
    }
  }

  async function handlePostNote() {
    if (state.exporting) return;
    setExportButtonsBusy(true);
    try {
      if (state.bgType === 'video') {
        await runVideoExportPipeline('post');
        return;
      }

      var result = buildHdExportDataUrl();
      var miniTool = window.xhs && window.xhs.miniTool;

      if (!miniTool || typeof miniTool.postNote !== 'function') {
        openPreviewModal(
          '合成图预览（未检测到小红书发笔记能力）',
          result.dataUrl,
          '输出尺寸：' + result.width + ' × ' + result.height + ' px（JPEG 高清合图）',
          '当前环境未注入 window.xhs.miniTool.postNote（例如普通浏览器或本地预览）。小工具在小红书 App 内运行时，点击即可直接带图拉起笔记发布页。'
        );
        return;
      }

      showToast('正在准备发笔记素材…');
      var fileOrData = await resolveTempOrDataUrl(miniTool, result.dataUrl);
      await miniTool.postNote({
        title: '运动打卡',
        content: '',
        pageType: 'photo_publish',
        mediaInfo: {
          image_resources: [{ url: fileOrData }]
        }
      });
      showToast('已唤起笔记发布页', 'ok');
    } catch (err) {
      var msg = (err && err.errMsg) || (err && err.message) || '拉起发布页失败';
      showToast(msg, 'err');
    } finally {
      setExportButtonsBusy(false);
    }
  }

  // ===== 示范图与用户选图 =====
  function clearVideoSourceState() {
    stopVideoPlayback();
    var videoEl = $('sourceVideo');
    if (videoEl) {
      videoEl.removeAttribute('src');
      try { videoEl.load(); } catch (err) {}
    }
    if (state.videoObjectUrl) {
      try { URL.revokeObjectURL(state.videoObjectUrl); } catch (err) {}
      state.videoObjectUrl = '';
    }
    var miniTool = window.xhs && window.xhs.miniTool;
    if (state.videoContainerInPath && miniTool && window.SportVideoEngine) {
      window.SportVideoEngine.cleanupContainerFile(miniTool, state.videoContainerInPath);
      state.videoContainerInPath = '';
    }
    state.videoName = '';
    state.videoWidth = 0;
    state.videoHeight = 0;
    state.videoDuration = 0;
    state.videoClipStart = 0;
    state.videoClipEnd = 0;
    state.videoSourceFile = null;
    state.videoPreviewMuted = true;
    if (window.SportVideoEngine) {
      window.SportVideoEngine.setPreviewVideoMutedSafe($('sourceVideo'), true);
    }
  }

  function loadDemoAssets(mode) {
    if (!window.SportDemo) return;
    if (mode === 'all' || mode === 'bg') {
      clearVideoSourceState();
      state.bgType = 'image';
      state.bgCanvas = window.SportDemo.createDemoPhotoCanvas();
      state.bgName = '示例日出山路';
      state.isDemoBg = true;
    }
    if (mode === 'all' || mode === 'sticker') {
      state.stickerCanvas = window.SportDemo.createDemoStickerCanvas();
      state.stickerName = '示例运动贴图';
      state.isDemoSticker = true;
      state.stickerHasAlpha = true;
      state.keyCacheSignature = '';
    }
    if (mode === 'all') {
      state.stickerX = 0;
      state.stickerY = 16;
      state.stickerScale = 0.82;
      state.stickerRotate = 0;
      state.opacity = 100;
      state.blendMode = 'normal';
      state.backdropMode = 'shadow';
      state.vignette = 18;
    }
    syncUiControls();
    scheduleLayoutAndRender();
  }

  function detectIsVideoFile(file) {
    if (!file) return false;
    if (file.type && file.type.indexOf('video/') === 0) return true;
    if (file.type && file.type.indexOf('image/') === 0) return false;
    var name = file.name || '';
    return /\.(mp4|mov|m4v|webm|3gp|avi|mkv)$/i.test(name);
  }

  async function onPickBgFile(file) {
    if (!file) return;
    if (detectIsVideoFile(file)) {
      await onPickVideoFile(file);
      return;
    }
    try {
      showToast('正在读取底图…');
      var img = await readFileAsImage(file);
      clearVideoSourceState();
      state.bgType = 'image';
      state.bgCanvas = imageToCappedCanvas(img, 3200);
      state.bgName = (file.name || '相册底图').slice(0, 12);
      state.isDemoBg = false;
      syncUiControls();
      scheduleLayoutAndRender();
      showToast('底图已更新（' + state.bgCanvas.width + '×' + state.bgCanvas.height + '）', 'ok');
    } catch (err) {
      showToast(err && err.message ? err.message : '读取底图失败', 'err');
    }
  }

  async function onPickVideoFile(file) {
    if (!file || !window.SportVideoEngine) return;
    if (!detectIsVideoFile(file) && file.type && file.type.indexOf('image/') === 0) {
      await onPickBgFile(file);
      return;
    }
    var videoEl = $('sourceVideo');
    if (!videoEl) return;
    try {
      stopVideoPlayback();
      showToast('正在加载视频底图…');
      var info = await window.SportVideoEngine.prepareVideoSource(
        file,
        videoEl,
        state.videoContainerInPath,
        state.videoObjectUrl,
        state.buildVersion,
        function (frac) {
          if (frac < 1) {
            showToast('正在导入视频 ' + Math.round(frac * 100) + '%…');
          }
        }
      );

      state.bgType = 'video';
      state.isDemoBg = false;
      state.videoName = (file.name || '相册视频').slice(0, 12);
      state.videoWidth = info.width;
      state.videoHeight = info.height;
      state.videoDuration = info.duration;
      state.videoClipStart = 0;
      state.videoClipEnd = Math.min(info.duration, state.videoMaxSeconds);
      state.videoSourceFile = file;
      state.videoPreviewMuted = true;
      window.SportVideoEngine.setPreviewVideoMutedSafe(videoEl, true);
      state.videoContainerInPath = info.containerPath;
      state.videoObjectUrl = info.objectUrl;

      if (!state.videoExportCap) {
        state.videoExportCap = await window.SportVideoEngine.detectExportCapability();
      }

      syncUiControls();
      scheduleLayoutAndRender();

      var durMsg = info.duration > state.videoMaxSeconds
        ? ('视频已载入（' + info.duration.toFixed(1) + 's，可手动裁剪 ' + state.videoMaxSeconds + 's 片段）')
        : ('视频已载入（' + info.width + '×' + info.height + ' · ' + info.duration.toFixed(1) + 's）');
      showToast(durMsg, 'ok');
    } catch (err) {
      showToast(err && err.message ? err.message : '读取视频失败', 'err');
    }
  }

  async function onPickStickerFile(file) {
    if (!file) return;
    try {
      showToast('正在读取贴图…');
      var img = await readFileAsImage(file);
      state.stickerCanvas = imageToCappedCanvas(img, 2048);
      state.stickerName = (file.name || '运动贴图').slice(0, 14);
      state.isDemoSticker = false;
      state.keyCacheSignature = '';

      var alphaInfo = detectCanvasTransparency(state.stickerCanvas);
      state.stickerHasAlpha = alphaInfo.hasAlpha;

      // 若检测到无透明通道，提示用户可用去底兜底模式
      if (!alphaInfo.hasAlpha) {
        if (alphaInfo.avgCornerLum < 38) {
          showToast('贴图似乎是黑底实图，可切到「效果去底」开启滤色/黑底转透明');
        } else if (alphaInfo.avgCornerLum > 218) {
          showToast('贴图似乎是白底实图，可切到「效果去底」开启正片/白底转透明');
        } else {
          showToast('贴图已加载（未检测到透明通道）');
        }
      } else {
        showToast('透明贴图已加载', 'ok');
      }

      syncUiControls();
      scheduleLayoutAndRender();
    } catch (err) {
      showToast(err && err.message ? err.message : '读取贴图失败', 'err');
    }
  }

  async function onPickWmLogoFile(file) {
    if (!file) return;
    try {
      showToast('正在读取品牌 Logo…');
      var img = await readFileAsImage(file);
      state.wmLogoCanvas = imageToCappedCanvas(img, 1024);
      state.wmLogoName = (file.name || '品牌Logo').slice(0, 10);
      state.wmEnabled = true;
      state.wmCacheSignature = '';
      if (state.wmMode === 'corner') {
        state.activeLayer = 'watermark';
      }

      var alphaInfo = detectCanvasTransparency(state.wmLogoCanvas);
      if (!alphaInfo.hasAlpha) {
        if (alphaInfo.avgCornerLum < 38) {
          state.wmKeyMode = 'key-black';
          showToast('已自动识别黑底 Logo 并开启去黑底', 'ok');
        } else if (alphaInfo.avgCornerLum > 218) {
          state.wmKeyMode = 'key-white';
          showToast('已自动识别白底 Logo 并开启去白底', 'ok');
        } else {
          state.wmKeyMode = 'normal';
          showToast('品牌 Logo 已加载', 'ok');
        }
      } else {
        state.wmKeyMode = 'normal';
        showToast('透明品牌 Logo 已加载', 'ok');
      }

      syncUiControls();
      scheduleLayoutAndRender();
    } catch (err) {
      showToast(err && err.message ? err.message : '读取品牌 Logo 失败', 'err');
    }
  }

  function bindPillGroup(groupId, attrName, onPick) {
    var group = $(groupId);
    if (!group) return;
    group.addEventListener('click', function (e) {
      var btn = e.target.closest('button[' + attrName + ']');
      if (!btn) return;
      onPick(btn.getAttribute(attrName), btn);
    });
  }

  // ===== 事件绑定 =====
  function bindEvents() {
    window.addEventListener('resize', function () {
      syncViewportHeight();
      scheduleLayoutAndRender();
      if (state.fullPreviewMode === 'stage-image' || state.fullPreviewMode === 'stage-video') {
        renderFullPreviewCanvasNow();
      }
    });
    window.addEventListener('orientationchange', function () {
      setTimeout(function () {
        syncViewportHeight();
        scheduleLayoutAndRender();
        if (state.fullPreviewMode === 'stage-image' || state.fullPreviewMode === 'stage-video') {
          renderFullPreviewCanvasNow();
        }
      }, 120);
    });
    window.addEventListener('pageshow', function () {
      syncViewportHeight();
      scheduleLayoutAndRender();
    });
    window.addEventListener('load', function () {
      syncViewportHeight();
      scheduleLayoutAndRender();
    });

    var btnTheme = $('btnTheme');
    if (btnTheme) {
      btnTheme.addEventListener('click', function () {
        state.theme = state.theme === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', state.theme);
        btnTheme.textContent = state.theme === 'dark' ? '浅色' : '深色';
      });
    }

    var btnDemo = $('btnDemo');
    if (btnDemo) {
      btnDemo.addEventListener('click', function () {
        if (state.bgType === 'video' || !state.isDemoBg || !state.isDemoSticker) {
          openDemoConfirmModal();
          return;
        }
        loadDemoAssets('all');
        showToast('已恢复内置示范底图与贴图', 'ok');
      });
    }

    var bgInput = $('bgFileInput');
    var stickerInput = $('stickerFileInput');
    var wmInput = $('wmFileInput');

    if ($('btnPickBg') && bgInput) {
      $('btnPickBg').addEventListener('click', function () { bgInput.click(); });
    }
    if ($('btnPickSticker') && stickerInput) {
      $('btnPickSticker').addEventListener('click', function () { stickerInput.click(); });
    }
    if ($('btnPickWmLogo') && wmInput) {
      $('btnPickWmLogo').addEventListener('click', function () { wmInput.click(); });
    }

    if (bgInput) {
      bgInput.addEventListener('change', function () {
        var f = bgInput.files && bgInput.files[0];
        bgInput.value = '';
        if (f) onPickBgFile(f);
      });
    }

    if (stickerInput) {
      stickerInput.addEventListener('change', function () {
        var f = stickerInput.files && stickerInput.files[0];
        stickerInput.value = '';
        if (f) onPickStickerFile(f);
      });
    }

    if (wmInput) {
      wmInput.addEventListener('change', function () {
        var f = wmInput.files && wmInput.files[0];
        wmInput.value = '';
        if (f) onPickWmLogoFile(f);
      });
    }

    if ($('btnClearWmLogo')) {
      $('btnClearWmLogo').addEventListener('click', function () {
        state.wmLogoCanvas = null;
        state.wmLogoName = '';
        state.wmKeyMode = 'normal';
        state.wmCacheSignature = '';
        if (state.wmPreset === 'none' && !String(state.wmText || '').trim()) {
          state.wmPreset = 'badge';
        }
        syncUiControls();
        scheduleLayoutAndRender();
        showToast('已清除自定义 Logo');
      });
    }

    // 底部面板 Tab 切换
    var tabBtns = document.querySelectorAll('.dock-tab');
    var panes = document.querySelectorAll('.tab-pane');
    for (var i = 0; i < tabBtns.length; i += 1) {
      tabBtns[i].addEventListener('click', function (e) {
        var tab = e.currentTarget.getAttribute('data-tab');
        if (!tab) return;
        state.activeTab = tab;
        if (tab === 'watermark' && state.wmEnabled && state.wmMode === 'corner') {
          state.activeLayer = 'watermark';
        } else if (tab === 'transform' || tab === 'effects') {
          state.activeLayer = 'sticker';
        }
        for (var j = 0; j < tabBtns.length; j += 1) {
          var isOn = tabBtns[j].getAttribute('data-tab') === tab;
          tabBtns[j].classList.toggle('active', isOn);
          tabBtns[j].setAttribute('aria-selected', isOn ? 'true' : 'false');
        }
        for (var k = 0; k < panes.length; k += 1) {
          panes[k].classList.toggle('active', panes[k].getAttribute('data-pane') === tab);
        }
        syncUiControls();
      });
    }

    // 画幅比例
    if ($('ratioGroup')) {
      $('ratioGroup').addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-ratio]');
        if (!btn) return;
        state.ratio = btn.getAttribute('data-ratio');
        syncUiControls();
        scheduleLayoutAndRender();
      });
    }

    // 导出画质（图片 / 视频）
    if ($('qualityGroup')) {
      $('qualityGroup').addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-maxedge]');
        if (!btn) return;
        state.maxEdge = Number(btn.getAttribute('data-maxedge')) || 2160;
        syncUiControls();
      });
    }

    if ($('videoQualityGroup')) {
      $('videoQualityGroup').addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-vedge]');
        if (!btn) return;
        state.videoMaxEdge = Number(btn.getAttribute('data-vedge')) || 1280;
        syncUiControls();
      });
    }

    if ($('videoFpsGroup')) {
      $('videoFpsGroup').addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-vfps]');
        if (!btn) return;
        state.videoFps = Number(btn.getAttribute('data-vfps')) || 30;
        syncUiControls();
      });
    }

    if ($('videoLimitGroup')) {
      $('videoLimitGroup').addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-vsec]');
        if (!btn) return;
        var prevMax = state.videoMaxSeconds;
        var nextMax = Number(btn.getAttribute('data-vsec')) || 15;
        state.videoMaxSeconds = nextMax;
        if (state.bgType === 'video' && state.videoDuration > 0) {
          var prevDur = state.videoClipEnd - state.videoClipStart;
          if (nextMax < prevMax && prevDur > nextMax) {
            state.videoClipEnd = state.videoClipStart + nextMax;
          } else if (nextMax > prevMax && Math.abs(prevDur - prevMax) < 0.15) {
            state.videoClipEnd = Math.min(state.videoDuration, state.videoClipStart + nextMax);
          }
          var clipAfter = getClipWindow();
          var videoEl = $('sourceVideo');
          if (videoEl && ((videoEl.currentTime || 0) < clipAfter.start || (videoEl.currentTime || 0) > clipAfter.end)) {
            if (window.SportVideoEngine) {
              window.SportVideoEngine.seekVideoTo(videoEl, clipAfter.start).then(function () {
                scheduleLayoutAndRender();
                updateVideoBarUi();
              });
            }
          }
        }
        syncUiControls();
      });
    }

    if ($('rangeTrimStart')) {
      $('rangeTrimStart').addEventListener('input', function (e) {
        if (state.bgType !== 'video' || !state.videoDuration) return;
        stopVideoPlayback();
        var total = state.videoDuration;
        var minLen = Math.min(0.5, total);
        var maxLen = Math.min(total, state.videoMaxSeconds || 15);
        var newStart = clamp((Number(e.target.value) / 1000) * total, 0, Math.max(0, total - minLen));
        var curEnd = state.videoClipEnd > 0 ? state.videoClipEnd : Math.min(total, maxLen);
        var nextEnd = curEnd;
        if (nextEnd - newStart > maxLen) {
          nextEnd = Math.min(total, newStart + maxLen);
        } else if (nextEnd - newStart < minLen) {
          nextEnd = Math.min(total, newStart + minLen);
        }
        state.videoClipStart = Math.round(newStart * 10) / 10;
        state.videoClipEnd = Math.round(nextEnd * 10) / 10;
        syncUiControls();
        var videoEl = $('sourceVideo');
        if (videoEl && window.SportVideoEngine) {
          window.SportVideoEngine.seekVideoTo(videoEl, state.videoClipStart).then(function () {
            renderPreviewNow();
            updateVideoBarUi();
          });
        }
      });
    }

    if ($('rangeTrimEnd')) {
      $('rangeTrimEnd').addEventListener('input', function (e) {
        if (state.bgType !== 'video' || !state.videoDuration) return;
        stopVideoPlayback();
        var total = state.videoDuration;
        var minLen = Math.min(0.5, total);
        var maxLen = Math.min(total, state.videoMaxSeconds || 15);
        var newEnd = clamp((Number(e.target.value) / 1000) * total, minLen, total);
        var curStart = state.videoClipStart || 0;
        var nextStart = curStart;
        if (newEnd - nextStart > maxLen) {
          nextStart = Math.max(0, newEnd - maxLen);
        } else if (newEnd - nextStart < minLen) {
          nextStart = Math.max(0, newEnd - minLen);
        }
        state.videoClipStart = Math.round(nextStart * 10) / 10;
        state.videoClipEnd = Math.round(newEnd * 10) / 10;
        syncUiControls();
        var videoEl = $('sourceVideo');
        if (videoEl && window.SportVideoEngine) {
          window.SportVideoEngine.seekVideoTo(videoEl, Math.max(state.videoClipStart, state.videoClipEnd - 0.02)).then(function () {
            renderPreviewNow();
            updateVideoBarUi();
          });
        }
      });
    }

    // 视频播放与进度条控制
    if ($('btnVideoPlay')) {
      $('btnVideoPlay').addEventListener('click', function () {
        if (state.videoPlaying) {
          stopVideoPlayback();
        } else {
          startVideoPlayback();
        }
      });
    }

    if ($('videoSeekRange')) {
      $('videoSeekRange').addEventListener('input', function (e) {
        if (state.bgType !== 'video') return;
        stopVideoPlayback();
        var videoEl = $('sourceVideo');
        var clip = getClipWindow();
        if (!videoEl || !clip.duration || !window.SportVideoEngine) return;
        var t = clip.start + clamp(Number(e.target.value) / 1000, 0, 1) * clip.duration;
        window.SportVideoEngine.seekVideoTo(videoEl, Math.min(clip.end - 0.01, t)).then(function () {
          renderPreviewNow();
          updateVideoBarUi();
        });
      });
    }

    // 视频声音开关（导出原声 / 静音）
    bindPillGroup('videoAudioGroup', 'data-vaudio', function (val) {
      state.videoKeepAudio = val !== '0';
      syncUiControls();
    });

    function togglePreviewSound() {
      state.videoPreviewMuted = !state.videoPreviewMuted;
      if (window.SportVideoEngine) {
        window.SportVideoEngine.setPreviewVideoMutedSafe($('sourceVideo'), state.videoPreviewMuted);
      }
      updateVideoBarUi();
    }

    if ($('btnVideoMute')) {
      $('btnVideoMute').addEventListener('click', togglePreviewSound);
    }
    if ($('btnFullMute')) {
      $('btnFullMute').addEventListener('click', togglePreviewSound);
    }

    // 全屏沉浸预览
    if ($('btnFullPreview')) {
      $('btnFullPreview').addEventListener('click', function () {
        openFullPreview('stage');
      });
    }
    if ($('btnModalFullPreview')) {
      $('btnModalFullPreview').addEventListener('click', function () {
        openFullPreview('modal');
      });
    }
    if ($('btnExitFullPreview')) {
      $('btnExitFullPreview').addEventListener('click', closeFullPreview);
    }
    if ($('btnFullPlay')) {
      $('btnFullPlay').addEventListener('click', function () {
        if (state.videoPlaying) {
          stopVideoPlayback();
        } else {
          startVideoPlayback();
        }
      });
    }
    if ($('fullSeekRange')) {
      $('fullSeekRange').addEventListener('input', function (e) {
        if (state.bgType !== 'video') return;
        stopVideoPlayback();
        var videoEl = $('sourceVideo');
        var clip = getClipWindow();
        if (!videoEl || !clip.duration || !window.SportVideoEngine) return;
        var t = clip.start + clamp(Number(e.target.value) / 1000, 0, 1) * clip.duration;
        window.SportVideoEngine.seekVideoTo(videoEl, Math.min(clip.end - 0.01, t)).then(function () {
          renderPreviewNow();
          renderFullPreviewCanvasNow();
          updateVideoBarUi();
        });
      });
    }

    if ($('btnCancelVideoExport')) {
      $('btnCancelVideoExport').addEventListener('click', function () {
        state.videoExportCancelled = true;
        updateVideoProgressModal(0, '正在取消导出…');
      });
    }

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (state.videoPlaying) stopVideoPlayback();
        if (state.fullPreviewMode === 'modal-video' && $('fullPreviewVideo')) {
          try { $('fullPreviewVideo').pause(); } catch (err) {}
        }
      }
    });

    // 滑块调节
    if ($('rangeScale')) {
      $('rangeScale').addEventListener('input', function (e) {
        state.stickerScale = clamp(Number(e.target.value) / 100, 0.15, 2.2);
        syncUiControls();
        scheduleLayoutAndRender();
      });
    }

    if ($('rangeRotate')) {
      $('rangeRotate').addEventListener('input', function (e) {
        var val = normalizeAngle(Number(e.target.value));
        if (Math.abs(val) <= 2) val = 0;
        state.stickerRotate = val;
        syncUiControls();
        scheduleLayoutAndRender();
      });
    }

    if ($('rangeOpacity')) {
      $('rangeOpacity').addEventListener('input', function (e) {
        state.opacity = Math.round(clamp(Number(e.target.value), 10, 100));
        syncUiControls();
        scheduleLayoutAndRender();
      });
    }

    if ($('rangeKeyThreshold')) {
      $('rangeKeyThreshold').addEventListener('input', function (e) {
        state.keyThreshold = Math.round(clamp(Number(e.target.value), 5, 85));
        syncUiControls();
        scheduleLayoutAndRender();
      });
    }

    if ($('rangeVignette')) {
      $('rangeVignette').addEventListener('input', function (e) {
        state.vignette = Math.round(clamp(Number(e.target.value), 0, 85));
        syncUiControls();
        scheduleLayoutAndRender();
      });
    }

    // 对齐与复位按钮
    if ($('btnQuickCenter')) {
      $('btnQuickCenter').addEventListener('click', function () {
        if (state.wmEnabled && state.wmMode === 'corner' && state.activeLayer === 'watermark') {
          state.wmPos = 'center';
          state.wmCustomX = 0;
          state.wmCustomY = 0;
          triggerLightHaptic();
          syncUiControls();
          scheduleLayoutAndRender();
          showToast('水印已正中对齐');
          return;
        }
        state.stickerX = 0;
        state.stickerY = 0;
        triggerLightHaptic();
        scheduleLayoutAndRender();
        showToast('贴图已正中对齐');
      });
    }

    if ($('btnAlignH')) {
      $('btnAlignH').addEventListener('click', function () {
        state.stickerX = 0;
        triggerLightHaptic();
        scheduleLayoutAndRender();
        showToast('已水平居中');
      });
    }

    if ($('btnAlignV')) {
      $('btnAlignV').addEventListener('click', function () {
        state.stickerY = 0;
        triggerLightHaptic();
        scheduleLayoutAndRender();
        showToast('已垂直居中');
      });
    }

    if ($('btnResetZero')) {
      $('btnResetZero').addEventListener('click', function () {
        state.stickerRotate = 0;
        syncUiControls();
        scheduleLayoutAndRender();
      });
    }

    if ($('btnResetAll')) {
      $('btnResetAll').addEventListener('click', function () {
        state.stickerX = 0;
        state.stickerY = 16;
        state.stickerScale = 0.82;
        state.stickerRotate = 0;
        state.opacity = 100;
        syncUiControls();
        scheduleLayoutAndRender();
        showToast('位置与角度已复位');
      });
    }

    // 叠图模式与投影衬底
    if ($('blendGroup')) {
      $('blendGroup').addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-blend]');
        if (!btn) return;
        state.blendMode = btn.getAttribute('data-blend');
        syncUiControls();
        scheduleLayoutAndRender();
      });
    }

    if ($('backdropGroup')) {
      $('backdropGroup').addEventListener('click', function (e) {
        var btn = e.target.closest('button[data-backdrop]');
        if (!btn) return;
        state.backdropMode = btn.getAttribute('data-backdrop');
        syncUiControls();
        scheduleLayoutAndRender();
      });
    }

    // 品牌 Logo / 水印控制
    bindPillGroup('layerSwitchGroup', 'data-layer', function (val) {
      state.activeLayer = val === 'watermark' ? 'watermark' : 'sticker';
      syncUiControls();
    });

    bindPillGroup('wmToggleGroup', 'data-wm-enabled', function (val) {
      state.wmEnabled = val === '1';
      if (state.wmEnabled && state.wmMode === 'corner') {
        state.activeLayer = 'watermark';
      } else if (!state.wmEnabled) {
        state.activeLayer = 'sticker';
      }
      state.wmCacheSignature = '';
      syncUiControls();
      scheduleLayoutAndRender();
    });

    bindPillGroup('wmModeGroup', 'data-wm-mode', function (val) {
      state.wmMode = val === 'tile' ? 'tile' : 'corner';
      if (state.wmMode === 'tile') {
        if (state.wmOpacity > 55) state.wmOpacity = 32;
        state.activeLayer = 'sticker';
      } else {
        if (state.wmOpacity < 60) state.wmOpacity = 85;
        if (state.wmEnabled) state.activeLayer = 'watermark';
      }
      syncUiControls();
      scheduleLayoutAndRender();
    });

    bindPillGroup('wmPresetGroup', 'data-wm-preset', function (val) {
      state.wmPreset = val;
      if (val === 'none' && !String(state.wmText || '').trim()) {
        state.wmText = '@SPORT CLUB';
        if ($('wmTextInput')) $('wmTextInput').value = state.wmText;
      }
      state.wmCacheSignature = '';
      syncUiControls();
      scheduleLayoutAndRender();
    });

    bindPillGroup('wmKeyGroup', 'data-wm-key', function (val) {
      state.wmKeyMode = val;
      state.wmCacheSignature = '';
      syncUiControls();
      scheduleLayoutAndRender();
    });

    bindPillGroup('wmColorGroup', 'data-wm-color', function (val) {
      state.wmColor = val;
      state.wmCacheSignature = '';
      syncUiControls();
      scheduleLayoutAndRender();
    });

    bindPillGroup('wmPosGroup', 'data-wm-pos', function (val) {
      state.wmPos = val;
      syncUiControls();
      scheduleLayoutAndRender();
    });

    if ($('wmTextInput')) {
      $('wmTextInput').addEventListener('input', function (e) {
        state.wmText = String(e.target.value || '').slice(0, 24);
        if (state.wmText.trim() && !state.wmEnabled) {
          state.wmEnabled = true;
        }
        state.wmCacheSignature = '';
        syncUiControls();
        scheduleLayoutAndRender();
      });
    }

    if ($('rangeWmScale')) {
      $('rangeWmScale').addEventListener('input', function (e) {
        state.wmScale = clamp(Number(e.target.value) / 100, 0.1, 0.8);
        syncUiControls();
        scheduleLayoutAndRender();
      });
    }

    if ($('rangeWmOpacity')) {
      $('rangeWmOpacity').addEventListener('input', function (e) {
        state.wmOpacity = Math.round(clamp(Number(e.target.value), 10, 100));
        syncUiControls();
        scheduleLayoutAndRender();
      });
    }

    if ($('rangeWmSpacing')) {
      $('rangeWmSpacing').addEventListener('input', function (e) {
        var v = Number(e.target.value);
        if (state.wmMode === 'tile') {
          state.wmTileSpacing = Math.round(clamp(v, 2, 18));
        } else {
          state.wmMargin = Math.round(clamp(v, 2, 18));
        }
        syncUiControls();
        scheduleLayoutAndRender();
      });
    }

    // 导出按钮
    if ($('btnSaveAlbum')) {
      $('btnSaveAlbum').addEventListener('click', handleSaveAlbum);
    }
    if ($('btnPostNote')) {
      $('btnPostNote').addEventListener('click', handlePostNote);
    }

    // 弹窗关闭
    if ($('btnCloseModal')) $('btnCloseModal').addEventListener('click', closePreviewModal);
    if ($('btnModalOk')) $('btnModalOk').addEventListener('click', closePreviewModal);
    if ($('exportModalMask')) {
      $('exportModalMask').addEventListener('click', function (e) {
        if (e.target === $('exportModalMask')) closePreviewModal();
      });
    }

    // 恢复示例确认弹窗
    if ($('btnCancelConfirm')) $('btnCancelConfirm').addEventListener('click', closeDemoConfirmModal);
    if ($('btnConfirmKeep')) $('btnConfirmKeep').addEventListener('click', closeDemoConfirmModal);
    if ($('btnConfirmResetDemo')) {
      $('btnConfirmResetDemo').addEventListener('click', function () {
        closeDemoConfirmModal();
        loadDemoAssets('all');
        showToast('已恢复内置示范底图与贴图', 'ok');
      });
    }
    if ($('confirmModalMask')) {
      $('confirmModalMask').addEventListener('click', function (e) {
        if (e.target === $('confirmModalMask')) closeDemoConfirmModal();
      });
    }
  }

  function showBootError(err) {
    var ph = $('bootPlaceholder');
    if (!ph) return;
    ph.style.display = 'flex';
    ph.textContent = '页面初始化异常：' + (err && err.message ? err.message : String(err || '未知错误'));
  }

  function init() {
    try {
      syncViewportHeight();
      bindEvents();
      bindCanvasGestures();
      loadDemoAssets('all');
      syncContainerEnv();
      if (window.SportVideoEngine) {
        window.SportVideoEngine.detectExportCapability().then(function (cap) {
          state.videoExportCap = cap;
          if (state.bgType === 'video') updateAlphaHint();
        });
      }
    } catch (err) {
      showBootError(err);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}());
