import { describe, expect, it } from "vitest";
import type { Task } from "../api";
import {
  boardColumns,
  insertedSortOrder,
  recentlyCompleted,
  taskColumn,
} from "./board-helpers";

let seq = 0;
function makeTask(overrides: Partial<Task>): Task {
  seq += 1;
  return {
    id: `t${seq}`,
    title: `任务${seq}`,
    projectId: "p1",
    projectName: "项目甲",
    projectColor: "#123456",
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

const TODAY = "2026-08-08"; // 近 7 天窗口 = [2026-08-02, 2026-08-08]

describe("recentlyCompleted", () => {
  it("窗口边界：today-6 含，today-7 不含，未来不含", () => {
    expect(recentlyCompleted(makeTask({ completedDate: TODAY }), TODAY)).toBe(true);
    expect(recentlyCompleted(makeTask({ completedDate: "2026-08-02" }), TODAY)).toBe(true);
    expect(recentlyCompleted(makeTask({ completedDate: "2026-08-01" }), TODAY)).toBe(false);
    expect(recentlyCompleted(makeTask({ completedDate: "2026-08-09" }), TODAY)).toBe(false);
  });
  it("无完成日期不进看板", () => {
    expect(recentlyCompleted(makeTask({ completedDate: null }), TODAY)).toBe(false);
  });
});

describe("boardColumns", () => {
  const tasks = [
    makeTask({ id: "todo1", status: "todo", dueDate: "2026-08-10" }),
    makeTask({ id: "todo2", status: "todo" }),
    makeTask({ id: "doing", status: "in_progress" }),
    makeTask({ id: "blockedTodo", status: "todo", blocked: true, blockedReason: "等回复" }),
    makeTask({ id: "blockedDoing", status: "in_progress", blocked: true }),
    makeTask({ id: "doneNew", status: "done", completedDate: "2026-08-08" }),
    makeTask({ id: "doneOld", status: "done", completedDate: "2026-08-02" }),
    makeTask({ id: "doneOut", status: "done", completedDate: "2026-07-15" }),
    makeTask({ id: "cancelled", status: "cancelled", completedDate: "2026-08-08" }),
  ];

  it("四列归属正确：取消不进板，已完成只收近 7 天，阻塞任务进阻塞列", () => {
    const cols = boardColumns(tasks, TODAY);
    expect(cols.map((c) => c.key)).toEqual(["todo", "in_progress", "blocked", "done"]);
    expect(cols[0].tasks.map((t) => t.id)).toEqual(["todo1", "todo2"]);
    expect(cols[1].tasks.map((t) => t.id)).toEqual(["doing"]);
    expect(cols[2].tasks.map((t) => t.id)).toEqual(["blockedTodo", "blockedDoing"]);
    expect(cols[3].tasks.map((t) => t.id)).toEqual(["doneNew", "doneOld"]);
  });

  it("taskColumn：done/cancelled 即使误带 blocked 也不进阻塞列", () => {
    expect(taskColumn(makeTask({ status: "todo", blocked: true }))).toBe("blocked");
    expect(taskColumn(makeTask({ status: "in_progress", blocked: true }))).toBe("blocked");
    expect(taskColumn(makeTask({ status: "todo" }))).toBe("todo");
    expect(
      taskColumn(makeTask({ status: "done", blocked: true, completedDate: TODAY })),
    ).toBe("done");
  });

  it("列内排序：按 sortOrder 升序（Phase 5 · A 卡手动排序），同值保持原顺序", () => {
    const ordered = [
      makeTask({ id: "a", sortOrder: 3000 }),
      makeTask({ id: "b", sortOrder: 1000 }),
      makeTask({ id: "c", sortOrder: 2000 }),
    ];
    const cols = boardColumns(ordered, TODAY);
    expect(cols[0].tasks.map((t) => t.id)).toEqual(["b", "c", "a"]);
    // 主 fixture 全部 sortOrder=0：稳定排序保持传入顺序
    const base = boardColumns(tasks, TODAY);
    expect(base[0].tasks.map((t) => t.id)).toEqual(["todo1", "todo2"]);
    expect(base[3].tasks.map((t) => t.id)).toEqual(["doneNew", "doneOld"]);
  });

  it("项目筛选只留该项目（含阻塞列）", () => {
    const other = makeTask({ id: "other", projectId: "p2", projectName: "项目乙" });
    const otherBlocked = makeTask({
      id: "otherBlocked",
      projectId: "p2",
      projectName: "项目乙",
      blocked: true,
    });
    const cols = boardColumns([...tasks, other, otherBlocked], TODAY, "p2");
    expect(cols[0].tasks.map((t) => t.id)).toEqual(["other"]);
    expect(cols[1].tasks).toHaveLength(0);
    expect(cols[2].tasks.map((t) => t.id)).toEqual(["otherBlocked"]);
    expect(cols[3].tasks).toHaveLength(0);
  });
});

describe("insertedSortOrder（Phase 5 · A 卡：拖拽落点序号）", () => {
  const col = [
    makeTask({ id: "a", sortOrder: 1000 }),
    makeTask({ id: "b", sortOrder: 2000 }),
    makeTask({ id: "c", sortOrder: 3000 }),
  ];

  it("落在卡片上 = 插到该卡之前，取相邻中点", () => {
    expect(insertedSortOrder(col, "x", "b")).toBe(1500);
    expect(insertedSortOrder(col, "x", "a")).toBe(0); // 列顶：min - 1000
  });

  it("落在列空白 = 追加列底（max + 1000）；空列取 emptyOrder（缺省 0）", () => {
    expect(insertedSortOrder(col, "x", null)).toBe(4000);
    expect(insertedSortOrder([], "x", null)).toBe(0);
    // 看板调用方传「全局 MIN(sortOrder) - 1000」：空列落点不再硬取 0
    expect(insertedSortOrder([], "x", null, -3000)).toBe(-3000);
  });

  it("剔除被拖任务后再定位（同列拖动自身不占位）", () => {
    // a 拖到 c 上：剔除 a 后 c 的前邻是 b → 2500
    expect(insertedSortOrder(col, "a", "c")).toBe(2500);
    // b 拖到列空白：剔除 b 后列底是 c → 4000
    expect(insertedSortOrder(col, "b", null)).toBe(4000);
  });

  it("落点卡片不在列内 = 追加列底；输入乱序也能算", () => {
    expect(insertedSortOrder(col, "x", "不存在")).toBe(4000);
    const shuffled = [col[2], col[0], col[1]];
    expect(insertedSortOrder(shuffled, "x", "c")).toBe(2500);
  });

  it("相邻间隙 < 0.001 返回 null（触发重编号）", () => {
    const tight = [
      makeTask({ id: "a", sortOrder: 1000 }),
      makeTask({ id: "b", sortOrder: 1000.0005 }),
    ];
    expect(insertedSortOrder(tight, "x", "b")).toBeNull();
    // 间隙略大于 0.001 仍可插入（浮点安全余量）
    const exact = [
      makeTask({ id: "a", sortOrder: 1000 }),
      makeTask({ id: "b", sortOrder: 1000.002 }),
    ];
    expect(insertedSortOrder(exact, "x", "b")).toBe(1000.001);
  });
});
