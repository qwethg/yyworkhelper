import { describe, expect, it } from "vitest";
import type { Task } from "../api";
import {
  CONTACT_RECENT_DONE_DAYS,
  contactIndex,
  contactTasks,
  groupContactTasks,
  sortedContacts,
} from "./contact-helpers";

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

const TODAY = "2026-08-10";

describe("contactIndex", () => {
  it("多联系人任务计入每个人；无联系人的任务不进索引", () => {
    const tasks = [
      makeTask({ id: "a", contacts: ["张三", "李四"] }),
      makeTask({ id: "b", contacts: ["张三"], status: "in_progress" }),
      makeTask({ id: "c", contacts: [] }),
    ];
    const index = contactIndex(tasks, TODAY);
    expect(index.get("张三")).toMatchObject({ total: 2, todo: 1, inProgress: 1, unfinished: 2 });
    expect(index.get("李四")).toMatchObject({ total: 1, todo: 1, unfinished: 1 });
    expect(index.has("")).toBe(false);
    expect(index.size).toBe(2);
  });

  it("cancelled 不计入未完成，但计入 total；不进入近 30 天已完成", () => {
    const tasks = [
      makeTask({ id: "a", contacts: ["张三"], status: "cancelled", completedDate: TODAY }),
      makeTask({ id: "b", contacts: ["张三"], status: "todo" }),
    ];
    const e = contactIndex(tasks, TODAY).get("张三")!;
    expect(e.total).toBe(2);
    expect(e.unfinished).toBe(1);
    expect(e.recentDone).toBe(0);
  });

  it("近 30 天窗口边界：today-30 计入，today-31 不计入", () => {
    expect(CONTACT_RECENT_DONE_DAYS).toBe(30);
    const tasks = [
      makeTask({ id: "a", contacts: ["张三"], status: "done", completedDate: "2026-07-11" }), // today-30
      makeTask({ id: "b", contacts: ["张三"], status: "done", completedDate: "2026-07-10" }), // today-31
      makeTask({ id: "c", contacts: ["张三"], status: "done", completedDate: TODAY }), // 当天
    ];
    expect(contactIndex(tasks, TODAY).get("张三")!.recentDone).toBe(2);
  });

  it("无完成日期的 done 不进近 30 天已完成", () => {
    const tasks = [makeTask({ id: "a", contacts: ["张三"], status: "done", completedDate: null })];
    expect(contactIndex(tasks, TODAY).get("张三")!.recentDone).toBe(0);
  });

  it("blocked 只统计未完成且置阻的任务（等待回复口径）", () => {
    const tasks = [
      makeTask({ id: "a", contacts: ["张三"], status: "todo", blocked: true }),
      makeTask({ id: "b", contacts: ["张三"], status: "done", blocked: true, completedDate: TODAY }),
      makeTask({ id: "c", contacts: ["张三"], status: "in_progress", blocked: false }),
    ];
    const e = contactIndex(tasks, TODAY).get("张三")!;
    expect(e.blocked).toBe(1);
    expect(e.unfinished).toBe(2);
  });
});

describe("sortedContacts", () => {
  it("按未完成数降序，并列按姓名升序", () => {
    const tasks = [
      makeTask({ id: "a", contacts: ["李四"], status: "todo" }),
      makeTask({ id: "b", contacts: ["李四"], status: "todo" }),
      makeTask({ id: "c", contacts: ["张三"], status: "done", completedDate: TODAY }),
      makeTask({ id: "d", contacts: ["王五"], status: "todo" }),
    ];
    const names = sortedContacts(contactIndex(tasks, TODAY)).map((e) => e.name);
    expect(names).toEqual(["李四", "王五", "张三"]);
  });
});

describe("contactTasks / groupContactTasks", () => {
  const tasks = [
    makeTask({ id: "wait", contacts: ["张三"], status: "todo", blocked: true }),
    makeTask({ id: "prog", contacts: ["张三"], status: "in_progress" }),
    makeTask({ id: "todo", contacts: ["张三"], status: "todo" }),
    makeTask({ id: "done", contacts: ["张三"], status: "done", completedDate: "2026-08-01" }),
    makeTask({ id: "old", contacts: ["张三"], status: "done", completedDate: "2026-06-01" }),
    makeTask({ id: "cxl", contacts: ["张三"], status: "cancelled", completedDate: TODAY }),
    makeTask({ id: "other", contacts: ["李四"], status: "todo" }),
  ];

  it("contactTasks 只取该联系人名下任务", () => {
    expect(contactTasks(tasks, "张三").map((t) => t.id)).toEqual([
      "wait",
      "prog",
      "todo",
      "done",
      "old",
      "cxl",
    ]);
  });

  it("blocked 任务提取为「等待回复」置顶，且不再出现在状态分组", () => {
    const groups = groupContactTasks(contactTasks(tasks, "张三"));
    expect(groups.map((g) => g.key)).toEqual(["waiting", "in_progress", "todo", "done"]);
    expect(groups[0].tasks.map((t) => t.id)).toEqual(["wait"]);
    expect(groups[2].tasks.map((t) => t.id)).toEqual(["todo"]); // blocked 的不重复出现
    expect(groups[3].tasks.map((t) => t.id)).toEqual(["done", "old"]); // 全部已完成按完成日倒序，已取消不进
  });

  it("只有历史完成任务的联系人也能显示「已完成」分组", () => {
    const groups = groupContactTasks([
      makeTask({ contacts: ["张三"], status: "done", completedDate: "2026-06-01" }),
    ]);
    expect(groups.map((g) => g.key)).toEqual(["done"]);
  });

  it("无 blocked / 无已完成时对应组剔除", () => {
    const groups = groupContactTasks([makeTask({ contacts: ["张三"], status: "todo" })]);
    expect(groups.map((g) => g.key)).toEqual(["todo"]);
  });
});
