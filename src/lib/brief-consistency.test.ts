import { describe, expect, it } from "vitest";
import { groupTodayTasks } from "./today-groups";
import type { Task } from "../api";

/**
 * 卡 8：速报与今日视图分组口径一致性背书（前端一侧）。
 * 本文件 fixture 与 src-tauri/src/brief.rs tests::fixture() 完全同一批任务：
 * Rust 侧 brief::tests::brief_fixture_matches_today_view 断言同一 fixture 的
 * 分组归属/排序，render_default_template 断言渲染结果；两侧任一改动口径都会有一边变红。
 */

const TODAY = "2026-08-07";

/** 与 brief.rs 的 task() 同款：只填关心字段，其余默认 */
function makeTask(
  title: string,
  overrides: Partial<Task> = {},
): Task {
  return {
    id: title,
    title,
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

/** 与 brief.rs fixture() 逐条对应 */
function fixture(): Task[] {
  return [
    makeTask("逾期高优", { priority: "high", dueDate: "2026-08-05" }),
    makeTask("逾期普通", { status: "in_progress", dueDate: "2026-08-01" }),
    makeTask("今日高优进行中", {
      status: "in_progress",
      priority: "high",
      dueDate: TODAY,
      createdDate: "2026-08-03",
    }),
    makeTask("今日普通", { dueDate: TODAY }),
    makeTask("高优进行中", {
      status: "in_progress",
      priority: "high",
      createdDate: "2026-08-02",
    }),
    makeTask("高优待办", { priority: "high" }),
    makeTask("进行中", { status: "in_progress" }),
    makeTask("今日完成", { status: "done", dueDate: "2026-08-01", completedDate: TODAY }),
    makeTask("昨日完成", { status: "done", completedDate: "2026-08-06" }),
    makeTask("取消今日", { status: "cancelled", dueDate: TODAY }),
    makeTask("普通待办", {}),
    makeTask("未来到期", { dueDate: "2026-08-10" }),
  ];
}

describe("卡 8：速报 fixture 与今日视图分组一致（对侧：brief.rs）", () => {
  it("分组归属与组内排序与 Rust 侧断言逐项相同", () => {
    const groups = groupTodayTasks(fixture(), TODAY);
    const byKey = Object.fromEntries(
      groups.map((g) => [g.key, g.tasks.map((t) => t.title)]),
    );
    // 与 brief.rs brief_fixture_matches_today_view 的断言一一对应
    expect(byKey["overdue"]).toEqual(["逾期普通", "逾期高优"]);
    expect(byKey["dueToday"]).toEqual(["今日高优进行中", "今日普通"]);
    expect(byKey["highPriority"]).toEqual(["高优进行中", "高优待办"]);
    expect(byKey["inProgress"]).toEqual(["进行中"]);
    expect(byKey["doneToday"]).toEqual(["今日完成"]);
    // 排除项不进任何分组
    const all = groups.flatMap((g) => g.tasks.map((t) => t.title));
    for (const excluded of ["昨日完成", "取消今日", "普通待办", "未来到期"]) {
      expect(all).not.toContain(excluded);
    }
  });

  it("默认模板期望文本与 Rust 侧 render_default_template 逐字相同", () => {
    // 由分组结果手工套用默认模板（默认模板不含 highPriority 段）
    const groups = groupTodayTasks(fixture(), TODAY);
    const byKey = Object.fromEntries(groups.map((g) => [g.key, g.tasks]));
    const lines = (key: string, annotate: (t: Task) => string) =>
      (byKey[key] ?? []).map((t) => `- 【${t.projectName}】${t.title}${annotate(t)}`);
    const brief = [
      `【工作速报 ${TODAY}】`,
      "🔴 逾期：",
      ...lines("overdue", (t) =>
        t.dueDate === "2026-08-01" ? "（逾期 6 天）" : "（逾期 2 天）",
      ),
      "📅 今日到期：",
      ...lines("dueToday", () => ""),
      "📝 进行中：",
      ...lines("inProgress", () => ""),
      `✅ 今日完成 ${(byKey["doneToday"] ?? []).length} 项`,
    ].join("\n");
    // 与 brief.rs render_default_template 的 expected 逐字一致
    expect(brief).toBe(
      "【工作速报 2026-08-07】\n🔴 逾期：\n- 【滨海】逾期普通（逾期 6 天）\n- 【滨海】逾期高优（逾期 2 天）\n📅 今日到期：\n- 【滨海】今日高优进行中\n- 【滨海】今日普通\n📝 进行中：\n- 【滨海】进行中\n✅ 今日完成 1 项",
    );
  });
});
