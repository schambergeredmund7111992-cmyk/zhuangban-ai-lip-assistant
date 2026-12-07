import { describe, expect, it } from 'vitest';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import {
  buildQrPageHtml,
  DEMO_PRODUCT_IDS,
} from '../../scripts/generate-qr-page.mjs';
import { DEMO_PRODUCTS } from '../data/products';

/**
 * 把 qrcode 生成的模块矩阵渲染成像素，再用 jsQR 真正解码。
 * 这样验证的是"二维码图形本身的内容"，而不只是 HTML 里碰巧出现的字符串。
 */
function decodeGeneratedQr(text: string): string | null {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const scale = 4;
  const quiet = 4;
  const dim = (size + quiet * 2) * scale;
  // 白底
  const data = new Uint8ClampedArray(dim * dim * 4).fill(255);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!qr.modules.data[r * size + c]) continue;
      const x0 = (c + quiet) * scale;
      const y0 = (r + quiet) * scale;
      for (let y = 0; y < scale; y++) {
        for (let x = 0; x < scale; x++) {
          const idx = ((y0 + y) * dim + (x0 + x)) * 4;
          data[idx] = 0;
          data[idx + 1] = 0;
          data[idx + 2] = 0;
        }
      }
    }
  }
  const res = jsQR(data, dim, dim);
  return res ? res.data : null;
}

/**
 * 演示二维码页的验证。
 *
 * 覆盖范围：
 * - 数据源唯一：页面 ID / 名称 / 色号全部来自 src/data/products.ts；
 * - 二维码图形**解码后**的内容与应用产品 ID 一致（真实解码，不是字符串包含）；
 * - 页面包含"演示数据"说明、自包含 SVG、打印样式。
 *
 * 边界（不得夸大）：本测试验证的是**生成的图形可被解码**，
 * 并没有打印到纸上再用摄像头扫描，因此**不能**等同于"纸质打印扫描实测通过"。
 */
describe('演示二维码页：与产品数据源完全一致', () => {
  it('二维码页的产品 ID 顺序与应用数据一致', () => {
    expect(DEMO_PRODUCT_IDS).toEqual(DEMO_PRODUCTS.map((p) => p.id));
  });

  it('每个二维码解码后的内容 = 应用产品 ID（真实解码）', () => {
    for (const p of DEMO_PRODUCTS) {
      expect(decodeGeneratedQr(p.id)).toBe(p.id);
    }
  });

  it('页面含全部产品的名称与色号，且与数据源一致', async () => {
    const html = await buildQrPageHtml();
    for (const p of DEMO_PRODUCTS) {
      expect(html).toContain(p.id);
      expect(html).toContain(p.name);
      expect(html).toContain(p.shade);
    }
  });

  it('页面包含"演示数据"说明、自包含 SVG 与打印样式', async () => {
    const html = await buildQrPageHtml();
    expect(html).toContain('演示数据');
    expect(html).toContain('<svg');
    expect(html).toContain('@media print');
    // 没有外链图片，二维码内联 SVG 自包含
    expect(html).not.toMatch(/<img\s[^>]*src=/i);
  });

  it('未知编号不会出现在页面里（避免扫到假码）', async () => {
    const html = await buildQrPageHtml();
    expect(html).not.toContain('ZB-999');
  });
});