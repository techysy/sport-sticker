# RideSticker Studio

[![GitHub Pages](https://img.shields.io/badge/Demo-Online%20Pages-ff5a1a)](https://shiyangyu.com/ride-sticker/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![Browser Local](https://img.shields.io/badge/Privacy-100%25%20Browser%20Local-0f9488)](#)

> **Zero Setup · No Login · No API Keys · 100% Local in Browser**
>
> Drop local `.fit` or `.gpx` workout files right in your browser, crop any climb or segment with recalculated telemetry, and export true transparent Alpha PNG overlays or photo composites. Files and photos never leave your device.

👉 **Try Online**: **[https://shiyangyu.com/ride-sticker/](https://shiyangyu.com/ride-sticker/)** ([中文说明](./README.md))

<p align="center">
  <img alt="RideSticker Studio Desktop" src="docs/screenshots/sticker-studio-desktop.png" width="560">
  <img alt="RideSticker Studio Mobile Photo Overlay" src="docs/screenshots/sticker-studio-mobile.png" width="210">
  <br>
  <sub>Left: Desktop workbench (17 layouts · 14 fonts · elevation gradient) · Right: Mobile photo overlay & quick export</sub>
</p>

## ✨ Features

- 🔒 **Zero Credentials Required**: No API keys, OAuth login, or server needed — open the page, drop a `.fit` / `.gpx` file (or click **Try Sample Ride**), and export immediately
- 🎨 **17 Layouts × 14 Font Stacks × Custom Route Colors**: Frosted Card, Magazine Poster, Climb Profile, HUD Telemetry, Receipt, Classic Stack, and more; elevation-gradient or custom hex colors with magnetic center-snapping
- ✂️ **Interactive Segment Crop & Elevation Calibration**: Drag `S`/`E` handles on the Leaflet map or range sliders to isolate any segment with recalculated distance, elevation gain, speed/pace, power, HR, and route checkpoints; includes tunnel/offset elevation calibration
- 🖼️ **True Alpha PNG & Photo Composite Export**: Export `1x / 2x / 3x` transparent PNGs or composite onto photos (`Original / 9:16 / 3:4 / 4:5 / 1:1 / 16:9`)
- 📱 **Desktop, iPad & iOS Safari Ready**: Responsive desktop/iPad/mobile layouts (`100dvh`), sticky mobile preview, segmented drawers, two-finger pinch-to-zoom, Safari save/share preview sheet, Apple font fallbacks, and canvas memory clamping for large iPhone photos

## 🛠️ Local Preview

```bash
python -m http.server 8080
```

## 🔗 Related

- Looking for full activity sync, riding dashboard, and AI training coach? See [techysy/strava-panel](https://github.com/techysy/strava-panel).

## License & Disclaimer

MIT

> Disclaimer: This is an independent open-source tool and is not affiliated with, endorsed by, or sponsored by Strava, Inc.
