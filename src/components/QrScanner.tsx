import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { DEMO_PRODUCTS, findProduct } from '../data/products';
import type { LipstickProduct } from '../types';

interface Props {
  onResult: (product: LipstickProduct) => void;
  onError: (message: string) => void;
}

export interface ScanDecision {
  /** 识别到的内容是否需要停止扫描循环：只有匹配到有效产品才 true */
  stop: boolean;
  /** 匹配到的产品（仅 stop=true 时存在） */
  product?: LipstickProduct;
  /** 给用户的提示文案（未知码时不重复同一条提示） */
  message?: string;
  /**
   * 当前识别到的"未知编号"是否与上一条提示相同：true 表示不再刷新提示，
   * 避免在同一视野里连续刷屏、连续 TTS 播报。
   */
  duplicate?: boolean;
}

/**
 * 处理一次识别结果的纯函数。
 * **修复后的扫描控制核心**：
 * - 有效产品 → stop=true（由调用方释放摄像头并停止 RAF）；
 * - 未知编号 → stop=false，扫描必须继续；
 * - 同一未知编号在同一视野中只提示一次（lastUnknownRef 由调用方持有）。
 */
export function decideScanCode(
  raw: string,
  lastUnknown: string | null
): ScanDecision {
  const code = raw.trim();
  if (!code) return { stop: false, duplicate: true };
  const product = findProduct(code);
  if (product) return { stop: true, product };
  return {
    stop: false,
    duplicate: lastUnknown === code,
    message: `识别到编号"${code}"，不在内置演示产品清单中。请换成演示产品二维码，或手动选择。`,
  };
}

/**
 * 二维码扫描组件：使用摄像头 + jsQR 识别产品编号（如 ZB-002）。
 *
 * 修复后的扫描控制逻辑：
 * - 只有识别到**有效产品**、用户主动停止，或组件卸载时才停止扫描循环；
 * - 识别到未知编号时**继续扫描**（只要摄像头开着），换上有效码能立即识别；
 * - 对同一未知编号的提示只发一次，避免在同一视野中反复"刷新"和连续语音播报；
 * - startScan 入口已有 openingRef 保护，不会并发启动两路 getUserMedia 或
 *   产生两路 requestAnimationFrame 循环；
 * - 卸载或异常关闭时统一 release 摄像头与 RAF。
 */
export default function QrScanner({ onResult, onError }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);
  /** 防止重入：一次授权请求进行中不再发起第二次 */
  const openingRef = useRef(false);
  /** 扫描是否真正在跑（与 UI 状态一致） */
  const scanningRef = useRef(false);
  const mountedRef = useRef(true);
  /** 最近一次提示过的未知编号，避免同一视野重复刷屏与连续语音播报 */
  const lastUnknownRef = useRef<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [status, setStatus] = useState('');
  const [manualCode, setManualCode] = useState('');

  /** 完全释放摄像头与扫描循环。 */
  const release = useCallback(() => {
    scanningRef.current = false;
    cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    lastUnknownRef.current = null;
    if (mountedRef.current) setScanning(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      scanningRef.current = false;
      cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  /**
   * 处理识别到的字符串。**这是修复的核心**：
   * - 有效产品 → 释放摄像头并回调（停止扫描）；
   * - 未知编号 → 只更新一次提示，**继续扫描**，等用户换上有效码；
   * - 与此同时，调用方也可以直接通过手动输入 / 模拟扫码触发。
   */
  const handleCode = useCallback(
    (raw: string) => {
      const decision = decideScanCode(raw, lastUnknownRef.current);
      if (decision.stop && decision.product) {
        release();
        onResult(decision.product);
        return;
      }
      // 未知编号：只对"上一次没见过的未知码"提示一次
      if (!decision.duplicate && decision.message) {
        lastUnknownRef.current = raw.trim();
        setStatus(decision.message);
      }
      // 不调 release：扫描循环必须继续，否则换上有效码也不会再被识别
    },
    [release, onResult]
  );

  const tick = useCallback(() => {
    if (!scanningRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState !== video.HAVE_ENOUGH_DATA) {
      rafRef.current = requestAnimationFrame(tick);
      return;
    }
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.drawImage(video, 0, 0);
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(image.data, image.width, image.height, {
        inversionAttempts: 'dontInvert',
      });
      if (code?.data) {
        handleCode(code.data);
        // 注意：handleCode 内部若是有效码会 release，scanningRef=false，下一轮 tick 不再调度；
        // 若是未知码则不 release，必须继续调度下一帧。两种路径都不会产生重复 RAF。
      }
    }
    if (scanningRef.current) {
      rafRef.current = requestAnimationFrame(tick);
    }
  }, [handleCode]);

  const startScan = useCallback(async () => {
    if (openingRef.current || scanningRef.current) return; // 防重复请求
    openingRef.current = true;
    lastUnknownRef.current = null;
    setStatus('');
    if (!navigator.mediaDevices?.getUserMedia) {
      onError('当前浏览器不支持摄像头，请使用手动选择。');
      openingRef.current = false;
      return;
    }
    setScanning(true);
    setStatus('正在请求摄像头权限……');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      // 等待授权期间用户可能已离开页面：立即关闭刚拿到的流
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => undefined);
      }
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        return;
      }
      scanningRef.current = true;
      setScanning(true);
      setStatus('正在扫描二维码……将产品包装上的二维码对准画面中央。');
      // 关键：startScan 只在这里调度一次 tick；后续由 tick 自递归维持循环
      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      if (!mountedRef.current) return;
      release();
      const name = (err as DOMException)?.name ?? '';
      onError(
        name === 'NotAllowedError' || name === 'SecurityError'
          ? '摄像头权限被拒绝，无法扫码。请使用手动选择，或允许权限后重试。'
          : `摄像头启动失败（${name || '未知错误'}）。请使用手动选择。`
      );
    } finally {
      openingRef.current = false;
    }
  }, [onError, release, tick]);

  /** 用户主动停止：释放摄像头与扫描循环 */
  const stop = useCallback(() => {
    release();
  }, [release]);

  return (
    <div className="panel">
      <h3 style={{ marginTop: 0 }}>扫描产品二维码</h3>
      <div className="camera-box" hidden={!scanning}>
        <video ref={videoRef} playsInline muted aria-label="扫码摄像头预览" />
        <canvas ref={canvasRef} className="sr-only" aria-hidden="true" />
      </div>
      <p aria-live="polite">{status}</p>
      <p className="muted" style={{ margin: '0 0 0.5rem' }}>
        扫描中如果镜头对准的不是演示产品二维码，扫描会继续等待，不自动停止；
        换上正确的二维码即可被识别。
      </p>
      <div className="step-controls">
        {!scanning ? (
          <button type="button" className="primary" onClick={startScan}>
            开始扫码
          </button>
        ) : (
          <button type="button" onClick={stop}>
            停止扫码
          </button>
        )}
      </div>

      <hr className="divider" />
      <label htmlFor="qr-manual-code" style={{ fontWeight: 700 }}>
        或手动输入产品编号
      </label>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <input
          id="qr-manual-code"
          type="text"
          value={manualCode}
          placeholder="如 ZB-001"
          onChange={(e) => setManualCode(e.target.value)}
        />
        <button
          type="button"
          onClick={() => {
            if (!manualCode.trim()) return;
            handleCode(manualCode);
          }}
        >
          确认编号
        </button>
      </div>

      <hr className="divider" />
      <label htmlFor="qr-demo-sim" style={{ fontWeight: 700 }}>
        模拟扫码 <span className="badge-demo">演示用</span>
      </label>
      <p className="muted" style={{ margin: '0.2rem 0' }}>
        现场没有实体二维码时，可在此选择"扫码读到的产品"，效果与真实扫码一致。
      </p>
      <select
        id="qr-demo-sim"
        defaultValue=""
        onChange={(e) => {
          const p = findProduct(e.target.value);
          if (p) handleCode(p.id);
        }}
        style={{ width: '100%' }}
      >
        <option value="" disabled>
          选择模拟扫到的产品
        </option>
        {DEMO_PRODUCTS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.id} · {p.name}
          </option>
        ))}
      </select>
    </div>
  );
}