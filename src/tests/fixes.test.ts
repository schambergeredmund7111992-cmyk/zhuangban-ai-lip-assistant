import { describe, expect, it, vi } from 'vitest';
import {
  fetchServiceStatus,
  requestAnalyze,
} from '../lib/api';
import {
  analysisReducer,
  initialAnalysisState,
  type AnalysisState,
} from '../lib/analysisState';
import { createInitialFlow, flowReducer } from '../lib/flow';
import {
  shouldRestartAfterError,
  describeVoiceError,
  parseVoiceCommand,
} from '../hooks/useVoiceCommands';
import type { ReviewResult } from '../types';

const sampleResult: ReviewResult = {
  summary: '涂抹整体均匀',
  observations: ['唇部涂抹整体均匀'],
  positions: ['你的右侧嘴角附近'],
  quality: '光照均匀',
  needRetake: false,
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('状态接口：前端使用 GET /api/status（与后端约定一致）', () => {
  it('请求方法必须是 GET，正确解析 realEnabled/model', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      jsonResponse({ realEnabled: true, model: 'gpt-4o-mini' })
    );
    const state = await fetchServiceStatus(fetchSpy as unknown as typeof fetch);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/status',
      expect.objectContaining({ method: 'GET' })
    );
    expect(state).toEqual({
      kind: 'ok',
      status: { realEnabled: true, model: 'gpt-4o-mini' },
    });
  });

  it('服务未启动/网络不通（fetch 抛错）时是 unreachable，而不是"未配置"', async () => {
    const fetchSpy = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    const state = await fetchServiceStatus(fetchSpy as unknown as typeof fetch);
    expect(state).toEqual({ kind: 'unreachable' });
  });

  it('服务返回非 200 时视为 unreachable', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse({}, 500));
    expect(await fetchServiceStatus(fetchSpy as unknown as typeof fetch)).toEqual({
      kind: 'unreachable',
    });
  });

  it('服务返回结构不完整（realEnabled 非布尔）时视为 unreachable', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse({ model: 'x' }));
    expect(await fetchServiceStatus(fetchSpy as unknown as typeof fetch)).toEqual({
      kind: 'unreachable',
    });
  });
});

describe('真实分析请求：错误映射与超时', () => {
  it('服务端返回错误信息时原样呈现可读消息', async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValue(jsonResponse({ message: '服务端未配置 Key' }, 503));
    const out = await requestAnalyze({
      image: 'data:image/png;base64,x',
      source: 'camera',
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.message).toContain('服务端未配置 Key');
  });

  it('分析成功时返回归一化的结果', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(sampleResult));
    const out = await requestAnalyze({
      image: 'data:image/png;base64,x',
      source: 'camera',
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.result.summary).toBe('涂抹整体均匀');
  });

  it('模型返回异常结构时显示可读错误，不透传原始内容', async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValue(jsonResponse({ foo: 'bar' }, 200));
    const out = await requestAnalyze({
      image: 'data:image/png;base64,x',
      source: 'camera',
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.message).toContain('无法理解');
  });

  it('请求超过超时时间时返回可操作的超时提示', async () => {
    const fetchSpy = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError'))
          );
        })
    );
    const out = await requestAnalyze({
      image: 'data:image/png;base64,x',
      source: 'camera',
      fetchImpl: fetchSpy as unknown as typeof fetch,
      timeoutMs: 30,
    });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.message).toContain('超时');
  });

  it('外部中止（换照片/切模式）时提示请求已取消', async () => {
    const outer = new AbortController();
    const fetchSpy = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError'))
          );
          setTimeout(() => outer.abort(), 10);
        })
    );
    const out = await requestAnalyze({
      image: 'data:image/png;base64,x',
      source: 'camera',
      fetchImpl: fetchSpy as unknown as typeof fetch,
      signal: outer.signal,
    });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.message).toContain('取消');
  });
});

describe('照片与结果错配防护（analysisReducer）', () => {
  it('换照片时立即清除旧结果与旧错误', () => {
    let s: AnalysisState = { ...initialAnalysisState, photo: 'A', result: sampleResult, error: 'x' };
    s = analysisReducer(s, { type: 'SET_PHOTO', photo: 'B', source: 'camera' });
    expect(s.photo).toBe('B');
    expect(s.result).toBeNull();
    expect(s.error).toBeNull();
  });

  it('删除照片同样清除结果', () => {
    let s: AnalysisState = { ...initialAnalysisState, photo: 'A', result: sampleResult };
    s = analysisReducer(s, { type: 'SET_PHOTO', photo: null, source: null });
    expect(s.photo).toBeNull();
    expect(s.result).toBeNull();
  });

  it('照片 A 的过期分析结果不会出现在照片 B 下面', () => {
    let s: AnalysisState = { ...initialAnalysisState, photo: 'A' };
    const idA = s.requestId;
    s = analysisReducer(s, { type: 'START', requestId: idA });
    // 分析途中换了照片
    s = analysisReducer(s, { type: 'SET_PHOTO', photo: 'B', source: 'camera' });
    // 照片 A 的响应这时才回来
    s = analysisReducer(s, { type: 'SUCCESS', requestId: idA, result: sampleResult });
    expect(s.photo).toBe('B');
    expect(s.result).toBeNull();
    expect(s.analyzing).toBe(false);
  });

  it('切换模式作废进行中的请求，过期响应被忽略', () => {
    let s: AnalysisState = { ...initialAnalysisState, photo: 'A' };
    const id = s.requestId;
    s = analysisReducer(s, { type: 'START', requestId: id });
    s = analysisReducer(s, { type: 'SET_MODE', mode: 'demo' });
    s = analysisReducer(s, { type: 'FAILURE', requestId: id, message: '迟到的错误' });
    expect(s.error).toBeNull();
    expect(s.analyzing).toBe(false);
  });

  it('匹配当前上下文的响应正常写入', () => {
    let s: AnalysisState = { ...initialAnalysisState, photo: 'A' };
    const id = s.requestId;
    s = analysisReducer(s, { type: 'START', requestId: id });
    s = analysisReducer(s, { type: 'SUCCESS', requestId: id, result: sampleResult });
    expect(s.result).toEqual(sampleResult);
    expect(s.analyzing).toBe(false);
  });
});

describe('流程状态：返回保留、结束清空', () => {
  it('RESET 清空照片、结果与全部流程进度（含教学进度）', () => {
    let s = createInitialFlow();
    s = flowReducer(s, { type: 'SET_TARGET', product: { id: 'ZB-001', name: 'x', shade: 'y', finish: 'z' } });
    s = flowReducer(s, { type: 'SET_ACTUAL', product: { id: 'ZB-001', name: 'x', shade: 'y', finish: 'z' } });
    s = flowReducer(s, { type: 'SET_PHOTO', photo: 'data:...', source: 'camera' });
    s = flowReducer(s, {
      type: 'STEP_ACTION',
      action: { type: 'HYDRATE', state: { status: 'done', index: 4, completedIds: ['a','b','c','d','e'], skipped: false } },
    });
    s = flowReducer(s, { type: 'SET_REVIEW', mode: 'demo', result: sampleResult });
    expect(s.photo).not.toBeNull();
    expect(s.steps.summary.completed).toBe(5);

    s = flowReducer(s, { type: 'RESET' });
    expect(s).toEqual(createInitialFlow());
    expect(s.photo).toBeNull();
    expect(s.reviewResult).toBeNull();
    expect(s.steps.summary.completed).toBe(0);
    expect(s.steps.state.status).toBe('ready');
  });

  it('SET_PHOTO 空照片时清空来源', () => {
    let s = createInitialFlow();
    s = flowReducer(s, { type: 'SET_PHOTO', photo: 'data:...', source: 'upload' });
    expect(s.photoSource).toBe('upload');
    s = flowReducer(s, { type: 'SET_PHOTO', photo: null, source: null });
    expect(s.photoSource).toBeNull();
  });

  it('STEP_ACTION 只更新教学进度快照，不影响其他字段', () => {
    let s = createInitialFlow();
    s = flowReducer(s, { type: 'SET_PHOTO', photo: 'data:...', source: 'camera' });
    const photoBefore = s.photo;
    s = flowReducer(s, { type: 'STEP_ACTION', action: { type: 'HYDRATE', state: { status: 'paused', index: 2, completedIds: ['a','b'], skipped: false } } });
    expect(s.photo).toBe(photoBefore);
    expect(s.steps.state.status).toBe('paused');
    expect(s.steps.state.index).toBe(2);
    expect(s.steps.state.completedIds).toEqual(['a','b']);
    expect(s.steps.summary.completed).toBe(2);
    expect(s.steps.allCompleted).toBe(false);
  });
});

describe('语音识别错误处理：不无限重启', () => {
  it('权限拒绝/服务拒绝/网络异常不允许自动重启', () => {
    expect(shouldRestartAfterError('not-allowed')).toBe(false);
    expect(shouldRestartAfterError('service-not-allowed')).toBe(false);
    expect(shouldRestartAfterError('network')).toBe(false);
  });

  it('瞬态错误（no-speech/aborted）允许自动重启', () => {
    expect(shouldRestartAfterError('no-speech')).toBe(true);
    expect(shouldRestartAfterError('aborted')).toBe(true);
  });

  it('错误说明面向用户且提到可用按钮替代', () => {
    const e = describeVoiceError('not-allowed');
    expect(e.kind).toBe('not-allowed');
    expect(e.message).toContain('麦克风权限');
    expect(e.message).toContain('按钮');
  });

  it('语音指令解析保持不变', () => {
    expect(parseVoiceCommand('下一步')).toBe('next');
    expect(parseVoiceCommand('再说一遍')).toBe('repeat');
    expect(parseVoiceCommand('你好')).toBeNull();
  });
});
