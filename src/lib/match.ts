import type { LipstickProduct } from '../types';

export interface MatchResult {
  ok: boolean;
  /** 面向用户的完整提示语（同时用于语音播报） */
  message: string;
}

/**
 * 校验"用户实际拿起的产品"是否与"用户选择的目标产品"一致。
 * 不一致时必须使用明确、不含歧义的措辞。
 */
export function verifyProduct(
  target: LipstickProduct,
  actual: LipstickProduct
): MatchResult {
  if (target.id === actual.id) {
    return {
      ok: true,
      message: `已确认：这是${actual.name}，${actual.shade}，与你选择的口红一致。`,
    };
  }
  return {
    ok: false,
    message: `这支不是你刚才选择的口红。你拿起的是${actual.name}，${actual.shade}；你选择的是${target.name}，${target.shade}。请重新确认，或更改你的选择。`,
  };
}

/**
 * 将照片中的左右转换为"用户自身的左右"。
 *
 * 说明：照片是以面对用户的视角拍摄的（如同他人正对着看你），
 * 因此照片左侧对应用户的右侧面部。前置摄像头预览通常是镜像画面，
 * 方向恰好相反——任何位置描述都必须说明参照系，否则极易混淆。
 */
export function describeUserPosition(
  imageSide: 'left' | 'right' | 'unknown'
): string {
  switch (imageSide) {
    case 'left':
      return '你的右侧嘴角附近（照片左侧，对应你的右侧面部）';
    case 'right':
      return '你的左侧嘴角附近（照片右侧，对应你的左侧面部）';
    default:
      return '无法确定具体位置，建议对照镜子或请信任的人协助确认，不做猜测';
  }
}

export const MIRROR_NOTE =
  '提示：前置摄像头预览是镜像画面。以下所有左右位置均以你自身的左右为准。';

/** 上传照片的拍摄设备与镜像处理未知，因此不做任何左右方向判断 */
export const UPLOAD_DIRECTION_NOTE =
  '提示：这张照片由你上传，镜像状态未知。结果中不会出现左右方向的判断，无法确定的信息会如实说明。';
