export interface LipstickProduct {
  /** 产品编号，也是二维码内容 */
  id: string;
  name: string;
  /** 色号 */
  shade: string;
  /** 质地描述 */
  finish: string;
}

export type Route =
  | 'home'
  | 'select'
  | 'confirm'
  | 'camera'
  | 'steps'
  | 'review'
  | 'done';

export type FontSize = 'normal' | 'large' | 'xlarge';

export type ReviewPreset = 'ok' | 'boundary' | 'unsuitable';

export type ReviewMode = 'demo' | 'real';

export interface ReviewResult {
  summary: string;
  observations: string[];
  /** 以用户自身左右描述的位置信息 */
  positions: string[];
  quality: string;
  needRetake: boolean;
}

export interface DemoState {
  reviewPreset: ReviewPreset;
  /** 下一次打开摄像头时模拟失败（仅演示用） */
  forceCameraFail: boolean;
}

export interface ExperienceRecord {
  time: string;
  helpful: 'helpful' | 'neutral' | 'not-helpful';
  note: string;
}
