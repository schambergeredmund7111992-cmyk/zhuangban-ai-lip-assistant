import type { ReviewResult } from '../types';

export type PhotoSourceForAnalysis = 'camera' | 'upload';

/** 服务端 /api/status 的响应结构 */
export interface ServiceStatus {
  realEnabled: boolean;
  model: string | null;
}

/**
 * 前端视角的服务状态：
 * - checking：尚未探测
 * - unreachable：分析服务未启动或网络不通（此时不能说"未配置"，只是连不上）
 * - ok：服务已响应；realEnabled=false 表示已启动但未配置 API Key
 */
export type ServiceState =
  | { kind: 'checking' }
  | { kind: 'unreachable' }
  | { kind: 'ok'; status: ServiceStatus };

type FetchLike = typeof fetch;

/** 探测分析服务状态。统一使用 GET /api/status（与服务端约定一致）。 */
export async function fetchServiceStatus(
  fetchImpl: FetchLike = fetch,
  signal?: AbortSignal
): Promise<ServiceState> {
  try {
    const res = await fetchImpl('/api/status', { method: 'GET', signal });
    if (!res.ok) return { kind: 'unreachable' };
    const data = (await res.json()) as Partial<ServiceStatus>;
    if (typeof data?.realEnabled !== 'boolean') return { kind: 'unreachable' };
    return {
      kind: 'ok',
      status: { realEnabled: data.realEnabled, model: data.model ?? null },
    };
  } catch {
    return { kind: 'unreachable' };
  }
}

export type AnalyzeOutcome =
  | { ok: true; result: ReviewResult }
  | { ok: false; message: string };

export interface AnalyzeOptions {
  image: string;
  source: PhotoSourceForAnalysis;
  fetchImpl?: FetchLike;
  /** 由调用方持有：换照片、切换模式、离开页面时中止请求 */
  signal?: AbortSignal;
  /** 超时毫秒数，默认 30000 */
  timeoutMs?: number;
}

function readableTimeoutMessage(): string {
  return '分析超时（超过 30 秒无响应）。请检查网络后重试，或改用演示模式查看示例。';
}

/**
 * 请求真实分析。请求绑定调用时的照片与来源；调用方负责在状态变化时 abort。
 * 返回可读的失败信息，不抛异常。
 */
export async function requestAnalyze({
  image,
  source,
  fetchImpl = fetch,
  signal,
  timeoutMs = 30_000,
}: AnalyzeOptions): Promise<AnalyzeOutcome> {
  const timeoutController = new AbortController();
  const timer = setTimeout(() => timeoutController.abort(), timeoutMs);
  // 手动组合外部 signal 与超时 signal（避免依赖 AbortSignal.any 的兼容性）
  const onOuterAbort = () => timeoutController.abort();
  signal?.addEventListener('abort', onOuterAbort);
  const outerAborted = () => Boolean(signal?.aborted);
  try {
    const res = await fetchImpl('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image, source }),
      signal: timeoutController.signal,
    });
    const data = (await res.json().catch(() => null)) as
      | (ReviewResult & { message?: string })
      | null;
    if (!res.ok) {
      return {
        ok: false,
        message:
          data?.message ??
          `分析服务返回了错误（HTTP ${res.status}）。可以重试，或改用演示模式。`,
      };
    }
    if (!data || typeof data.summary !== 'string') {
      return {
        ok: false,
        message: '分析服务返回了无法理解的结果。可以重试，或改用演示模式。',
      };
    }
    return {
      ok: true,
      result: {
        summary: data.summary,
        observations: Array.isArray(data.observations) ? data.observations : [],
        positions: Array.isArray(data.positions) ? data.positions : [],
        quality: typeof data.quality === 'string' ? data.quality : '未提供拍摄质量信息',
        needRetake: Boolean(data.needRetake),
      },
    };
  } catch (err) {
    if (outerAborted()) {
      return { ok: false, message: '请求已取消。' };
    }
    if (timeoutController.signal.aborted || (err as Error)?.name === 'AbortError') {
      return { ok: false, message: readableTimeoutMessage() };
    }
    return {
      ok: false,
      message:
        '无法连接分析服务。请确认已运行 npm run server，然后重试；或改用演示模式查看示例。',
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onOuterAbort);
  }
}
