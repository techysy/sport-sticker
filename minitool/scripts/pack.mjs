#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const srcDir = path.join(rootDir, 'src');
const distDir = path.join(rootDir, 'dist');
const zipPath = path.join(rootDir, 'sport-sticker-minitool.zip');

const ALLOWED_EXTS = new Set([
  '.html', '.css', '.js', '.json',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg',
  '.woff', '.woff2'
]);

const FORBIDDEN_PATTERNS = [
  { name: 'external_url', re: /https?:\/\//i },
  { name: 'inline_script', re: /<script(?![^>]*\bsrc=)[^>]*>/i },
  { name: 'inline_event_handler', re: /\son(click|input|change|load|submit|touchstart|pointerdown)=/i },
  { name: 'module_script', re: /type\s*=\s*["']module["']/i },
  { name: 'fetch_call', re: /\bfetch\s*\(/ },
  { name: 'xhr_call', re: /\bXMLHttpRequest\b/ },
  { name: 'eval_call', re: /\beval\s*\(|new\s+Function\s*\(/ },
  { name: 'download_attr', re: /\bdownload\b/i },
  { name: 'web_storage', re: /\b(localStorage|sessionStorage|indexedDB)\b/ },
  { name: 'optional_chaining_or_nullish', re: /\?\.|\?\?/ }
];

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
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
      if (item.isDirectory()) {
        walk(full);
      } else if (item.isFile()) {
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

function main() {
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });

  const copied = [];
  for (const name of fs.readdirSync(srcDir)) {
    const ext = path.extname(name).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      throw new Error(`Disallowed file type in src/: ${name}`);
    }
    const srcFile = path.join(srcDir, name);
    const dstFile = path.join(distDir, name);
    const content = fs.readFileSync(srcFile, 'utf8');
    for (const rule of FORBIDDEN_PATTERNS) {
      if (rule.re.test(content)) {
        throw new Error(`Forbidden pattern "${rule.name}" matched in ${name}`);
      }
    }
    fs.copyFileSync(srcFile, dstFile);
    copied.push(name);
  }

  if (!copied.includes('index.html')) {
    throw new Error('Missing index.html in dist root');
  }

  createZipFromDir(distDir, zipPath);
  const stat = fs.statSync(zipPath);
  console.log(`Built dist/ (${copied.length} files): ${copied.join(', ')}`);
  console.log(`Packed ${path.basename(zipPath)} (${(stat.size / 1024).toFixed(2)} KiB)`);
}

main();
