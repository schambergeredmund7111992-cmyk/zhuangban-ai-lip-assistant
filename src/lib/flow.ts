import type { LipstickProduct, ReviewMode, ReviewResult } from '../types';
import type { PhotoSource } from '../components/CameraCapture';
import {
  initialStepState,
  stepReducer,
  summarize,
  isAllCompleted,
  type StepAction,
  type StepMachineState,
  type StepSummary,
} from './steps';

/** 教学进度快照：从 StepMachineState 派生，便于跨页面恢复 */
export interface StepSnapshot {
  state: StepMachineState;
  summary: StepSummary;
  allCompleted: boolean;
}

export interface FlowState {
  /** 用户选择想用的目标口红 */
  target: LipstickProduct | null;
  /** 用户确认实际拿起的口红 */
  actual: LipstickProduct | null;
  /** 妆后复核照片（dataURL，仅内存，不做任何持久化） */
  photo: string | null;
  /** 照片来源：应用内拍摄 / 用户上传（上传图左右方向未知，分析时不猜测） */
  photoSource: PhotoSource | null;
  /**
   * 教学进度：包含"当前所在步骤"与"实际完成记录"。
   * 跳到收尾步骤（再调整一下）只移动 `state.index`，不会修改 `completedIds` / `skipped`。
   */
  steps: StepSnapshot;
  reviewMode: ReviewMode | null;
  reviewResult: ReviewResult | null;
}

export type FlowAction =
  | { type: 'SET_TARGET'; product: LipstickProduct }
  | { type: 'SET_ACTUAL'; product: LipstickProduct }
  | { type: 'SET_PHOTO'; photo: string | null; source: PhotoSource | null }
  | { type: 'STEP_ACTION'; action: StepAction }
  | { type: 'SET_REVIEW'; mode: ReviewMode; result: ReviewResult | null }
  /** 结束本次使用：清空照片、结果与流程进度（包含教学进度） */
  | { type: 'RESET' };

export function createInitialFlow(): FlowState {
  return {
    target: null,
    actual: null,
    photo: null,
    photoSource: null,
    steps: snapshotFrom(initialStepState()),
    reviewMode: null,
    reviewResult: null,
  };
}

function snapshotFrom(state: StepMachineState): StepSnapshot {
  const summary = summarize(state);
  return {
    state,
    summary,
    allCompleted: isAllCompleted(summary),
  };
}

/**
 * 整个化妆流程的状态。
 *
 * 与导航栈的关系：
 * - "返回上一步"（顶栏 ← 返回）只弹导航栈，不触发任何 FlowAction，
 *   本次已选择的产品、照片与教学进度全部保留；
 * - "结束本次使用 / 返回首页"触发 RESET：照片、复核结果与流程进度（含教学进度）清空，
 *   只有用户主动保存的无障碍偏好与体验反馈（localStorage）会保留。
 *
 * 教学记录语义：
 * - steps.state 由 StepGuide 通过 STEP_ACTION 持续同步（包含 currentStep / completedIds / skipped）；
 * - 跳到最后一步（GOTO_ADJUST）不会修改 completedIds 与 skipped；
 * - 完成页读取 steps.summary 与 steps.allCompleted 显示"已跳过/完成部分/全部完成"。
 */
export function flowReducer(state: FlowState, action: FlowAction): FlowState {
  switch (action.type) {
    case 'SET_TARGET':
      return { ...state, target: action.product, actual: null };
    case 'SET_ACTUAL':
      return { ...state, actual: action.product };
    case 'SET_PHOTO':
      return {
        ...state,
        photo: action.photo,
        photoSource: action.photo ? action.source : null,
      };
    case 'STEP_ACTION': {
      const next = stepReducer(state.steps.state, action.action);
      // 相同状态不触发无意义的更新（保持引用一致）。
      if (next === state.steps.state) return state;
      return { ...state, steps: snapshotFrom(next) };
    }
    case 'SET_REVIEW':
      return { ...state, reviewMode: action.mode, reviewResult: action.result };
    case 'RESET':
      return createInitialFlow();
    default:
      return state;
  }
}