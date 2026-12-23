import { describe, expect, it } from "vitest";
import type { Task } from "../api";
import { dueLabel, taskMetaParts } from "./task-row-meta";

export function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "t1",
    title: "测试任务",
    projectId: "p1",
    projectName: "项目A",
    projectColor: "#1971c2",
    phase: "",
    actionType: "",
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

describe("taskMetaParts", () => {
  it("空信息任务返回空对象", () => {
    expect(taskMetaParts(makeTask())).toEqual({});
  });

  it("满载任务按序返回全部片段", () => {
    const t = makeTask({
      phase: "配合",
      flowTemplate: "施工图",
      flowStep: 2,
      priority: "high",
      contacts: ["张三", "李四"],
      fileNames: ["雨棚变更单.pdf", "补充说明.docx"],
    });
    expect(taskMetaParts(t)).toEqual({
      phase: "配合",
      flowText: "第 2/7 步 · 下一步：审查",
      priority: "高",
      contacts: "张三/李四",
      filesText: "📄 雨棚变更单.pdf +1",
    });
  });

  it("中优先级不返回 priority 片段；流转末步返回流转完成", () => {
    const t = makeTask({ flowTemplate: "可研", flowStep: 7 });
    const parts = taskMetaParts(t);
    expect(parts.priority).toBeUndefined();
    expect(parts.flowText).toBe("流转完成");
  });
});

describe("dueLabel", () => {
  const today = "2026-08-12";

  it("无日期任务返回 null", () => {
    expect(dueLabel(makeTask(), today)).toBeNull();
  });

  it("逾期任务合并显示逾期天数与截止日期（MM-DD）", () => {
    expect(dueLabel(makeTask({ dueDate: "2026-08-07" }), today)).toEqual({
      text: "逾期 5 天 · 截止 08-07",
      overdue: true,
    });
  });

  it("今日截止不算逾期", () => {
    expect(dueLabel(makeTask({ dueDate: "2026-08-12" }), today)).toEqual({
      text: "截止 08-12",
      overdue: false,
    });
  });

  it("已完成任务显示完成日期", () => {
    expect(
      dueLabel(makeTask({ status: "done", completedDate: "2026-08-11" }), today),
    ).toEqual({ text: "完成 08-11", overdue: false });
  });

  it("已完成任务不再报逾期（即便 dueDate 早于今天）", () => {
    expect(
      dueLabel(makeTask({ status: "done", dueDate: "2026-08-01", completedDate: "2026-08-11" }), today)
        ?.overdue,
    ).toBe(false);
  });
});
