import type { LipstickProduct } from '../types';

/**
 * 内置的虚构口红资料，全部为演示数据，不对应任何真实产品。
 *
 * **这是全项目唯一的权威产品数据源**：
 * - 应用（React 组件 / QrScanner 匹配）从这里读取；
 * - 二维码生成脚本 scripts/generate-qr-page.mjs 从这里读取；
 * - Vite 插件（dev 中间件 + build 产物）也从这里读取。
 *
 * Node 22 支持直接 import .ts（原生类型剥离），因此脚本端无需再维护第二份数组。
 */
export const DEMO_PRODUCTS: LipstickProduct[] = [
  {
    id: 'ZB-001',
    name: '晨曦玫瑰',
    shade: '滋润唇膏 #327',
    finish: '滋润质地，显色自然，适合日常',
  },
  {
    id: 'ZB-002',
    name: '豆沙物语',
    shade: '哑光唇膏 #M02',
    finish: '哑光质地，雾面妆效，颜色偏豆沙',
  },
  {
    id: 'ZB-003',
    name: '桂香棕调',
    shade: '缎光唇膏 #S11',
    finish: '缎光质地，柔润光泽，颜色偏棕调',
  },
];

export function findProduct(id: string): LipstickProduct | undefined {
  return DEMO_PRODUCTS.find((p) => p.id === id.trim().toUpperCase());
}