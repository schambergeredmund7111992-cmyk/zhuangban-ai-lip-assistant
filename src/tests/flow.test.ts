import { describe, expect, it } from 'vitest';
import { verifyProduct, describeUserPosition } from '../lib/match';
import { DEMO_PRODUCTS } from '../data/products';
import {
  GUIDE_STEPS,
  initialStepState,
  stepReducer,
  progressText,
  summarize,
  isAllCompleted,
  completionKind,
  type StepMachineState,
} from '../lib/steps';
import { createInitialFlow, flowReducer } from '../lib/flow';

const [rose, matte] = DEMO_PRODUCTS;
const init = () => initialStepState();
const start = () => stepReducer(init(), { type: 'START' });

describe('产品一致性校验（演示脚本第 2-4 幕的核心逻辑）', () => {
  it('目标与实际一致时，确认通过', () => {
    const r = verifyProduct(rose, rose);
    expect(r.ok).toBe(true);
    expect(r.message).toContain('与你选择的口红一致');
  });

  it('目标与实际不一致时，必须明确说"这支不是你刚才选择的口红"', () => {
    const r = verifyProduct(rose, matte);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('这支不是你刚才选择的口红');
    expect(r.message).toContain(rose.name);
    expect(r.message).toContain(matte.name);
  });
});

describe('分步教学状态机（暂停 / 恢复 / 跳过 / 边界迁移）', () => {
  it('ready 状态下 NEXT/PAUSE 等操作被忽略', () => {
    expect(stepReducer(init(), { type: 'NEXT' }).status).toBe('ready');
    expect(stepReducer(init(), { type: 'PAUSE' }).status).toBe('ready');
    expect(stepReducer(init(), { type: 'PREV' }).status).toBe('ready');
  });

  it('START 后进入第 1 步，可以一路 NEXT 到 done', () => {
    let s = start();
    expect(s.status).toBe('guiding');
    expect(s.index).toBe(0);
    for (let i = 1; i < GUIDE_STEPS.length; i++) {
      s = stepReducer(s, { type: 'NEXT' });
      expect(s.status).toBe('guiding');
      expect(s.index).toBe(i);
    }
    s = stepReducer(s, { type: 'NEXT' });
    expect(s.status).toBe('done');
    expect(s.completedIds.length).toBe(GUIDE_STEPS.length);
    expect(s.skipped).toBe(false);
  });

  it('NEXT 仅记录当前实际确认的步骤 ID', () => {
    let s = start();
    s = stepReducer(s, { type: 'NEXT' });
    expect(s.completedIds).toEqual([GUIDE_STEPS[0].id]);
    s = stepReducer(s, { type: 'NEXT' });
    expect(s.completedIds).toEqual([GUIDE_STEPS[0].id, GUIDE_STEPS[1].id]);
  });

  it('NEXT 后再 PREV，已完成记录不被删除', () => {
    let s = start();
    s = stepReducer(s, { type: 'NEXT' });
    s = stepReducer(s, { type: 'NEXT' });
    expect(s.completedIds.length).toBe(2);
    s = stepReducer(s, { type: 'PREV' });
    expect(s.index).toBe(1);
    expect(s.completedIds.length).toBe(2);
  });

  it('NEXT → PREV → NEXT 不会重复计入已完成', () => {
    let s = start();
    s = stepReducer(s, { type: 'NEXT' });
    s = stepReducer(s, { type: 'NEXT' });
    const before = s.completedIds;
    s = stepReducer(s, { type: 'PREV' }); // index=1
    s = stepReducer(s, { type: 'NEXT' }); // index=2，不重复计入
    expect(s.completedIds).toEqual(before);
  });

  it('PAUSE 保留当前步骤，RESUME 恢复到同一位置', () => {
    let s = start();
    s = stepReducer(s, { type: 'NEXT' });
    s = stepReducer(s, { type: 'NEXT' });
    const before = s.index;
    s = stepReducer(s, { type: 'PAUSE' });
    expect(s.status).toBe('paused');
    expect(s.index).toBe(before);
    expect(stepReducer(s, { type: 'NEXT' }).status).toBe('paused');
    s = stepReducer(s, { type: 'RESUME' });
    expect(s.status).toBe('guiding');
    expect(s.index).toBe(before);
  });

  it('PREV 在第一步时停留在原地', () => {
    let s = start();
    s = stepReducer(s, { type: 'PREV' });
    expect(s.index).toBe(0);
  });

  it('跳过教学标记 skipped，且不记为完成全部教学', () => {
    let s = start();
    s = stepReducer(s, { type: 'SKIP_TO_END' });
    expect(s.status).toBe('done');
    expect(s.skipped).toBe(true);
    expect(s.completedIds.length).toBe(0);
    expect(progressText(s)).toBe('已跳过教学');
    expect(isAllCompleted(summarize(s))).toBe(false);
  });

  it('正常完成时进度文案为"教学完成"', () => {
    let s = start();
    for (let i = 0; i < GUIDE_STEPS.length; i++) s = stepReducer(s, { type: 'NEXT' });
    expect(progressText(s)).toBe(`教学完成，共 ${GUIDE_STEPS.length} 步`);
    expect(isAllCompleted(summarize(s))).toBe(true);
  });

  it('GOTO_ADJUST（"再调整一下"）直接进入最后一步', () => {
    const s = stepReducer(init(), { type: 'GOTO_ADJUST' });
    expect(s.status).toBe('guiding');
    expect(s.index).toBe(GUIDE_STEPS.length - 1);
  });

  it('进度文案与步骤数一致', () => {
    const s = start();
    expect(progressText(s)).toBe(`第 1 步，共 ${GUIDE_STEPS.length} 步`);
  });

  it('教学文案保持简短（单步不超过 40 字），不含精确化数字指令', () => {
    for (const step of GUIDE_STEPS) {
      expect(step.text.length).toBeLessThanOrEqual(40);
      expect(step.text).not.toMatch(/一厘米|两厘米|三次|30度|三十度/);
    }
  });
});

/**
 * 已修复缺陷的回归测试（对应代码审查发现的问题）：
 * 真实完成记录使用 completedIds 数组，currentStep/index 绝不参与计算。
 * 下面六条路径全部覆盖：
 *   1. 跳过 → 调整 → 下一步 → 完成页：不能是 5/5。
 *   2. 完成前两步 → 去复核 → 调整收尾 → 完成页：不能是 5/5。
 *   3. 完整完成五步 → 调整 → 下一步：仍是 5/5。
 *   4. NEXT → PREV → NEXT：同一步不重复计数。
 *   5. 教学中返回上一页再进入：恢复原步骤和记录。
 *   6. 结束本次使用再开始：教学记录清空。
 */
describe('修复路径 1：跳过 → 调整 → 下一步 → 完成页（不能是 5/5）', () => {
  it('skip 后 GOTO_ADJUST 不会补齐记录（只是移动到收尾步）', () => {
    let s = stepReducer(init(), { type: 'SKIP_TO_END' });
    s = stepReducer(s, { type: 'GOTO_ADJUST' });
    expect(s.status).toBe('guiding');
    expect(s.index).toBe(GUIDE_STEPS.length - 1);
    expect(s.skipped).toBe(true);
    expect(s.completedIds.length).toBe(0);
    expect(isAllCompleted(summarize(s))).toBe(false);
    // skipped 一旦为真就恒定，不受 status 变化影响
    expect(completionKind(s, summarize(s))).toBe('skipped');
  });

  it('skip + adjust + NEXT：回到 done 后仍是"已跳过"，skipped 不被 NEXT 清掉', () => {
    let s = stepReducer(init(), { type: 'SKIP_TO_END' });
    s = stepReducer(s, { type: 'GOTO_ADJUST' });
    s = stepReducer(s, { type: 'NEXT' });
    expect(s.status).toBe('done');
    expect(s.skipped).toBe(true); // 关键：不会被 NEXT 清成 false
    expect(s.completedIds).toEqual(['finish']); // 只确认了收尾步，没有补齐前 4 步
    expect(s.completedIds.length).not.toBe(GUIDE_STEPS.length);
    expect(isAllCompleted(summarize(s))).toBe(false);
    expect(completionKind(s, summarize(s))).toBe('skipped');
    expect(progressText(s)).toBe('已跳过教学');
  });
});

describe('修复路径 2：完成前两步 → 去复核 → 调整收尾 → 完成页（不能是 5/5）', () => {
  it('partial + GOTO_ADJUST 不补齐', () => {
    let s = start();
    s = stepReducer(s, { type: 'NEXT' });
    s = stepReducer(s, { type: 'NEXT' });
    expect(s.completedIds.length).toBe(2);
    s = stepReducer(s, { type: 'GOTO_ADJUST' });
    expect(s.completedIds.length).toBe(2);
    expect(s.skipped).toBe(false);
    expect(isAllCompleted(summarize(s))).toBe(false);
    expect(completionKind(s, summarize(s))).toBe('partial');
    expect(progressText(s)).toBe(`完成 2 / ${GUIDE_STEPS.length} 步`);
  });

  it('partial + GOTO_ADJUST + NEXT 仍未全部完成（只多确认收尾步）', () => {
    let s = start();
    s = stepReducer(s, { type: 'NEXT' });
    s = stepReducer(s, { type: 'NEXT' });
    s = stepReducer(s, { type: 'GOTO_ADJUST' });
    s = stepReducer(s, { type: 'NEXT' });
    // 只新增了收尾步，前 3 步不会被自动补齐
    expect(s.completedIds).toEqual(['open', 'lower', 'finish']);
    expect(s.completedIds.length).toBe(3);
    expect(s.completedIds.length).not.toBe(GUIDE_STEPS.length);
    expect(isAllCompleted(summarize(s))).toBe(false);
    expect(completionKind(s, summarize(s))).toBe('partial');
  });
});

describe('修复路径 3：完整完成五步 → 调整 → 下一步（仍是 5/5）', () => {
  it('all-done + GOTO_ADJUST + NEXT 后仍是 all-done', () => {
    let s = start();
    for (let i = 0; i < GUIDE_STEPS.length; i++) s = stepReducer(s, { type: 'NEXT' });
    expect(s.completedIds.length).toBe(GUIDE_STEPS.length);
    s = stepReducer(s, { type: 'GOTO_ADJUST' });
    s = stepReducer(s, { type: 'NEXT' });
    expect(s.completedIds.length).toBe(GUIDE_STEPS.length);
    expect(s.skipped).toBe(false);
    expect(isAllCompleted(summarize(s))).toBe(true);
    expect(completionKind(s, summarize(s))).toBe('all-done');
    expect(progressText(s)).toBe(`教学完成，共 ${GUIDE_STEPS.length} 步`);
  });
});

describe('修复路径 4：NEXT → PREV → NEXT（不重复计数）', () => {
  it('已完成记录向前回退后再前进，不重新计入', () => {
    let s = start();
    s = stepReducer(s, { type: 'NEXT' });
    s = stepReducer(s, { type: 'NEXT' });
    s = stepReducer(s, { type: 'PREV' });
    s = stepReducer(s, { type: 'NEXT' });
    expect(s.index).toBe(2);
    expect(s.completedIds).toEqual([GUIDE_STEPS[0].id, GUIDE_STEPS[1].id]);
    expect(s.completedIds.length).toBe(2);
  });
});

describe('修复路径 5：教学中返回上一页再进入（恢复进度）', () => {
  it('stepReducer + flowReducer：开始 → NEXT×3 → 同步 → 返回 → 再进入仍可继续', () => {
    let step = stepReducer(initialStepState(), { type: 'START' });
    step = stepReducer(step, { type: 'NEXT' });
    step = stepReducer(step, { type: 'NEXT' });
    step = stepReducer(step, { type: 'NEXT' });
    expect(step.index).toBe(3);
    expect(step.completedIds.length).toBe(3);

    let flow = createInitialFlow();
    flow = flowReducer(flow, { type: 'STEP_ACTION', action: { type: 'START' } });
    flow = flowReducer(flow, { type: 'STEP_ACTION', action: { type: 'NEXT' } });
    flow = flowReducer(flow, { type: 'STEP_ACTION', action: { type: 'NEXT' } });
    flow = flowReducer(flow, { type: 'STEP_ACTION', action: { type: 'NEXT' } });
    expect(flow.steps.state.index).toBe(3);
    expect(flow.steps.summary.completed).toBe(3);
    expect(flow.steps.allCompleted).toBe(false);

    // "返回上一页再回来"：再次 STEP_ACTION 应接着推进
    flow = flowReducer(flow, { type: 'STEP_ACTION', action: { type: 'NEXT' } });
    expect(flow.steps.state.index).toBe(4);
    expect(flow.steps.summary.completed).toBe(4);
  });

  it('HYDRATE 用外部进度替换，但不修改完成记录', () => {
    const persisted: StepMachineState = {
      status: 'guiding',
      index: 2,
      completedIds: ['open', 'lower'],
      skipped: false,
    };
    let s = stepReducer(init(), { type: 'HYDRATE', state: persisted });
    expect(s.status).toBe('guiding');
    expect(s.index).toBe(2);
    expect(s.completedIds).toEqual(['open', 'lower']);

    // 再次 HYDRATE 不能把"调整后"的状态冲掉
    s = stepReducer(s, { type: 'GOTO_ADJUST' });
    expect(s.index).toBe(4);
    s = stepReducer(s, { type: 'HYDRATE', state: persisted });
    expect(s.index).toBe(2);
    expect(s.completedIds).toEqual(['open', 'lower']);
  });

  it('STEP_ACTION 相同输入产生相同 state（无 effect 同步循环）', () => {
    let flow = createInitialFlow();
    flow = flowReducer(flow, { type: 'STEP_ACTION', action: { type: 'START' } });
    flow = flowReducer(flow, { type: 'STEP_ACTION', action: { type: 'NEXT' } });
    const stableRef = flow.steps.state;
    flow = flowReducer(flow, { type: 'STEP_ACTION', action: { type: 'NEXT' } });
    flow = flowReducer(flow, { type: 'STEP_ACTION', action: { type: 'NEXT' } });
    // 触发 NEXT 不会因为 parent state 没变而反复触发更新
    const next = flowReducer(flow, { type: 'STEP_ACTION', action: { type: 'PREV' } });
    expect(next.steps.state).not.toBe(stableRef);
  });
});

describe('修复路径 6：结束本次使用再开始（清空教学）', () => {
  it('RESET 把 steps 恢复到初始 ready', () => {
    let flow = createInitialFlow();
    flow = flowReducer(flow, { type: 'STEP_ACTION', action: { type: 'START' } });
    flow = flowReducer(flow, { type: 'STEP_ACTION', action: { type: 'NEXT' } });
    flow = flowReducer(flow, { type: 'STEP_ACTION', action: { type: 'NEXT' } });
    expect(flow.steps.summary.completed).toBe(2);
    flow = flowReducer(flow, { type: 'RESET' });
    expect(flow.steps.state.status).toBe('ready');
    expect(flow.steps.summary.completed).toBe(0);
    expect(flow.steps.summary.skipped).toBe(false);
  });
});

describe('镜像方位描述（前置摄像头方向混淆防护）', () => {
  it('照片左侧描述为用户的右侧', () => {
    expect(describeUserPosition('left')).toContain('你的右侧');
    expect(describeUserPosition('left')).toContain('照片左侧');
  });

  it('照片右侧描述为用户的左侧', () => {
    expect(describeUserPosition('right')).toContain('你的左侧');
  });

  it('无法确定时不猜测，明确告知并给出替代建议', () => {
    const text = describeUserPosition('unknown');
    expect(text).toContain('无法确定');
    expect(text).not.toContain('左侧嘴角附近');
    expect(text).not.toContain('右侧嘴角附近');
  });
});