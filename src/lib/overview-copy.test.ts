import { describe, expect, it } from "vitest";
import type { OverviewStats } from "./overview-helpers";
import { greeting, heroLine, summaryLine } from "./overview-copy";

const zero: OverviewStats = {
  overdue: 0,
  dueToday: 0,
  blocked: 0,
  pending: 0,
  doneToday: 0,
  doneThisWeek: 0,
};

describe("greeting", () => {
  it("时段边界正确", () => {
    expect(greeting(3)).toBe("夜深了");
    expect(greeting(6)).toBe("早上好");
    expect(greeting(10)).toBe("早上好");
    expect(greeting(11)).toBe("中午好");
    expect(greeting(14)).toBe("下午好");
    expect(greeting(18)).toBe("晚上好");
    expect(greeting(23)).toBe("晚上好");
  });
});

describe("summaryLine", () => {
  it("有风险时逐项列出", () => {
    expect(summaryLine({ ...zero, overdue: 2, dueToday: 3, blocked: 1 })).toBe(
      "有 2 项逾期等着你看一眼，今天 3 项到期，另有 1 项被阻塞。",
    );
  });
  it("只有今日到期时文案精简", () => {
    expect(summaryLine({ ...zero, dueToday: 3 })).toBe("今天 3 项到期。");
  });
  it("盘面干净且今日有完成时给成就感", () => {
    expect(summaryLine({ ...zero, doneToday: 2 })).toBe(
      "今天已完成 2 项，盘面很干净，继续保持。",
    );
  });
  it("盘面干净且无完成时平静陈述", () => {
    expect(summaryLine(zero)).toBe("盘面很干净，没有逾期和阻塞，可以自由安排。");
  });
});

describe("heroLine", () => {
  it("按今日完成数分档", () => {
    expect(heroLine(0)).toBe("还没开胡，挑一件最小的开始？");
    expect(heroLine(1)).toBe("好的开始，继续。");
    expect(heroLine(3)).toBe("节奏不错，给自己点个赞 👏");
  });
});
