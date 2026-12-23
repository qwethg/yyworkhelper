import { describe, expect, it } from "vitest";
import {
  groupTodayTasks,
  localToday,
  overdueDays,
  partitionTodayGroups,
  restActiveTasks,
  upcomingWeekTasks,
} from "./today-groups";
import type { Task } from "../api";

const TODAY = "2026-08-07";
/** upcomingWeekTasks / restActiveTasks 专用基准日：today+7 = "2026-08-15" */
const T8 = "2026-08-08";

/** 造任务：只填测试关心的字段，其余给默认值（与 task-helpers.test.ts 同款） */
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

function keys(tasks: Task[]) {
  return groupTodayTasks(tasks, TODAY).map((g) => g.key);
}

function groupOf(tasks: Task[], key: string) {
  return groupTodayTasks(tasks, TODAY).find((g) => g.key === key);
}

describe("groupTodayTasks 分组归属", () => {
  it("五个分组各归其位，且顺序固定", () => {
    const tasks = [
      makeTask({ id: "done", status: "done", completedDate: TODAY }),
      makeTask({ id: "prog", status: "in_progress" }),
      makeTask({ id: "high", priority: "high" }),
      makeTask({ id: "today", dueDate: TODAY }),
      makeTask({ id: "over", dueDate: "2026-08-05" }),
    ];
    expect(keys(tasks)).toEqual([
      "overdue",
      "dueToday",
      "highPriority",
      "inProgress",
      "doneToday",
    ]);
  });

  it("逾期优先于高优先级（逾期的 high 任务只进逾期组）", () => {
    const t = makeTask({ id: "x", priority: "high", dueDate: "2026-08-01" });
    expect(keys([t])).toEqual(["overdue"]);
  });

  it("今日到期优先于高优先级与进行中", () => {
    const t = makeTask({
      id: "x",
      priority: "high",
      status: "in_progress",
      dueDate: TODAY,
    });
    expect(keys([t])).toEqual(["dueToday"]);
  });

  it("高优先级优先于进行中", () => {
    const t = makeTask({ id: "x", priority: "high", status: "in_progress" });
    expect(keys([t])).toEqual(["highPriority"]);
  });

  it("已完成的任务不再进逾期/今日到期等未完成分组", () => {
    const t = makeTask({
      id: "x",
      status: "done",
      dueDate: "2026-08-01",
      completedDate: TODAY,
    });
    expect(keys([t])).toEqual(["doneToday"]);
  });

  it("非今天完成的、已取消的、普通待办都不进今日视图", () => {
    const tasks = [
      makeTask({ id: "旧完成", status: "done", completedDate: "2026-08-06" }),
      makeTask({ id: "取消", status: "cancelled", dueDate: TODAY }),
      makeTask({ id: "普通", status: "todo" }),
    ];
    expect(groupTodayTasks(tasks, TODAY)).toEqual([]);
  });
});

describe("groupTodayTasks 空分组剔除", () => {
  it("空分组不出现在结果里", () => {
    const tasks = [makeTask({ id: "today", dueDate: TODAY })];
    expect(keys(tasks)).toEqual(["dueToday"]);
  });
});

describe("groupTodayTasks 组内排序", () => {
  it("未完成组内按截止日升序，无截止日排后，同截止按创建日倒序", () => {
    const tasks = [
      makeTask({ id: "无截止", priority: "high" }),
      makeTask({
        id: "先建",
        priority: "high",
        dueDate: "2026-08-10",
        createdDate: "2026-08-01",
      }),
      makeTask({
        id: "后建",
        priority: "high",
        dueDate: "2026-08-10",
        createdDate: "2026-08-03",
      }),
      makeTask({ id: "更早", priority: "high", dueDate: "2026-08-09" }),
    ];
    expect(groupOf(tasks, "highPriority")?.tasks.map((t) => t.id)).toEqual([
      "更早",
      "后建",
      "先建",
      "无截止",
    ]);
  });

  it("已完成组内按完成时间倒序（completedDate 相同按创建日倒序）", () => {
    const tasks = [
      makeTask({
        id: "先建",
        status: "done",
        completedDate: TODAY,
        createdDate: "2026-08-01",
      }),
      makeTask({
        id: "后建",
        status: "done",
        completedDate: TODAY,
        createdDate: "2026-08-05",
      }),
    ];
    expect(groupOf(tasks, "doneToday")?.tasks.map((t) => t.id)).toEqual([
      "后建",
      "先建",
    ]);
  });
});

describe("已完成折叠计数", () => {
  it("doneToday 组的 tasks.length 即折叠区条数", () => {
    const tasks = [
      makeTask({ id: "a", status: "done", completedDate: TODAY }),
      makeTask({ id: "b", status: "done", completedDate: TODAY }),
      makeTask({ id: "c", status: "done", completedDate: "2026-08-06" }),
    ];
    const g = groupOf(tasks, "doneToday");
    expect(g?.tasks.length).toBe(2);
  });
});

describe("overdueDays", () => {
  it("计算逾期自然日数", () => {
    expect(overdueDays("2026-08-05", TODAY)).toBe(2);
    expect(overdueDays("2026-08-07", TODAY)).toBe(0);
    expect(overdueDays("2026-07-31", TODAY)).toBe(7);
  });

  it("跨年/跨月不退化", () => {
    expect(overdueDays("2025-12-31", "2026-01-01")).toBe(1);
  });
});

describe("localToday", () => {
  it("返回 YYYY-MM-DD 格式", () => {
    expect(localToday()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("partitionTodayGroups", () => {
  it("逾期+今日到期进 important，其余进 rest，顺序不变", () => {
    const groups = groupTodayTasks(
      [
        makeTask({ id: "1", dueDate: "2026-08-05" }), // overdue
        makeTask({ id: "2", dueDate: TODAY }), // dueToday
        makeTask({ id: "3", priority: "high" }), // highPriority
        makeTask({ id: "4", status: "in_progress" }), // inProgress
      ],
      TODAY,
    );
    const { important, rest } = partitionTodayGroups(groups);
    expect(important.map((g) => g.key)).toEqual(["overdue", "dueToday"]);
    expect(rest.map((g) => g.key)).toEqual(["highPriority", "inProgress"]);
  });

  it("无逾期/今日到期时 important 为空", () => {
    const groups = groupTodayTasks([makeTask({ id: "1", priority: "high" })], TODAY);
    expect(partitionTodayGroups(groups).important).toEqual([]);
  });
});

describe("upcomingWeekTasks", () => {
  it("只含 todo、非高优且 dueDate ∈ (today, today+7] 的任务，按截止日升序", () => {
    const tasks = [
      makeTask({ id: "后", dueDate: "2026-08-12" }),
      makeTask({ id: "先", dueDate: "2026-08-09" }),
    ];
    expect(upcomingWeekTasks(tasks, T8).map((t) => t.id)).toEqual(["先", "后"]);
  });

  it("高优先级/进行中且截止日在窗口内的任务已在今日视图自己的分组，不进未来一周", () => {
    const tasks = [
      makeTask({ id: "high", priority: "high", dueDate: "2026-08-10" }),
      makeTask({ id: "prog", status: "in_progress", dueDate: "2026-08-10" }),
      makeTask({ id: "normal", dueDate: "2026-08-10" }),
    ];
    expect(upcomingWeekTasks(tasks, T8).map((t) => t.id)).toEqual(["normal"]);
  });

  it("边界：今天到期不含、恰好 today+7 含、today+8 不含、无截止日不含", () => {
    const tasks = [
      makeTask({ id: "today", dueDate: T8 }),
      makeTask({ id: "edge7", dueDate: "2026-08-15" }),
      makeTask({ id: "edge8", dueDate: "2026-08-16" }),
      makeTask({ id: "nodue" }),
    ];
    expect(upcomingWeekTasks(tasks, T8).map((t) => t.id)).toEqual(["edge7"]);
  });

  it("done/cancelled/已逾期都不含", () => {
    const tasks = [
      makeTask({
        id: "done",
        status: "done",
        completedDate: T8,
        dueDate: "2026-08-10",
      }),
      makeTask({ id: "cancelled", status: "cancelled", dueDate: "2026-08-10" }),
      makeTask({ id: "overdue", dueDate: "2026-08-07" }),
    ];
    expect(upcomingWeekTasks(tasks, T8)).toEqual([]);
  });
});

describe("restActiveTasks", () => {
  it("只含 todo、非高优、无截止日或截止日超过 today+7 的任务", () => {
    const tasks = [
      makeTask({ id: "nodue" }),
      makeTask({ id: "far", dueDate: "2026-08-16" }),
      makeTask({ id: "inweek", dueDate: "2026-08-15" }), // 未来一周 → 排除
      makeTask({ id: "high", priority: "high" }), // 高优 → 排除
      makeTask({ id: "prog", status: "in_progress" }), // 进行中 → 排除
    ];
    expect(restActiveTasks(tasks, T8).map((t) => t.id)).toEqual(["far", "nodue"]);
  });

  it("排除 done/cancelled/逾期/今日到期", () => {
    const tasks = [
      makeTask({ id: "done", status: "done" }),
      makeTask({ id: "cancelled", status: "cancelled" }),
      makeTask({ id: "overdue", dueDate: "2026-08-07" }),
      makeTask({ id: "today", dueDate: T8 }),
    ];
    expect(restActiveTasks(tasks, T8)).toEqual([]);
  });

  it("结果按 sortTasks 排序（截止日升序，同截止按创建日倒序，无截止排后）", () => {
    const tasks = [
      makeTask({ id: "无截止" }),
      makeTask({ id: "后建", dueDate: "2026-09-01", createdDate: "2026-08-03" }),
      makeTask({ id: "先建", dueDate: "2026-09-01", createdDate: "2026-08-01" }),
      makeTask({ id: "更早", dueDate: "2026-08-20" }),
    ];
    expect(restActiveTasks(tasks, T8).map((t) => t.id)).toEqual([
      "更早",
      "后建",
      "先建",
      "无截止",
    ]);
  });
});
