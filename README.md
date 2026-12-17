# SportSticker Studio · 运动透明贴图多端工作台

[![GitHub Pages](https://img.shields.io/badge/Demo-Online%20Pages-ff5a1a)](https://shiyangyu.com/sport-sticker/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![Browser Local](https://img.shields.io/badge/Privacy-100%25%20Browser%20Local-0f9488)](#)

> **全运动支持 · 零门槛 · 免登录 · 100% 本地处理**
>
> 统一维护 **独立纯静态贴图网页版**、**Strava Chrome MV3 浏览器扩展** 与 **小红书运动透明贴图小工具**。支持骑行、跑步、越野跑、徒步登山、健走、游泳等全运动类型，解析、裁切、渲染与音视频合成全部在本地完成。

👉 **在线网页版**：**[https://shiyangyu.com/sport-sticker/](https://shiyangyu.com/sport-sticker/)**（[English README](./README.en.md) · [更新日志](./CHANGELOG.md)）

<p align="center">
  <img alt="SportSticker Studio 桌面端工作台" src="docs/screenshots/sticker-studio-desktop.png" width="560">
  <img alt="SportSticker Studio 手机端照片合成" src="docs/screenshots/sticker-studio-mobile.png" width="210">
  <br>
  <sub>左：桌面端工作台（21 套版式 · 14 套字体 · 海拔渐变轨迹） · 右：手机端照片叠加合成与底部快捷导出</sub>
</p>

## 📦 仓库多端形态与目录架构

本仓库以根目录与 `static/` 作为贴图与轨迹解析内核的**单一事实来源（Single Source of Truth）**，统一驱动三个端：

```text
sport-sticker/
├── index.html / sticker-web.*      # 1. 独立纯静态网页版（GitHub Pages 根目录）
├── static/                         # 共享内核（fit.js / gpx.js / sticker.js / sticker-ui.js / trackmap.js）
├── extension/                      # 2. Strava Chrome MV3 浏览器扩展
│   ├── manifest.json               #    仅声明 storage 权限（版本号与根目录 VERSION 对齐）
│   ├── background.js               #    三源逆地理编码、跨域图片转 dataURL、Session 传递
│   ├── content-strava.js           #    Strava 活动/路线页 Shadow DOM 直出贴纸卡
│   ├── ext-bridge.js               #    独立工作室 Tab 桥接与活动配图试贴栏
│   ├── shared/                     #    [由 scripts/sync-extension.mjs 从 static/ 单向同步]
│   └── studio/                     #    [由 scripts/sync-extension.mjs 从根目录网页版同步并注入桥接]
├── minitool/                       # 3. 小红书运动透明贴图合成小工具（离线 H5）
│   ├── src/                        #    照片/短视频贴纸合成、MP4 混流、品牌水印、xhs.miniTool 导出
│   ├── scripts/pack.mjs            #    CSP / ES2017 合规扫描与离线包构建
│   └── README.md                   #    小工具功能说明
├── scripts/                        # 同步、打包与自动化自测套件
├── VERSION                         # 统一版本号（如 3.3.0）
└── .github/workflows/              # Pages 部署、CI 全量自测、扩展与小工具 Release 打包
```

### 核心特性一览

1. **独立网页版（GitHub Pages 根路径）**
   - 免凭据导入 `.fit` / `.gpx`，支持 Leaflet 三底图 `S/E` 裁切、海拔校准与手动爬升覆盖、路书 CP 打卡点定位与原地重命名
   - **21 套版式 × 14 套字体 × 海拔渐变/自定义 Hex 轨迹色**，含磨砂玻璃卡、爬坡剖面、右侧竖排、温度/时间胶囊、地点印章等
   - 支持 `1x / 2x / 3x` 真透明 Alpha PNG 导出，以及 `原图 / 9:16 / 3:4 / 4:5 / 1:1 / 16:9` 照片合成；深度适配手机、iPad 与 iOS Safari
2. **Strava Chrome MV3 浏览器扩展（`extension/`）**
   - **零内联事件（MV3 CSP 安全）**，无需 OAuth 凭据即可读取本人与他人的 Strava 活动（`/activities/:id`）及路线（`/routes/:id`）
   - 页内 Shadow DOM 折叠直出贴纸卡 + 一键打开完整扩展工作室 Tab（自动带入活动配图与逆地理编码地点）
3. **小红书运动透明贴图小工具（`minitool/`）**
   - 离线 H5 容器规范实现：支持照片与 10s/15s 短视频底图叠加透明运动贴图（含音频保留与 H.264/AAC MP4 混流）
   - 支持非透明贴图去黑/去白底、投影/描边、品牌 Logo 水印（单枚角标 / 全图斜铺），一键保存到相册或唤起小红书图文/视频发布页

## 🛠️ 本地运行、构建与测试

### 1. 预览独立网页版

```bash
python -m http.server 8080
# 访问 http://localhost:8080
```

### 2. 同步与构建产包

```bash
# 同步 static/ 与根目录网页源码到 extension/（扩展改动或内核更新后执行）
npm run sync:extension

# 打包 Chrome MV3 扩展 zip -> dist/sportsticker-strava-extension-v<VERSION>.zip
npm run build:extension

# 构建并审计小红书小工具 zip -> minitool/dist/ 与 dist/sport-sticker-minitool-v<VERSION>.zip
npm run build:minitool

# 一次构建全部产物
npm run build
```

> 小红书小工具本地调试可在 `minitool/` 目录运行 `npm run build` 生成 `minitool/dist/`，再使用 `redapp dev` 启动创服平台本地模拟器；正式提交前需在创服平台模拟器及 Android / iOS 真机扫码验证。

### 3. 运行全量自测

```bash
# 首次运行 FIT 独立裁判自测前需安装测试期 devDependency：
npm install fit-file-parser --no-save

# 运行全部 6 项自测（UI/独立站、GPX、Sticker 渲染、Chrome 扩展、小红书小工具、FIT 解析）
npm test
```

## 🔄 与 `strava-panel` 的共享内核同步说明

主面板项目 [techysy/strava-panel](https://github.com/techysy/strava-panel) 在其内嵌面板页面（`www/`）仍复用同款贴图核心文件（`fit.js`、`gpx.js`、`sticker.js`、`sticker-ui.js`、`trackmap.js`、`leaflet.*`、`favicon.svg`）。为避免双份分叉：

- 本仓库 `static/` 为贴图与轨迹核心的**主维护源**；
- 可使用 `scripts/sync-core.mjs` 做只读一致性核对或显式同步：

```bash
node scripts/sync-core.mjs --check ../strava-panel   # 只读比对 sha256
node scripts/sync-core.mjs --push  ../strava-panel   # 显式将 static/ 同步至 strava-panel/www/
```

## License & Disclaimer

MIT

> 声明：本项目为独立开源工具，与 Strava, Inc. 及小红书无任何隶属、赞助或官方合作关系。
