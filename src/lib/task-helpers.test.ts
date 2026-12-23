import { describe, expect, it } from "vitest";
import { sortTasks, upsertTask } from "./task-helpers";
import type { Task } from "../api";

/** 造任务：只填测试关心的字段，其余给默认值 */
function makeTask(overrides: Partial<Task> & { id: string }): Task {
  return {
    title: overrides.id,
    projectId: "p1",
    projectName: "滨海",
    projectColor: "#1c7ed6",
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

describe("upsertTask", () => {
  it("id 不存在时追加", () => {
    const a = makeTask({ id: "a" });
    const b = makeTask({ id: "b" });
    const next = upsertTask([a], b);
    expect(next.map((t) => t.id)).toEqual(["a", "b"]);
  });

  it("id 已存在时原位替换，且不改原数组", () => {
    const a = makeTask({ id: "a", title: "旧" });
    const b = makeTask({ id: "b" });
    const src = [a, b];
    const next = upsertTask(src, makeTask({ id: "a", title: "新" }));
    expect(next[0].title).toBe("新");
    expect(next[1]).toBe(b);
    expect(src[0].title, "不可变：原数组不被修改").toBe("旧");
  });
});

describe("sortTasks", () => {
  it("未完成在前按截止日升序，无截止日排最后", () => {
    const tasks = [
      makeTask({ id: "无截止" }),
      makeTask({ id: "晚", dueDate: "2026-08-10" }),
      makeTask({ id: "早", dueDate: "2026-08-02" }),
    ];
    expect(sortTasks(tasks).map((t) => t.id)).toEqual(["早", "晚", "无截止"]);
  });

  it("已完成/已取消沉底，按完成日倒序", () => {
    const tasks = [
      makeTask({ id: "done旧", status: "done", completedDate: "2026-08-01" }),
      makeTask({ id: "todo", dueDate: "2026-08-05" }),
      makeTask({ id: "done新", status: "done", completedDate: "2026-08-06" }),
      makeTask({ id: "cancelled", status: "cancelled" }),
    ];
    expect(sortTasks(tasks).map((t) => t.id)).toEqual([
      "todo",
      "done新",
      "done旧",
      "cancelled",
    ]);
  });

  it("同截止日按创建日倒序", () => {
    const tasks = [
      makeTask({ id: "先建", dueDate: "2026-08-05", createdDate: "2026-08-01" }),
      makeTask({ id: "后建", dueDate: "2026-08-05", createdDate: "2026-08-03" }),
    ];
    expect(sortTasks(tasks).map((t) => t.id)).toEqual(["后建", "先建"]);
  });
});
