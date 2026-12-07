// @vitest-environment jsdom
import { describe, expect, it, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react';
import CameraCapture from '../components/CameraCapture';

function makeFakeStream() {
  const stop = vi.fn();
  return {
    stop,
    stream: { getTracks: () => [{ stop }] } as unknown as MediaStream,
  };
}

describe('CameraCapture：媒体流生命周期（对应已修复的缺陷）', () => {
  const originalPlay = HTMLMediaElement.prototype.play;

  beforeAll(() => {
    // jsdom 未实现媒体播放，替换为可观察的桩（不能被 restoreAllMocks 清掉实现）
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
  });

  afterAll(() => {
    HTMLMediaElement.prototype.play = originalPlay;
  });

  afterEach(() => {
    cleanup(); // 未开启 vitest globals 时 RTL 不会自动清理 DOM
    vi.clearAllMocks();
  });

  function stubGetUserMedia(impl?: () => Promise<MediaStream>) {
    const fake = makeFakeStream();
    const getUserMedia = vi.fn(
      impl ?? (() => Promise.resolve(fake.stream))
    );
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia },
      configurable: true,
    });
    return { getUserMedia, ...fake };
  }

  it('视频元素挂载后绑定媒体流（修复黑屏）', async () => {
    const { stream } = stubGetUserMedia();
    render(<CameraCapture onCapture={vi.fn()} allowUpload={false} />);

    fireEvent.click(screen.getByRole('button', { name: '打开摄像头' }));
    // 等待 live 状态渲染出 video，且 effect 完成绑定
    const video = await screen.findByLabelText('摄像头实时预览');
    await waitFor(() => {
      expect((video as HTMLVideoElement).srcObject).toBe(stream);
    });
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });

  it('等待授权期间不重复请求：快速连点只发起一次 getUserMedia', async () => {
    let resolveGum: (s: MediaStream) => void = () => {};
    const { getUserMedia, stream, stop } = stubGetUserMedia(
      () =>
        new Promise<MediaStream>((resolve) => {
          resolveGum = resolve;
        })
    );
    render(<CameraCapture onCapture={vi.fn()} allowUpload={false} />);

    const open = screen.getByRole('button', { name: '打开摄像头' });
    fireEvent.click(open);
    // 授权尚未返回，此时界面应处于 starting 状态（无重复入口）
    expect(
      screen.queryByRole('button', { name: '打开摄像头' })
    ).toBeNull();
    // 即使组件因异常重渲染，openingRef 也保证不会再次请求
    fireEvent.click(document.body);
    await act(async () => {
      resolveGum(stream);
    });
    await screen.findByLabelText('摄像头实时预览');
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
  });

  it('视频尚未就绪时禁止拍照并显示明确状态', async () => {
    stubGetUserMedia();
    render(
      <CameraCapture onCapture={vi.fn()} allowUpload={false} captureLabel="拍摄照片" />
    );
    fireEvent.click(screen.getByRole('button', { name: '打开摄像头' }));
    const shutter = await screen.findByRole('button', {
      name: '正在等待画面就绪……',
    });
    expect((shutter as HTMLButtonElement).disabled).toBe(true);
    // 屏幕阅读器也能读到等待说明
    expect(screen.getByText(/画面尚未就绪/)).not.toBeNull();
  });

  it('离开页面（卸载）后关闭媒体流', async () => {
    const { stop } = stubGetUserMedia();
    const { unmount } = render(<CameraCapture onCapture={vi.fn()} allowUpload={false} />);
    fireEvent.click(screen.getByRole('button', { name: '打开摄像头' }));
    await screen.findByLabelText('摄像头实时预览');
    unmount();
    expect(stop).toHaveBeenCalled();
  });

  it('等待授权期间离开页面：授权返回后立即关闭刚拿到的流', async () => {
    let resolveGum: (s: MediaStream) => void = () => {};
    const { getUserMedia, stream, stop } = stubGetUserMedia(
      () =>
        new Promise<MediaStream>((resolve) => {
          resolveGum = resolve;
        })
    );
    const { unmount } = render(<CameraCapture onCapture={vi.fn()} allowUpload={false} />);
    fireEvent.click(screen.getByRole('button', { name: '打开摄像头' }));
    // 授权未返回时用户离开页面
    unmount();
    await act(async () => {
      resolveGum(stream);
    });
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('改用上传照片时释放摄像头，且来源标记为 upload', async () => {
    const { stop } = stubGetUserMedia();
    const onCapture = vi.fn();
    render(<CameraCapture onCapture={onCapture} allowUpload />);

    fireEvent.click(screen.getByRole('button', { name: '打开摄像头' }));
    await screen.findByLabelText('摄像头实时预览');

    // 走上传入口（jsdom 无法弹出文件选择框，直接触发 change）
    const input = document.getElementById('camera-upload') as HTMLInputElement;
    const file = new File(['fake-image'], 'lip.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });
    // FileReader 异步读完 → 进入预览，同时摄像头被释放
    await screen.findByRole('button', { name: '使用这张照片' });
    expect(stop).toHaveBeenCalled();
    const use = screen.getByRole('button', { name: '使用这张照片' });
    fireEvent.click(use);
    expect(onCapture).toHaveBeenCalledTimes(1);
    const [dataUrl, source] = onCapture.mock.calls[0];
    expect(dataUrl).toContain('data:'); // FileReader 读出的 dataURL
    expect(source).toBe('upload');
  });

  it('应用内拍摄的照片来源标记为 camera', async () => {
    const { stream } = stubGetUserMedia();
    const onCapture = vi.fn();
    render(
      <CameraCapture onCapture={onCapture} allowUpload={false} captureLabel="拍摄照片" />
    );
    fireEvent.click(screen.getByRole('button', { name: '打开摄像头' }));
    const video = (await screen.findByLabelText(
      '摄像头实时预览'
    )) as HTMLVideoElement;

    // 模拟视频就绪（jsdom 中 videoWidth 恒为 0）
    await act(async () => {
      Object.defineProperty(video, 'videoWidth', { value: 640, configurable: true });
      Object.defineProperty(video, 'videoHeight', { value: 480, configurable: true });
      video.dispatchEvent(new Event('canplay'));
    });
    const shutter = await screen.findByRole('button', { name: '拍摄照片' });
    expect((shutter as HTMLButtonElement).disabled).toBe(false);

    // jsdom 无 canvas 实现：桩掉 getContext 与 toDataURL
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.getContext = vi.fn(
      () => ({ drawImage: vi.fn() })
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.toDataURL = vi.fn(
      () => 'data:image/jpeg;base64,camera'
    );
    fireEvent.click(shutter);
    HTMLCanvasElement.prototype.getContext = origGetContext;
    HTMLCanvasElement.prototype.toDataURL = origToDataURL;

    const use = await screen.findByRole('button', { name: '使用这张照片' });
    fireEvent.click(use);
    expect(onCapture).toHaveBeenCalledWith('data:image/jpeg;base64,camera', 'camera');
    expect(stream.getTracks().length).toBeGreaterThan(0);
  });
});
