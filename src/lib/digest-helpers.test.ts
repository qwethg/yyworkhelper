import { describe, expect, it } from "vitest";
import { digestAlertText } from "./digest-helpers";
import type { OverdueDigest } from "../api";

function digest(overdueCount: number, blockedCount: number): OverdueDigest {
  return { overdueCount, blockedCount, overdueTitles: [], blockedTitles: [] };
}

describe("digestAlertText", () => {
  it("两类都为 0 → 空串（不显示提醒条）", () => {
    expect(digestAlertText(digest(0, 0))).toBe("");
  });

  it("只逾期 → 只报逾期", () => {
    expect(digestAlertText(digest(3, 0))).toBe("逾期 3 条");
  });

  it("只阻塞 → 只报阻塞", () => {
    expect(digestAlertText(digest(0, 2))).toBe("阻塞 2 条");
  });

  it("两类都有 → 逾期在前、阻塞在后", () => {
    expect(digestAlertText(digest(3, 2))).toBe("逾期 3 条，阻塞 2 条");
  });
});
