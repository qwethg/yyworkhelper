import { describe, expect, it } from "vitest";
import type { Task } from "../api";
import {
  countPending,
  formToUpdateInput,
  isAllSelected,
  pendingTasks,
  selectAllIds,
  taskToParsed,
  toggleId,
} from "./pending-helpers";

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: "t1",
    title: "任务",
    projectId: "p1",
    projectName: "滨海",
    projectColor: "#1c7ed6",
    phase: "施工图",
    actionType: "互提",
    status: "todo",
    priority: "medium",
    dueDate: null,
    startDate: null,
    completedDate: null,
    createdDate: "2026-08-06",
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

describe("pendingTasks / countPending", () => {
  it("只留 aiParsed=false，计数一致", () => {
    const tasks = [
      makeTask({ id: "a", aiParsed: false }),
      makeTask({ id: "b" }),
      makeTask({ id: "c", aiParsed: false }),
    ];
    expect(pendingTasks(tasks).map((t) => t.id)).toEqual(["a", "c"]);
    expect(countPending(tasks)).toBe(2);
    expect(countPending([])).toBe(0);
  });
});

describe("taskToParsed", () => {
  it("任务字段映射为弹窗解析格式；项目在已知列表 → needsConfirm=false", () => {
    const task = makeTask({
      title: "房建变更素材概算",
      projectName: "西站枢纽",
      phase: "初步设计",
      actionType: "概算",
      dueDate: "2026-03-04",
      priority: "high",
      contacts: ["陈明"],
      aiParsed: false,
    });
    expect(taskToParsed(task, ["西站枢纽", "滨海"])).toEqual({
      projectTag: "西站枢纽",
      phase: "初步设计",
      actionType: "概算",
      title: "房建变更素材概算",
      dueDate: "2026-03-04",
      priority: "high",
      contacts: ["陈明"],
      needsConfirm: false,
    });
  });

  it("项目不在已知列表 → needsConfirm=true（编辑弹窗项目栏才亮提醒）", () => {
    const task = makeTask({ projectName: "陌生项目" });
    expect(taskToParsed(task, ["西站枢纽"]).needsConfirm).toBe(true);
  });

  it("空 phase/actionType 兜底：phase→null，actionType→其他", () => {
    const parsed = taskToParsed(makeTask({ phase: "", actionType: "" }), []);
    expect(parsed.phase).toBeNull();
    expect(parsed.actionType).toBe("其他");
  });
});

describe("formToUpdateInput", () => {
  it("完整映射，aiParsed=true（保存即确认），不传 description", () => {
    const input = formToUpdateInput("t1", {
      title: " 房建变更素材概算 ",
      projectTag: "西站枢纽施工图",
      phase: "施工图",
      actionType: "概算",
      dueDate: "2026-08-10",
      priority: "high",
      contactsText: "陈明，周杰",
      needsConfirm: true,
    });
    expect(input).toEqual({
      id: "t1",
      title: "房建变更素材概算",
      projectTag: "西站枢纽施工图",
      phase: "施工图",
      actionType: "概算",
      priority: "high",
      dueDate: "2026-08-10",
      contacts: ["陈明", "周杰"],
      aiParsed: true,
    });
    expect(input).not.toHaveProperty("description");
  });

  it("空 projectTag/phase 不传（不改），空 dueDate 传 null（清空），空联系人传空数组", () => {
    const input = formToUpdateInput("t1", {
      title: "任务",
      projectTag: "  ",
      phase: "",
      actionType: "其他",
      dueDate: "",
      priority: "medium",
      contactsText: "",
      needsConfirm: true,
    });
    expect(input.projectTag).toBeUndefined();
    expect(input.phase).toBeUndefined();
    expect(input.dueDate).toBeNull();
    expect(input.contacts).toEqual([]);
  });

  it("P3 卡 5：表单带 fileNamesText 才提交 fileNames（拆分去重）；不带则不传（不改）", () => {
    const base = {
      title: "任务",
      projectTag: "滨海",
      phase: "",
      actionType: "其他",
      dueDate: "",
      priority: "medium" as const,
      contactsText: "",
      needsConfirm: true,
    };
    const withFiles = formToUpdateInput("t1", {
      ...base,
      fileNamesText: "互提资料单.xlsx，站后接口图.dwg 互提资料单.xlsx",
    });
    expect(withFiles.fileNames).toEqual(["互提资料单.xlsx", "站后接口图.dwg"]);

    const withoutFiles = formToUpdateInput("t1", base);
    expect(withoutFiles).not.toHaveProperty("fileNames");

    // 编辑路径清空：空文本 → 空数组（覆盖清空既有文件名）
    const cleared = formToUpdateInput("t1", { ...base, fileNamesText: "  " });
    expect(cleared.fileNames).toEqual([]);
  });
});

describe("多选逻辑", () => {
  const tasks = [makeTask({ id: "a" }), makeTask({ id: "b" }), makeTask({ id: "c" })];

  it("toggleId 加选/取消，不重复", () => {
    let selected: string[] = [];
    selected = toggleId(selected, "a");
    selected = toggleId(selected, "b");
    expect(selected).toEqual(["a", "b"]);
    selected = toggleId(selected, "a");
    expect(selected).toEqual(["b"]);
    selected = toggleId(selected, "b");
    expect(selected).toEqual([]);
  });

  it("selectAllIds 取全部 id；isAllSelected 全选判定（空列表不算）", () => {
    expect(selectAllIds(tasks)).toEqual(["a", "b", "c"]);
    expect(isAllSelected(tasks, ["a", "b", "c"])).toBe(true);
    expect(isAllSelected(tasks, ["c", "a", "b"])).toBe(true);
    expect(isAllSelected(tasks, ["a", "b"])).toBe(false);
    expect(isAllSelected([], [])).toBe(false);
  });
});
