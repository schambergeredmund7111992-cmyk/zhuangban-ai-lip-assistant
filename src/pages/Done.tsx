import { useState } from 'react';
import type { FlowState } from '../lib/flow';
import { useSettings } from '../state/SettingsContext';
import { useTts } from '../state/TtsContext';
import { useAnnounce } from '../state/AnnounceContext';
import type { ExperienceRecord } from '../types';

interface Props {
  flow: FlowState;
  /** 结束本次使用：清空照片、结果与流程进度后返回首页 */
  onEndSession: () => void;
}

const RECORDS_KEY = 'zhuangban.records.v1';

const HELPFUL_LABEL: Record<ExperienceRecord['helpful'], string> = {
  helpful: '有帮助',
  neutral: '一般',
  'not-helpful': '没有帮助',
};

function loadRecords(): ExperienceRecord[] {
  try {
    const raw = localStorage.getItem(RECORDS_KEY);
    return raw ? (JSON.parse(raw) as ExperienceRecord[]) : [];
  } catch {
    return [];
  }
}

export default function Done({ flow, onEndSession }: Props) {
  const { clearAll } = useSettings();
  const tts = useTts();
  const announce = useAnnounce();
  const [helpful, setHelpful] = useState<ExperienceRecord['helpful'] | ''>('');
  const [note, setNote] = useState('');
  const [records, setRecords] = useState<ExperienceRecord[]>(loadRecords);
  const [saved, setSaved] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const saveRecord = () => {
    if (!helpful) return;
    const record: ExperienceRecord = {
      time: new Date().toLocaleString('zh-CN'),
      helpful,
      note: note.trim(),
    };
    const next = [record, ...records].slice(0, 20);
    setRecords(next);
    try {
      localStorage.setItem(RECORDS_KEY, JSON.stringify(next));
    } catch {
      /* 忽略存储失败 */
    }
    setSaved(true);
    setHelpful('');
    setNote('');
    announce('体验记录已保存到本机');
    tts.speak('已保存。感谢你的反馈。');
  };

  const clearEverything = () => {
    try {
      localStorage.removeItem(RECORDS_KEY);
    } catch {
      /* 忽略 */
    }
    clearAll();
    setRecords([]);
    setSaved(false);
    setConfirmClear(false);
    announce('已清除本地偏好与记录');
    tts.speak('已清除本机保存的全部偏好和记录。');
  };

  return (
    <div>
      <h1>完成 ✨</h1>

      <div className="panel">
        <h2 style={{ marginTop: 0, fontSize: '1.15rem' }}>本次流程</h2>
        <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
          <li>
            目标口红：
            {flow.target ? `${flow.target.name}（${flow.target.shade}）` : '未选择'}
          </li>
          <li>
            产品确认：
            {flow.actual
              ? `已确认 ${flow.actual.name}，与目标一致`
              : '未完成确认'}
          </li>
          <li>
            分步教学：
            {flow.steps.summary.skipped
              ? '已跳过教学'
              : flow.steps.allCompleted
                ? `已完成全部 ${flow.steps.summary.total} 步`
                : `完成 ${flow.steps.summary.completed} / ${flow.steps.summary.total} 步`}
          </li>
          <li>
            妆后复核：
            {flow.reviewMode === 'demo'
              ? '演示模式（模拟结果）'
              : flow.reviewMode === 'real'
                ? '真实分析模式'
                : '未进行'}
            {flow.reviewResult ? `：${flow.reviewResult.summary}` : ''}
          </li>
        </ul>
      </div>

      <h2>这次体验对你有帮助吗？</h2>
      <p className="muted">
        记录仅保存在本机浏览器中，用于你自己的回顾，不会上传。
      </p>
      <fieldset>
        <legend>体验反馈</legend>
        {(Object.keys(HELPFUL_LABEL) as ExperienceRecord['helpful'][]).map((k) => (
          <div className="option-item" key={k}>
            <input
              type="radio"
              id={`helpful-${k}`}
              name="helpful"
              value={k}
              checked={helpful === k}
              onChange={() => setHelpful(k)}
            />
            <label htmlFor={`helpful-${k}`} className="option-title">
              {HELPFUL_LABEL[k]}
            </label>
          </div>
        ))}
        <label htmlFor="experience-note" style={{ fontWeight: 700, marginTop: '0.5rem' }}>
          想补充的话（可选）
        </label>
        <textarea
          id="experience-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="比如：哪一步的提示最有用？哪里希望更简短？"
        />
      </fieldset>
      <button type="button" className="primary" disabled={!helpful} onClick={saveRecord}>
        保存到本机
      </button>
      {saved && (
        <p style={{ color: 'var(--ok)', fontWeight: 700 }} role="status">
          已保存 ✓
        </p>
      )}

      {records.length > 0 && (
        <>
          <hr className="divider" />
          <h2>本机记录</h2>
          {records.map((r, i) => (
            <div className="record-item" key={`${r.time}-${i}`}>
              <strong>{HELPFUL_LABEL[r.helpful]}</strong> · {r.time}
              {r.note && <p style={{ margin: '0.2rem 0 0' }}>{r.note}</p>}
            </div>
          ))}
        </>
      )}

      <hr className="divider" />
      <h2>隐私说明</h2>
      <ul className="muted" style={{ paddingLeft: '1.2rem' }}>
        <li>照片仅保留在本页内存中，结束本次使用或刷新页面后即清除，不会自动保存。</li>
        <li>
          只有你主动选择"真实分析模式"并确认上传时，照片才会发送到你在服务端配置的
          分析服务；上传后的留存取决于该服务的隐私政策，我们无法代替它承诺。
        </li>
        <li>本地仅保存你主动选择的无障碍偏好与体验反馈，不保存照片。</li>
      </ul>

      <h2>清除本地偏好与记录</h2>
      {!confirmClear ? (
        <button type="button" className="danger" onClick={() => setConfirmClear(true)}>
          清除本地偏好与记录
        </button>
      ) : (
        <div className="alert-danger" role="alert">
          <p style={{ margin: '0 0 0.5rem', fontWeight: 700 }}>
            确认清除此设备上保存的无障碍偏好与全部体验记录？此操作不可恢复。
          </p>
          <div className="step-controls">
            <button type="button" className="danger" onClick={clearEverything}>
              确认清除
            </button>
            <button type="button" onClick={() => setConfirmClear(false)}>
              取消
            </button>
          </div>
        </div>
      )}

      <hr className="divider" />
      <button
        type="button"
        className="primary"
        style={{ width: '100%' }}
        onClick={onEndSession}
      >
        结束本次使用，返回首页
      </button>
      <p className="muted" style={{ marginBottom: 0 }}>
        点击后本次照片与流程进度将被清空；已保存的偏好与反馈会保留。
      </p>
    </div>
  );
}
