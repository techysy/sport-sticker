/* ============================================================================
 * 小红书小工具（minitool/）构建与合规自动化自测
 * 用法：node scripts/minitool-selftest.mjs
 * 覆盖：语法校验 / CSP 与禁用 API 静态扫描 / 经典脚本与 ES2017 校验 /
 *       打包产物结构（index.html 在 zip 根）与体积预算 / 资源引用闭合
 * ==========================================================================*/
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const mtDir = path.join(rootDir, 'minitool');
const srcDir = path.join(mtDir, 'src');
const distDir = path.join(mtDir, 'dist');
const zipPath = path.join(mtDir, 'sport-sticker-minitool.zip');

let pass = 0;
let fail = 0;
function ok(cond, msg, extra) {
  if (cond) {
    pass++;
    console.log('  PASS ' + msg);
  } else {
    fail++;
    console.log('  FAIL ' + msg + (extra !== undefined ? ' -> ' + JSON.stringify(extra) : ''));
  }
}

console.log('\n[1] 执行 minitool 打包与体积审计');
{
  let buildErr = null;
  try {
    execFileSync(process.execPath, [path.join(rootDir, 'scripts', 'build-minitool.mjs')], {
      cwd: rootDir,
      stdio: 'pipe',
    });
  } catch (e) {
    buildErr = e.stderr ? e.stderr.toString() : e.message;
  }
  ok(!buildErr, 'minitool 构建与体积审计脚本执行成功', buildErr);
  ok(fs.existsSync(distDir) && fs.existsSync(zipPath), 'minitool/dist/ 与 sport-sticker-minitool.zip 已生成');
}

console.log('\n[2] 源码语法、CSP 禁令与 ES2017 兼容性静态扫描');
{
  const reqFiles = ['index.html', 'style.css', 'demo.js', 'mp4-muxer.js', 'video-engine.js', 'app.js'];
  const missing = reqFiles.filter(f => !fs.existsSync(path.join(srcDir, f)));
  ok(!missing.length, `minitool/src 必需文件全部就绪 (${reqFiles.length} 项)`, missing);

  for (const f of reqFiles.filter(n => n.endsWith('.js'))) {
    execFileSync(process.execPath, ['--check', path.join(srcDir, f)]);
  }
  ok(true, 'minitool/src 所有 JS 文件 node --check 语法通过');

  const inlineEvRe = /\son(?:click|input|change|mousedown|mouseup|pointerdown|pointerup|touchstart|touchend|keydown|keyup|submit|mouseover|mouseout|focus|blur|load|error)\s*=/i;
  const forbidden = [
    { name: 'external_url', re: /https?:\/\//i },
    { name: 'inline_script', re: /<script(?![^>]*\bsrc=)[^>]*>/i },
    { name: 'inline_event_handler', re: inlineEvRe },
    { name: 'module_script', re: /type\s*=\s*["']module["']/i },
    { name: 'fetch_call', re: /\bfetch\s*\(/ },
    { name: 'xhr_call', re: /\bXMLHttpRequest\b/ },
    { name: 'eval_call', re: /\beval\s*\(|new\s+Function\s*\(/ },
    { name: 'download_attr', re: /\bdownload\b/i },
    { name: 'web_storage', re: /\b(localStorage|sessionStorage|indexedDB)\b/ },
    { name: 'optional_chaining_or_nullish', re: /\?\.|\?\?/ },
  ];

  const hits = [];
  for (const name of fs.readdirSync(distDir)) {
    const content = fs.readFileSync(path.join(distDir, name), 'utf8');
    for (const rule of forbidden) {
      if (rule.re.test(content)) hits.push(`${name}:${rule.name}`);
    }
  }
  ok(hits.length === 0, 'minitool/dist 全文件无外链、无内联脚本/事件、无禁用 Web API 或 ES2020+ 语法', hits);
}

console.log('\n[3] 入口 HTML 模板、资源引用闭合与 ZIP 结构校验');
{
  const html = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  ok(/^<!DOCTYPE html>/i.test(html.trim()), 'index.html 声明 <!DOCTYPE html>');
  ok(html.includes('viewport-fit=cover'), 'viewport 包含 viewport-fit=cover');
  ok(!/<base\b/i.test(html) && !/<iframe\b/i.test(html), '无 <base> 或 <iframe> 标签');

  const refs = [
    ...[...html.matchAll(/<link[^>]+href=["']([^"']+)["']/gi)].map(m => m[1]),
    ...[...html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map(m => m[1]),
  ];
  const missingRefs = refs
    .map(r => r.replace(/^\.\//, ''))
    .filter(r => !fs.existsSync(path.join(distDir, r)));
  ok(refs.length > 0 && missingRefs.length === 0, `index.html 引用的本地资源 (${refs.length} 项) 全部存在于产物目录`, missingRefs);

  const scriptOrder = [...html.matchAll(/<script[^>]+src=["']\.\/([^"']+)["']/gi)].map(m => m[1]);
  ok(
    scriptOrder.indexOf('demo.js') >= 0
    && scriptOrder.indexOf('mp4-muxer.js') > scriptOrder.indexOf('demo.js')
    && scriptOrder.indexOf('video-engine.js') > scriptOrder.indexOf('mp4-muxer.js')
    && scriptOrder.indexOf('app.js') > scriptOrder.indexOf('video-engine.js'),
    '脚本加载顺序正确 (demo -> mp4-muxer -> video-engine -> app)',
    scriptOrder,
  );

  // 解析 ZIP 中央目录检查顶层文件与 index.html 位于根目录（不依赖系统 unzip/python）
  const zipBuf = fs.readFileSync(zipPath);
  ok(zipBuf.length > 0 && zipBuf.length <= 2 * 1024 * 1024, `ZIP 包体 ${(zipBuf.length / 1024).toFixed(2)} KiB <= 2 MiB 建议上限`);
  const entries = [];
  let p = 0;
  while (p + 30 <= zipBuf.length && zipBuf.readUInt32LE(p) === 0x04034b50) {
    const compSize = zipBuf.readUInt32LE(p + 18);
    const nameLen = zipBuf.readUInt16LE(p + 26);
    const extraLen = zipBuf.readUInt16LE(p + 28);
    const name = zipBuf.subarray(p + 30, p + 30 + nameLen).toString('utf8');
    entries.push(name);
    p += 30 + nameLen + extraLen + compSize;
  }
  ok(entries.includes('index.html') && entries.every(n => !n.includes('/') && !n.includes('\\')), 'ZIP 根目录直接包含 index.html 且无多余外层目录', entries);
}

console.log(`\n=== ${pass} 通过 / ${fail} 失败 ===\n`);
if (fail > 0) process.exit(1);
