/**
 * 共享二维码页面生成模块的类型声明（运行时是 .mjs，由 vite.config.ts 与
 * scripts/make-demo-qr.mjs 共同调用）。
 */
export declare function buildQrPageHtml(): Promise<string>;
export declare function writeQrPage(options: {
  outDir: string;
  outFileName?: string;
}): Promise<string>;
export const DEMO_PRODUCT_IDS: string[];