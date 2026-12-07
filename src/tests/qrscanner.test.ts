import { describe, expect, it } from 'vitest';
import { decideScanCode } from '../components/QrScanner';
import { findProduct } from '../data/products';

/**
 * 验证扫描控制逻辑（已修复）：
 * - 未知二维码**不能**让扫描循环停止，否则换上有效码也不会被识别；
 * - 同一未知编号在同一次扫描会话中只提示一次；
 * - 有效产品才能终止扫描并回调。
 */
describe('QrScanner 扫描控制逻辑', () => {
  it('有效产品 ID：应停止扫描并返回产品', () => {
    const d = decideScanCode('ZB-001', null);
    expect(d.stop).toBe(true);
    expect(d.product?.id).toBe('ZB-001');
    expect(findProduct('ZB-001')?.name).toBe('晨曦玫瑰');
  });

  it('大小写、空格处理：手动输入 "zb-002 " 也应识别', () => {
    const d = decideScanCode(' zb-002 ', null);
    expect(d.stop).toBe(true);
    expect(d.product?.id).toBe('ZB-002');
  });

  it('未知编号：不停止扫描（这是修复的核心）', () => {
    const d = decideScanCode('NOT-EXIST', null);
    expect(d.stop).toBe(false);
    expect(d.product).toBeUndefined();
    expect(d.message).toContain('NOT-EXIST');
    expect(d.duplicate).toBe(false);
  });

  it('同一未知编号第二次进来标记 duplicate=true（避免重复提示）', () => {
    const first = decideScanCode('UNKNOWN', null);
    const second = decideScanCode('UNKNOWN', 'UNKNOWN');
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(second.stop).toBe(false);
  });

  it('空字符串：什么也不做（继续扫描）', () => {
    const d = decideScanCode('   ', null);
    expect(d.stop).toBe(false);
    expect(d.duplicate).toBe(true);
  });

  it('关键场景：先扫未知码，再扫有效码，应识别有效码', () => {
    // 1) 视野里出现不认识的码
    const unknown = decideScanCode('FOO-001', null);
    expect(unknown.stop).toBe(false);
    // 2) 同一未编号再来一次（不重复提示）
    const unknownAgain = decideScanCode('FOO-001', 'FOO-001');
    expect(unknownAgain.stop).toBe(false);
    expect(unknownAgain.duplicate).toBe(true);
    // 3) 用户换上有效码（注意：识别到 ZB-003 应立即 stop）
    const real = decideScanCode('ZB-003', 'FOO-001');
    expect(real.stop).toBe(true);
    expect(real.product?.id).toBe('ZB-003');
  });

  it('未知码换成另一种未知码时，应再次提示（duplicate=false）', () => {
    const a = decideScanCode('UNKNOWN-A', null);
    const b = decideScanCode('UNKNOWN-B', 'UNKNOWN-A');
    expect(a.duplicate).toBe(false);
    expect(b.duplicate).toBe(false);
    expect(b.message).toContain('UNKNOWN-B');
  });
});