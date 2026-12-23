import { describe, expect, it } from "vitest";
import type { Project, Task } from "../api";
import {
  attentionDigest,
  doneHeatmap,
  overviewStats,
  pickList,
  projectOverviewRows,
  shiftDate,
  weeklyDoneSeries,
  weekStart,
} from "./overview-helpers";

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

const TODAY = "2026-08-08"; // 周六

describe("shiftDate", () => {
  it("跨月加减正确", () => {
    expect(shiftDate("2026-08-01", -1)).toBe("2026-07-31");
    expect(shiftDate("2026-08-31", 1)).toBe("2026-09-01");
    expect(shiftDate(TODAY, 0)).toBe(TODAY);
  });
  it("跨年加减正确", () => {
    expect(shiftDate("2026-01-01", -1)).toBe("2025-12-31");
  });
});

describe("weekStart", () => {
  it("周六回溯到本周一", () => {
    expect(weekStart("2026-08-08")).toBe("2026-08-03");
  });
  it("周一当天即周一；周日归到前一个周一", () => {
    expect(weekStart("2026-08-03")).toBe("2026-08-03");
    expect(weekStart("2026-08-09")).toBe("2026-08-03");
  });
});

describe("overviewStats", () => {
  const tasks = [
    makeTask({ id: "a", dueDate: "2026-08-01" }), // 逾期
    makeTask({ id: "b", dueDate: TODAY }), // 今日到期
    makeTask({ id: "c", blocked: true, blockedReason: "等反馈" }), // 阻塞
    makeTask({ id: "d", aiParsed: false }), // 待确认 ×2
    makeTask({ id: "e", aiParsed: false }),
    makeTask({ id: "f", status: "done", completedDate: TODAY }), // 今日完成
    makeTask({ id: "g", status: "done", completedDate: "2026-08-03" }), // 本周一，计入本周
    makeTask({ id: "h", status: "done", completedDate: "2026-08-02" }), // 上周日，不计入本周
    makeTask({ id: "i", status: "cancelled", dueDate: "2026-08-01" }), // 已取消不算逾期
    makeTask({ id: "j", status: "done", dueDate: "2026-08-01", completedDate: "2026-07-30" }), // 完成不算逾期
    makeTask({ id: "k", status: "done", completedDate: "2026-08-10" }), // 未来完成，不计入本周（上界 completedDate <= today）
  ];

  it("六项计数口径正确", () => {
    expect(overviewStats(tasks, TODAY)).toEqual({
      overdue: 1,
      dueToday: 1,
      blocked: 1,
      pending: 2,
      doneToday: 1,
      doneThisWeek: 2, // f + g
    });
  });

  it("空列表全零", () => {
    expect(overviewStats([], TODAY)).toEqual({
      overdue: 0,
      dueToday: 0,
      blocked: 0,
      pending: 0,
      doneToday: 0,
      doneThisWeek: 0,
    });
  });
});

describe("weeklyDoneSeries", () => {
  it("返回近 7 天（含今天，升序）每天完成数", () => {
    const tasks = [
      makeTask({ status: "done", completedDate: "2026-08-02" }),
      makeTask({ status: "done", completedDate: TODAY }),
      makeTask({ status: "done", completedDate: TODAY }),
      makeTask({ status: "todo" }), // 未完成不计
      makeTask({ status: "done", completedDate: "2026-08-01" }), // 8 天前，不在窗口
    ];
    expect(weeklyDoneSeries(tasks, TODAY)).toEqual([1, 0, 0, 0, 0, 0, 2]);
  });
});

function makeProject(overrides: Partial<Project>): Project {
  return {
    id: "p1",
    name: "项目甲",
    type: "work",
    status: "active",
    color: "#123456",
    currentPhase: "施工图",
    createdDate: "2026-01-01",
    sortOrder: 0,
    ...overrides,
  };
}

describe("projectOverviewRows", () => {
  const projects = [
    makeProject({ id: "p1", name: "清洁" }), // 无风险
    makeProject({ id: "p2", name: "阻塞中" }),
    makeProject({ id: "p3", name: "已逾期" }),
    makeProject({ id: "p4", name: "进行中" }),
    makeProject({ id: "p5", name: "已暂停", status: "paused" }),
    makeProject({ id: "p6", name: "已归档", status: "archived" }),
  ];
  const tasks = [
    makeTask({ id: "a", projectId: "p2", blocked: true }),
    makeTask({ id: "b", projectId: "p3", dueDate: "2026-08-01" }), // 逾期
    makeTask({ id: "c", projectId: "p3", dueDate: "2026-08-02" }), // 逾期 ×2
    makeTask({ id: "d", projectId: "p4", status: "in_progress" }),
    makeTask({ id: "e", projectId: "p5" }),
    makeTask({ id: "f", projectId: "p6" }),
    makeTask({ id: "g", projectId: "p1", status: "done", completedDate: "2026-08-05" }),
    makeTask({ id: "h", projectId: "p1", status: "done", completedDate: "2026-08-07", title: "最新完成" }),
  ];

  it("只收 active 项目，按关注程度排序（逾期>阻塞>进行中>其他）", () => {
    const rows = projectOverviewRows(tasks, projects, TODAY);
    expect(rows.map((r) => r.project.id)).toEqual(["p3", "p2", "p4", "p1"]);
  });

  it("行内计数与最近完成正确", () => {
    const rows = projectOverviewRows(tasks, projects, TODAY);
    const p3 = rows.find((r) => r.project.id === "p3")!;
    expect(p3.overdue).toBe(2);
    const p1 = rows.find((r) => r.project.id === "p1")!;
    expect(p1.lastDoneTitle).toBe("最新完成");
    expect(p1.lastDoneDate).toBe("2026-08-07");
    expect(p3.lastDoneTitle).toBeNull();
  });

  it("无 active 项目时返回空数组", () => {
    expect(
      projectOverviewRows([], [makeProject({ status: "archived" })], TODAY),
    ).toEqual([]);
  });

  it("已取消任务的过期 dueDate 与阻塞标记不计入行内 overdue/blocked", () => {
    const rows = projectOverviewRows(
      [
        makeTask({ id: "x1", projectId: "p1", status: "cancelled", dueDate: "2026-08-01" }),
        makeTask({ id: "x2", projectId: "p1", status: "cancelled", blocked: true }),
      ],
      [makeProject({ id: "p1" })],
      TODAY,
    );
    expect(rows[0].overdue).toBe(0);
    expect(rows[0].blocked).toBe(0);
  });
});

describe("attentionDigest", () => {
  it("逾期按截止日升序、阻塞按创建日倒序，各取前 limit 条", () => {
    const tasks = [
      makeTask({ id: "o1", dueDate: "2026-08-01", title: "最逾期" }),
      makeTask({ id: "o2", dueDate: "2026-08-05", title: "次逾期" }),
      makeTask({ id: "o3", dueDate: "2026-08-06", title: "第三逾期" }),
      makeTask({ id: "b1", blocked: true, createdDate: "2026-08-01", title: "旧阻塞" }),
      makeTask({ id: "b2", blocked: true, createdDate: "2026-08-07", title: "新阻塞", blockedReason: "等批复" }),
      makeTask({ id: "d1", status: "done", dueDate: "2026-08-01", completedDate: "2026-08-02" }), // 完成不算
    ];
    const d = attentionDigest(tasks, TODAY, 2);
    expect(d.overdue.map((x) => x.id)).toEqual(["o1", "o2"]); // limit=2 截断
    expect(d.overdue[0].overdueDays).toBe(7);
    expect(d.blocked.map((x) => x.id)).toEqual(["b2", "b1"]);
    expect(d.blocked[0].blockedReason).toBe("等批复");
  });

  it("无风险时两组皆空", () => {
    const d = attentionDigest([makeTask({})], TODAY, 5);
    expect(d.overdue).toEqual([]);
    expect(d.blocked).toEqual([]);
  });

  it("空字符串 blockedReason 归一化为 null", () => {
    const d = attentionDigest(
      [makeTask({ id: "b0", blocked: true, blockedReason: "" })],
      TODAY,
      5,
    );
    expect(d.blocked).toHaveLength(1);
    expect(d.blocked[0].blockedReason).toBeNull();
  });
});

describe("pickList", () => {
  const projects = [
    makeProject({ id: "p1", type: "work" }),
    makeProject({ id: "p2", type: "personal" }),
  ];
  it("只含 todo 任务，按创建时间升序，按项目类型筛选", () => {
    const tasks = [
      makeTask({ id: "a", projectId: "p1", createdDate: "2026-08-02" }),
      makeTask({ id: "b", projectId: "p2", createdDate: "2026-08-01" }),
      makeTask({ id: "c", projectId: "p1", status: "in_progress", createdDate: "2026-08-03" }),
      makeTask({ id: "d", projectId: "p1", status: "done", createdDate: "2026-08-01" }),
      makeTask({ id: "e", projectId: "p9", createdDate: "2026-08-04" }), // 项目不存在 → 按 work 计
    ];
    expect(pickList(tasks, projects, "all").map((t) => t.id)).toEqual(["b", "a", "e"]);
    expect(pickList(tasks, projects, "work").map((t) => t.id)).toEqual(["a", "e"]);
    expect(pickList(tasks, projects, "personal").map((t) => t.id)).toEqual(["b"]);
  });
});

describe("doneHeatmap", () => {
  it("返回 weeks×7 周列网格，周一为每列起点，未来天标记 future", () => {
    const hm = doneHeatmap([], "2026-08-08", 2); // 2026-08-08 是周六
    expect(hm).toHaveLength(2);
    expect(hm[0]).toHaveLength(7);
    expect(hm[0][0].date).toBe("2026-07-27"); // 两周前那周的周一
    expect(hm[1][5].date).toBe("2026-08-08");
    expect(hm[1][5].future).toBe(false);
    expect(hm[1][6].future).toBe(true); // 周日还没到
  });

  it("完成数分档：0→0, 1→1, 2-3→2, ≥4→3", () => {
    const tasks = [
      makeTask({ status: "done", completedDate: "2026-08-08" }),
      makeTask({ status: "done", completedDate: "2026-08-08" }),
      makeTask({ status: "done", completedDate: "2026-08-08" }),
      makeTask({ status: "done", completedDate: "2026-08-08" }),
      makeTask({ status: "done", completedDate: "2026-08-07" }),
      makeTask({ status: "done", completedDate: "2026-08-06" }),
      makeTask({ status: "done", completedDate: "2026-08-06" }),
      makeTask({ status: "todo", completedDate: null }), // 不计
    ];
    const hm = doneHeatmap(tasks, "2026-08-08", 2);
    const flat = hm.flat();
    expect(flat.find((d) => d.date === "2026-08-08")).toMatchObject({ count: 4, level: 3 });
    expect(flat.find((d) => d.date === "2026-08-07")).toMatchObject({ count: 1, level: 1 });
    expect(flat.find((d) => d.date === "2026-08-06")).toMatchObject({ count: 2, level: 2 });
    expect(flat.find((d) => d.date === "2026-08-05")).toMatchObject({ count: 0, level: 0 });
  });
});
