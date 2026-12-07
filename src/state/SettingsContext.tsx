import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { FontSize } from '../types';

export interface Settings {
  fontSize: FontSize;
  highContrast: boolean;
  ttsEnabled: boolean;
}

const STORAGE_KEY = 'zhuangban.settings.v1';

const DEFAULT_SETTINGS: Settings = {
  fontSize: 'normal',
  highContrast: false,
  ttsEnabled: true,
};

interface SettingsApi {
  settings: Settings;
  setFontSize: (size: FontSize) => void;
  cycleFontSize: () => void;
  toggleHighContrast: () => void;
  toggleTts: () => void;
  clearAll: () => void;
}

const SettingsContext = createContext<SettingsApi | null>(null);

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export const FONT_SIZE_LABEL: Record<FontSize, string> = {
  normal: '标准',
  large: '大',
  xlarge: '特大',
};

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(loadSettings);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      /* 本地存储不可用时静默降级为不保存 */
    }
    const root = document.documentElement;
    root.classList.toggle('fs-large', settings.fontSize === 'large');
    root.classList.toggle('fs-xlarge', settings.fontSize === 'xlarge');
    root.classList.toggle('hc', settings.highContrast);
  }, [settings]);

  const setFontSize = useCallback((fontSize: FontSize) => {
    setSettings((s) => ({ ...s, fontSize }));
  }, []);

  const cycleFontSize = useCallback(() => {
    setSettings((s) => {
      const order: FontSize[] = ['normal', 'large', 'xlarge'];
      const next = order[(order.indexOf(s.fontSize) + 1) % order.length];
      return { ...s, fontSize: next };
    });
  }, []);

  const toggleHighContrast = useCallback(() => {
    setSettings((s) => ({ ...s, highContrast: !s.highContrast }));
  }, []);

  const toggleTts = useCallback(() => {
    setSettings((s) => ({ ...s, ttsEnabled: !s.ttsEnabled }));
  }, []);

  const clearAll = useCallback(() => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* 忽略 */
    }
    setSettings(DEFAULT_SETTINGS);
  }, []);

  return (
    <SettingsContext.Provider
      value={{ settings, setFontSize, cycleFontSize, toggleHighContrast, toggleTts, clearAll }}
    >
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsApi {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings 必须在 SettingsProvider 内使用');
  return ctx;
}
