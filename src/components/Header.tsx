import { useSettings, FONT_SIZE_LABEL } from '../state/SettingsContext';
import { useTts } from '../state/TtsContext';
import type { Route } from '../types';

interface Props {
  onBack: () => void;
  canBack: boolean;
  route: Route;
}

/**
 * 全局顶栏：任何页面都能找到"返回"与无障碍设置。
 * 全部为文字按钮（不依赖颜色或图标单独传达信息），触控区域 ≥ 48px。
 */
export default function Header({ onBack, canBack }: Props) {
  const { settings, cycleFontSize, toggleHighContrast, toggleTts } = useSettings();
  const tts = useTts();

  return (
    <header className="app-header">
      <div className="app-header-row">
        <p className="app-title">妆伴</p>
        <div className="settings-group" role="group" aria-label="无障碍设置">
          {canBack && (
            <button type="button" onClick={onBack}>
              ← 返回
            </button>
          )}
          <button
            type="button"
            onClick={cycleFontSize}
            aria-label={`调整字号，当前${FONT_SIZE_LABEL[settings.fontSize]}`}
          >
            字号：{FONT_SIZE_LABEL[settings.fontSize]}
          </button>
          <button
            type="button"
            onClick={toggleHighContrast}
            aria-pressed={settings.highContrast}
          >
            高对比度：{settings.highContrast ? '开' : '关'}
          </button>
          <button type="button" onClick={toggleTts} aria-pressed={settings.ttsEnabled}>
            语音播报：{settings.ttsEnabled ? '开' : '关'}
          </button>
          {tts.speaking && (
            <button type="button" onClick={tts.stop} className="danger">
              停止播报
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
