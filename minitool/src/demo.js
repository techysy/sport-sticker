(function () {
  'use strict';

  function createDemoPhotoCanvas() {
    var w = 900;
    var h = 1200;
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');

    // 天空渐变：清晨蓝紫到日出暖橙
    var sky = ctx.createLinearGradient(0, 0, 0, h * 0.72);
    sky.addColorStop(0, '#0a0f1e');
    sky.addColorStop(0.32, '#172542');
    sky.addColorStop(0.62, '#4c263b');
    sky.addColorStop(0.84, '#b84326');
    sky.addColorStop(1, '#f59e42');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // 微弱星点
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    var stars = [
      [110, 90, 1.4], [240, 62, 1.1], [390, 118, 1.6], [540, 74, 1.2],
      [690, 105, 1.5], [810, 58, 1.1], [175, 180, 1.0], [610, 162, 1.3],
      [760, 195, 1.0], [450, 145, 0.9]
    ];
    for (var i = 0; i < stars.length; i += 1) {
      ctx.beginPath();
      ctx.arc(stars[i][0], stars[i][1], stars[i][2], 0, Math.PI * 2);
      ctx.fill();
    }

    // 日出光晕
    var sunX = w * 0.66;
    var sunY = h * 0.56;
    var glow = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 340);
    glow.addColorStop(0, 'rgba(255, 240, 200, 0.95)');
    glow.addColorStop(0.18, 'rgba(255, 185, 95, 0.55)');
    glow.addColorStop(0.55, 'rgba(252, 76, 2, 0.16)');
    glow.addColorStop(1, 'rgba(252, 76, 2, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // 远山剪影（多层）
    function drawRidge(points, fill) {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (var j = 0; j < points.length; j += 1) {
        ctx.lineTo(points[j][0], points[j][1]);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }

    drawRidge([
      [0, h * 0.57], [130, h * 0.52], [270, h * 0.55], [410, h * 0.49],
      [560, h * 0.54], [720, h * 0.50], [900, h * 0.55]
    ], 'rgba(42, 27, 46, 0.72)');

    drawRidge([
      [0, h * 0.63], [160, h * 0.58], [320, h * 0.62], [490, h * 0.56],
      [670, h * 0.61], [820, h * 0.57], [900, h * 0.60]
    ], '#1c1826');

    drawRidge([
      [0, h * 0.70], [200, h * 0.65], [390, h * 0.69], [580, h * 0.64],
      [770, h * 0.68], [900, h * 0.66]
    ], '#12131b');

    // 前景山脊地面与弯道
    var ground = ctx.createLinearGradient(0, h * 0.71, 0, h);
    ground.addColorStop(0, '#0f1117');
    ground.addColorStop(1, '#07080c');
    ctx.fillStyle = ground;
    ctx.beginPath();
    ctx.moveTo(0, h * 0.73);
    ctx.quadraticCurveTo(w * 0.45, h * 0.70, w, h * 0.75);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // 蜿蜒山路
    ctx.beginPath();
    ctx.moveTo(w * 0.22, h);
    ctx.bezierCurveTo(w * 0.36, h * 0.88, w * 0.52, h * 0.84, w * 0.63, h * 0.735);
    ctx.lineTo(w * 0.67, h * 0.735);
    ctx.bezierCurveTo(w * 0.62, h * 0.85, w * 0.54, h * 0.90, w * 0.52, h);
    ctx.closePath();
    ctx.fillStyle = '#1b1e28';
    ctx.fill();

    // 路面反光中心线
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 160, 90, 0.45)';
    ctx.lineWidth = 4;
    ctx.setLineDash([18, 16]);
    ctx.beginPath();
    ctx.moveTo(w * 0.37, h * 0.99);
    ctx.bezierCurveTo(w * 0.47, h * 0.88, w * 0.57, h * 0.83, w * 0.65, h * 0.74);
    ctx.stroke();
    ctx.restore();

    return canvas;
  }

  function createDemoStickerCanvas() {
    var w = 780;
    var h = 440;
    var canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    // 顶部运动标签
    ctx.fillStyle = 'rgba(255, 90, 26, 0.95)';
    roundRect(ctx, 36, 28, 224, 34, 17);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 18px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('MORNING RUN · 示例贴图', 52, 46);

    // 路线轨迹（右侧）
    var pts = [
      [485, 215], [505, 165], [545, 145], [568, 115],
      [605, 102], [635, 132], [678, 112], [712, 72], [735, 92]
    ];

    // 轨迹外发光
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255, 90, 26, 0.38)';
    ctx.lineWidth = 14;
    tracePts(ctx, pts);
    ctx.stroke();

    ctx.strokeStyle = '#ff6a2b';
    ctx.lineWidth = 6;
    tracePts(ctx, pts);
    ctx.stroke();

    // 起点与终点
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.arc(pts[0][0], pts[0][1], 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.stroke();

    var last = pts[pts.length - 1];
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(last[0], last[1], 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 主标题
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('西湖龙井晨跑爬坡', 36, 112);

    // 核心距离大字
    ctx.font = '800 84px -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif';
    ctx.fillText('12.68', 34, 210);
    ctx.font = '700 28px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.fillText('KM', 274, 210);

    // 分隔线
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.fillRect(36, 240, w - 72, 2);

    // 三项子数据
    var stats = [
      { label: 'ELEVATION', val: '428 m', x: 36 },
      { label: 'AVG PACE', val: '4\'36"/km', x: 265 },
      { label: 'DURATION', val: '58:21', x: 520 }
    ];

    for (var k = 0; k < stats.length; k += 1) {
      var st = stats[k];
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.font = '700 15px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(st.label, st.x, 276);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 34px -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif';
      ctx.fillText(st.val, st.x, 318);
    }

    // 底部海拔轮廓剪影
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(36, 405);
    var elev = [
      [36, 396], [110, 386], [190, 392], [275, 366], [360, 354],
      [445, 372], [530, 344], [620, 356], [744, 376]
    ];
    for (var m = 0; m < elev.length; m += 1) {
      ctx.lineTo(elev[m][0], elev[m][1]);
    }
    ctx.lineTo(744, 405);
    ctx.closePath();
    var eleGrad = ctx.createLinearGradient(0, 344, 0, 405);
    eleGrad.addColorStop(0, 'rgba(255, 90, 26, 0.45)');
    eleGrad.addColorStop(1, 'rgba(255, 90, 26, 0.04)');
    ctx.fillStyle = eleGrad;
    ctx.fill();

    ctx.beginPath();
    for (var n = 0; n < elev.length; n += 1) {
      if (n === 0) ctx.moveTo(elev[n][0], elev[n][1]);
      else ctx.lineTo(elev[n][0], elev[n][1]);
    }
    ctx.strokeStyle = 'rgba(255, 132, 74, 0.92)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();

    return canvas;
  }

  function tracePts(ctx, pts) {
    ctx.beginPath();
    for (var i = 0; i < pts.length; i += 1) {
      if (i === 0) ctx.moveTo(pts[i][0], pts[i][1]);
      else ctx.lineTo(pts[i][0], pts[i][1]);
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function createWatermarkPresetCanvas(presetId, colorMode) {
    if (!presetId || presetId === 'none') return null;
    var size = 200;
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, size, size);

    var mainColor = '#ffffff';
    if (colorMode === 'dark') mainColor = '#16181d';
    else if (colorMode === 'accent') mainColor = '#ff5a1a';

    ctx.strokeStyle = mainColor;
    ctx.fillStyle = mainColor;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (presetId === 'badge') {
      // 山峰 + 赛道圆角徽标
      ctx.lineWidth = 12;
      roundRect(ctx, 22, 22, 156, 156, 36);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(46, 134);
      ctx.lineTo(84, 74);
      ctx.lineTo(114, 112);
      ctx.lineTo(132, 88);
      ctx.lineTo(156, 134);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(136, 60, 9, 0, Math.PI * 2);
      ctx.fill();
    } else if (presetId === 'ring') {
      // 极简运动圆环标
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.arc(100, 100, 74, 0, Math.PI * 2);
      ctx.stroke();

      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(56, 118);
      ctx.bezierCurveTo(78, 72, 102, 128, 144, 74);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(56, 118, 9, 0, Math.PI * 2);
      ctx.fill();
    } else if (presetId === 'bolt') {
      // 锐利闪电/能量标
      ctx.beginPath();
      ctx.moveTo(114, 24);
      ctx.lineTo(52, 110);
      ctx.lineTo(98, 110);
      ctx.lineTo(84, 176);
      ctx.lineTo(150, 88);
      ctx.lineTo(104, 88);
      ctx.closePath();
      ctx.fill();
    }

    return canvas;
  }

  window.SportDemo = {
    createDemoPhotoCanvas: createDemoPhotoCanvas,
    createDemoStickerCanvas: createDemoStickerCanvas,
    createWatermarkPresetCanvas: createWatermarkPresetCanvas
  };
}());
