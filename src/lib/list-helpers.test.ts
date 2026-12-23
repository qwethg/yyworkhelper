import { describe, expect, it } from "vitest";
import type { Task, TaskStatus } from "../api";
import {
  addDays,
  filterListTasks,
  groupListTasks,
  matchesKeyword,
  monthRange,
  sortListTasks,
  weekRange,
} from "./list-helpers";

let seq = 0;
function makeTask(overrides: Partial<Task>): Task {
  seq += 1;
  return {
    id: `t${seq}`,
    title: `任务${seq}`,
    projectId: "p1",
    projectName: "项目甲",
    projectColor: "#123456",
    phase: "施工图",
    actionType: "互提",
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

// today 固定为 2026-08-05（周三），本周 = 08-03(周一) ~ 08-09(周日)，本月 = 08-01 ~ 08-31
const TODAY = "2026-08-05";

describe("addDays", () => {
  it("跨月/跨年换算正确", () => {
    expect(addDays("2026-08-05", 6)).toBe("2026-08-11");
    expect(addDays("2026-08-31", 1)).toBe("2026-09-01");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
  });
});

describe("weekRange / monthRange", () => {
  it("周一周日边界正确", () => {
    expect(weekRange("2026-08-03")).toEqual(["2026-08-03", "2026-08-09"]); // 周一
    expect(weekRange("2026-08-09")).toEqual(["2026-08-03", "2026-08-09"]); // 周日
    expect(weekRange(TODAY)).toEqual(["2026-08-03", "2026-08-09"]);
  });
  it("月范围含闰年 2 月与 12 月跨年", () => {
    expect(monthRange(TODAY)).toEqual(["2026-08-01", "2026-08-31"]);
    expect(monthRange("2024-02-15")).toEqual(["2024-02-01", "2024-02-29"]);
    expect(monthRange("2026-12-20")).toEqual(["2026-12-01", "2026-12-31"]);
  });
});

describe("filterListTasks", () => {
  const tasks = [
    makeTask({ id: "a", projectId: "p1", projectName: "项目甲", priority: "high", dueDate: "2026-08-06" }),
    makeTask({ id: "b", projectId: "p2", projectName: "项目乙", status: "in_progress", priority: "low", dueDate: "2026-08-20" }),
    makeTask({ id: "c", projectId: "p1", projectName: "项目甲", status: "done", completedDate: "2026-08-04" }),
    makeTask({ id: "d", projectId: "p1", projectName: "项目甲", status: "done", completedDate: "2026-07-31", dueDate: "2026-08-06" }),
    makeTask({ id: "e", projectId: "p1", projectName: "项目甲" }), // 无截止日未完成
  ];

  it("按项目/状态/优先级精确匹配", () => {
    expect(filterListTasks(tasks, { projectId: "p2" }, TODAY).map((t) => t.id)).toEqual(["b"]);
    expect(filterListTasks(tasks, { status: "done" }, TODAY).map((t) => t.id)).toEqual(["c", "d"]);
    expect(filterListTasks(tasks, { priority: "high" }, TODAY).map((t) => t.id)).toEqual(["a"]);
  });

  it("本周：未完成看截止日，已完成看完成日", () => {
    const ids = filterListTasks(tasks, { timeRange: "week" }, TODAY).map((t) => t.id);
    expect(ids).toEqual(["a", "c"]); // b 截止 08-20 超本周；d 完成日 07-31 在上周；e 无日期
  });

  it("本月：含已完成任务按完成日判断", () => {
    const ids = filterListTasks(tasks, { timeRange: "month" }, TODAY).map((t) => t.id);
    expect(ids).toEqual(["a", "b", "c"]); // d 完成日在 7 月
  });

  it("组合筛选叠加生效", () => {
    const ids = filterListTasks(
      tasks,
      { projectId: "p1", status: "done", timeRange: "month" },
      TODAY,
    ).map((t) => t.id);
    expect(ids).toEqual(["c"]);
  });

  it("空筛选 = 全量（含历史已完成）", () => {
    expect(filterListTasks(tasks, {}, TODAY)).toHaveLength(5);
  });

  it("P2.5 卡 2：关键词搜索与既有筛选叠加", () => {
    const kwTasks = [
      makeTask({ id: "a", title: "整理滨海资料", projectId: "p1" }),
      makeTask({ id: "b", title: "出差报销", projectId: "p1", description: "滨海差旅票据" }),
      makeTask({ id: "c", title: "整理滨海资料", projectId: "p2" }),
    ];
    // 标题或备注命中
    expect(
      filterListTasks(kwTasks, { keyword: "滨海" }, TODAY).map((t) => t.id),
    ).toEqual(["a", "b", "c"]);
    // 与项目筛选叠加
    expect(
      filterListTasks(kwTasks, { keyword: "滨海", projectId: "p1" }, TODAY).map((t) => t.id),
    ).toEqual(["a", "b"]);
  });
});

describe("matchesKeyword（P2.5 卡 2）", () => {
  it("大小写不敏感、去首尾空格", () => {
    const t = makeTask({ title: "ABC 报告" });
    expect(matchesKeyword(t, "abc")).toBe(true);
    expect(matchesKeyword(t, "  abc  ")).toBe(true);
    expect(matchesKeyword(t, "报")).toBe(true);
  });

  it("标题不中含备注（description）", () => {
    const t = makeTask({ title: "整理资料", description: "找张工确认口径" });
    expect(matchesKeyword(t, "张工")).toBe(true);
    expect(matchesKeyword(t, "李工")).toBe(false);
  });

  it("空关键词恒真（不筛）", () => {
    const t = makeTask({ title: "任意" });
    expect(matchesKeyword(t, "")).toBe(true);
    expect(matchesKeyword(t, "   ")).toBe(true);
  });

  it("命中联系人（contacts）与项目名（试用反馈：搜人名/项目名）", () => {
    const t = makeTask({
      title: "整理资料",
      projectName: "西站枢纽",
      contacts: ["云瑞", "张工"],
    });
    expect(matchesKeyword(t, "云瑞")).toBe(true);
    expect(matchesKeyword(t, "西站")).toBe(true);
    expect(matchesKeyword(t, "李工")).toBe(false);
  });
});

describe("sortListTasks（Phase 5 · B 卡）", () => {
  it("manual：未完成按 sortOrder 升序，已完成/取消沉底按完成日倒序", () => {
    const tasks = [
      makeTask({ id: "done-old", status: "done", completedDate: "2026-07-01", sortOrder: -500 }),
      makeTask({ id: "b", status: "todo", sortOrder: 2000 }),
      makeTask({ id: "a", status: "in_progress", sortOrder: 1000 }),
      makeTask({ id: "done-new", status: "done", completedDate: "2026-08-01", sortOrder: 0 }),
    ];
    expect(sortListTasks(tasks, "manual").map((t) => t.id)).toEqual([
      "a",
      "b",
      "done-new",
      "done-old",
    ]);
  });

  it("dueDate：未完成按截止日升序（无截止日排后），已完成沉底", () => {
    const tasks = [
      makeTask({ id: "noDue", status: "todo" }),
      makeTask({ id: "done", status: "done", completedDate: "2026-08-01" }),
      makeTask({ id: "late", status: "todo", dueDate: "2026-08-10" }),
      makeTask({ id: "early", status: "todo", dueDate: "2026-08-05" }),
    ];
    expect(sortListTasks(tasks, "dueDate").map((t) => t.id)).toEqual([
      "early",
      "late",
      "noDue",
      "done",
    ]);
  });

  it("priority：高>中>低，同级按截止日升序，已完成沉底", () => {
    const tasks = [
      makeTask({ id: "low", status: "todo", priority: "low", dueDate: "2026-08-01" }),
      makeTask({ id: "high-late", status: "todo", priority: "high", dueDate: "2026-08-10" }),
      makeTask({ id: "done", status: "done", priority: "high", completedDate: "2026-08-01" }),
      makeTask({ id: "high-early", status: "todo", priority: "high", dueDate: "2026-08-05" }),
      makeTask({ id: "mid", status: "in_progress", priority: "medium" }),
    ];
    expect(sortListTasks(tasks, "priority").map((t) => t.id)).toEqual([
      "high-early",
      "high-late",
      "mid",
      "low",
      "done",
    ]);
  });
});

describe("groupListTasks", () => {
  it("按状态分组：进行中 > 待办 > 已完成 > 已取消，空组剔除", () => {
    const tasks = [
      makeTask({ id: "a", status: "done", completedDate: "2026-08-01" }),
      makeTask({ id: "b", status: "todo" }),
      makeTask({ id: "c", status: "in_progress" }),
      makeTask({ id: "d", status: "cancelled", completedDate: "2026-08-02" }),
    ];
    const groups = groupListTasks(tasks, "status");
    expect(groups.map((g) => g.key)).toEqual(["in_progress", "todo", "done", "cancelled"]);
    // 无 cancelled 时空组剔除
    const noCancel = groupListTasks(tasks.slice(0, 3), "status");
    expect(noCancel.map((g) => g.key)).toEqual(["in_progress", "todo", "done"]);
  });

  it("状态组内：已完成按完成日倒序，未完成截止日升序（无截止日排后）", () => {
    const tasks = [
      makeTask({ id: "old", status: "done", completedDate: "2026-07-01" }),
      makeTask({ id: "new", status: "done", completedDate: "2026-08-01" }),
      makeTask({ id: "noDue", status: "todo" }),
      makeTask({ id: "due", status: "todo", dueDate: "2026-08-10" }),
    ];
    const groups = groupListTasks(tasks, "status");
    expect(groups.find((g) => g.key === "done")!.tasks.map((t) => t.id)).toEqual(["new", "old"]);
    expect(groups.find((g) => g.key === "todo")!.tasks.map((t) => t.id)).toEqual(["due", "noDue"]);
  });

  it("按项目分组：按首次出现顺序成组，组内复用排序", () => {
    const tasks = [
      makeTask({ id: "a", projectId: "p2", projectName: "项目乙", status: "todo", dueDate: "2026-08-09" }),
      makeTask({ id: "b", projectId: "p1", projectName: "项目甲", status: "todo", dueDate: "2026-08-08" }),
      makeTask({ id: "c", projectId: "p2", projectName: "项目乙", status: "done", completedDate: "2026-08-01" }),
    ];
    const groups = groupListTasks(tasks, "project");
    expect(groups.map((g) => g.label)).toEqual(["项目乙", "项目甲"]);
    // 项目乙组内：未完成在前（截止日升序），已完成沉底
    expect(groups[0].tasks.map((t) => t.id)).toEqual(["a", "c"]);
  });

  it("分组标签覆盖全部状态", () => {
    const statuses: TaskStatus[] = ["todo", "in_progress", "done", "cancelled"];
    for (const s of statuses) {
      const groups = groupListTasks([makeTask({ status: s })], "status");
      expect(groups).toHaveLength(1);
      expect(groups[0].label).toBeTruthy();
    }
  });

  it("Phase 5 · B 卡：manual 模式组内按 sortOrder 升序，已完成沉底", () => {
    const tasks = [
      makeTask({ id: "b", status: "todo", sortOrder: 2000 }),
      makeTask({ id: "done", status: "done", completedDate: "2026-08-01", sortOrder: -100 }),
      makeTask({ id: "a", status: "todo", sortOrder: 1000 }),
    ];
    const groups = groupListTasks(tasks, "status", "manual");
    expect(groups.find((g) => g.key === "todo")!.tasks.map((t) => t.id)).toEqual(["a", "b"]);
    expect(groups.find((g) => g.key === "done")!.tasks.map((t) => t.id)).toEqual(["done"]);
  });
});
