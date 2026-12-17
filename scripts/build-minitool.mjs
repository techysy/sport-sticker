#!/usr/bin/env node
/**
 * 构建并校验小红书小工具产物：
 *   1. 调用 minitool/scripts/pack.mjs 生成 minitool/dist/ 与 minitool/sport-sticker-minitool.zip
 *   2. 执行体积与文本审计（<=10MiB 上限 / <=2MiB 建议，单文本 <=2MiB，合计 <=5MiB）
 *   3. --zip 时同步复制版本化 zip 到 dist/sport-sticker-minitool-v<VERSION>.zip
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const mtDir = path.join(rootDir, 'minitool');
const mtDistDir = path.join(mtDir, 'dist');
const mtZipPath = path.join(mtDir, 'sport-sticker-minitool.zip');

const MIB = 1024 * 1024;
const ZIP_LIMIT = 10 * MIB;
const ZIP_RECOMMENDED = 2 * MIB;
const TEXT_FILE_WARNING = 2 * MIB;
const TEXT_TOTAL_WARNING = 5 * MIB;
const TEXT_SUFFIXES = new Set(['.html', '.css', '.js', '.json']);

execFileSync(process.execPath, [path.join(mtDir, 'scripts', 'pack.mjs')], {
  cwd: mtDir,
  stdio: 'inherit',
});

// 审计产物目录体积与文本大小
let textTotal = 0;
const warnings = [];
for (const name of fs.readdirSync(mtDistDir)) {
  const full = path.join(mtDistDir, name);
  if (!fs.statSync(full).isFile()) continue;
  if (!TEXT_SUFFIXES.has(path.extname(name).toLowerCase())) continue;
  const size = fs.statSync(full).size;
  textTotal += size;
  if (size > TEXT_FILE_WARNING) {
    warnings.push(`${name}: text size ${(size / MIB).toFixed(2)} MiB > 2 MiB`);
  }
}
if (textTotal > TEXT_TOTAL_WARNING) {
  warnings.push(`total text size ${(textTotal / MIB).toFixed(2)} MiB > 5 MiB`);
}

const zipSize = fs.statSync(mtZipPath).size;
if (zipSize > ZIP_LIMIT) {
  console.error(`ERROR: minitool zip ${(zipSize / MIB).toFixed(2)} MiB exceeds 10 MiB limit`);
  process.exit(1);
}
if (zipSize > ZIP_RECOMMENDED) {
  warnings.push(`zip size ${(zipSize / MIB).toFixed(2)} MiB > 2 MiB recommended`);
}
for (const w of warnings) console.warn(`WARN: ${w}`);

const verFile = path.join(rootDir, 'VERSION');
let version = '3.3.0';
if (fs.existsSync(verFile)) {
  const v = fs.readFileSync(verFile, 'utf8').trim();
  if (/^\d+\.\d+\.\d+/.test(v)) version = v;
}

if (process.argv.includes('--zip')) {
  const distDir = path.join(rootDir, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  const versionedZip = path.join(distDir, `sport-sticker-minitool-v${version}.zip`);
  fs.copyFileSync(mtZipPath, versionedZip);
  console.log(`Packaged Minitool zip: ${versionedZip} (${(zipSize / 1024).toFixed(1)} KB)`);
}
