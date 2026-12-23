import { describe, expect, it } from "vitest";
import { SCREENSHOT_MAX_BYTES, checkImageSize, pastedImageFile } from "./screenshot-input";

/** 构造伪 DataTransferItemList（结构匹配即可，pastedImageFile 只用 kind/type/getAsFile/length/下标） */
function itemsOf(
  ...items: { kind: string; type: string; file: { size: number } | null }[]
): DataTransferItemList {
  return items.map((i) => ({
    kind: i.kind,
    type: i.type,
    getAsFile: () => i.file as File | null,
  })) as unknown as DataTransferItemList;
}

describe("screenshot-input", () => {
  it("遍历 items 按 type 取第一张图片（文本项在前也能命中）", () => {
    const img = { size: 2048 };
    const items = itemsOf(
      { kind: "string", type: "text/plain", file: null },
      { kind: "file", type: "image/png", file: img },
    );
    expect(pastedImageFile(items)).toBe(img);
  });

  it("非图片 file 不命中；无图片返回 null", () => {
    expect(
      pastedImageFile(itemsOf({ kind: "file", type: "text/plain", file: { size: 1 } })),
    ).toBeNull();
    expect(pastedImageFile(itemsOf({ kind: "string", type: "text/plain", file: null }))).toBeNull();
  });

  it("getAsFile 返回 null 的图片项跳过，继续找下一张", () => {
    const img = { size: 10 };
    const items = itemsOf(
      { kind: "file", type: "image/png", file: null },
      { kind: "file", type: "image/jpeg", file: img },
    );
    expect(pastedImageFile(items)).toBe(img);
  });

  it("体积校验：>3MB 拒绝，≤3MB 通过", () => {
    expect(checkImageSize({ size: SCREENSHOT_MAX_BYTES })).toBeNull();
    expect(checkImageSize({ size: SCREENSHOT_MAX_BYTES + 1 })).toContain("图片过大");
  });
});
