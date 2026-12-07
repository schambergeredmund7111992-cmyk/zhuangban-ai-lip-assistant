import { useState } from 'react';
import { DEMO_PRODUCTS } from '../data/products';
import type { LipstickProduct } from '../types';
import { useTts } from '../state/TtsContext';
import { useAnnounce } from '../state/AnnounceContext';

interface Props {
  onConfirmTarget: (product: LipstickProduct) => void;
}

export default function ProductSelect({ onConfirmTarget }: Props) {
  const [selectedId, setSelectedId] = useState('');
  const tts = useTts();
  const announce = useAnnounce();

  const selected = DEMO_PRODUCTS.find((p) => p.id === selectedId) ?? null;

  return (
    <div>
      <h1>第一步：选择想使用的口红</h1>
      <p>
        先选择你<strong>想用</strong>的那支。下一步会要求你确认实际拿起的口红，
        两者不一致时我们会明确提醒。
      </p>

      <fieldset>
        <legend>选择目标口红</legend>
        <p className="muted" style={{ margin: '0 0 0.75rem' }}>
          以下均为虚构的演示数据，不对应任何真实产品。
        </p>
        {DEMO_PRODUCTS.map((p) => (
          <div className="option-item" key={p.id}>
            <input
              type="radio"
              id={`target-${p.id}`}
              name="target-product"
              value={p.id}
              checked={selectedId === p.id}
              onChange={() => {
                setSelectedId(p.id);
                announce(`已选择：${p.name}，${p.shade}`);
              }}
            />
            <label htmlFor={`target-${p.id}`} className="option-body">
              <span className="option-title">
                {p.name}
                <span className="badge-demo">演示数据</span>
              </span>
              <span>
                {p.id} · {p.shade}
              </span>
              <span className="muted">{p.finish}</span>
            </label>
          </div>
        ))}
      </fieldset>

      <button
        type="button"
        className="primary"
        disabled={!selected}
        onClick={() => {
          if (!selected) return;
          tts.speak(
            `已选择${selected.name}，${selected.shade}。接下来请确认你实际拿起的口红。`
          );
          onConfirmTarget(selected);
        }}
      >
        确认选择{selected ? `：${selected.name}` : ''}
      </button>
    </div>
  );
}
