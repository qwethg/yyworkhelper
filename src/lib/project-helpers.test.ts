import { describe, expect, it } from "vitest";
import type { Project, Task } from "../api";
import {
  allProjectStats,
  canAdvancePhase,
  projectStats,
  splitProjects,
} from "./project-helpers";

/** 测试用阶段链（原内置 PHASE_CHAIN 顺序；Phase 5 · C 卡起链由 DB 词表驱动） */
const CHAIN = ["可研", "初步设计", "施工图", "施工配合", "验收", "清概", "归档"];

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

const TODAY = "2026-08-08";

describe("projectStats", () => {
  const tasks = [
    makeTask({ id: "a", projectId: "p1", status: "todo", dueDate: "2026-08-01" }), // 逾期未完成
    makeTask({ id: "b", projectId: "p1", status: "in_progress", dueDate: "2026-08-20" }),
    makeTask({ id: "c", projectId: "p1", status: "done", completedDate: "2026-08-02" }),
    makeTask({ id: "d", projectId: "p1", status: "cancelled", completedDate: "2026-08-03" }),
    makeTask({ id: "e", projectId: "p2", status: "todo" }), // 其他项目
  ];

  it("五项计数口径正确（与列表页筛选同口径）", () => {
    const s = projectStats(tasks, "p1", TODAY);
    expect(s).toEqual({ total: 4, done: 1, inProgress: 1, overdue: 1, unfinished: 2 });
  });

  it("已完成带过去截止日不算逾期；无截止日不算逾期", () => {
    const s = projectStats(
      [
        makeTask({ status: "done", dueDate: "2026-01-01", completedDate: "2026-01-02" }),
        makeTask({ status: "todo" }),
      ],
      "p1",
      TODAY,
    );
    expect(s.overdue).toBe(0);
    expect(s.unfinished).toBe(1);
  });

  it("无任务项目返回全零", () => {
    expect(projectStats([], "p9", TODAY)).toEqual({
      total: 0,
      done: 0,
      inProgress: 0,
      overdue: 0,
      unfinished: 0,
    });
  });
});

describe("allProjectStats", () => {
  it("每个项目各一份统计", () => {
    const projects = [makeProject({ id: "p1" }), makeProject({ id: "p2", name: "项目乙" })];
    const tasks = [makeTask({ projectId: "p1" }), makeTask({ projectId: "p2", status: "done" })];
    const map = allProjectStats(tasks, projects, TODAY);
    expect(map.get("p1")!.unfinished).toBe(1);
    expect(map.get("p2")!.done).toBe(1);
  });
});

describe("splitProjects", () => {
  it("归档项目沉底，其余保持原顺序", () => {
    const projects = [
      makeProject({ id: "p1", name: "甲" }),
      makeProject({ id: "p2", name: "乙", status: "archived" }),
      makeProject({ id: "p3", name: "丙", status: "paused" }),
      makeProject({ id: "p4", name: "丁", status: "archived" }),
    ];
    const { main, archived } = splitProjects(projects);
    expect(main.map((p) => p.id)).toEqual(["p1", "p3"]);
    expect(archived.map((p) => p.id)).toEqual(["p2", "p4"]);
  });

  it("无归档项目时 archived 为空", () => {
    const { main, archived } = splitProjects([makeProject({ id: "p1" })]);
    expect(main).toHaveLength(1);
    expect(archived).toHaveLength(0);
  });
});

describe("canAdvancePhase", () => {
  it("仅允许推进到链内严格靠后的阶段", () => {
    expect(canAdvancePhase(CHAIN, "施工图", "施工配合")).toBe(true);
    expect(canAdvancePhase(CHAIN, "施工图", "归档")).toBe(true);
    expect(canAdvancePhase(CHAIN, "可研", "初步设计")).toBe(true);
  });

  it("当前/已过阶段不可点（不做回退）", () => {
    expect(canAdvancePhase(CHAIN, "施工图", "施工图")).toBe(false);
    expect(canAdvancePhase(CHAIN, "施工图", "可研")).toBe(false);
    expect(canAdvancePhase(CHAIN, "归档", "可研")).toBe(false);
  });

  it("未设置或链外值一律不可推进", () => {
    expect(canAdvancePhase(CHAIN, "", "可研")).toBe(false);
    expect(canAdvancePhase(CHAIN, "初设", "施工图")).toBe(false); // 别名不在阶段链
    expect(canAdvancePhase(CHAIN, "施工图", "初设")).toBe(false);
  });

  it("链由调用方注入：自定义链（含新阶段）同样生效", () => {
    const custom = [...CHAIN, "运维"];
    expect(canAdvancePhase(custom, "归档", "运维")).toBe(true);
    expect(canAdvancePhase(custom, "运维", "归档")).toBe(false);
    // 空链一律不可推进
    expect(canAdvancePhase([], "可研", "施工图")).toBe(false);
  });
});
