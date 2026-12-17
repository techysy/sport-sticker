# CHANGELOG / 更新日志

---

## v3.3.0 (2026-12-17)

> 将 **独立贴图网页版**、**Strava Chrome MV3 扩展** 与 **小红书运动透明贴图小工具** 正式整合进 `sport-sticker` 单一仓库统一维护，建立单一源码同步、构建审计与全量自测体系。

### 🏗️ 多端整合与单一源码架构
- **共享贴图与解析内核升级至 v3.3.0**：同步 `fit.js`、`gpx.js`、`sticker.js`、`sticker-ui.js`、`trackmap.js` 及独立工作室界面（21 套版式、14 套字体、自定义十六进制配色、拖拽磁吸居中、路书 CP 定位与原地重命名、全屏预览、`rightRail`/`tempPill`/`timePill`/`locationStamp` 新版式）。
- **零内联事件改造（MV3 CSP 安全）**：将 `index.html`、`sticker-web.js` 与 `static/sticker-ui.js` 全面重构为 `addEventListener` / 事件委托，消除全部内联事件属性与内联脚本。
- **合入 Strava Chrome MV3 扩展（`extension/`）**：支持 Strava 活动页与路线页 Shadow DOM 页内直出贴纸卡、同源取数（11 路 Streams + `export_gpx` 兜底 + 路线 `#__NEXT_DATA__`）、三源逆地理编码代理与独立工作室 Tab 联动；由 `scripts/sync-extension.mjs` 从 `static/` 与根目录自动单向同步。
- **合入小红书运动透明贴图小工具（`minitool/`）**：迁入离线 H5 照片/短视频透明贴图合成与品牌水印小工具，新增 `scripts/build-minitool.mjs` 与 `scripts/minitool-selftest.mjs` 自动校验 CSP、ES2017 兼容性、ZIP 根目录结构与体积预算。
- **跨仓同步与 CI/CD**：新增 `scripts/sync-core.mjs`（与 `strava-panel/www/` 核对/同步共享内核）、`.github/workflows/test.yml`（全量 6 项自测）与 `.github/workflows/build-release.yml`（`v*` Tag 自动构建扩展与小工具 zip 并发布 Release），同时保留 `.github/workflows/deploy-pages.yml` 对 `https://shiyangyu.com/sport-sticker/` 的完整兼容。

---

## v1.0.0 (2026-12-03)

- 初始发布独立纯静态版 **SportSticker Studio**（纯浏览器本地 `.fit` / `.gpx` 解析、赛段裁切与透明 PNG / 照片合成导出），上线 GitHub Pages。
