#!/usr/bin/env node
/**
 * 共享内核双向对照/显式同步工具（sport-sticker/static/ <-> strava-panel/www/）
 *
 * 约定：
 *   - 整合完成后，sport-sticker/static/ 为透明贴图核心与多端工作室的单一事实来源。
 *   - 默认仅做只读一致性检查（--check），绝不静默改动相邻仓库。
 *
 * 用法：
 *   node scripts/sync-core.mjs --check [../strava-panel]
 *   node scripts/sync-core.mjs --pull  [../strava-panel]   # 从 strava-panel/www 拉取到 static/
 *   node scripts/sync-core.mjs --push  [../strava-panel]   # 推送 static/ 到 strava-panel/www（需显式指定）
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const staticDir = path.join(rootDir, 'static');

const CORE_FILES = [
  'fit.js',
  'gpx.js',
  'sticker.js',
  'sticker-ui.js',
  'trackmap.js',
  'leaflet.js',
  'leaflet.css',
  'favicon.svg',
];

const args = process.argv.slice(2);
const mode = args.includes('--pull') ? 'pull' : args.includes('--push') ? 'push' : 'check';
const targetArg = args.find(a => !a.startsWith('--'));
const panelDir = path.resolve(rootDir, targetArg || '../strava-panel');
const panelWwwDir = path.join(panelDir, 'www');

if (!fs.existsSync(panelWwwDir)) {
  console.log(`strava-panel/www not found at ${panelWwwDir}; skip core check.`);
  process.exit(0);
}

const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 12);

let diffCount = 0;
for (const file of CORE_FILES) {
  const localFile = path.join(staticDir, file);
  const remoteFile = path.join(panelWwwDir, file);
  const hasLocal = fs.existsSync(localFile);
  const hasRemote = fs.existsSync(remoteFile);
  const same = hasLocal && hasRemote && fs.readFileSync(localFile).equals(fs.readFileSync(remoteFile));

  if (mode === 'check') {
    const lTag = hasLocal ? sha(localFile) : 'missing';
    const rTag = hasRemote ? sha(remoteFile) : 'missing';
    console.log(`${same ? 'OK  ' : 'DIFF'} ${file.padEnd(16)} static=${lTag} strava-panel/www=${rTag}`);
    if (!same) diffCount++;
  } else if (mode === 'pull') {
    if (!hasRemote) {
      console.error(`Missing remote file: ${remoteFile}`);
      process.exit(1);
    }
    if (!same) {
      fs.copyFileSync(remoteFile, localFile);
      console.log(`PULLED ${file} <- ${remoteFile}`);
      diffCount++;
    }
  } else if (mode === 'push') {
    if (!hasLocal) {
      console.error(`Missing local file: ${localFile}`);
      process.exit(1);
    }
    if (!same) {
      fs.copyFileSync(localFile, remoteFile);
      console.log(`PUSHED ${file} -> ${remoteFile}`);
      diffCount++;
    }
  }
}

if (mode === 'check') {
  console.log(diffCount ? `\n${diffCount} file(s) differ.` : '\nAll shared core files match strava-panel/www.');
  process.exit(diffCount ? 1 : 0);
} else {
  console.log(`Done (${mode}): ${diffCount} file(s) updated.`);
}
