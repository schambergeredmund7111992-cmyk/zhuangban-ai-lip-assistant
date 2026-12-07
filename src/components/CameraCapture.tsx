import { useCallback, useEffect, useRef, useState } from 'react';

export type PhotoSource = 'camera' | 'upload';

interface Props {
  /** 用户确认使用照片时回调（dataURL，仅保存在内存中） */
  onCapture: (dataUrl: string, source: PhotoSource) => void;
  /** 是否提供"上传照片"备用入口 */
  allowUpload: boolean;
  /** 演示用：强制下一次打开摄像头失败 */
  forceFailOnce?: boolean;
  onFailConsumed?: () => void;
  /** 拍摄按钮文案 */
  captureLabel?: string;
  /** 预览时显示的操作提示（不伪造识别结果，仅静态建议） */
  tip?: string;
}

type CameraState = 'idle' | 'starting' | 'live' | 'captured' | 'error';

/**
 * 通用摄像头组件：请求权限、实时预览、拍照、失败重试、上传照片备用。
 *
 * 关键实现说明（对应已修复的缺陷）：
 * - 媒体流在 video 元素**挂载之后**（state 变为 live 触发渲染）才通过 effect 绑定
 *   srcObject 并播放，避免在元素不存在时绑定导致黑屏；
 * - "starting" 状态下禁用按钮，防止连续点击造成重复 getUserMedia 请求；
 * - 等待授权期间组件卸载：getUserMedia 返回后立即停止全部轨道；
 * - 重新拍摄、上传照片、关闭摄像头、卸载组件时都会释放摄像头；
 * - 视频尚未就绪（loadedmetadata/canplay 且 videoWidth>0）时禁用拍照按钮。
 *
 * 预览画面做镜像显示（符合照镜子直觉），保存的照片是未镜像的原始帧，
 * 以便后续分析时方位描述一致。
 */
export default function CameraCapture({
  onCapture,
  allowUpload,
  forceFailOnce = false,
  onFailConsumed,
  captureLabel = '拍摄照片',
  tip,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  /** 防止重入：一次授权请求进行中不再发起第二次 */
  const openingRef = useRef(false);
  const mountedRef = useRef(true);
  const [state, setState] = useState<CameraState>('idle');
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoSource, setPhotoSource] = useState<PhotoSource>('camera');
  const [videoReady, setVideoReady] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setVideoReady(false);
  }, []);

  // 卸载时释放摄像头；并标记已卸载，让进行中的授权请求在返回后立即关流
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  // 错误出现后把焦点移到错误提示，方便键盘与屏幕阅读器用户第一时间获知
  useEffect(() => {
    if (state === 'error') errorRef.current?.focus();
  }, [state, error]);

  const resetToIdle = useCallback(() => {
    stopStream();
    setPhoto(null);
    setVideoReady(false);
    setState('idle');
  }, [stopStream]);

  const startCamera = useCallback(async () => {
    if (openingRef.current) return; // 防止连续点击造成重复请求
    openingRef.current = true;
    setError('');
    setPhoto(null);
    setVideoReady(false);
    if (forceFailOnce) {
      onFailConsumed?.();
      setState('error');
      setError(
        '模拟摄像头不可用（演示设定）。真实场景中，这里对应权限被拒绝或设备不可用。'
      );
      openingRef.current = false;
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setState('error');
      setError('当前浏览器不支持摄像头。可以使用下方"上传照片"入口。');
      openingRef.current = false;
      return;
    }
    setState('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 } },
        audio: false,
      });
      // 等待授权期间用户可能已离开页面：立即关闭刚拿到的流
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      // 先切到 live 让 <video> 挂载，流由下方 effect 在挂载后绑定
      setState('live');
    } catch (err) {
      if (!mountedRef.current) return;
      setState('error');
      const name = (err as DOMException)?.name ?? '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        setError(
          '摄像头权限被拒绝。请在浏览器地址栏的权限设置中允许摄像头，然后点击重试；也可以改用"上传照片"。'
        );
      } else if (name === 'NotFoundError') {
        setError('未检测到可用的摄像头设备。可以点击重试，或改用"上传照片"。');
      } else {
        setError(`摄像头启动失败（${name || '未知错误'}）。可以点击重试，或改用"上传照片"。`);
      }
    } finally {
      openingRef.current = false;
    }
  }, [forceFailOnce, onFailConsumed]);

  // 修复黑屏的关键：video 元素随 live 状态挂载后，再绑定媒体流并播放
  useEffect(() => {
    if (state !== 'live') return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) return;
    video.srcObject = stream;
    const markReady = () => setVideoReady(video.videoWidth > 0);
    video.addEventListener('loadedmetadata', markReady);
    video.addEventListener('canplay', markReady);
    video.play().catch(() => {
      /* 自动播放被拦截时用户可点击画面；按钮就绪状态仍以 videoWidth 为准 */
    });
    return () => {
      video.removeEventListener('loadedmetadata', markReady);
      video.removeEventListener('canplay', markReady);
    };
  }, [state]);

  const takePhoto = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || !videoReady) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    // 保存原始（未镜像）帧：分析方位以"面对用户视角"为准
    setPhoto(canvas.toDataURL('image/jpeg', 0.9));
    setPhotoSource('camera');
    stopStream(); // 拍完立即释放摄像头
    setState('captured');
  };

  const onFile = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (!mountedRef.current) return;
      stopStream(); // 改用上传时释放摄像头
      setPhoto(String(reader.result));
      setPhotoSource('upload');
      setState('captured');
    };
    reader.readAsDataURL(file);
  };

  return (
    <div>
      {state === 'idle' && (
        <div className="panel">
          <button type="button" className="primary" onClick={startCamera}>
            打开摄像头
          </button>
          <p className="muted" style={{ margin: '0.6rem 0 0' }}>
            将请求摄像头权限。画面仅显示在本页，不会自动上传或保存。
          </p>
        </div>
      )}

      {state === 'starting' && (
        <div className="panel" aria-live="polite">
          <p style={{ margin: 0, fontWeight: 700 }}>正在请求摄像头权限……</p>
          <p className="muted" style={{ margin: '0.3rem 0 0' }}>
            如果浏览器弹出授权询问，请选择"允许"。
          </p>
        </div>
      )}

      {state === 'live' && (
        <div className="camera-box">
          <video ref={videoRef} playsInline muted aria-label="摄像头实时预览" />
          {tip && <p className="camera-tip">{tip}</p>}
          <div className="step-controls" style={{ padding: '0.75rem' }}>
            <button
              type="button"
              className="primary"
              onClick={takePhoto}
              disabled={!videoReady}
              aria-disabled={!videoReady}
            >
              {videoReady ? captureLabel : '正在等待画面就绪……'}
            </button>
            <button type="button" onClick={resetToIdle}>
              关闭摄像头
            </button>
          </div>
          {!videoReady && (
            <p
              className="muted"
              style={{ padding: '0 0.75rem 0.75rem', margin: 0 }}
              role="status"
            >
              画面尚未就绪，暂时不能拍照。
            </p>
          )}
        </div>
      )}

      {state === 'captured' && photo && (
        <div>
          <div className="camera-box">
            <img
              src={photo}
              alt={photoSource === 'camera' ? '刚刚拍摄的照片预览' : '上传的照片预览'}
            />
          </div>
          <div className="step-controls">
            <button
              type="button"
              className="primary"
              onClick={() => {
                onCapture(photo, photoSource);
                resetToIdle();
              }}
            >
              使用这张照片
            </button>
            <button type="button" onClick={resetToIdle}>
              重新拍摄 / 重新选择
            </button>
          </div>
        </div>
      )}

      {state === 'error' && (
        <div className="alert-danger" role="alert" ref={errorRef} tabIndex={-1}>
          <p style={{ marginTop: 0, fontWeight: 700 }}>摄像头不可用</p>
          <p>{error}</p>
          <div className="step-controls">
            <button type="button" className="primary" onClick={startCamera}>
              重试
            </button>
          </div>
        </div>
      )}

      {allowUpload && state !== 'captured' && (
        <div style={{ marginTop: '0.75rem' }}>
          <input
            ref={fileRef}
            id="camera-upload"
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button type="button" onClick={() => fileRef.current?.click()}>
            上传照片代替拍摄
          </button>
        </div>
      )}
    </div>
  );
}
