import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import CameraCapture from '../components/CameraCapture';
import { MIRROR_NOTE, UPLOAD_DIRECTION_NOTE } from '../lib/match';
import {
  analysisReducer,
  initialAnalysisState,
} from '../lib/analysisState';
import {
  fetchServiceStatus,
  requestAnalyze,
  type ServiceState,
} from '../lib/api';
import type { FlowState } from '../lib/flow';
import type { DemoState, ReviewMode, ReviewPreset, ReviewResult } from '../types';
import { useTts } from '../state/TtsContext';
import { useAnnounce } from '../state/AnnounceContext';

interface Props {
  demo: DemoState;
  flow: FlowState;
  onPhotoChange: (photo: string | null, source: 'camera' | 'upload' | null) => void;
  onAdjust: () => void;
  onDone: (mode: ReviewMode, result: ReviewResult | null) => void;
  onConsumeCameraFail: () => void;
}

const PRESETS: { value: ReviewPreset; label: string }[] = [
  { value: 'ok', label: '未发现明显问题' },
  { value: 'boundary', label: '疑似局部越界' },
  { value: 'unsuitable', label: '照片不适合判断' },
];

const DEMO_DISCLAIMER =
  '以下为界面示例，用于演示复核结果的呈现方式，不代表你当前的涂抹情况。';

/** 演示模式的预设结果（与用户照片内容无关） */
function buildDemoResult(preset: ReviewPreset): ReviewResult {
  switch (preset) {
    case 'ok':
      return {
        summary: '示例：未发现明显问题',
        observations: ['（示例文案）唇部涂抹整体均匀', '（示例文案）唇线边缘清晰'],
        positions: ['（示例文案）无越界迹象'],
        quality: '（示例文案）光照均匀，画面清晰',
        needRetake: false,
      };
    case 'boundary':
      return {
        summary: '示例：疑似局部越界',
        observations: [
          '（示例文案）嘴角附近疑似有少量唇膏越出唇线',
          '（示例文案）其余区域涂抹整体均匀',
        ],
        positions: [
          '（示例文案）你的右侧嘴角附近（照片左侧，对应你的右侧面部）',
          '（示例文案）其余区域无越界迹象',
        ],
        quality: '（示例文案）光照均匀，画面清晰',
        needRetake: false,
      };
    case 'unsuitable':
      return {
        summary: '示例：照片不适合判断',
        observations: ['（示例文案）画面整体偏暗，无法可靠观察唇部涂抹情况'],
        positions: ['（示例文案）照片不适合判断，不提供位置信息'],
        quality: '（示例文案）光线不足，画面偏暗',
        needRetake: true,
      };
  }
}

function serviceStateText(service: ServiceState): string {
  switch (service.kind) {
    case 'checking':
      return '正在检测分析服务……';
    case 'unreachable':
      return '分析服务未启动或无法连接（需要在本机运行 npm run server）';
    case 'ok':
      return service.status.realEnabled
        ? `已配置分析服务（模型 ${service.status.model}）。是否实际可用，会在分析时验证。`
        : '分析服务已启动，但未配置 API Key，真实分析不可用';
  }
}

export default function Review({
  demo,
  flow,
  onPhotoChange,
  onAdjust,
  onDone,
  onConsumeCameraFail,
}: Props) {
  const [service, setService] = useState<ServiceState>({ kind: 'checking' });
  const [mode, setMode] = useState<ReviewMode>('demo');
  const [preset, setPreset] = useState<ReviewPreset>(demo.reviewPreset);
  const [analysis, dispatchAnalysis] = useReducer(
    analysisReducer,
    initialAnalysisState
  );
  /** 当前进行中请求的中止器：换照片 / 切模式 / 离开页面时取消 */
  const abortRef = useRef<AbortController | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const tts = useTts();
  const announce = useAnnounce();

  // 探测分析服务状态（GET /api/status）
  useEffect(() => {
    const controller = new AbortController();
    fetchServiceStatus(fetch, controller.signal).then(setService);
    return () => controller.abort();
  }, []);

  // 演示控制面板切换预设时同步
  useEffect(() => {
    setPreset(demo.reviewPreset);
  }, [demo.reviewPreset]);

  // 上层流程照片变化 → 同步进分析状态机（会作废进行中的请求并清空旧结果）
  useEffect(() => {
    dispatchAnalysis({
      type: 'SET_PHOTO',
      photo: flow.photo,
      source: flow.photoSource,
    });
  }, [flow.photo, flow.photoSource]);

  // 进行中的请求：照片或模式变化、组件卸载时取消
  const abortInFlight = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    []
  );

  // 分析失败提示出现后聚焦，方便键盘与屏幕阅读器用户
  useEffect(() => {
    if (analysis.error) errorRef.current?.focus();
  }, [analysis.error]);

  const upload = async () => {
    if (!flow.photo) return;
    abortInFlight();
    const requestId = analysis.requestId;
    const controller = new AbortController();
    abortRef.current = controller;
    dispatchAnalysis({ type: 'START', requestId });
    const outcome = await requestAnalyze({
      image: flow.photo,
      source: flow.photoSource === 'upload' ? 'upload' : 'camera',
      signal: controller.signal,
    });
    abortRef.current = null;
    // 仅当响应仍属于当前照片/模式上下文时才写入，过期响应一律忽略
    if (outcome.ok) {
      dispatchAnalysis({ type: 'SUCCESS', requestId, result: outcome.result });
      tts.speak(`分析完成。${outcome.result.summary}。`);
      announce('真实分析完成');
    } else {
      dispatchAnalysis({ type: 'FAILURE', requestId, message: outcome.message });
    }
  };

  const realAvailable = service.kind === 'ok' && service.status.realEnabled;
  const demoRes = buildDemoResult(preset);
  const directionNote =
    flow.photoSource === 'upload' ? UPLOAD_DIRECTION_NOTE : MIRROR_NOTE;

  const switchMode = (next: ReviewMode) => {
    if (next === mode) return;
    abortInFlight(); // 切换模式时取消进行中的分析
    setMode(next);
    dispatchAnalysis({ type: 'SET_MODE', mode: next });
  };

  const retake = () => {
    abortInFlight();
    onPhotoChange(null, null);
  };

  return (
    <div>
      <h1>妆后复核</h1>

      <fieldset>
        <legend>选择复核模式</legend>
        <div className="option-item">
          <input
            type="radio"
            id="mode-demo"
            name="review-mode"
            checked={mode === 'demo'}
            onChange={() => switchMode('demo')}
          />
          <label htmlFor="mode-demo" className="option-body">
            <span className="option-title">演示模式</span>
            <span className="muted">
              用预设结果展示复核是什么样子，结果始终标注"模拟"，与你的照片内容无关
            </span>
          </label>
        </div>
        <div className="option-item">
          <input
            type="radio"
            id="mode-real"
            name="review-mode"
            checked={mode === 'real'}
            disabled={!realAvailable}
            onChange={() => switchMode('real')}
          />
          <label htmlFor="mode-real" className="option-body">
            <span className="option-title">真实分析模式</span>
            <span className="muted">{serviceStateText(service)}</span>
          </label>
        </div>
      </fieldset>

      <h2>{mode === 'demo' ? '拍摄妆后照片（可选）' : '拍摄妆后照片'}</h2>
      <p className="muted">
        照片仅保存在本页内存中，结束本次使用或刷新页面即清除
        {mode === 'real'
          ? '；上传分析前会再次说明去向并征求你的确认'
          : '；演示模式下照片不会被分析，也不会上传'}
        。
      </p>
      {flow.photo ? (
        <div>
          <div className="camera-box">
            <img
              src={flow.photo}
              alt={
                flow.photoSource === 'upload'
                  ? '上传的妆后照片预览'
                  : '妆后照片预览（应用内拍摄）'
              }
            />
          </div>
          <p className="muted" style={{ margin: '0.3rem 0 0.8rem' }}>
            照片来源：
            {flow.photoSource === 'upload' ? '用户上传' : '应用内拍摄'}
            {flow.photoSource === 'upload' ? '（左右方向未知，分析时不会猜测）' : ''}
          </p>
          <button type="button" onClick={retake}>
            重新拍摄 / 删除照片
          </button>
        </div>
      ) : (
        <CameraCapture
          onCapture={(dataUrl, source) => {
            onPhotoChange(dataUrl, source);
            announce(source === 'upload' ? '已使用上传的照片' : '照片已拍摄');
          }}
          allowUpload
          forceFailOnce={demo.forceCameraFail}
          onFailConsumed={onConsumeCameraFail}
          captureLabel="拍摄妆后照片"
          tip="正对镜头，嘴唇位于画面中央，面向光源"
        />
      )}

      <hr className="divider" />

      {mode === 'demo' && (
        <>
          <div className="sim-banner" role="note">
            模拟结果，不是实际识别 —— 以下内容由演示预设生成，与你的照片内容无关。
          </div>
          <fieldset>
            <legend>
              选择演示预设 <span className="badge-demo">演示</span>
            </legend>
            {PRESETS.map((p) => (
              <div className="option-item" key={p.value}>
                <input
                  type="radio"
                  id={`preset-${p.value}`}
                  name="demo-preset"
                  value={p.value}
                  checked={preset === p.value}
                  onChange={() => setPreset(p.value)}
                />
                <label htmlFor={`preset-${p.value}`} className="option-title">
                  {p.label}
                </label>
              </div>
            ))}
          </fieldset>
          <div className="panel">
            <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>
              模拟复核结果：{demoRes.summary}
            </h2>
            <p className="muted" style={{ margin: 0 }}>
              {DEMO_DISCLAIMER}
            </p>
            <p className="muted" style={{ margin: '0.4rem 0 0' }}>
              {MIRROR_NOTE}
            </p>
            <h3 style={{ marginBottom: 0 }}>观察到的内容</h3>
            <ul>
              {demoRes.observations.map((o) => (
                <li key={o}>{o}</li>
              ))}
            </ul>
            <h3 style={{ marginBottom: 0 }}>位置</h3>
            <ul>
              {demoRes.positions.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <p>
              <strong>拍摄质量：</strong>
              {demoRes.quality}
            </p>
            <p>
              <strong>是否建议重拍：</strong>
              {demoRes.needRetake ? '是，建议重拍' : '否'}
            </p>
          </div>
        </>
      )}

      {mode === 'real' && realAvailable && (
        <>
          <div className="panel">
            <h2 style={{ marginTop: 0, fontSize: '1.1rem' }}>上传前请确认</h2>
            <p style={{ margin: 0 }}>
              点击上传后，这张照片将被发送到<strong>你在服务端配置的分析服务</strong>
              （模型：{service.kind === 'ok' ? service.status.model : '未知'}），
              <strong>仅用于本次唇部涂抹观察</strong>：描述可观察到的涂抹情况、位置、
              拍摄质量与是否需要重拍。无法确定的信息会如实告知，不做猜测；
              不评价颜值，不做医疗判断，不输出没有依据的分数。
            </p>
            <p className="muted" style={{ marginBottom: 0 }}>
              照片经过后是否被该第三方模型服务留存，取决于其隐私政策，
              我们无法代替它做出承诺，请确认你了解并同意后再上传。
            </p>
          </div>
          {analysis.error && (
            <div className="alert-danger" role="alert" ref={errorRef} tabIndex={-1}>
              <p style={{ margin: '0 0 0.5rem' }}>{analysis.error}</p>
              <button type="button" onClick={upload}>
                重试分析
              </button>
            </div>
          )}
          <div className="step-controls">
            <button
              type="button"
              className="primary"
              disabled={!flow.photo || analysis.analyzing}
              onClick={upload}
            >
              {analysis.analyzing ? '正在分析……' : '确认并上传分析'}
            </button>
          </div>
          {analysis.analyzing && (
            <p className="muted" role="status">
              正在分析当前这张照片……
            </p>
          )}
          {analysis.result && (
            <div className="panel">
              <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>
                AI 观察结果：{analysis.result.summary}
              </h2>
              <p className="muted" style={{ margin: 0 }}>
                {directionNote}
              </p>
              <h3 style={{ marginBottom: 0 }}>观察到的内容</h3>
              <ul>
                {analysis.result.observations.map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ul>
              <h3 style={{ marginBottom: 0 }}>位置</h3>
              <ul>
                {analysis.result.positions.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
              <p>
                <strong>拍摄质量：</strong>
                {analysis.result.quality}
              </p>
              <p>
                <strong>是否建议重拍：</strong>
                {analysis.result.needRetake ? '是，建议重拍' : '否'}
              </p>
            </div>
          )}
        </>
      )}

      <hr className="divider" />
      <h2>接下来由你决定</h2>
      <div className="step-controls">
        <button type="button" onClick={retake}>
          重新拍摄
        </button>
        <button type="button" onClick={onAdjust}>
          再调整一下（回到分步助手）
        </button>
        <button
          type="button"
          className="primary"
          onClick={() => onDone(mode, mode === 'demo' ? demoRes : analysis.result)}
        >
          结束，查看本次记录
        </button>
      </div>
    </div>
  );
}
