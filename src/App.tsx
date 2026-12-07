import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { DemoState, Route } from './types';
import { SettingsProvider } from './state/SettingsContext';
import { TtsProvider, useTts } from './state/TtsContext';
import { AnnounceProvider, useAnnounce } from './state/AnnounceContext';
import {
  createInitialFlow,
  flowReducer,
  type FlowState,
} from './lib/flow';
import type { StepAction } from './lib/steps';
import Header from './components/Header';
import DemoPanel from './components/DemoPanel';
import Home from './pages/Home';
import ProductSelect from './pages/ProductSelect';
import ProductConfirm from './pages/ProductConfirm';
import CameraPrep from './pages/CameraPrep';
import StepGuide from './pages/StepGuide';
import Review from './pages/Review';
import Done from './pages/Done';

const ROUTE_TITLES: Record<Route, string> = {
  home: '首页',
  select: '选择目标口红',
  confirm: '确认产品',
  camera: '拍摄准备',
  steps: '分步助手',
  review: '妆后复核',
  done: '完成',
};

function FlowApp() {
  const [stack, setStack] = useState<Route[]>(['home']);
  const route = stack[stack.length - 1];
  const [flow, dispatchFlow] = useReducer(flowReducer, undefined, createInitialFlow);
  const [demo, setDemo] = useState<DemoState>({
    reviewPreset: 'ok',
    forceCameraFail: false,
  });
  /** 从复核页"再调整一下"回到分步助手时，直接跳到最后一步 */
  const [stepsAdjustIntent, setStepsAdjustIntent] = useState(false);

  const announce = useAnnounce();
  const tts = useTts();
  const mainRef = useRef<HTMLElement>(null);

  /** 前进到下一页（保留本次流程状态，包括教学进度） */
  const navigate = useCallback(
    (next: Route) => {
      tts.stop();
      setStack((s) => (s[s.length - 1] === next ? s : [...s, next]));
    },
    [tts]
  );

  /** 返回上一步：只弹导航栈，保留本次已选择的产品、照片与教学进度 */
  const back = useCallback(() => {
    tts.stop();
    setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
  }, [tts]);

  /**
   * 结束本次使用：清空照片、复核结果与流程进度（含教学进度）后回到首页。
   * 用户主动保存的无障碍偏好与体验反馈不受影响。
   */
  const endSession = useCallback(() => {
    tts.stop();
    dispatchFlow({ type: 'RESET' });
    setStepsAdjustIntent(false);
    setStack(['home']);
  }, [tts]);

  /**
   * 教学状态由上层 FlowState 唯一持有：StepGuide 是完全受控组件，
   * 只派发动作、不保存副本。回调引用稳定，避免子组件 effect 反复触发。
   */
  const handleStepAction = useCallback(
    (action: StepAction) => dispatchFlow({ type: 'STEP_ACTION', action }),
    []
  );

  // 流程切换时把焦点移到主内容区，方便键盘与屏幕阅读器用户
  useEffect(() => {
    mainRef.current?.focus();
    announce(`已进入：${ROUTE_TITLES[route]}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

  return (
    <>
      <Header onBack={back} canBack={route !== 'home'} route={route} />
      <main ref={mainRef} tabIndex={-1} aria-label={`妆伴 · ${ROUTE_TITLES[route]}`}>
        {route === 'home' && <Home onStart={() => navigate('select')} />}
        {route === 'select' && (
          <ProductSelect
            onConfirmTarget={(product) => {
              dispatchFlow({ type: 'SET_TARGET', product });
              navigate('confirm');
            }}
          />
        )}
        {route === 'confirm' && flow.target && (
          <ProductConfirm
            target={flow.target}
            onConfirmed={(product) => {
              dispatchFlow({ type: 'SET_ACTUAL', product });
              navigate('camera');
            }}
            onChangeTarget={() => navigate('select')}
          />
        )}
        {route === 'camera' && (
          <CameraPrep
            demo={demo}
            onConsumeCameraFail={() =>
              setDemo((d) => ({ ...d, forceCameraFail: false }))
            }
            onNext={() => navigate('steps')}
          />
        )}
        {route === 'steps' && (
          <StepGuide
            stepState={flow.steps.state}
            onStepAction={handleStepAction}
            adjustIntent={stepsAdjustIntent}
            onAdjustIntentConsumed={() => setStepsAdjustIntent(false)}
            onFinish={() => navigate('review')}
            onLeave={() => tts.stop()}
            onEndSession={endSession}
          />
        )}
        {route === 'review' && (
          <Review
            demo={demo}
            flow={flow as FlowState}
            onPhotoChange={(photo, source) =>
              dispatchFlow({ type: 'SET_PHOTO', photo, source })
            }
            onAdjust={() => {
              setStepsAdjustIntent(true);
              navigate('steps');
            }}
            onDone={(mode, result) => {
              dispatchFlow({ type: 'SET_REVIEW', mode, result });
              navigate('done');
            }}
            onConsumeCameraFail={() =>
              setDemo((d) => ({ ...d, forceCameraFail: false }))
            }
          />
        )}
        {route === 'done' && (
          <Done flow={flow as FlowState} onEndSession={endSession} />
        )}
      </main>
      <DemoPanel demo={demo} onChange={setDemo} route={route} onJump={navigate} />
    </>
  );
}

export default function App() {
  return (
    <SettingsProvider>
      <TtsProvider>
        <AnnounceProvider>
          <FlowApp />
        </AnnounceProvider>
      </TtsProvider>
    </SettingsProvider>
  );
}