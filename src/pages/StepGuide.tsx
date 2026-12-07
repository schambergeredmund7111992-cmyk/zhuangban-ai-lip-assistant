import { useEffect, useRef } from 'react';
import {
  GUIDE_STEPS,
  completionKind,
  progressText,
  type StepAction,
  type StepMachineState,
} from '../lib/steps';
import { useTts } from '../state/TtsContext';
import { useAnnounce } from '../state/AnnounceContext';
import {
  useVoiceCommands,
  type VoiceCommand,
} from '../hooks/useVoiceCommands';

interface Props {
  /**
   * 教学进度由上层 FlowState 持有，**StepGuide 不再维护任何本地副本**。
   * - 重新挂载/返回页面时，父组件传入同一份 stepState 即可继续；
   * - StepGuide 卸载不会清空上层状态；
   * - 离页清理只负责"停止语音/通知上层"，与状态完全解耦。
   */
  stepState: StepMachineState;
  /**
   * 派发一个状态变更动作。
   * 由上层 reducer（App / FlowState）统一处理，组件本身不再持有 reducer state。
   * 这样既消除父子两份 state 通过 effect 持续同步导致的循环更新，
   * 也避免任何"effect → 同步 → 新回调 → effect"的副作用。
   */
  onStepAction: (action: StepAction) => void;
  /** 从复核页"再调整一下"进入时，跳到最后一步并切到 guiding */
  adjustIntent: boolean;
  onAdjustIntentConsumed: () => void;
  /** 进入 done 后通知上层跳转到复核页 */
  onFinish: () => void;
  /** 卸载/离开本页时通知上层（用于上层停止语音播报等收尾） */
  onLeave: () => void;
  /** 结束本次使用：清空照片与流程进度后返回首页 */
  onEndSession: () => void;
}

/**
 * 分步助手页面（完全受控）。
 *
 * 修复的缺陷：
 * - 不再持有内部 reducer state，"父子两份 state 通过 effect 同步"导致的循环更新根除；
 * - 卸载清理依赖用 ref 持有，翻页触发的普通重渲染不会再次执行 tts.stop()；
 *   只有真正卸载时 cleanup 才会触发。
 * - 真实完成记录（completedIds）与当前步骤位置（index）严格分离，
 *   "再调整一下"只移动 index，不修改 completedIds / skipped；
 *   跳过教学后再调整仍显示"已跳过教学"而不是"全部完成"。
 * - 离开本页（不是结束本次使用）不清空上层状态，返回后自动恢复；
 *   只有顶层 RESET（结束本次使用 / 开始全新流程）才清空。
 */
export default function StepGuide({
  stepState,
  onStepAction,
  adjustIntent,
  onAdjustIntentConsumed,
  onFinish,
  onLeave,
  onEndSession,
}: Props) {
  const tts = useTts();
  const announce = useAnnounce();

  // 把"离页清理"用到的最新回调放在 ref 里：effect deps 为 []，
  // 只在真正卸载时调用 tts.stop() / onLeave()。避免父级普通重渲染
  // （例如 onLeave 重新创建）再次触发离页停止播报，把翻页播报打断。
  const ttsRef = useRef(tts);
  const onLeaveRef = useRef(onLeave);
  useEffect(() => {
    ttsRef.current = tts;
    onLeaveRef.current = onLeave;
  });
  useEffect(() => {
    return () => {
      ttsRef.current.stop();
      onLeaveRef.current();
    };
  }, []);

  // 「再调整一下」意图只消费一次
  const consumedRef = useRef(false);
  useEffect(() => {
    if (adjustIntent && !consumedRef.current) {
      consumedRef.current = true;
      onStepAction({ type: 'GOTO_ADJUST' });
      onAdjustIntentConsumed();
    }
  }, [adjustIntent, onStepAction, onAdjustIntentConsumed]);

  // 进入/切换步骤时播报；只在 status/index 真正变化时触发，
  // 不依赖 tts/announce 这类对象身份，因此不引发循环。
  const lastAnnouncedIndexRef = useRef<number | null>(null);
  const lastAnnouncedStatusRef = useRef<StepMachineState['status'] | null>(null);
  useEffect(() => {
    const statusChanged = lastAnnouncedStatusRef.current !== stepState.status;
    const indexChanged = lastAnnouncedIndexRef.current !== stepState.index;
    if (!statusChanged && !indexChanged) return;
    lastAnnouncedStatusRef.current = stepState.status;
    lastAnnouncedIndexRef.current = stepState.index;
    if (stepState.status === 'guiding') {
      const step = GUIDE_STEPS[stepState.index];
      tts.speak(`${step.title}。${step.text}`);
      announce(`第${stepState.index + 1}步：${step.title}`);
    } else if (stepState.status === 'done') {
      const kind = completionKind(stepState, {
        completed: stepState.completedIds.length,
        skipped: stepState.skipped,
        total: GUIDE_STEPS.length,
      });
      if (kind === 'skipped') {
        tts.speak('已跳过教学。现在可以进入妆后复核。');
        announce('已跳过教学');
      } else if (kind === 'all-done') {
        tts.speak('教学完成。现在可以进入妆后复核。');
        announce('教学完成');
      } else {
        tts.speak('已完成部分教学。可以进入妆后复核或继续。');
        announce('已完成部分教学');
      }
    } else if (stepState.status === 'paused') {
      announce('已暂停');
    }
  }, [stepState.status, stepState.index, stepState.completedIds, stepState.skipped, tts, announce]);

  const handleCommand = (cmd: VoiceCommand) => {
    switch (cmd) {
      case 'stopSpeech':
        tts.stop();
        break;
      case 'repeat':
        if (stepState.status === 'guiding') {
          const step = GUIDE_STEPS[stepState.index];
          tts.speak(`${step.title}。${step.text}`);
        }
        break;
      case 'next':
        if (stepState.status === 'guiding') onStepAction({ type: 'NEXT' });
        break;
      case 'prev':
        if (stepState.status === 'guiding') onStepAction({ type: 'PREV' });
        break;
      case 'pause':
        if (stepState.status === 'guiding') {
          tts.stop();
          onStepAction({ type: 'PAUSE' });
        }
        break;
      case 'resume':
        if (stepState.status === 'paused') onStepAction({ type: 'RESUME' });
        break;
    }
  };

  const voice = useVoiceCommands({
    active: stepState.status === 'guiding' || stepState.status === 'paused',
    speaking: tts.speaking,
    onCommand: handleCommand,
  });

  const step = GUIDE_STEPS[stepState.index];

  return (
    <div data-testid="step-guide">
      <h1>分步助手</h1>
      <p className="progress" aria-live="off" data-testid="progress-text">
        {progressText(stepState)}
      </p>

      {stepState.status === 'ready' && (
        <>
          <p>
            共 {GUIDE_STEPS.length} 步，每步一条简短提示。提示只是参考，
            欢迎沿用你自己熟悉的手法。
          </p>
          <div className="step-controls">
            <button
              type="button"
              className="primary"
              onClick={() => onStepAction({ type: 'START' })}
            >
              开始教学
            </button>
            <button
              type="button"
              onClick={() => {
                tts.stop();
                onStepAction({ type: 'SKIP_TO_END' });
              }}
            >
              我很熟练，跳过教学
            </button>
          </div>
        </>
      )}

      {stepState.status === 'guiding' && (
        <>
          <h2 className="step-title" data-testid="step-title">
            第 {stepState.index + 1} 步：{step.title}
          </h2>
          <p className="step-text">{step.text}</p>

          <div className="step-controls">
            <button type="button" onClick={() => onStepAction({ type: 'PREV' })}>
              上一步
            </button>
            <button type="button" onClick={() => handleCommand('repeat')}>
              重复
            </button>
            <button
              type="button"
              onClick={() => {
                tts.stop();
                onStepAction({ type: 'PAUSE' });
              }}
            >
              暂停
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => onStepAction({ type: 'NEXT' })}
            >
              下一步
            </button>
          </div>
        </>
      )}

      {stepState.status === 'paused' && (
        <div className="panel" role="group" aria-label="已暂停">
          <h2 className="step-title">已暂停</h2>
          <p>
            当前停在：第 {stepState.index + 1} 步「{step.title}」。可以随时继续。
          </p>
          <div className="step-controls">
            <button
              type="button"
              className="primary"
              onClick={() => onStepAction({ type: 'RESUME' })}
            >
              继续
            </button>
            <button type="button" onClick={onEndSession}>
              结束本次使用
            </button>
          </div>
        </div>
      )}

      {stepState.status === 'done' && (
        <DonePanel
          state={stepState}
          onEnterReview={onFinish}
          onEndSession={onEndSession}
          onTtsStop={() => tts.stop()}
        />
      )}

      <hr className="divider" />
      <h2 style={{ fontSize: '1.05rem' }}>语音指令（可选）</h2>
      {voice.supported ? (
        <>
          <p className="muted" style={{ margin: '0.2rem 0 0.6rem' }}>
            识别开启后可说：重复、下一步、上一步、暂停、继续。两点限制：
            助手播报期间识别会自动暂停，因此<strong>语音不能打断播报</strong>，
            需要立即停止时请点顶栏「停止播报」按钮；所有操作也都可以用页面按钮完成。
            离开本页会停止识别，回来后不会自动开启。
          </p>
          {voice.error && (
            <div className="alert-danger" role="alert">
              <p style={{ margin: '0 0 0.5rem' }}>{voice.error.message}</p>
              <button type="button" onClick={voice.retry}>
                重试语音识别
              </button>
            </div>
          )}
          <button
            type="button"
            aria-pressed={voice.listening}
            onClick={() => (voice.listening ? voice.stop() : voice.start())}
          >
            语音指令：{voice.listening ? '监听中（点击关闭）' : '已关闭（点击开启）'}
          </button>
        </>
      ) : (
        <p className="muted">
          当前浏览器不支持语音识别。没有关系——所有操作都可以通过按钮完成，
          语音播报仍然可用。
        </p>
      )}
    </div>
  );
}

/**
 * 完成态面板：根据 stepState 真实展示"已跳过/完成部分/全部完成"。
 * 与 Done 页使用同一套 completionKind 判定，文字、语音播报、完成页三处
 * 不会出现"页面说全部完成、但跳过标记还在"的不一致。
 */
function DonePanel({
  state,
  onEnterReview,
  onEndSession,
  onTtsStop,
}: {
  state: StepMachineState;
  onEnterReview: () => void;
  onEndSession: () => void;
  onTtsStop: () => void;
}) {
  const total = GUIDE_STEPS.length;
  const kind = completionKind(state, {
    completed: state.completedIds.length,
    skipped: state.skipped,
    total,
  });

  let title: string;
  let detail: string;
  let dataAttr: string;
  if (kind === 'skipped') {
    title = '已跳过教学';
    detail = '你选择了跳过教学。';
    dataAttr = 'completion-skipped';
  } else if (kind === 'all-done') {
    title = '教学完成 🎉';
    detail = `已完成全部 ${total} 步。`;
    dataAttr = 'completion-all';
  } else {
    title = `完成 ${state.completedIds.length} / ${total} 步`;
    detail = `目前完成了 ${state.completedIds.length} 步，可以继续下一步，也可以直接进入妆后复核。`;
    dataAttr = 'completion-partial';
  }

  return (
    <div className="alert-ok" data-testid={dataAttr} data-completion-kind={kind}>
      <h2 style={{ marginTop: 0 }}>{title}</h2>
      <p>
        {detail}
        接下来可以拍照做妆后复核。
      </p>
      <div className="step-controls">
        <button
          type="button"
          className="primary"
          onClick={() => {
            onTtsStop();
            onEnterReview();
          }}
        >
          进入妆后复核
        </button>
        <button type="button" onClick={onEndSession}>
          结束本次使用
        </button>
      </div>
    </div>
  );
}