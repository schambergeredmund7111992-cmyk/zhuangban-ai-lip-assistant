import { createContext, useContext, useRef, type ReactNode } from 'react';

/**
 * 屏幕阅读器播报通道。
 * 仅用于简短的状态变化（例如"已选择：晨曦玫瑰"）；
 * 完整操作指引由 TTS 播报，避免 aria-live 与语音播报重复。
 */
const AnnounceContext = createContext<(message: string) => void>(() => {});

export function AnnounceProvider({ children }: { children: ReactNode }) {
  const liveRef = useRef<HTMLDivElement>(null);

  const announce = (message: string) => {
    const node = liveRef.current;
    if (!node) return;
    // 先清空再写入，确保相同内容也会触发播报
    node.textContent = '';
    window.setTimeout(() => {
      if (liveRef.current) liveRef.current.textContent = message;
    }, 50);
  };

  return (
    <AnnounceContext.Provider value={announce}>
      {children}
      <div ref={liveRef} role="status" aria-live="polite" className="sr-only" />
    </AnnounceContext.Provider>
  );
}

export function useAnnounce() {
  return useContext(AnnounceContext);
}
