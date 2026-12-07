import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useSettings } from './SettingsContext';

interface TtsApi {
  /** 播报一段文字（会打断上一段） */
  speak: (text: string) => void;
  /** 立即停止播报 */
  stop: () => void;
  speaking: boolean;
  supported: boolean;
}

const TtsContext = createContext<TtsApi | null>(null);

export function TtsProvider({ children }: { children: ReactNode }) {
  const { settings } = useSettings();
  const [speaking, setSpeaking] = useState(false);
  const enabledRef = useRef(settings.ttsEnabled);
  const supported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    enabledRef.current = settings.ttsEnabled;
    if (!settings.ttsEnabled && supported) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
    }
  }, [settings.ttsEnabled, supported]);

  const stop = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.cancel();
    setSpeaking(false);
  }, [supported]);

  const speak = useCallback(
    (text: string) => {
      if (!supported || !enabledRef.current) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'zh-CN';
        utterance.rate = 1;
        const voices = window.speechSynthesis.getVoices();
        const zhVoice =
          voices.find((v) => v.lang.replace('_', '-').toLowerCase().startsWith('zh-cn')) ??
          voices.find((v) => v.lang.toLowerCase().startsWith('zh'));
        if (zhVoice) utterance.voice = zhVoice;
        utterance.onend = () => setSpeaking(false);
        utterance.onerror = () => setSpeaking(false);
        setSpeaking(true);
        window.speechSynthesis.speak(utterance);
      } catch {
        setSpeaking(false);
      }
    },
    [supported]
  );

  return (
    <TtsContext.Provider value={{ speak, stop, speaking, supported }}>
      {children}
    </TtsContext.Provider>
  );
}

export function useTts(): TtsApi {
  const ctx = useContext(TtsContext);
  if (!ctx) throw new Error('useTts 必须在 TtsProvider 内使用');
  return ctx;
}
