import { useEffect, useRef, useState } from 'react';
import { DEMO_PRODUCTS } from '../data/products';
import { verifyProduct, type MatchResult } from '../lib/match';
import type { LipstickProduct } from '../types';
import QrScanner from '../components/QrScanner';
import { useTts } from '../state/TtsContext';
import { useAnnounce } from '../state/AnnounceContext';

interface Props {
  target: LipstickProduct;
  /** 确认拿起的产品与目标一致后回调 */
  onConfirmed: (product: LipstickProduct) => void;
  onChangeTarget: () => void;
}

type Mode = 'choose' | 'scan' | 'manual';

export default function ProductConfirm({ target, onConfirmed, onChangeTarget }: Props) {
  const [mode, setMode] = useState<Mode>('choose');
  const [mismatch, setMismatch] = useState<{ actual: LipstickProduct; result: MatchResult } | null>(null);
  const [manualId, setManualId] = useState('');
  const mismatchRef = useRef<HTMLDivElement>(null);
  const tts = useTts();
  const announce = useAnnounce();

  // 不一致警示出现后立即聚焦，键盘与屏幕阅读器用户第一时间获知
  useEffect(() => {
    if (mismatch) mismatchRef.current?.focus();
  }, [mismatch]);

  const handleActual = (actual: LipstickProduct) => {
    const result = verifyProduct(target, actual);
    if (result.ok) {
      setMismatch(null);
      tts.speak(result.message + ' 即将进入拍摄准备。');
      announce('产品确认一致');
      onConfirmed(actual);
    } else {
      setMismatch({ actual, result });
      tts.speak(result.message);
    }
  };

  return (
    <div>
      <h1>第二步：确认你拿起的口红</h1>

      <div className="panel">
        <p style={{ margin: 0 }}>
          你选择的目标：
          <strong>
            {target.name}（{target.shade}，编号 {target.id}）
          </strong>
          <span className="badge-demo">演示数据</span>
        </p>
      </div>

      {mismatch && (
        <div className="alert-danger" role="alert" ref={mismatchRef} tabIndex={-1}>
          <p style={{ marginTop: 0, fontWeight: 700 }}>
            ⚠ 这支不是你刚才选择的口红
          </p>
          <p>{mismatch.result.message}</p>
          <div className="step-controls">
            <button
              type="button"
              className="primary"
              onClick={() => {
                setMismatch(null);
                setMode('choose');
                tts.speak('请重新确认你拿起的口红。');
              }}
            >
              重新确认
            </button>
            <button type="button" onClick={onChangeTarget}>
              更改我的目标选择
            </button>
          </div>
        </div>
      )}

      {!mismatch && mode === 'choose' && (
        <>
          <p>请通过扫码，或手动选择来确认你<strong>实际拿起</strong>的这支：</p>
          <div className="step-controls">
            <button type="button" className="primary" onClick={() => setMode('scan')}>
              扫描产品二维码
            </button>
            <button type="button" onClick={() => setMode('manual')}>
              手动选择我拿起的口红
            </button>
          </div>
          <p className="muted">
            本原型预留 NFC 读取接口，首版不依赖 NFC，以二维码与手动选择为主。
          </p>
        </>
      )}

      {!mismatch && mode === 'scan' && (
        <>
          <QrScanner
            onResult={handleActual}
            onError={(msg) => {
              tts.speak(msg);
            }}
          />
          <div className="step-controls">
            <button type="button" onClick={() => setMode('manual')}>
              改用手动选择
            </button>
            <button type="button" onClick={() => setMode('choose')}>
              返回
            </button>
          </div>
        </>
      )}

      {!mismatch && mode === 'manual' && (
        <>
          <fieldset>
            <legend>手动选择：我拿起的是</legend>
            {DEMO_PRODUCTS.map((p) => (
              <div className="option-item" key={p.id}>
                <input
                  type="radio"
                  id={`actual-${p.id}`}
                  name="actual-product"
                  value={p.id}
                  checked={manualId === p.id}
                  onChange={() => setManualId(p.id)}
                />
                <label htmlFor={`actual-${p.id}`} className="option-body">
                  <span className="option-title">
                    {p.name}
                    <span className="badge-demo">演示数据</span>
                  </span>
                  <span>
                    {p.id} · {p.shade}
                  </span>
                </label>
              </div>
            ))}
          </fieldset>
          <div className="step-controls">
            <button
              type="button"
              className="primary"
              disabled={!manualId}
              onClick={() => {
                const p = DEMO_PRODUCTS.find((x) => x.id === manualId);
                if (p) handleActual(p);
              }}
            >
              确认这支
            </button>
            <button type="button" onClick={() => setMode('choose')}>
              返回
            </button>
          </div>
        </>
      )}
    </div>
  );
}
