# SportSticker Studio · 透明运动数据贴图

[![GitHub Pages](https://img.shields.io/badge/Demo-Online%20Pages-ff5a1a)](https://shiyangyu.com/sport-sticker/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![Browser Local](https://img.shields.io/badge/Privacy-100%25%20Browser%20Local-0f9488)](#)

> **全运动支持 · 零门槛 · 免登录 · 免 API 凭据 · 纯浏览器本地处理**
>
> 支持**骑行、跑步、越野跑、徒步登山、健走、游泳**等全运动类型！直接在浏览器中导入本地 `.fit` 或 `.gpx` 文件，精细裁切任意赛段并自动适配均速/配速与踏频/步频单位，一键导出真透明 Alpha PNG 贴图，或直接与照片合成保存。所有解析与渲染 100% 在本地浏览器完成，轨迹文件与照片永不上传任何服务器。

👉 **立即在线使用**：**[https://shiyangyu.com/sport-sticker/](https://shiyangyu.com/sport-sticker/)**（[English README](./README.en.md)）

<p align="center">
  <img alt="SportSticker Studio 桌面端工作台" src="docs/screenshots/sticker-studio-desktop.png" width="560">
  <img alt="SportSticker Studio 手机端照片合成" src="docs/screenshots/sticker-studio-mobile.png" width="210">
  <br>
  <sub>左：桌面端工作台（17 套版式 · 14 套字体 · 海拔渐变轨迹） · 右：手机端照片叠加合成与底部快捷导出</sub>
</p>

## ✨ 核心特性

- 🏃 **全运动类型自适应**：自动识别 FIT / GPX 中的运动类型（骑行 / 跑步 / 越野 / 徒步 / 健走 / 游泳），渲染对应运动图标，跑步/徒步自动切换配速（`/km`）与步频（`spm`），骑行展示均速（`km/h`）与踏频（`rpm`）· 功率（`W`）
- 🔒 **免凭据零门槛**：无需注册、无需 Strava API 凭据或 OAuth 授权、无需安装后端，打开网页拖入 `.fit` / `.gpx` 文件（或点击「试一试示例路线」）即可使用
- 🎨 **17 套版式 × 14 套字体 × 自定义轨迹色**：包含磨砂玻璃卡、杂志海报、爬坡剖面、HUD 遥测、经典竖卡、小票清单等 17 套版式；支持海拔渐变色或任意十六进制取色，支持单指拖拽磁吸居中与文字/轨迹独立微调
- ✂️ **赛段精细裁切与海拔校准**：内置 Leaflet 地图（浅色 / 街道 / 卫星三底图），拖动 `S`/`E` 端点或双滑块截取任意爬坡与独立赛段，实时重算距离、爬升、均速/配速、功率、心率与路书 CP 点；支持隧道尖峰插值校准与手动爬升覆盖
- 🖼️ **真透明 Alpha PNG & 照片合成**：支持 `1x / 2x / 3x` 真透明底 PNG 导出，或本地选照片并切换 `原图 / 9:16 / 3:4 / 4:5 / 1:1 / 16:9` 画幅直接合成导出
- 📱 **深度适配手机与 iPad / Safari**：
  - 桌面与 iPad 横屏双栏并排；iPad 竖屏与手机竖屏采用「顶部吸顶预览 + 分段控制抽屉 + 底部固定导出栏」，手机横屏自动切换左右双栏
  - 放大触控热区、支持预览区双指捏合缩放与 `.fit` 文件选择器 iOS 兼容放开
  - iOS / iPadOS Safari 自动弹出图片保存与系统分享窗（支持长按「存储图像」进相册），并内置大照片像素与内存上限保护防止 Safari 崩溃

## 🛠️ 本地运行

纯静态网页，任意静态服务器即可运行：

```bash
python -m http.server 8080
# 或 npx serve .
```

然后访问 `http://localhost:8080`。

## 🔗 相关项目

- 需要 Strava API 自动同步、骑行统计面板、训练日历与 AI 教练？查看主面板项目：[techysy/strava-panel](https://github.com/techysy/strava-panel)（本工具与其共享核心 FIT / GPX 解析与 Canvas 2D 贴图渲染模块）。

## License & Disclaimer

MIT

> 声明：本项目为独立开源工具，与 Strava, Inc. 无任何隶属、赞助或官方合作关系。
