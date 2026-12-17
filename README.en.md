# SportSticker Studio

[![GitHub Pages](https://img.shields.io/badge/Demo-Online%20Pages-ff5a1a)](https://shiyangyu.com/sport-sticker/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![Browser Local](https://img.shields.io/badge/Privacy-100%25%20Browser%20Local-0f9488)](#)

> **All Sports · Zero Setup · No Login · 100% Local in Browser**
>
> Unified repository for the **SportSticker Studio Web App**, the **Strava Chrome MV3 Browser Extension**, and the **Xiaohongshu Transparent Sticker Minitool**. Works for cycling, running, trail running, hiking, walking, swimming, and more — all parsing, cropping, rendering, and media composition run locally on your device.

👉 **Try Online**: **[https://shiyangyu.com/sport-sticker/](https://shiyangyu.com/sport-sticker/)** ([中文说明](./README.md) · [CHANGELOG](./CHANGELOG.md))

<p align="center">
  <img alt="SportSticker Studio Desktop" src="docs/screenshots/sticker-studio-desktop.png" width="560">
  <img alt="SportSticker Studio Mobile Photo Overlay" src="docs/screenshots/sticker-studio-mobile.png" width="210">
  <br>
  <sub>Left: Desktop workbench (21 layouts · 14 fonts · elevation gradient) · Right: Mobile photo overlay & quick export</sub>
</p>

## 📦 Repository Architecture (Single Source of Truth)

The root web app and `static/` act as the canonical source of truth shared across targets:

```text
sport-sticker/
├── index.html / sticker-web.*      # 1. Standalone Web Studio (GitHub Pages root)
├── static/                         # Shared core (fit.js / gpx.js / sticker.js / sticker-ui.js / trackmap.js)
├── extension/                      # 2. Strava Chrome MV3 Extension
│   ├── manifest.json               #    Uses only `storage` permission; version synced from VERSION
│   ├── background.js               #    Reverse geocoding proxy, photo CORS fetch, session handoff
│   ├── content-strava.js           #    In-page Shadow DOM sticker card on Strava activity & route pages
│   ├── ext-bridge.js               #    Studio Tab session hydration & activity photo strip
│   ├── shared/                     #    [Synced from static/ via scripts/sync-extension.mjs]
│   └── studio/                     #    [Synced from root Web Studio via scripts/sync-extension.mjs]
├── minitool/                       # 3. Xiaohongshu Offline H5 Minitool
│   ├── src/                        #    Photo & short-video sticker compositor, MP4 muxer, watermark
│   └── scripts/pack.mjs            #    CSP & ES2017 audit + zip packager
├── scripts/                        # Sync, packaging & selftest suites
├── VERSION                         # Single version source (3.3.0)
└── .github/workflows/              # Pages deployment, CI tests, Extension & Minitool Release builds
```

## 🛠️ Local Preview, Build & Testing

```bash
# 1. Preview standalone web app locally
python -m http.server 8080

# 2. Sync shared core & build packages into dist/
npm run sync:extension
npm run build:extension
npm run build:minitool

# 3. Run full test suite
npm install fit-file-parser --no-save
npm test
```

## 🔄 Core Sync with `strava-panel`

[techysy/strava-panel](https://github.com/techysy/strava-panel) shares the same core modules (`fit.js`, `gpx.js`, `sticker.js`, `sticker-ui.js`, `trackmap.js`) in its embedded `www/` panel. Use `scripts/sync-core.mjs` to inspect or explicitly sync across repositories without divergence:

```bash
node scripts/sync-core.mjs --check ../strava-panel
node scripts/sync-core.mjs --push  ../strava-panel
```

## License & Disclaimer

MIT

> Disclaimer: This is an independent open-source tool and is not affiliated with, endorsed by, or sponsored by Strava, Inc. or Xiaohongshu.
