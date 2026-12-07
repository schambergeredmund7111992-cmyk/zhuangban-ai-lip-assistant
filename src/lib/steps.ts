export interface GuideStep {
  id: string;
  title: string;
  /** 每步只给一条简短提示；不规定精确手法，允许用户沿用自己熟悉的习惯 */
  text: string;
}

export const GUIDE_STEPS: GuideStep[] = [
  {
    id: 'open',
    title: '准备唇膏',
    text: '拔开唇膏盖，旋出你习惯的用量，按你熟悉的方式握好。',
  },
  {
    id: 'lower',
    title: '下唇',
    text: '用你熟悉的手法涂抹下唇。需要定位唇线时，可以用指尖轻触确认。',
  },
  {
    id: 'press',
    title: '轻抿均匀',
    text: '轻抿一次，让上下唇的颜色互相均匀。',
  },
  {
    id: 'upper',
    title: '上唇',
    text: '用同样的方式涂抹上唇。',
  },
  {
    id: 'finish',
    title: '收尾',
    text: '按你的习惯检查嘴角是否均匀，然后盖回唇膏。',
  },
];

export type StepStatus = 'ready' | 'guiding' | 'paused' | 'done';

export interface StepMachineState {
  status: StepStatus;
  /**
   * 当前所在步骤的下标（0 起）。
   * 与 `completedIds` 完全独立：跳到最后一步（再调整一下）、暂停、
   * 或重新进入都不会自动算作"完成了前面的步骤"。
   */
  index: number;
  /**
   * 已通过 NEXT 一路推进过的步骤 ID（**顺序、去重**）。
   * 这是真实完成记录的权威来源——`NEXT` 才会写入，`PREV` 不会删除，
   * `GOTO_ADJUST` / `SKIP_TO_END` 也不会补齐或清空。
   */
  completedIds: readonly string[];
  /** 是否明确选择了"跳过教学"（一旦为 true，永远是"已跳过"，不会变成全部完成） */
  skipped: boolean;
}

export type StepAction =
  | { type: 'START' }
  | { type: 'NEXT' }
  | { type: 'PREV' }
  | { type: 'PAUSE' }
  | { type: 'RESUME' }
  | { type: 'SKIP_TO_END' }
  | { type: 'GOTO_ADJUST' }
  /** 进入页面时还原已有进度（保持当前步骤，但不修改 completedIds） */
  | { type: 'HYDRATE'; state: StepMachineState };

/**
 * 创建一份新的初始状态。必须返回新对象，避免多次调用共享引用。
 */
export function initialStepState(): StepMachineState {
  return { status: 'ready', index: 0, completedIds: [], skipped: false };
}

/**
 * 教学记录总结，用于 Done 页与外部状态恢复。
 *
 * - skipped=true  ⇒ 用户主动跳过，**不算**完成全部教学；
 * - completedIds 才是真实完成记录；
 * - status='done' 且 completedIds 包含全部步骤 ID 且 skipped=false ⇒ 真正完成了全部教学。
 */
export interface StepSummary {
  completed: number;
  skipped: boolean;
  total: number;
}

export function summarize(state: StepMachineState): StepSummary {
  return {
    completed: state.completedIds.length,
    skipped: state.skipped,
    total: GUIDE_STEPS.length,
  };
}

export function isAllCompleted(s: StepSummary): boolean {
  return !s.skipped && s.completed >= s.total;
}

/**
 * 给定已完成的步骤 ID 列表，返回是否覆盖了全部步骤。
 * "完成 N / total" 中 N 应该等于该值。
 */
export function completedCount(state: StepMachineState): number {
  return state.completedIds.length;
}

/**
 * 分步教学的确定状态机。
 *
 * 与完成记录严格分离的修复要点（均有测试覆盖）：
 * - `NEXT` 才会把当前步骤 ID 写入 `completedIds`，且同一 ID 不会被重复计入；
 * - `GOTO_ADJUST`（"再调整一下"）只移动 `index`，**绝不**修改 `completedIds` 或 `skipped`；
 * - `SKIP_TO_END` 标记 `skipped=true`，**绝不**修改 `completedIds`；
 * - `PREV` 只回退 `index`，不会删除已有的 `completedIds`；
 * - `HYDRATE` 用于把已有教学状态恢复到组件里（"返回页面后保留进度"），
 *   不会修改 `completedIds` 或 `skipped`。
 * - 已 done 时再 NEXT / START / SKIP_TO_END / GOTO_ADJUST 等不再破坏 completedIds。
 */
export function stepReducer(
  state: StepMachineState,
  action: StepAction
): StepMachineState {
  switch (action.type) {
    case 'HYDRATE':
      // 用外部传入的状态覆盖（用于"返回页面后保留进度"场景）。
      // 直接采用传入的完成记录与跳过标记，绝不补齐或清空。
      return {
        status: action.state.status,
        index: clampIndex(action.state.index),
        completedIds: dedupe(action.state.completedIds),
        skipped: action.state.skipped,
      };
    case 'START':
      if (state.status !== 'ready') return state;
      return {
        status: 'guiding',
        index: 0,
        completedIds: [],
        skipped: false,
      };
    case 'NEXT': {
      if (state.status !== 'guiding') return state;
      const total = GUIDE_STEPS.length;
      const currentStepId = GUIDE_STEPS[state.index]?.id;
      // 已经走到最后一步：再 NEXT 触发完成（防御性，避免被误触重复计数）
      if (state.index >= total - 1) {
        const finalIds = currentStepId && !state.completedIds.includes(currentStepId)
          ? [...state.completedIds, currentStepId]
          : state.completedIds;
        // 【关键】skipped 一旦为 true 就**永远保留**——它是用户的明确选择。
        // 绝不在这里清成 false，否则"跳过 → 调整 → 下一步"会伪装成完成记录。
        return {
          ...state,
          status: 'done',
          completedIds: dedupe(finalIds),
        };
      }
      // 严格分离"当前所在"与"实际完成"：NEXT 仅推进 index 与补一个完成 ID，
      // 跳到最后一步（再调整一下）或跳过教学都不会增加 completedIds。
      const completedIds =
        currentStepId && !state.completedIds.includes(currentStepId)
          ? [...state.completedIds, currentStepId]
          : state.completedIds;
      return {
        ...state,
        index: state.index + 1,
        completedIds: dedupe(completedIds),
      };
    }
    case 'PREV': {
      if (state.status !== 'guiding') return state;
      return { ...state, index: Math.max(0, state.index - 1) };
    }
    case 'PAUSE':
      if (state.status !== 'guiding') return state;
      return { ...state, status: 'paused' };
    case 'RESUME':
      if (state.status !== 'paused') return state;
      return { ...state, status: 'guiding' };
    case 'SKIP_TO_END':
      // 跳过教学：status=done，skipped=true；completedIds **保持原值**（一般为 []）。
      return {
        status: 'done',
        index: GUIDE_STEPS.length - 1,
        completedIds: state.completedIds,
        skipped: true,
      };
    case 'GOTO_ADJUST':
      // 「再调整一下」：跳到最后一步（收尾），但 completedIds 与 skipped **保持原值**——
      // 跳过教学不能因此变成"完成全部教学"，部分完成不能因此变成"全部完成"。
      return {
        ...state,
        status: 'guiding',
        index: GUIDE_STEPS.length - 1,
      };
    default:
      return state;
  }
}

function clampIndex(i: number): number {
  if (!Number.isFinite(i) || i < 0) return 0;
  return Math.min(i, GUIDE_STEPS.length - 1);
}

function dedupe(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/**
 * 给上层判断教学记录的整体语义：
 * - 'all-done'  → 已完成全部教学（下一步进入复核即可）
 * - 'partial'   → 已完成部分教学
 * - 'skipped'   → 跳过教学（不算完成）
 * - 'idle'      → 尚未开始或刚返回上一步（也用于 SKIP 之前的 ready 状态）
 */
export type CompletionKind = 'all-done' | 'partial' | 'skipped' | 'idle';

export function completionKind(
  state: StepMachineState,
  summary: StepSummary
): CompletionKind {
  if (state.status === 'ready') return 'idle';
  if (summary.skipped) return 'skipped';
  if (summary.completed >= summary.total) return 'all-done';
  return 'partial';
}

export function progressText(state: StepMachineState): string {
  const total = GUIDE_STEPS.length;
  if (state.status === 'done') {
    if (state.skipped) return '已跳过教学';
    if (state.completedIds.length >= total) {
      return `教学完成，共 ${total} 步`;
    }
    return `完成 ${state.completedIds.length} / ${total} 步`;
  }
  // guiding/paused 时，若已完成部分步骤但当前已在最后一步（"再调整一下"），
  // 显示完成记录而不是"第 N 步"，避免用户误以为还没完成。
  if (
    state.index === total - 1 &&
    state.completedIds.length > 0 &&
    !state.skipped
  ) {
    if (state.completedIds.length >= total) {
      return `教学完成，共 ${total} 步`;
    }
    return `完成 ${state.completedIds.length} / ${total} 步`;
  }
  return `第 ${state.index + 1} 步，共 ${total} 步`;
}