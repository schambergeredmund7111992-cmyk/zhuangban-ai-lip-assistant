import { useState } from 'react';
import type { DemoState, ReviewPreset, Route } from '../types';

interface Props {
  demo: DemoState;
  onChange: (next: DemoState) => void;
  route: Route;
  onJump: (route: Route) => void;
}

const PRESET_OPTIONS: { value: ReviewPreset; label: string }[] = [
  { value: 'ok', label: '未发现明显问题' },
  { value: 'boundary', label: '疑似局部越界' },
  { value: 'unsuitable', label: '照片不适合判断' },
];

const JUMP_ROUTES: { value: Route; label: string }[] = [
  { value: 'home', label: '首页' },
  { value: 'select', label: '选择口红' },
  { value: 'confirm', label: '确认产品' },
  { value: 'camera', label: '拍摄准备' },
  { value: 'steps', label: '分步助手' },
  { value: 'review', label: '妆后复核' },
  { value: 'done', label: '完成页' },
];

/**
 * 演示控制面板：仅供黑客松演示时快速切换预设情况。
 * 与真实用户流程严格隔离——所有模拟结果都会在页面上明确标注"模拟"。
 */
export default function DemoPanel({ demo, onChange, onJump }: Props) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="demo-fab"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        演示控制
      </button>
      {open && (
        <div
          className="demo-dialog"
          role="dialog"
          aria-label="演示控制面板（仅演示用）"
        >
          <p style={{ marginTop: 0, fontWeight: 700 }}>
            演示控制 <span className="badge-demo">非真实功能</span>
          </p>
          <p className="muted" style={{ margin: '0.3rem 0' }}>
            仅供演示时切换预设情况，不影响真实用户流程；模拟结果都会明确标注。
          </p>

          <label htmlFor="demo-preset" style={{ fontWeight: 700 }}>
            复核预设（演示模式）
          </label>
          <select
            id="demo-preset"
            value={demo.reviewPreset}
            onChange={(e) =>
              onChange({ ...demo, reviewPreset: e.target.value as ReviewPreset })
            }
            style={{ width: '100%' }}
          >
            {PRESET_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>

          <div className="option-item" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
            <input
              id="demo-camera-fail"
              type="checkbox"
              checked={demo.forceCameraFail}
              onChange={(e) => onChange({ ...demo, forceCameraFail: e.target.checked })}
            />
            <span>
              <label htmlFor="demo-camera-fail" style={{ fontWeight: 700 }}>
                模拟下一次摄像头失败
              </label>
              <span className="muted" style={{ display: 'block' }}>
                打开后，下一次打开摄像头会演示"权限被拒绝/不可用"的失败场景
              </span>
            </span>
          </div>

          <p style={{ fontWeight: 700, marginBottom: '0.3rem' }}>快速跳转</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            {JUMP_ROUTES.map((r) => (
              <button key={r.value} type="button" onClick={() => onJump(r.value)}>
                {r.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            style={{ marginTop: '0.75rem', width: '100%' }}
            onClick={() => setOpen(false)}
          >
            关闭演示控制
          </button>
        </div>
      )}
    </>
  );
}
