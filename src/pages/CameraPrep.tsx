import CameraCapture from '../components/CameraCapture';
import type { DemoState } from '../types';
import { useTts } from '../state/TtsContext';

interface Props {
  demo: DemoState;
  onConsumeCameraFail: () => void;
  onNext: () => void;
}

export default function CameraPrep({ demo, onConsumeCameraFail, onNext }: Props) {
  const tts = useTts();

  return (
    <div>
      <h1>第三步：拍摄准备</h1>
      <p>
        为了之后能顺利拍照复核，请先练习一次取景。也可以直接进入分步助手。
      </p>

      <div className="panel">
        <h2 style={{ marginTop: 0, fontSize: '1.1rem' }}>取景建议</h2>
        <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
          <li>
            <strong>固定手机</strong>：用支架或把手机斜靠在稳固的物体上
          </li>
          <li>
            <strong>正面取景</strong>：正对镜头，嘴唇位于画面中央
          </li>
          <li>
            <strong>光线均匀</strong>：面向光源，避免背光和脸上出现明显阴影
          </li>
        </ul>
      </div>

      <h2>练习拍摄（可选）</h2>
      <p className="muted">
        练习照只用于确认取景效果，只显示在本页、不会保存，也不会用于任何分析。
        本原型未实现自动取景检测，因此这里只提供上述文字建议，不做识别判断。
      </p>
      <CameraCapture
        onCapture={() => {
          tts.speak('练习照已拍摄完成。确认取景没问题后，可以进入分步助手。');
        }}
        allowUpload
        forceFailOnce={demo.forceCameraFail}
        onFailConsumed={onConsumeCameraFail}
        captureLabel="拍摄练习照"
        tip="嘴唇位于画面中央，面向光源"
      />

      <hr className="divider" />
      <button
        type="button"
        className="primary"
        style={{ width: '100%' }}
        onClick={() => {
          tts.speak('进入分步助手。开始后，每一步都会有一条语音提示。');
          onNext();
        }}
      >
        进入分步助手
      </button>
    </div>
  );
}
