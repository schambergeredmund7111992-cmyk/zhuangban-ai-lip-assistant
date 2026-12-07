/**
 * 生成 3 个演示产品的可打印二维码页面（demo/qr-codes.html）。
 * 二维码内容与产品编号一致（ZB-001 / ZB-002 / ZB-003），
 * 打印后贴在口红包装（或卡片）上即可配合"扫描产品二维码"功能演示。
 *
 * 实际生成逻辑已抽出到 scripts/generate-qr-page.mjs，
 * Vite 插件（vite.config.ts）也会调用它，确保 dev 与 build 共用同一份数据源与模板。
 *
 * 运行：npm run demo:qr
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeQrPage } from './generate-qr-page.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, '..', 'demo');

async function main() {
  const outFile = await writeQrPage({ outDir, outFileName: 'qr-codes.html' });
  console.log(`已生成：${outFile}`);
  console.log('开发模式：http://localhost:5173/demo/qr-codes.html');
  console.log('生产预览（vite preview）：同路径，需先 npm run build');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});