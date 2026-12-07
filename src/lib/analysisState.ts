import type { ReviewMode, ReviewResult } from '../types';

export interface AnalysisState {
  /** 当前参与分析的照片（dataURL），与上层流程状态同步 */
  photo: string | null;
  photoSource: 'camera' | 'upload' | null;
  /**
   * 当前"照片 + 模式"上下文的序号。SET_PHOTO / SET_MODE 会递增它，
   * 使携带旧序号的响应（SUCCESS / FAILURE）被判定为过期而忽略。
   */
  requestId: number;
  analyzing: boolean;
  /** 真实分析结果；仅当响应属于当前 requestId 时才写入 */
  result: ReviewResult | null;
  error: string | null;
}

export type AnalysisAction =
  | { type: 'SET_PHOTO'; photo: string | null; source: 'camera' | 'upload' | null }
  | { type: 'SET_MODE'; mode: ReviewMode }
  | { type: 'START'; requestId: number }
  | { type: 'SUCCESS'; requestId: number; result: ReviewResult }
  | { type: 'FAILURE'; requestId: number; message: string };

export const initialAnalysisState: AnalysisState = {
  photo: null,
  photoSource: null,
  requestId: 0,
  analyzing: false,
  result: null,
  error: null,
};

/**
 * 妆后复核"真实分析"的状态机。
 *
 * 修复的缺陷（均有对应测试）：
 * - 换照片 / 删除照片（SET_PHOTO）时立即清除旧结果与旧错误，
 *   照片 A 的结果不可能出现在照片 B 下面；
 * - SUCCESS / FAILURE 只在 requestId 匹配当前上下文且正在分析时生效，
 *   分析途中换照片、切换模式产生的过期响应一律忽略；
 * - SET_MODE 会作废进行中的请求（requestId 递增），后续过期响应被忽略。
 *
 * 用法：发起分析时 dispatch START（携带当时 state.requestId），
 * 响应到达后 dispatch SUCCESS / FAILURE（携带同一个 requestId）。
 */
export function analysisReducer(
  state: AnalysisState,
  action: AnalysisAction
): AnalysisState {
  switch (action.type) {
    case 'SET_PHOTO':
      return {
        ...state,
        photo: action.photo,
        photoSource: action.source,
        requestId: state.requestId + 1, // 作废进行中的请求
        analyzing: false,
        result: null,
        error: null,
      };
    case 'SET_MODE':
      return {
        ...state,
        requestId: state.requestId + 1, // 切换模式作废进行中的请求
        analyzing: false,
        result: null,
        error: null,
      };
    case 'START':
      if (action.requestId !== state.requestId) return state; // 过期请求
      return { ...state, analyzing: true, error: null, result: null };
    case 'SUCCESS':
      if (action.requestId !== state.requestId || !state.analyzing) return state;
      return { ...state, analyzing: false, result: action.result, error: null };
    case 'FAILURE':
      if (action.requestId !== state.requestId || !state.analyzing) return state;
      return { ...state, analyzing: false, result: null, error: action.message };
    default:
      return state;
  }
}
