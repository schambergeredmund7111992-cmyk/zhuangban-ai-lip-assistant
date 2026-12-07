import { useTts } from '../state/TtsContext';

interface Props {
  onStart: () => void;
}

export default function Home({ onStart }: Props) {
  const tts = useTts();

  return (
    <div>
      <h1 style={{ fontSize: '2rem', margin: '1rem 0 0.2rem' }}>妆伴</h1>
      <p style={{ fontSize: '1.2rem', fontWeight: 700, margin: '0 0 1rem' }}>
        AI 唇部化妆助手 —— 帮你确认口红、准备取景、分步完成、妆后复核。
      </p>

      <button
        type="button"
        className="primary"
        style={{ fontSize: '1.25rem', padding: '0.9rem 2rem', width: '100%' }}
        onClick={() => {
          tts.speak('欢迎使用妆伴。点击开始后，先选择你想使用的口红。');
          onStart();
        }}
      >
        开始使用
      </button>

      <p className="muted" style={{ marginTop: '1rem' }}>
        为视障与低视力用户设计。我们尊重你已有的化妆习惯与审美：
        不评价颜值，你的美由你定义。全程无需登录；照片只保留在内存中，
        结束本次使用即清空。顶栏可随时调整字号、高对比度与语音播报。
      </p>

      <p className="muted" style={{ marginBottom: 0 }}>
        本原型为欧莱雅第二届美妆科技黑客松"无界体验家"赛题演示用途，
        内置口红资料均为虚构的演示数据。
      </p>
    </div>
  );
}
