import { useCallback, useEffect, useRef, useState } from 'react';

export type VoiceCommand =
  | 'repeat'
  | 'next'
  | 'prev'
  | 'pause'
  | 'resume'
  | 'stopSpeech';

export interface VoiceError {
  /** 错误类别，决定是否允许自动重启 */
  kind: 'not-allowed' | 'network' | 'other';
  /** 面向用户的原因说明 */
  message: string;
}

interface Options {
  /** 是否处于可接收指令的页面/状态 */
  active: boolean;
  /** TTS 是否正在播报（播报时暂停识别，避免互相干扰） */
  speaking: boolean;
  onCommand: (cmd: VoiceCommand) => void;
}

/** 从中文识别文本解析指令；无法识别时返回 null */
export function parseVoiceCommand(transcript: string): VoiceCommand | null {
  const t = transcript.replace(/\s+/g, '');
  if (t.includes('停止播报') || t.includes('停止朗读') || t.includes('别念')) {
    return 'stopSpeech';
  }
  if (t.includes('下一步') || t.includes('继续下一')) return 'next';
  if (t.includes('上一步')) return 'prev';
  if (t.includes('重复') || t.includes('再说一遍') || t.includes('再说一次')) {
    return 'repeat';
  }
  if (t.includes('暂停') || t.includes('停一下')) return 'pause';
  if (t.includes('继续') || t.includes('接着')) return 'resume';
  return null;
}

/**
 * 识别错误后是否允许自动重启。
 * 权限被拒绝、服务被拒、网络异常属于持续性失败，自动重启只会无限循环，
 * 必须停止并让用户看到原因与重试按钮；no-speech / aborted 等瞬态错误可以重启。
 */
export function shouldRestartAfterError(errorName: string): boolean {
  const persistent = ['not-allowed', 'service-not-allowed', 'network'];
  return !persistent.includes(errorName);
}

export function describeVoiceError(errorName: string): VoiceError {
  switch (errorName) {
    case 'not-allowed':
    case 'service-not-allowed':
      return {
        kind: 'not-allowed',
        message: '麦克风权限被拒绝，语音指令已停止。请在浏览器中允许麦克风权限后点击重试；所有操作也都可以用按钮完成。',
      };
    case 'network':
      return {
        kind: 'network',
        message: '网络异常，语音识别服务不可用，已停止重试。请检查网络后点击重试；所有操作也都可以用按钮完成。',
      };
    default:
      return {
        kind: 'other',
        message: `语音识别出现问题（${errorName || '未知错误'}）已停止。可以点击重试；所有操作也都可以用按钮完成。`,
      };
  }
}

/**
 * 中文语音指令识别。
 * - 浏览器不支持时返回 supported=false，页面必须提供等效按钮（本项目所有操作都有按钮）；
 * - TTS 播报期间自动暂停识别，播报结束后自动恢复，避免播报与录音互相干扰；
 *   因此语音指令不能打断播报——停止播报请使用"停止播报"按钮；
 * - 持续性错误（权限拒绝 / 网络异常）会停止自动重启并给出原因与重试入口，
 *   不会无休止地重启识别。
 */
export function useVoiceCommands({ active, speaking, onCommand }: Options) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<VoiceError | null>(null);
  const [supported] = useState(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  });

  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const wantListenRef = useRef(false);
  const onCommandRef = useRef(onCommand);
  const pausedBySpeechRef = useRef(false);

  useEffect(() => {
    onCommandRef.current = onCommand;
  }, [onCommand]);

  const startListening = useCallback(() => {
    if (!recRef.current) return;
    wantListenRef.current = true;
    try {
      recRef.current.start();
      setListening(true); // start() 未抛错即认为已在监听
    } catch {
      /* 已在运行中：保持现状 */
    }
  }, []);

  const createRecognition = useCallback((): SpeechRecognitionLike | null => {
    const Ctor = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Ctor) return null;
    const rec = new Ctor();
    rec.lang = 'zh-CN';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (event) => {
      const result = event.results[event.results.length - 1];
      if (!result?.isFinal) return;
      const transcript = result[result.length - 1]?.transcript ?? '';
      const cmd = parseVoiceCommand(transcript);
      if (cmd) onCommandRef.current(cmd);
    };
    rec.onerror = (event) => {
      const name = event.error ?? '';
      if (!shouldRestartAfterError(name)) {
        // 持续性失败：停止自动重启，向用户说明原因
        wantListenRef.current = false;
        setListening(false);
        setError(describeVoiceError(name));
      }
      // 瞬态错误（no-speech / aborted 等）交给 onend 决定是否重启
    };
    rec.onend = () => {
      if (!wantListenRef.current) {
        setListening(false); // 实际状态与界面保持一致
        return;
      }
      if (pausedBySpeechRef.current) {
        // 因播报暂停：等待播报结束后由 effect 恢复，不算停止
        return;
      }
      // 仍希望监听：重启（持续性错误已由 onerror 关闭 wantListen）
      startListening();
    };
    return rec;
  }, [startListening]);

  const start = useCallback(() => {
    if (!supported) return;
    setError(null);
    if (!recRef.current) recRef.current = createRecognition();
    if (!recRef.current) return;
    startListening();
  }, [createRecognition, startListening, supported]);

  const stop = useCallback(() => {
    wantListenRef.current = false;
    try {
      recRef.current?.stop();
    } catch {
      /* 忽略 */
    }
    setListening(false);
  }, []);

  /** 用户手动重试（先清除错误状态再重新开启） */
  const retry = useCallback(() => {
    setError(null);
    start();
  }, [start]);

  // TTS 播报时暂停识别，结束后恢复
  useEffect(() => {
    if (!wantListenRef.current) return;
    if (speaking && !pausedBySpeechRef.current) {
      pausedBySpeechRef.current = true;
      try {
        recRef.current?.stop();
      } catch {
        /* 忽略 */
      }
      setListening(false); // 播报期间确实不在监听，界面如实显示
    } else if (!speaking && pausedBySpeechRef.current) {
      pausedBySpeechRef.current = false;
      if (wantListenRef.current) startListening();
    }
  }, [speaking, startListening]);

  // 页面失活或组件卸载时停止
  useEffect(() => {
    if (!active) stop();
  }, [active, stop]);

  useEffect(
    () => () => {
      wantListenRef.current = false;
      try {
        recRef.current?.abort();
      } catch {
        /* 忽略 */
      }
    },
    []
  );

  return { supported, listening, error, start, stop, retry };
}
