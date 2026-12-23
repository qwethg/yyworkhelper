import { describe, expect, it } from "vitest";
import type { Task, Trip } from "../api";
import { buildCalendarIndex, buildTripIndex, cellItems, dayTasks } from "./calendar-helpers";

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

function makeTrip(overrides: Partial<Trip>): Trip {
  seq += 1;
  return {
    id: seq,
    title: `出差${seq}`,
    startDate: "2026-10-01",
    endDate: null,
    location: "",
    notes: "",
    wikiLink: "",
    createdDate: "2026-09-01",
    ...overrides,
  };
}

describe("buildCalendarIndex", () => {
  it("dueDate / completedDate 两类索引各自独立", () => {
    const tasks = [
      makeTask({ id: "a", dueDate: "2026-08-10" }),
      makeTask({ id: "b", status: "done", dueDate: "2026-08-10", completedDate: "2026-08-09" }),
    ];
    const index = buildCalendarIndex(tasks);
    // 同截止日两条（含已完成任务的原截止日）
    expect(dayTasks(index, "2026-08-10").due.map((t) => t.id)).toEqual(["a", "b"]);
    expect(dayTasks(index, "2026-08-10").done).toHaveLength(0);
    // 完成日单独一格
    expect(dayTasks(index, "2026-08-09").done.map((t) => t.id)).toEqual(["b"]);
    expect(dayTasks(index, "2026-08-09").due).toHaveLength(0);
  });

  it("跨月日期同图可查；无日期任务不进索引", () => {
    const tasks = [
      makeTask({ id: "jul", dueDate: "2026-07-31" }),
      makeTask({ id: "aug", dueDate: "2026-08-01" }),
      makeTask({ id: "nodate" }),
      makeTask({ id: "doneNodue", status: "done", completedDate: "2026-08-05" }),
    ];
    const index = buildCalendarIndex(tasks);
    expect(dayTasks(index, "2026-07-31").due.map((t) => t.id)).toEqual(["jul"]);
    expect(dayTasks(index, "2026-08-01").due.map((t) => t.id)).toEqual(["aug"]);
    expect(index).toHaveLength(3); // 07-31 / 08-01 / 08-05
    expect(dayTasks(index, "2026-08-05").done.map((t) => t.id)).toEqual(["doneNodue"]);
  });

  it("已取消任务两类都不进；同日多任务全部入格", () => {
    const tasks = [
      makeTask({ id: "x", dueDate: "2026-08-10" }),
      makeTask({ id: "y", dueDate: "2026-08-10" }),
      makeTask({ id: "z", status: "cancelled", dueDate: "2026-08-10", completedDate: "2026-08-10" }),
    ];
    const index = buildCalendarIndex(tasks);
    const day = dayTasks(index, "2026-08-10");
    expect(day.due.map((t) => t.id)).toEqual(["x", "y"]);
    expect(day.done).toHaveLength(0);
  });

  it("逾期未完成只挂原截止日，不在后续日期重复", () => {
    const index = buildCalendarIndex([makeTask({ id: "late", dueDate: "2026-08-01" })]);
    expect(index).toHaveLength(1);
    expect(dayTasks(index, "2026-08-02").due).toHaveLength(0);
  });

  it("dayTasks 对无记录日期返回空组", () => {
    const day = dayTasks(new Map(), "2026-08-08");
    expect(day).toEqual({ due: [], done: [] });
  });
});

describe("buildTripIndex", () => {
  it("start..end 闭区间内每天挂 trip（跨月）", () => {
    const trips = [makeTrip({ id: 1, startDate: "2026-10-30", endDate: "2026-11-02" })];
    const index = buildTripIndex(trips);
    expect(index.get("2026-10-30")!.map((t) => t.id)).toEqual([1]);
    expect(index.get("2026-10-31")!.map((t) => t.id)).toEqual([1]);
    expect(index.get("2026-11-01")!.map((t) => t.id)).toEqual([1]);
    expect(index.get("2026-11-02")!.map((t) => t.id)).toEqual([1]);
    expect(index.size).toBe(4);
    expect(index.get("2026-10-29")).toBeUndefined();
    expect(index.get("2026-11-03")).toBeUndefined();
  });

  it("end 为空只挂 start 当天；end 早于 start 按 start 当天处理", () => {
    const trips = [
      makeTrip({ id: 1, startDate: "2026-10-10", endDate: null }),
      makeTrip({ id: 2, startDate: "2026-10-12", endDate: "2026-10-11" }),
    ];
    const index = buildTripIndex(trips);
    expect(index.get("2026-10-10")!.map((t) => t.id)).toEqual([1]);
    expect(index.get("2026-10-11")).toBeUndefined();
    expect(index.get("2026-10-12")!.map((t) => t.id)).toEqual([2]);
    expect(index.size).toBe(2);
  });

  it("同一天多条出差全部入格", () => {
    const trips = [
      makeTrip({ id: 1, startDate: "2026-10-01", endDate: "2026-10-05" }),
      makeTrip({ id: 2, startDate: "2026-10-03", endDate: "2026-10-03" }),
    ];
    const index = buildTripIndex(trips);
    expect(index.get("2026-10-03")!.map((t) => t.id)).toEqual([1, 2]);
  });
});


describe("cellItems", () => {
  const five = Array.from({ length: 5 }, (_, i) => makeTask({ id: `t${i}` }));

  it("3 条以内全显示，不折叠", () => {
    expect(cellItems(five.slice(0, 3))).toEqual({ shown: five.slice(0, 3), hiddenCount: 0 });
    expect(cellItems([])).toEqual({ shown: [], hiddenCount: 0 });
  });

  it("超 3 条折叠 +N", () => {
    const { shown, hiddenCount } = cellItems(five);
    expect(shown.map((t) => t.id)).toEqual(["t0", "t1", "t2"]);
    expect(hiddenCount).toBe(2);
  });
});
