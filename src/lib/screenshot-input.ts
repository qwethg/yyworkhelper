/**
 * 截图输入（专项卡 1）：粘贴事件图片判定与体积校验（拍板点 2/3）。
 * 纯函数，配 vitest；FileReader 转换在 TodayPage 内联（浏览器 API，不进本文件）。
 */

/** 拍板点 3：原图直传不做压缩，但文件超过 3MB 拒绝（3M~10M 大图不合适） */
export const SCREENSHOT_MAX_BYTES = 3 * 1024 * 1024;

/**
 * 从粘贴事件 items 中取第一张图片 File。
 * 必须遍历 items 按 type 判定——图文混排复制时 clipboardData.files 可能为空（拍板点 2）。
 */
export function pastedImageFile(items: DataTransferItemList): File | null {
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.kind === "file" && it.type.startsWith("image/")) {
      const f = it.getAsFile();
      if (f) return f;
    }
  }
  return null;
}

/** 体积校验（拍板点 3）：返回提示文案，null = 通过 */
export function checkImageSize(file: { size: number }): string | null {
  return file.size > SCREENSHOT_MAX_BYTES ? "图片过大（>3MB），请裁剪后再试" : null;
}
