#!/usr/bin/env node
/**
 * 单向同步共享内核与独立工作室源码到 extension/：
 *   static/{fit,gpx,sticker}.js                  -> extension/shared/
 *   {index.html,sticker-icon.svg,sticker-web.*} + static/* -> extension/studio/ (+ ext-bridge.js)
 *   VERSION                                      -> extension/manifest.json & package.json
 *
 * 用法：
 *   node scripts/sync-extension.mjs          # 仅同步文件与版本号
 *   node scripts/sync-extension.mjs --zip    # 同步并打包 dist/sportsticker-strava-extension-v<ver>.zip
 *   node scripts/sync-extension.mjs --check  # 只校验一致性，不修改文件
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const staticDir = path.join(rootDir, 'static');
const extDir = path.join(rootDir, 'extension');
const extSharedDir = path.join(extDir, 'shared');
const extStudioDir = path.join(extDir, 'studio');
const extStudioStaticDir = path.join(extStudioDir, 'static');

const CONTENT_SHARED = ['fit.js', 'gpx.js', 'sticker.js'];
const STUDIO_ROOT_FILES = ['sticker-icon.svg', 'sticker-web.css', 'sticker-web.js'];
const STUDIO_STATIC_FILES = [
  'favicon.svg',
  'leaflet.css',
  'leaflet.js',
  'trackmap.js',
  'fit.js',
  'gpx.js',
  'sticker.js',
  'sticker-ui.js',
];

const INLINE_EV_RE = /\son(?:click|input|change|mousedown|mouseup|pointerdown|pointerup|keydown|keyup|submit|mouseover|mouseout|focus|blur|load|error)\s*=/i;

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZipFromDir(sourceDir, outFile) {
  const entries = [];
  function walk(dir) {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, item.name);
      if (item.isDirectory()) walk(full);
      else if (item.isFile()) {
        const rel = path.relative(sourceDir, full).split(path.sep).join('/');
        entries.push({ rel, data: fs.readFileSync(full) });
      }
    }
  }
  walk(sourceDir);
  entries.sort((a, b) => a.rel.localeCompare(b.rel));

  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.rel, 'utf8');
    const raw = entry.data;
    const compressed = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = compressed.length < raw.length;
    const payload = useDeflate ? compressed : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0x5421, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localChunks.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5421, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralSize = centralChunks.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.writeFileSync(outFile, Buffer.concat([...localChunks, ...centralChunks, eocd]));
}

const checkOnly = process.argv.includes('--check');
const rawHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
if (INLINE_EV_RE.test(rawHtml)) {
  console.error('ERROR: index.html contains inline event attributes forbidden by MV3 CSP.');
  process.exit(1);
}
if (/<script(?![^>]*\bsrc=)/i.test(rawHtml)) {
  console.error('ERROR: index.html contains inline <script> forbidden by MV3 CSP.');
  process.exit(1);
}
const bridgeTag = '<script src="../ext-bridge.js"></script>';
const studioHtml = rawHtml.includes(bridgeTag)
  ? rawHtml
  : rawHtml.replace('</body>', `${bridgeTag}\n</body>`);

const verFile = path.join(rootDir, 'VERSION');
let version = '3.3.0';
if (fs.existsSync(verFile)) {
  const v = fs.readFileSync(verFile, 'utf8').trim();
  if (/^\d+\.\d+\.\d+/.test(v)) version = v;
}

if (checkOnly) {
  const mismatches = [];
  for (const file of CONTENT_SHARED) {
    const src = path.join(staticDir, file);
    const dst = path.join(extSharedDir, file);
    if (!fs.existsSync(dst) || !fs.readFileSync(src).equals(fs.readFileSync(dst))) {
      mismatches.push(`extension/shared/${file}`);
    }
  }
  for (const file of STUDIO_ROOT_FILES) {
    const src = path.join(rootDir, file);
    const dst = path.join(extStudioDir, file);
    if (!fs.existsSync(dst) || !fs.readFileSync(src).equals(fs.readFileSync(dst))) {
      mismatches.push(`extension/studio/${file}`);
    }
  }
  for (const file of STUDIO_STATIC_FILES) {
    const src = path.join(staticDir, file);
    const dst = path.join(extStudioStaticDir, file);
    if (!fs.existsSync(dst) || !fs.readFileSync(src).equals(fs.readFileSync(dst))) {
      mismatches.push(`extension/studio/static/${file}`);
    }
  }
  const curStudioHtmlPath = path.join(extStudioDir, 'index.html');
  if (!fs.existsSync(curStudioHtmlPath) || fs.readFileSync(curStudioHtmlPath, 'utf8') !== studioHtml) {
    mismatches.push('extension/studio/index.html');
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
  if (manifest.version !== version) {
    mismatches.push(`extension/manifest.json (${manifest.version} != ${version})`);
  }
  if (mismatches.length) {
    console.error('Out-of-sync extension files:', mismatches.join(', '));
    process.exit(1);
  }
  console.log(`Extension sync check passed (${CONTENT_SHARED.length} shared, ${STUDIO_ROOT_FILES.length + STUDIO_STATIC_FILES.length + 1} studio) [v${version}]`);
  process.exit(0);
}

// 1. 同步内容脚本纯逻辑模块到 extension/shared/
fs.mkdirSync(extSharedDir, { recursive: true });
for (const file of CONTENT_SHARED) {
  fs.copyFileSync(path.join(staticDir, file), path.join(extSharedDir, file));
}

// 2. 同步独立工作室到 extension/studio/ 并注入 ../ext-bridge.js
fs.mkdirSync(extStudioStaticDir, { recursive: true });
for (const file of STUDIO_ROOT_FILES) {
  fs.copyFileSync(path.join(rootDir, file), path.join(extStudioDir, file));
}
for (const file of STUDIO_STATIC_FILES) {
  fs.copyFileSync(path.join(staticDir, file), path.join(extStudioStaticDir, file));
}
fs.writeFileSync(path.join(extStudioDir, 'index.html'), studioHtml, 'utf8');

// 3. 对齐版本号 VERSION -> extension/manifest.json & package.json
const manifestPath = path.join(extDir, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
if (manifest.version !== version) {
  manifest.version = version;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}
const pkgPath = path.join(rootDir, 'package.json');
if (fs.existsSync(pkgPath)) {
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  if (pkg.version !== version) {
    pkg.version = version;
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
  }
}

console.log(`Synced extension/shared (${CONTENT_SHARED.length}) & extension/studio (${STUDIO_ROOT_FILES.length + STUDIO_STATIC_FILES.length + 1}) [v${version}]`);

// 4. 可选打包 zip 到 dist/（已 gitignore）
if (process.argv.includes('--zip')) {
  const distDir = path.join(rootDir, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  const zipPath = path.join(distDir, `sportsticker-strava-extension-v${version}.zip`);
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  createZipFromDir(extDir, zipPath);
  const sizeKb = (fs.statSync(zipPath).size / 1024).toFixed(1);
  console.log(`Packaged Chrome extension zip: ${zipPath} (${sizeKb} KB)`);
}
