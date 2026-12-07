// @vitest-environment jsdom
/**
 * StepGuide 的**真实组件级**验证（React Testing Library 挂载，不是只跑 reducer）。
 *
 * 覆盖本轮修复的真实缺陷：
 * 1. 父子两份状态通过 effect 同步 → 循环更新（Maximum update depth exceeded）
 * 2. 完成记录被 index 推算污染："跳过 → 调整 → 下一步" 不能是 5/5
 * 3. 跨页面返回丢失进度
 * 4. 离页清理因依赖不稳定被普通重渲染误触发
 * 5. 重新进入自动开启麦克风
 *
 * 允许 mock 的范围：TTS（jsdom 无 speechSynthesis）、SpeechRecognition 构造器。
 * 不 mock：flowReducer / stepReducer / StepGuide 自身的渲染与跳转逻辑。
 */
import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  describe,
  expect,
  it,
  vi,
  beforeAll,
  beforeEach,
  afterEach,
  afterAll,
} from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import StepGuide from '../pages/StepGuide';
import { createInitialFlow, flowReducer } from '../lib/flow';
import type { StepAction } from '../lib/steps';

/** TTS 在 jsdom 下不可用，替换为可观测的桩（还原真实调用语义：speak/stop） */
const { ttsMock } = vi.hoisted(() => ({
  ttsMock: {
    speak: vi.fn(),
    stop: vi.fn(),
    speaking: false,
    supported: true,
  },
}));

vi.mock('../state/TtsContext', () => ({
  useTts: () => ttsMock,
  TtsProvider: ({ children }: { children: ReactNode }) => children,
}));

/** 语音识别构造器桩：记录真实 start/stop/abort 调用 */
class MockSpeechRecognition {
  static instances: MockSpeechRecognition[] = [];
  lang = '';
  continuous = false;
  interimResults = false;
  onresult: ((e: unknown) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();
  constructor() {
    MockSpeechRecognition.instances.push(this);
  }
}

/**
 * 单次挂载允许的状态派发次数上限。
 *
 * 存在"父子 effect 互相触发"的循环缺陷时，dispatch 会被无限调用，
 * 测试会挂死而不是失败。这里做熔断：超过预算后停止派发，
 * 让循环自然终止，测试得以**快速失败**并给出明确断言。
 */
const LOOP_BUDGET = 200;

/**
 * 受控父组件：等价于 App 的父子链路。
 * 教学状态只存在于 flowReducer 中，StepGuide 完全受控。
 */
function Harness({
  onActionRecord,
  onLeaveRecord,
}: {
  onActionRecord?: (a: StepAction) => void;
  onLeaveRecord?: () => void;
}) {
  const [flow, dispatch] = useReducer(flowReducer, undefined, createInitialFlow);
  const [route, setRoute] = useState<'steps' | 'review' | 'home'>('steps');
  const [adjustIntent, setAdjustIntent] = useState(false);
  /** 无关计数器：触发父组件普通重渲染（不卸载 StepGuide），用于验证离页清理不被误触发 */
  const [tick, setTick] = useState(0);

  // 用 ref 持有记录回调，保证派发函数引用稳定（与 App 中的 useCallback 一致）
  const actionRecordRef = useRef(onActionRecord);
  const leaveRecordRef = useRef(onLeaveRecord);
  useEffect(() => {
    actionRecordRef.current = onActionRecord;
    leaveRecordRef.current = onLeaveRecord;
  });
  const dispatchCountRef = useRef(0);

  const handleStepAction = useCallback((action: StepAction) => {
    dispatchCountRef.current += 1;
    if (dispatchCountRef.current > LOOP_BUDGET) return; // 熔断
    actionRecordRef.current?.(action);
    dispatch({ type: 'STEP_ACTION', action });
  }, []);

  return (
    <div>
      {/* 演示/测试用的路由切换入口，等价于 Header 返回 + 复核页"再调整一下" */}
      <button type="button" data-testid="rerender-parent" onClick={() => setTick(tick + 1)}>
        无关重渲染（{tick}）
      </button>
      <button type="button" data-testid="goto-review" onClick={() => setRoute('review')}>
        去复核页
      </button>
      <button type="button" data-testid="goto-steps" onClick={() => setRoute('steps')}>
        回到分步助手
      </button>
      <button
        type="button"
        data-testid="trigger-adjust"
        onClick={() => {
          setAdjustIntent(true);
          setRoute('steps');
        }}
      >
        再调整一下
      </button>
      <button
        type="button"
        data-testid="goto-home"
        onClick={() => {
          dispatch({ type: 'RESET' });
          setRoute('home');
        }}
      >
        结束本次使用
      </button>

      {route === 'steps' && (
        <StepGuide
          stepState={flow.steps.state}
          onStepAction={handleStepAction}
          adjustIntent={adjustIntent}
          onAdjustIntentConsumed={() => setAdjustIntent(false)}
          onFinish={() => setRoute('review')}
          onLeave={() => leaveRecordRef.current?.()}
          onEndSession={() => {
            dispatch({ type: 'RESET' });
            setRoute('home');
          }}
        />
      )}
      {route === 'review' && <p data-testid="review-page">复核页</p>}
      {route === 'home' && <p data-testid="home-page">首页</p>}
    </div>
  );
}

const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }));
const text = (id: string) => screen.getByTestId(id).textContent ?? '';

describe('StepGuide 组件级：挂载稳定性（循环更新回归）', () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeAll(() => {
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterAll(() => {
    consoleErrorSpy.mockRestore();
  });
  beforeEach(() => {
    consoleErrorSpy.mockClear();
    ttsMock.speak.mockClear();
    ttsMock.stop.mockClear();
    MockSpeechRecognition.instances = [];
  });
  afterEach(() => {
    cleanup();
  });

  it('渲染稳定：不出现 Maximum update depth exceeded，无用户操作时不产生状态更新', async () => {
    const actions: StepAction[] = [];
    render(<Harness onActionRecord={(a) => actions.push(a)} />);

    // 给 React 足够的调度时间，若存在 effect 循环会在此期间爆出警告
    await act(async () => {
      await new Promise((r) => setTimeout(r, 150));
    });

    const depthErrors = consoleErrorSpy.mock.calls.filter((c) =>
      /Maximum update depth/i.test(String(c[0]))
    );
    expect(depthErrors.map((c) => String(c[0]))).toEqual([]);
    // 没有用户操作 → 不应有任何 STEP_ACTION
    expect(actions).toEqual([]);
    // 页面仍在，且没有崩溃
    expect(screen.getByTestId('step-guide')).toBeTruthy();
  });

  it('点击"下一步"只派发一次 NEXT（不被同步循环放大）', async () => {
    const actions: StepAction[] = [];
    render(<Harness onActionRecord={(a) => actions.push(a)} />);
    click('开始教学');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    actions.length = 0;
    click('下一步');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(actions.map((a) => a.type)).toEqual(['NEXT']);
    expect(text('step-title')).toContain('第 2 步');
  });
});

describe('StepGuide 组件级：跨页面离开 → 返回 → 恢复', () => {
  beforeEach(() => {
    ttsMock.speak.mockClear();
    ttsMock.stop.mockClear();
    MockSpeechRecognition.instances = [];
  });
  afterEach(() => cleanup());

  it('教学中离开再回来：恢复原步骤与已完成记录，并可从原处继续', () => {
    render(<Harness />);
    click('开始教学');
    click('下一步');
    click('下一步');
    expect(text('step-title')).toContain('第 3 步');

    // 离开分步页（等价于顶栏返回 / 跳到复核页）
    fireEvent.click(screen.getByTestId('goto-review'));
    expect(screen.getByTestId('review-page')).toBeTruthy();

    // 回到分步助手
    fireEvent.click(screen.getByTestId('goto-steps'));
    expect(text('step-title')).toContain('第 3 步');

    // 完成记录保留：继续推进两步后当前在第 5 步，已完成前 4 步
    click('下一步');
    click('下一步');
    expect(text('step-title')).toContain('第 5 步');
    expect(text('progress-text')).toContain('完成 4 / 5 步');
  });

  it('普通重渲染不会误触发离页清理；真正卸载才 tts.stop', () => {
    const leaves: number[] = [];
    const { unmount } = render(<Harness onLeaveRecord={() => leaves.push(1)} />);
    click('开始教学');
    ttsMock.stop.mockClear();
    leaves.length = 0;

    // 父组件因无关 state 更新而重渲染（onLeave / tts 回调身份变化）
    const btn = screen.getByTestId('rerender-parent');
    fireEvent.click(btn);
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(text('step-title')).toContain('第 1 步'); // 页面正常，未被卸载
    expect(ttsMock.stop).not.toHaveBeenCalled();
    expect(leaves).toHaveLength(0);

    // 真正卸载（离开分步页）才触发离页清理
    unmount();
    expect(ttsMock.stop).toHaveBeenCalled();
    expect(leaves).toHaveLength(1);
  });

  it('结束本次使用清空教学记录：重新进入显示"开始教学"', () => {
    render(<Harness />);
    click('开始教学');
    click('下一步');
    click('下一步');
    expect(text('step-title')).toContain('第 3 步');

    // 结束本次使用（RESET）
    fireEvent.click(screen.getByTestId('goto-home'));
    expect(screen.getByTestId('home-page')).toBeTruthy();

    // 再次进入
    fireEvent.click(screen.getByTestId('goto-steps'));
    expect(screen.getByRole('button', { name: '开始教学' })).toBeTruthy();
    expect(text('progress-text')).toContain('第 1 步，共 5 步');
  });
});

describe('StepGuide 组件级：完成记录不被"再调整一下"污染', () => {
  beforeEach(() => {
    MockSpeechRecognition.instances = [];
  });
  afterEach(() => cleanup());

  it('路径 1：跳过 → 调整 → 下一步 → 完成面板仍是"已跳过教学"，不是 5/5', () => {
    render(<Harness />);
    click('我很熟练，跳过教学');
    expect(screen.getByTestId('completion-skipped')).toBeTruthy();
    expect(text('completion-skipped')).toContain('已跳过教学');

    // 复核页点"再调整一下"
    fireEvent.click(screen.getByTestId('trigger-adjust'));
    expect(text('step-title')).toContain('第 5 步');

    // 在收尾步点下一步 → 回到 done
    click('下一步');
    expect(screen.getByTestId('completion-skipped')).toBeTruthy();
    expect(screen.queryByTestId('completion-all')).toBeNull();
    expect(text('completion-skipped')).toContain('已跳过教学');
    expect(text('progress-text')).toBe('已跳过教学');
  });

  it('路径 2：完成前两步 → 去复核 → 调整收尾 → 完成面板是"完成 2 / 5 步"', () => {
    render(<Harness />);
    click('开始教学');
    click('下一步');
    click('下一步');
    fireEvent.click(screen.getByTestId('goto-review'));
    fireEvent.click(screen.getByTestId('trigger-adjust'));
    click('下一步');

    expect(screen.getByTestId('completion-partial')).toBeTruthy();
    expect(text('completion-partial')).toContain('完成 3 / 5 步');
    expect(text('completion-partial')).not.toContain('全部 5 步');
    expect(screen.queryByTestId('completion-all')).toBeNull();
  });

  it('路径 3：完整完成五步 → 调整 → 下一步 → 仍是全部完成', () => {
    render(<Harness />);
    click('开始教学');
    for (let i = 0; i < 5; i++) click('下一步');
    expect(screen.getByTestId('completion-all')).toBeTruthy();

    fireEvent.click(screen.getByTestId('trigger-adjust'));
    click('下一步');
    expect(screen.getByTestId('completion-all')).toBeTruthy();
    expect(text('completion-all')).toContain('已完成全部 5 步');
  });

  it('路径 4：NEXT → PREV → NEXT 不重复计数，进度文本不倒退', () => {
    render(<Harness />);
    click('开始教学');
    click('下一步');
    click('下一步');
    click('上一步');
    click('下一步');
    expect(text('step-title')).toContain('第 3 步');
    expect(text('progress-text')).toContain('第 3 步，共 5 步');
    // 推到收尾步看完成数：PREV→NEXT 的那一趟没有重复计入，应为 4（不是 5）
    click('下一步');
    click('下一步');
    expect(text('progress-text')).toContain('完成 4 / 5 步');
  });
});

describe('StepGuide 组件级：语音识别生命周期', () => {
  beforeAll(() => {
    (
      window as unknown as { SpeechRecognition: typeof MockSpeechRecognition }
    ).SpeechRecognition = MockSpeechRecognition;
  });
  afterAll(() => {
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
  });
  beforeEach(() => {
    MockSpeechRecognition.instances = [];
  });
  afterEach(() => cleanup());

  it('进入教学页不会自动开启麦克风；手动开启后离开页面会停止识别', () => {
    const { unmount } = render(<Harness />);
    click('开始教学');

    // 关键：进入页面（即便 active=true）也不会创建/启动识别器
    expect(MockSpeechRecognition.instances).toHaveLength(0);
    expect(screen.getByRole('button', { name: /已关闭（点击开启）/ })).toBeTruthy();

    // 用户手动开启 → 才创建实例并 start()
    click(/语音指令：已关闭（点击开启）/);
    const rec = MockSpeechRecognition.instances[0];
    expect(rec).toBeTruthy();
    expect(rec.start).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /监听中（点击关闭）/ })).toBeTruthy();

    // 离开页面：卸载时 abort 释放麦克风
    unmount();
    expect(rec.abort).toHaveBeenCalled();
  });

  it('重新进入分步页后识别仍处于关闭状态（不会自动开启）', () => {
    render(<Harness />);
    click('开始教学');
    click(/语音指令：已关闭（点击开启）/);
    const first = MockSpeechRecognition.instances[0];
    expect(first.start).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('goto-review'));
    fireEvent.click(screen.getByTestId('goto-steps'));

    // 回到分步页：界面显示"已关闭"，且没有自动重新 start
    expect(screen.getByRole('button', { name: /已关闭（点击开启）/ })).toBeTruthy();
    expect(first.start).toHaveBeenCalledTimes(1);
    expect(MockSpeechRecognition.instances).toHaveLength(1);
  });
});