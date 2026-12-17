/* 前端模块与独立工作室 UI 自检（零依赖，不参与打包）
 * 用法：node scripts/ui-selftest.mjs
 * 覆盖：static/* 核心模块加载即成功 / index.html 脚本顺序与零内联检查 /
 *       sticker-web.js I18N 中英成对 / 自定义轨迹色全链路 / 地图与贴图全屏 /
 *       指标折叠 / 地点双样式 / 路书 CP 点定位与重命名
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

let pass = 0, fail = 0;
const ok = (c, msg, extra) => {
  if (c) { pass++; console.log('  PASS ' + msg); }
  else { fail++; console.log('  FAIL ' + msg + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); }
};

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');

function makeStub() {
  const chain = () => {
    const o = new Proxy(function () {}, { get: (_t, k) => k === 'then' ? undefined : chain(), apply: () => chain() });
    return o;
  };
  const L = {
    map: () => ({ remove(){}, invalidateSize(){}, setView(){}, fitBounds(){}, zoomIn(){}, zoomOut(){}, getCenter: () => ({ lat: 0, lng: 0 }), getZoom: () => 5, getContainer: () => stubEl(), addLayer(){}, on(){}, _container: stubEl() }),
    tileLayer: () => ({ addTo(){}, remove(){} }),
    polyline: () => ({ addTo(){}, remove(){} }),
    marker: () => ({ addTo(){}, remove(){}, bindTooltip(){}, on(){}, getLatLng: () => ({ lat: 0, lng: 0 }) }),
    divIcon: o => o,
    latLngBounds: () => ({ pad: () => ({}) }),
    control: o => ({ options: {}, onAdd: null, addTo(){}, ...(o || {}) }),
    DomUtil: { create: () => stubEl() },
    DomEvent: { disableClickPropagation(){}, disableScrollPropagation(){} },
  };
  function stubEl() {
    return {
      id: 'stub', style: {}, classList: { add(){}, remove(){}, toggle(){} },
      querySelector: () => stubEl(), querySelectorAll: () => [], appendChild(){}, remove(){},
      addEventListener(){}, insertAdjacentElement(){}, innerHTML: '', textContent: '',
    };
  }
  const document = { getElementById: () => null, createElement: () => stubEl(), querySelector: () => null, body: stubEl(), scripts: [] };
  const localStorage = { getItem: () => null, setItem(){} };
  return { L, document, localStorage, window: { addEventListener(){} } };
}

const MODULES = [
  ['../static/trackmap.js', 'TrackMap', ['show', 'clear', 'available', 'setTile', 'toggleFullscreen', 'rerenderFullscreen', 'state', 'drawOn', 'redrawTracks']],
  ['../static/fit.js', 'FIT', ['parse', 'summarize', 'cropRange', 'trackPointsIndexed', 'split', 'splitAt', 'gapIndices', 'combine', 'toGpx', 'toTcx', 'elevationInfo', 'edgeElevations', 'kmRangeForTsIndices', 'manualCalibrateElevation']],
  ['../static/gpx.js', 'GPX', ['parse', 'sample', 'profile', 'etaMinutes', 'edgeElevations', 'manualCalibrateElevation']],
  ['../static/sticker.js', 'Sticker', ['parseFitTrack', 'parseGpxTrack', 'parseDbActivity', 'computeStats', 'elevationInfo', 'edgeElevations', 'kmRangeForIndices', 'indexAtSegKm', 'manualCalibrateElevation', 'restoreElevation', 'formatMetric', 'resolveMetricList', 'normalizeHexColor', 'resolveRouteColor', 'colorLuminance', 'calcPhotoOutputSpec', 'clampRenderScale', 'fitStageFrameSize', 'calcPhotoStickerBox', 'measureCanvasVisualCenter', 'snapDragCenter', 'renderCanvas', 'PRESETS', 'BRAND_STYLES', 'FONTS', 'COLORS']],
  ['../static/sticker-ui.js', 'StickerUI', ['init', 'addFiles', 'importBuffer', 'importActivityPayload', 'setPreviewPhotoUrl', 'openStagedPicker', 'closeStagedPicker', 'importFromFitStaged', 'importAllFromFitStaged', 'importFromTripGpx', 'refreshStagedBadge', 'openDbPicker', 'importDbActivity', 'onSliderInput', 'resetCrop', 'openManualEle', 'restoreElevation', 'setEleOverride', 'clearEleOverrides', 'setExtraField', 'resolveLocationNow', 'setPreset', 'setBrand', 'setFont', 'setColor', 'setCustomColor', 'activateCustomColor', 'onCustomHexInput', 'commitCustomHex', 'setEditTarget', 'setTransform', 'resetTransform', 'setPhotoAspect', 'setInspectorTab', 'togglePicker', 'toggleWidePreview', 'toggleStageFullscreen', 'toggleMetricsCollapse', 'toggleCp', 'addCpAt', 'renameCp', 'startRenameCp', 'commitRenameCp', 'cancelRenameCp', 'removeCp', 'setCpCursorIdx', 'onCpSliderInput', 'setCpKm', 'exportPng', 'exportComposedPhoto', 'copyComposedPhoto', 'copyPng', 'ensureVisible']],
];

console.log('\n[1] 共享核心模块加载（解析期不得抛错）');
for (const [file, name, methods] of MODULES) {
  const stub = makeStub();
  let err = null, exported = null;
  try {
    const fn = new Function('L', 'document', 'localStorage', 'window',
      read(file).replace(/^const (\w+) =/m, 'globalThis.__export =') + '\nreturn globalThis.__export;');
    exported = fn(stub.L, stub.document, stub.localStorage, stub.window);
  } catch (e) { err = e.name + ': ' + e.message; }
  ok(!err, `${name} 可执行且导出成功`, err || undefined);
  if (exported) {
    const missing = methods.filter(m => exported[m] === undefined);
    ok(!missing.length, `${name} 导出 API 完整（${methods.length} 项）`, missing);
  }
}

console.log('\n[2] index.html 脚本顺序、零内联事件与 sticker-web.js 中英文文案');
{
  const html = read('../index.html');
  const order = [...html.matchAll(/<script src="\.\/(?:static\/)?([\w.-]+\.js)/g)].map(m => m[1]);
  ok(order[0] === 'leaflet.js', 'leaflet.js 最先加载', order);
  ok(order.indexOf('trackmap.js') > order.indexOf('leaflet.js'), 'trackmap 在 leaflet 之后', order);
  const need = ['leaflet.js', 'trackmap.js', 'fit.js', 'gpx.js', 'sticker.js', 'sticker-web.js', 'sticker-ui.js'];
  const missing = need.filter(n => !order.includes(n));
  ok(!missing.length, '全部 7 个核心与胶水脚本均已引入', missing);
  ok(order.indexOf('sticker-ui.js') > order.indexOf('sticker-web.js'), 'sticker-ui.js 在 sticker-web.js 之后初始化', order);

  const inlineEvRe = /\son(?:click|input|change|mousedown|mouseup|pointerdown|pointerup|keydown|keyup|submit|mouseover|mouseout|focus|blur|load|error)\s*=/i;
  ok(!inlineEvRe.test(html), 'index.html 无内联事件属性');
  ok(!/<script(?![^>]*\bsrc=)/i.test(html), 'index.html 无内联 <script>');

  ok(html.includes('id="manualEleMask"'), '手动海拔校准弹窗 DOM 存在');
  ok(html.includes('id="stkEleCalibBtn"') && html.includes('id="stkEleRestoreBtn"') && html.includes('id="stkGainInput"') && html.includes('id="stkMaxEleInput"') && html.includes('id="stkEleClearOverrideBtn"'), '透明贴图海拔校准与爬升覆盖 DOM 控件存在');
  ok(html.includes('id="stkCustomColorPicker"') && html.includes('id="stkCustomColorBtn"') && html.includes('id="stkCustomColorHex"'), '透明贴图自定义轨迹取色器与 Hex 输入框 DOM 存在');
  ok(html.includes('id="stkSnapGuideV"') && html.includes('id="stkSnapGuideH"') && html.includes('id="stkSnapBadge"'), '透明贴图拖拽居中磁吸参考线 DOM 存在');
  ok(html.includes('id="stkPresetToggle"') && html.includes('id="stkFontToggle"') && html.includes('id="stkPresetDrawer"') && html.includes('id="stkFontDrawer"'), '透明贴图版式与字体折叠抽屉 DOM 存在');

  const swSrc = read('../sticker-web.js');
  const i18nStub = makeStub();
  i18nStub.navigator = { language: 'zh-CN', maxTouchPoints: 0 };
  i18nStub.window.matchMedia = () => ({ matches: false });
  const swRes = new Function('window', 'document', 'localStorage', 'navigator',
    swSrc + '\nreturn { I18N, loadDemoStickerTrack: window.loadDemoStickerTrack, openManualEleModal };')(
    i18nStub.window, i18nStub.document, i18nStub.localStorage, i18nStub.navigator,
  );
  const zhKeys = Object.keys(swRes.I18N.zh || {});
  const enKeys = Object.keys(swRes.I18N.en || {});
  const missingEn = zhKeys.filter(k => !enKeys.includes(k));
  const missingZh = enKeys.filter(k => !zhKeys.includes(k));
  ok(zhKeys.length > 50 && missingEn.length === 0 && missingZh.length === 0, `sticker-web.js I18N 中英文键完整成对 (${zhKeys.length} 项)`, { missingEn, missingZh });
  ok(typeof swRes.loadDemoStickerTrack === 'function' && typeof swRes.openManualEleModal === 'function', 'sticker-web.js 全局桥接函数 loadDemoStickerTrack / openManualEleModal 就绪');
}

console.log('\n[3] 透明贴图自定义颜色、全屏、指标折叠、地点双样式与 CP 点管理全链路');
{
  const elMap = new Map();
  const makeClassList = () => {
    const set = new Set();
    return {
      add: (...xs) => xs.forEach(x => set.add(x)),
      remove: (...xs) => xs.forEach(x => set.delete(x)),
      toggle: (x, force) => { const next = force !== undefined ? !!force : !set.has(x); if (next) set.add(x); else set.delete(x); return next; },
      contains: x => set.has(x),
    };
  };
  const canvasStrokes = [];
  const composedDraws = [];
  const makeEl = (id, tag = 'div') => {
    const el = {
      id, tagName: tag.toUpperCase(), style: {}, dataset: {}, value: '',
      classList: makeClassList(), children: [], _innerHTML: '',
      clientWidth: 640, clientHeight: 480, naturalWidth: 0, naturalHeight: 0,
      set innerHTML(v) {
        this._innerHTML = String(v || '');
        if (id === 'stkColorList') {
          this.children = [...this._innerHTML.matchAll(/data-stk-color="([^"]+)"/g)].map(m => ({
            dataset: { stkColor: m[1] },
            classList: makeClassList(),
          }));
        }
      },
      get innerHTML() { return this._innerHTML; },
      querySelectorAll(sel) {
        if (sel === '[data-stk-color]') return this.children;
        return [];
      },
      querySelector: () => makeEl('q'),
      appendChild() {}, remove() {}, addEventListener() {}, removeAttribute() {},
      setAttribute(k, v) { this[k] = v; }, getBoundingClientRect: () => ({ width: 400, height: 500 }),
      toBlob(cb) { cb({ size: 128 }); },
      getContext() {
        return {
          _stroke: '',
          set strokeStyle(v) { this._stroke = v; },
          get strokeStyle() { return this._stroke; },
          clearRect() {}, save() {}, restore() {}, scale() {}, translate() {}, rotate() {},
          beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, arcTo() {},
          setLineDash() {}, measureText: s => ({ width: String(s || '').length * 10 }),
          stroke() { if (id === 'stkCanvas') canvasStrokes.push(this._stroke); },
          fill() {}, createLinearGradient: () => ({ addColorStop() {} }),
          fillText() {}, strokeText() {},
          drawImage(src) { composedDraws.push(src); },
        };
      },
    };
    elMap.set(id, el);
    return el;
  };
  const pickerEl = makeEl('stkCustomColorPicker', 'input'); pickerEl.value = '#38bdf8';
  const pickWrapEl = makeEl('stkCustomColorPickWrap', 'label');
  const swatchEl = makeEl('stkCustomColorSwatch', 'span');
  const customBtnEl = makeEl('stkCustomColorBtn', 'button');
  makeEl('stkCustomColorDot', 'span');
  const hexInpEl = makeEl('stkCustomColorHex', 'input'); hexInpEl.value = '#38bdf8';
  const colorListEl = makeEl('stkColorList', 'div');
  const stkCanvasEl = makeEl('stkCanvas', 'canvas');
  const photoImgEl = makeEl('stkPhotoImg', 'img');
  makeEl('stkMapWrap', 'div');
  const mapEl = makeEl('stkMap', 'div');
  makeEl('stkWorkspace', 'div');

  const polylines = [];
  const L2 = {
    map: () => ({ remove(){}, invalidateSize(){}, setView(){}, fitBounds(){}, zoomIn(){}, zoomOut(){}, getCenter: () => ({ lat: 0, lng: 0 }), getZoom: () => 5, getContainer: () => mapEl, addLayer(){}, on(){}, _container: mapEl }),
    tileLayer: () => { const t = { addTo: () => t, remove(){} }; return t; },
    polyline: (_ll, opts) => { polylines.push(opts); const p = { addTo: () => p, remove(){} }; return p; },
    marker: () => { const m = { addTo: () => m, remove(){}, bindTooltip: () => m, on: () => m, getLatLng: () => ({ lat: 0, lng: 0 }) }; return m; },
    divIcon: o => o,
    latLngBounds: () => ({ pad: () => ({}) }),
    control: o => ({ options: {}, onAdd: null, addTo(){}, ...(o || {}) }),
    DomUtil: { create: () => makeEl('dom') },
    DomEvent: { disableClickPropagation(){}, disableScrollPropagation(){} },
  };
  const store = new Map();
  const docListeners = new Map();
  let docModal = false;
  const doc2 = {
    activeElement: null,
    getElementById: id => elMap.get(id) || null,
    createElement: tag => makeEl('dyn-' + Math.random().toString(36).slice(2, 6), tag),
    querySelector: sel => (sel === '.modal-mask.show' && docModal ? makeEl('modal') : null),
    querySelectorAll: () => [],
    addEventListener(ev, fn, cap) {
      const k = ev + (cap ? ':cap' : '');
      if (!docListeners.has(k)) docListeners.set(k, []);
      docListeners.get(k).push(fn);
    },
    body: makeEl('body'),
    scripts: [],
  };
  const fireDocEsc = () => {
    let prevented = false;
    const ev = { key: 'Escape', code: 'Escape', defaultPrevented: false, preventDefault() { prevented = true; this.defaultPrevented = true; }, stopPropagation() {} };
    for (const fn of (docListeners.get('keydown:cap') || [])) fn(ev);
    for (const fn of (docListeners.get('keydown') || [])) fn(ev);
    return prevented;
  };
  const ls2 = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
  const win2 = { addEventListener(){}, ResizeObserver: class { observe(){} disconnect(){} }, STICKER_STANDALONE: true };
  const loadInCtx = (file, extraArgs = {}) => {
    const keys = ['L', 'document', 'localStorage', 'window', 'ResizeObserver', 'requestAnimationFrame', 'cancelAnimationFrame', 'toast', 't', 'escapeHtml', 'downloadBlob', ...Object.keys(extraArgs)];
    const vals = [L2, doc2, ls2, win2, win2.ResizeObserver, fn => { fn(); return 1; }, () => {}, () => {}, k => k, s => String(s), () => {}, ...Object.values(extraArgs)];
    const src = read(file).replace(/^const (\w+) =/m, 'globalThis.__export =') + '\nreturn globalThis.__export;';
    return new Function(...keys, src)(...vals);
  };
  const GPX2 = loadInCtx('../static/gpx.js');
  const TrackMap2 = loadInCtx('../static/trackmap.js');
  const Sticker2 = loadInCtx('../static/sticker.js', { GPX: GPX2 });
  const StickerUI2 = loadInCtx('../static/sticker-ui.js', { Sticker: Sticker2, TrackMap: TrackMap2, GPX: GPX2 });

  const sampleGpx = `<?xml version="1.0" encoding="UTF-8"?>
  <gpx version="1.1"><trk><name>Color Link Test</name><trkseg>
    <trkpt lat="30.000" lon="120.000"><ele>50</ele><time>2026-12-01T08:00:00Z</time></trkpt>
    <trkpt lat="30.010" lon="120.010"><ele>120</ele><time>2026-12-01T08:05:00Z</time></trkpt>
  </trkseg></trk></gpx>`;
  await StickerUI2.addFiles([{ name: 'color-test.gpx', text: async () => sampleGpx }]);

  ok(colorListEl.children[0].classList.contains('on') && !customBtnEl.classList.contains('on'), '初始默认预设高亮，自定义颜色按钮未激活');
  canvasStrokes.length = 0; polylines.length = 0;
  StickerUI2.setCustomColor('#8b5cf6', true);
  ok(pickerEl.value === '#8b5cf6' && hexInpEl.value === '#8b5cf6' && swatchEl.style.background === '#8b5cf6', '取色器、输入框与色块实时回显 #8b5cf6');
  ok(canvasStrokes.includes('#8b5cf6') && polylines.some(p => p.color === '#8b5cf6'), 'Canvas 2D 与地图轨迹同步应用自定义色 #8b5cf6');
  StickerUI2.onCustomHexInput('zzzz');
  ok(hexInpEl.classList.contains('invalid'), '非法 Hex 字符串即时标红提示');
  const committed = StickerUI2.commitCustomHex('#0af');
  ok(committed === '#00aaff' && hexInpEl.value === '#00aaff', '3 位简写 #0af 规范化为 #00aaff');

  photoImgEl.naturalWidth = 1600; photoImgEl.naturalHeight = 1200;
  canvasStrokes.length = 0; composedDraws.length = 0;
  StickerUI2.setCustomColor('#14b8a6', false);
  await StickerUI2.exportComposedPhoto();
  ok(canvasStrokes.includes('#14b8a6') && composedDraws.includes(stkCanvasEl), '照片合成导出链路将自定义颜色贴图叠加进合成画布');

  // TrackMap 全屏保持 S/E 可拖拽端点
  const fsMarkerOpts = [];
  const L3 = {
    ...L2,
    map: (host) => {
      const inst = {
        _container: host, _loaded: false, remove(){}, invalidateSize(){},
        setView(){ inst._loaded = true; }, fitBounds(){ inst._loaded = true; },
        zoomIn(){}, zoomOut(){}, getCenter: () => ({ lat: 30, lng: 120 }), getZoom: () => 12,
        getContainer: () => host, addLayer(){}, on(){}, off(){},
      };
      return inst;
    },
    marker: (ll, opts) => {
      fsMarkerOpts.push(opts || {});
      const m = { addTo: () => m, remove(){}, bindTooltip: () => m, on: () => m, getLatLng: () => ({ lat: ll[0], lng: ll[1] }) };
      return m;
    },
  };
  const TrackMap3 = loadInCtx('../static/trackmap.js', { L: L3 });
  const StickerUI3 = loadInCtx('../static/sticker-ui.js', { L: L3, Sticker: Sticker2, TrackMap: TrackMap3, GPX: GPX2 });
  await StickerUI3.addFiles([{ name: 'fs-crop.gpx', text: async () => sampleGpx }]);
  const stkMapSt = TrackMap3.state('stkMap');
  fsMarkerOpts.length = 0;
  TrackMap3.toggleFullscreen(stkMapSt);
  await new Promise(r => setTimeout(r, 80));
  ok(stkMapSt.fullscreen === true && fsMarkerOpts.filter(o => o && o.draggable === true).length === 2, '进入全屏后保留 2 个可拖拽 S/E 裁剪端点');
  docModal = true; fireDocEsc();
  ok(stkMapSt.fullscreen === true, '有弹窗打开时 Esc 不穿透关闭底层 TrackMap 全屏');
  docModal = false; fireDocEsc();
  await new Promise(r => setTimeout(r, 60));
  ok(stkMapSt.fullscreen === false, '按 Esc 可靠退出 TrackMap 全屏');

  // 贴图预览全屏 + 指标折叠 + 地点双样式
  const prevCardEl = makeEl('stkPreviewCard', 'div');
  const fullPreviewBtnEl = makeEl('stkFullPreviewBtn', 'button');
  makeEl('stkExtraFieldRow', 'div');
  const locNameEl = makeEl('stkLocNameInput', 'input');
  const locRegionEl = makeEl('stkLocRegionInput', 'input');
  const metricsCardEl = makeEl('stkMetricsCard', 'div');
  const metricsBodyEl = makeEl('stkMetricsBody', 'div');
  const metricsToggleBtnEl = makeEl('stkMetricsToggleBtn', 'button');
  const metricsSumEl = makeEl('stkMetricsSummary', 'span');
  makeEl('stkMetricsToggleText', 'span');
  const locBtnRC = makeEl('stkLocBtnRC', 'button'); locBtnRC.dataset.stkLocstyle = 'regionCity'; locBtnRC.classList.add('on');
  const locBtnCS = makeEl('stkLocBtnCS', 'button'); locBtnCS.dataset.stkLocstyle = 'cityStreet';
  const prevQsa = doc2.querySelectorAll;
  doc2.querySelectorAll = (sel) => (sel === '[data-stk-locstyle]' ? [locBtnRC, locBtnCS] : prevQsa(sel));
  try {
    const StickerUI4 = loadInCtx('../static/sticker-ui.js', { Sticker: Sticker2, TrackMap: TrackMap2, GPX: GPX2 });
    await StickerUI4.addFiles([{ name: 'stage.gpx', text: async () => sampleGpx }]);
    StickerUI4.toggleStageFullscreen();
    ok(prevCardEl.classList.contains('stk-stage-fs') && fullPreviewBtnEl.classList.contains('on'), '贴图预览支持切换进入全屏模式');
    fireDocEsc();
    ok(!prevCardEl.classList.contains('stk-stage-fs'), '按 Esc 可靠退出贴图全屏预览');

    StickerUI4.toggleMetricsCollapse();
    ok(metricsCardEl.classList.contains('collapsed') && metricsBodyEl.style.display === 'none' && metricsToggleBtnEl['aria-expanded'] === 'false', '展示指标卡片支持收起并更新 aria-expanded');
    StickerUI4.toggleMetricsCollapse(false);
    ok(!metricsCardEl.classList.contains('collapsed') && metricsBodyEl.style.display === '', '展示指标卡片支持重新展开');

    StickerUI4.setPreset('locationStamp');
    StickerUI4.setExtraField('locationName', '杭州市');
    StickerUI4.setExtraField('locationRegion', '中国 · 浙江省');
    StickerUI4.setLocationStyle('cityStreet');
    StickerUI4.setExtraField('locationName', '龙井路');
    StickerUI4.setExtraField('locationRegion', '杭州市');
    StickerUI4.setLocationStyle('regionCity');
    ok(locNameEl.value === '杭州市' && locRegionEl.value === '中国 · 浙江省', '独立版切回「地区 + 城市」保留原输入');
    StickerUI4.setLocationStyle('cityStreet');
    ok(locNameEl.value === '龙井路' && locRegionEl.value === '杭州市', '独立版切回「城市 + 街道」保留街道输入');
  } finally {
    doc2.querySelectorAll = prevQsa;
  }

  // 路书 CP 点定位与原地重命名
  const cpNameEl = makeEl('stkCpName', 'input');
  const cpListEl = makeEl('stkCpList', 'div');
  const cpCountEl = makeEl('stkCpCount', 'span');
  const cpPosRangeEl = makeEl('stkCpPosRange', 'input');
  makeEl('stkCpKmInput', 'input');
  makeEl('stkCpCursorMeta', 'span');
  const miniProfEl = makeEl('stkMiniProfile', 'div');
  const cpMapClicks = [];
  const cpTooltips = [];
  const L5 = {
    ...L2,
    marker: (ll, opts) => {
      const m = L2.marker(ll, opts);
      m.bindTooltip = (lbl) => { cpTooltips.push(lbl); return m; };
      return m;
    },
    map: (host) => ({
      _container: host, remove(){}, invalidateSize(){}, setView(){}, fitBounds(){}, zoomIn(){}, zoomOut(){},
      getCenter: () => ({ lat: 30, lng: 120 }), getZoom: () => 12, getContainer: () => host, addLayer(){},
      on(ev, fn) { if (ev === 'click') cpMapClicks.push(fn); },
      off(ev, fn) { if (ev === 'click') { const idx = cpMapClicks.indexOf(fn); if (idx >= 0) cpMapClicks.splice(idx, 1); } },
    }),
  };
  const TrackMap5 = loadInCtx('../static/trackmap.js', { L: L5 });
  const StickerUI5 = loadInCtx('../static/sticker-ui.js', { L: L5, Sticker: Sticker2, TrackMap: TrackMap5, GPX: GPX2 });
  const multiPtGpx = `<?xml version="1.0" encoding="UTF-8"?>
  <gpx version="1.1"><trk><name>五点山路</name><trkseg>
    <trkpt lat="30.000" lon="120.000"><ele>100</ele><time>2026-12-01T08:00:00Z</time></trkpt>
    <trkpt lat="30.010" lon="120.000"><ele>200</ele><time>2026-12-01T08:05:00Z</time></trkpt>
    <trkpt lat="30.020" lon="120.000"><ele>320</ele><time>2026-12-01T08:10:00Z</time></trkpt>
    <trkpt lat="30.030" lon="120.000"><ele>410</ele><time>2026-12-01T08:15:00Z</time></trkpt>
    <trkpt lat="30.040" lon="120.000"><ele>250</ele><time>2026-12-01T08:20:00Z</time></trkpt>
  </trkseg></trk></gpx>`;
  await StickerUI5.addFiles([{ name: 'mid-cp.gpx', text: async () => multiPtGpx }]);
  ok(cpPosRangeEl.value === '2' && miniProfEl.innerHTML.includes('#0ea5e9'), '载入 5 点轨迹后 CP 游标默认居中并渲染迷你海拔剖面');
  cpNameEl.value = '终点打卡'; StickerUI5.addCpAt('end');
  cpNameEl.value = '起点打卡'; StickerUI5.addCpAt('start');
  StickerUI5.setCpKm(1.11, false);
  cpNameEl.value = '补水站';
  const cpMid1 = StickerUI5.addCpAt('cursor');
  cpMapClicks[cpMapClicks.length - 1]({ latlng: { lat: 30.0301, lng: 120.000 } });
  cpNameEl.value = '山顶垭口';
  const cpMid2 = StickerUI5.addCpAt('cursor');
  ok(cpMid1?.idx === 1 && cpMid2?.idx === 3 && cpCountEl.textContent === '(4/4)', '支持里程输入与地图点击添加中间 CP 点');
  const order = [...cpListEl.innerHTML.matchAll(/<span>([^<]+)<\/span>/g)].map(m => m[1]);
  ok(JSON.stringify(order) === JSON.stringify(['起点打卡', '补水站', '山顶垭口', '终点打卡']), 'CP 列表按轨迹里程序排列', order);
  const startId = cpListEl.innerHTML.match(/data-cp-id="([^"]+)"(?:(?!data-cp-id=)[\s\S])*?<span>起点打卡<\/span>/)?.[1];
  cpTooltips.length = 0;
  StickerUI5.renameCp(startId, '松坪沟游客中心');
  ok(cpListEl.innerHTML.includes('<span>松坪沟游客中心</span>') && miniProfEl.innerHTML.includes('<title>松坪沟游客中心</title>') && cpTooltips.includes('松坪沟游客中心'), 'CP 重命名全链路同步列表、迷你剖面与地图标注');
}

console.log(`\n=== ${pass} 通过 / ${fail} 失败 ===\n`);
process.exit(fail ? 1 : 0);
