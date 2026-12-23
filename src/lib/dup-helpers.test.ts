import { describe, expect, it } from "vitest";
import type { Task } from "../api";
import {
  charOverlap,
  DUP_RECENT_DONE_DAYS,
  findSimilarTasks,
  isSimilarTitle,
  normalizeTitle,
} from "./dup-helpers";

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: "t1",
    title: "整理资料",
    projectId: "p1",
    projectName: "滨海施工图",
    projectColor: "#123456",
    phase: "",
    actionType: "其他",
    status: "todo",
    priority: "medium",
    dueDate: null,
    startDate: null,
    completedDate: null,
    createdDate: "2026-08-01",
    description: "",
    contacts: [],
    fileNames: [],
    flowTemplate: "",
    flowStep: 0,
    aiParsed: true,
    blocked: false,
    blockedReason: "",
    sortOrder: 0,
    ...overrides,
  };
}

describe("normalizeTitle", () => {
  it("去标点/空格/大小写", () => {
    expect(normalizeTitle("滨海施工图 整理资料")).toBe("滨海施工图整理资料");
    expect(normalizeTitle("A b,C。d！E?F（G）")).toBe("abcdefg");
    expect(normalizeTitle("  Hello-World_2026 ")).toBe("helloworld2026");
  });

  it("空串与全标点归一化为空", () => {
    expect(normalizeTitle("")).toBe("");
    expect(normalizeTitle("，。、！！")).toBe("");
  });
});

describe("charOverlap", () => {
  it("完全相同的标题重合度为 1", () => {
    expect(charOverlap("整理资料", "整理资料")).toBe(1);
  });

  it("空串参与返回 0", () => {
    expect(charOverlap("", "整理资料")).toBe(0);
    expect(charOverlap("整理资料", "  ")).toBe(0);
  });

  it("按多重集计交集，除以较长长度", () => {
    // "整理资料" vs "整理图纸"：交集 {整,理} = 2，较长 4 → 0.5
    expect(charOverlap("整理资料", "整理图纸")).toBe(0.5);
  });
});

describe("isSimilarTitle", () => {
  it("归一化后互相包含即相似", () => {
    expect(isSimilarTitle("滨海施工图 整理资料", "整理资料")).toBe(true);
    expect(isSimilarTitle("整理资料", "整理资料汇编")).toBe(true);
  });

  it("重合度 ≥ 0.7 相似，否则不相似", () => {
    // "整理资料汇编" vs "整理资料汇总"：交集 6 / 6 = 1
    expect(isSimilarTitle("整理资料汇编", "整理资料汇总")).toBe(true);
    // "整理资料" vs "整理图纸"：0.5 < 0.7
    expect(isSimilarTitle("整理资料", "整理图纸")).toBe(false);
    // 完全不同
    expect(isSimilarTitle("整理资料", "出差报销")).toBe(false);
  });

  it("忽略标点空格大小写差异", () => {
    expect(isSimilarTitle("ABC-123 报告", "abc 123，报告")).toBe(true);
  });

  it("空标题不相似", () => {
    expect(isSimilarTitle("", "整理资料")).toBe(false);
  });
});

describe("findSimilarTasks", () => {
  const today = "2026-08-09";
  const recentDone = "2026-08-01"; // 窗口内
  const oldDone = "2026-06-01"; // 窗口外（>30 天）

  it("命中同项目的 todo/in_progress 相似任务", () => {
    const tasks = [
      makeTask({ id: "a", title: "整理资料", status: "todo" }),
      makeTask({ id: "b", title: "整理资料汇编", status: "in_progress" }),
      makeTask({ id: "c", title: "出差报销", status: "todo" }),
    ];
    // 弹窗里的标题已被规则引擎剥离项目标签（ParsedTask.title = "整理资料"）
    const hits = findSimilarTasks(tasks, "整理资料", "滨海施工图", today);
    expect(hits.map((t) => t.id)).toEqual(["a", "b"]);
  });

  it("仅同项目：跨项目相似任务不命中", () => {
    const tasks = [
      makeTask({ id: "a", title: "整理资料", projectName: "别的项目" }),
    ];
    expect(findSimilarTasks(tasks, "整理资料", "滨海施工图", today)).toEqual([]);
  });

  it("近 30 天内完成的 done 命中，更早的 done 不命中", () => {
    const tasks = [
      makeTask({ id: "a", title: "整理资料", status: "done", completedDate: recentDone }),
      makeTask({ id: "b", title: "整理资料", status: "done", completedDate: oldDone }),
      makeTask({ id: "c", title: "整理资料", status: "done", completedDate: null }),
    ];
    const hits = findSimilarTasks(tasks, "整理资料", "滨海施工图", today);
    expect(hits.map((t) => t.id)).toEqual(["a"]);
  });

  it("窗口边界：恰好 30 天前完成仍命中", () => {
    const edge = "2026-07-10"; // today - 30 天
    expect(DUP_RECENT_DONE_DAYS).toBe(30);
    const tasks = [
      makeTask({ id: "a", title: "整理资料", status: "done", completedDate: edge }),
    ];
    expect(findSimilarTasks(tasks, "整理资料", "滨海施工图", today)).toHaveLength(1);
  });

  it("cancelled 一律排除", () => {
    const tasks = [
      makeTask({ id: "a", title: "整理资料", status: "cancelled" }),
    ];
    expect(findSimilarTasks(tasks, "整理资料", "滨海施工图", today)).toEqual([]);
  });

  it("空标题或空项目名返回空", () => {
    const tasks = [makeTask({ id: "a", title: "整理资料" })];
    expect(findSimilarTasks(tasks, "  ", "滨海施工图", today)).toEqual([]);
    expect(findSimilarTasks(tasks, "整理资料", "", today)).toEqual([]);
  });

  it("验收场景：录入「滨海施工图 整理资料」命中同项目既有相似任务", () => {
    // 规则引擎剥离项目标签后，弹窗表单 title="整理资料"、projectTag="滨海施工图"
    const tasks = [
      makeTask({ id: "a", title: "整理资料", status: "in_progress" }),
      makeTask({ id: "b", title: "施工图互提", status: "todo" }),
    ];
    const hits = findSimilarTasks(tasks, "整理资料", "滨海施工图", today);
    expect(hits.map((t) => t.id)).toEqual(["a"]);
  });
});
