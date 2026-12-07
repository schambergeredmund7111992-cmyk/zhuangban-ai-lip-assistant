import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import {
  buildQrPageHtml,
  writeQrPage,
  DEMO_PRODUCT_IDS,
} from './scripts/generate-qr-page.mjs';
import { resolve } from 'node:path';

/**
 * 把演示二维码页 /demo/qr-codes.html 同时接入开发与生产环境：
 * - dev (configureServer)：中间件直接返回 HTML，避免依赖外部 npm 脚本；
 * - build (closeBundle)：写入 dist/demo/qr-codes.html，让 vite preview 与静态
 *   部署产物都能访问到。
 *
 * 数据源 (src/demo-qr/products.mjs) 与 scripts/make-demo-qr.mjs 共用，
 * 命名修改后 dev / build / 演示打印三处会自动同步。
 */
function demoQrPlugin(): Plugin {
  const VIRTUAL_HTML_PATH = '/demo/qr-codes.html';
  return {
    name: 'zhuangban-demo-qr',
    configureServer(server) {
      // 每次请求实时生成：数据源（src/data/products.ts）改动后立即生效，
      // 不会出现 dev 环境返回旧内容、与构建产物不一致的情况。
      server.middlewares.use(VIRTUAL_HTML_PATH, (_req, res) => {
        buildQrPageHtml()
          .then((html) => {
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.end(html);
          })
          .catch((err) => {
            res.statusCode = 500;
            res.end(`生成二维码页失败：${String(err)}`);
          });
      });
    },
    async closeBundle() {
      const root = this.config?.root ?? process.cwd();
      const outDir = (this.config?.build?.outDir ?? 'dist').replace(/\/$/, '');
      const absOut = resolve(root, outDir);
      await writeQrPage({ outDir: `${absOut}/demo`, outFileName: 'qr-codes.html' });
      console.log(
        `[zhuangban-demo-qr] 已生成 ${absOut.replace(/\\/g, '/')}/demo/qr-codes.html`
      );
      console.log(
        `[zhuangban-demo-qr] 二维码内容（与应用产品 ID 一致）：${DEMO_PRODUCT_IDS.join(', ')}`
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), demoQrPlugin()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8787',
    },
  },
});