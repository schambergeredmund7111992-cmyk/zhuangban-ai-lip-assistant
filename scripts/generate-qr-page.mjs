/**
 * 共享二维码页面生成器：被 npm 脚本与 Vite 插件同时调用，
 * 保证开发 / 构建产物使用同一份产品数据与同一份模板。
 *
 * 用法：
 *   await writeQrPage({ outDir, outFileName })
 *     outDir: 输出目录
 *     outFileName: 'qr-codes.html'
 */
import QRCode from 'qrcode';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
// 与应用共用同一份权威产品数据（src/data/products.mjs）。
// 二维码内容直接用 p.id（= ZB-001 / ZB-002 / ZB-003），
// 应用内的 findProduct 也以此 ID 查找，保证扫描到对应产品。
import { DEMO_PRODUCTS } from '../src/data/products.ts';

const HTML_TEMPLATE = (cards) => `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>妆伴 · 演示产品二维码（可打印）</title>
<style>
  body { font-family: system-ui, "PingFang SC", "Microsoft YaHei", sans-serif; margin: 2rem; color: #111; }
  h1 { font-size: 1.6rem; }
  .note { color: #444; max-width: 42rem; line-height: 1.7; }
  .grid { display: flex; flex-wrap: wrap; gap: 2rem; margin-top: 1.5rem; }
  .card { border: 3px solid #111; border-radius: 12px; padding: 1.25rem 1.5rem; text-align: center; page-break-inside: avoid; }
  .card h2 { margin: 0 0 0.2rem; font-size: 1.3rem; }
  .shade { margin: 0 0 0.8rem; color: #444; }
  .qr svg { width: 220px; height: 220px; }
  .id { font-weight: 700; margin: 0.8rem 0 0; }
  .badge { display: inline-block; border: 2px dashed #444; border-radius: 6px; padding: 0 0.4rem; font-size: 0.85em; font-weight: 700; margin-left: 0.4rem; }
  @media print { .no-print { display: none; } }
</style>
</head>
<body>
  <h1>妆伴 · 演示产品二维码 <span class="badge">演示数据</span></h1>
  <p class="note">
    打印本页（A4 即可），沿卡片边框剪下，贴在口红包装或卡片上。
    应用内"扫描产品二维码"识别到的内容就是下方编号。
    所有产品均为虚构的演示数据，不对应任何真实商品。
  </p>
  <p class="note no-print">提示：打印时选择"实际大小 / 100%"，不要缩放。</p>
  <div class="grid">${cards.join('\n')}
  </div>
</body>
</html>`;

export async function buildQrPageHtml() {
  const cards = [];
  for (const p of DEMO_PRODUCTS) {
    const svg = await QRCode.toString(p.id, {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 240,
      color: { dark: '#000000', light: '#ffffff' },
    });
    cards.push(`
      <section class="card">
        <h2>${p.name}</h2>
        <p class="shade">${p.shade}</p>
        <div class="qr">${svg}</div>
        <p class="id">编号：${p.id}（二维码内容与编号一致）</p>
      </section>`);
  }
  return HTML_TEMPLATE(cards);
}

export async function writeQrPage({ outDir, outFileName = 'qr-codes.html' }) {
  const html = await buildQrPageHtml();
  mkdirSync(outDir, { recursive: true });
  const outFile = join(outDir, outFileName);
  writeFileSync(outFile, html, 'utf8');
  return outFile;
}

export const DEMO_PRODUCT_IDS = DEMO_PRODUCTS.map((p) => p.id);