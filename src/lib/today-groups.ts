import type { Task } from "../api";
import { sortTasks } from "./task-helpers";

/** 今日视图分组 key，数组顺序即页面从上到下顺序 */
export type TodayGroupKey =
  | "overdue"
  | "dueToday"
  | "highPriority"
  | "inProgress"
  | "doneToday";

export interface TodayGroup {
  key: TodayGroupKey;
  label: string;
  tasks: Task[];
}

export const TODAY_GROUP_LABELS: Record<TodayGroupKey, string> = {
  overdue: "🔴 逾期",
  dueToday: "📅 今日到期",
  highPriority: "⏫ 高优先级",
  inProgress: "📝 进行中",
  doneToday: "✅ 已完成",
};

const GROUP_ORDER: TodayGroupKey[] = [
  "overdue",
  "dueToday",
  "highPriority",
  "inProgress",
  "doneToday",
];

const isActive = (t: Task) => t.status !== "done" && t.status !== "cancelled";

/**
 * 今日视图分组（纯函数，`today` 为本地日期 YYYY-MM-DD，便于测试注入）：
 * - 已完成：仅 completedDate = 今天的进 doneToday，其余完成/取消任务不进今日视图
 * - 未完成：逾期(due < today) > 今日到期 > 高优先级 > 进行中，优先级靠前者先得
 * - 以上都不命中的普通任务不进今日视图
 * - 空分组被剔除；组内按 sortTasks（截止日升序/创建日倒序，已完成组按完成日倒序）
 */
export function groupTodayTasks(tasks: Task[], today: string): TodayGroup[] {
  const buckets: Record<TodayGroupKey, Task[]> = {
    overdue: [],
    dueToday: [],
    highPriority: [],
    inProgress: [],
    doneToday: [],
  };

  for (const t of tasks) {
    if (t.status === "done") {
      if (t.completedDate === today) buckets.doneToday.push(t);
      continue;
    }
    if (!isActive(t)) continue;
    if (t.dueDate !== null && t.dueDate < today) buckets.overdue.push(t);
    else if (t.dueDate === today) buckets.dueToday.push(t);
    else if (t.priority === "high") buckets.highPriority.push(t);
    else if (t.status === "in_progress") buckets.inProgress.push(t);
  }

  return GROUP_ORDER.filter((key) => buckets[key].length > 0).map((key) => ({
    key,
    label: TODAY_GROUP_LABELS[key],
    tasks: sortTasks(buckets[key]),
  }));
}

/** 逾期天数：dueDate 到 today 的自然日差（均为 YYYY-MM-DD；未逾期返回 <= 0）。 */
export function overdueDays(dueDate: string, today: string): number {
  const dayMs = 24 * 60 * 60 * 1000;
  const toUtc = (d: string) => {
    const [y, m, day] = d.split("-").map(Number);
    return Date.UTC(y, m - 1, day);
  };
  return Math.round((toUtc(today) - toUtc(dueDate)) / dayMs);
}

/** 本地今天，YYYY-MM-DD。 */
export function localToday(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * UI 易用性优化（2026-08-12）：展示层合并——逾期 + 今日到期 → 今日页「要事」卡。
 * 纯展示划分，分组逻辑（groupTodayTasks）与速报口径不变。
 */
export interface PartitionedTodayGroups {
  important: TodayGroup[];
  rest: TodayGroup[];
}

export function partitionTodayGroups(groups: TodayGroup[]): PartitionedTodayGroups {
  return {
    important: groups.filter((g) => g.key === "overdue" || g.key === "dueToday"),
    rest: groups.filter((g) => g.key !== "overdue" && g.key !== "dueToday"),
  };
}

/**
 * 日期加减（YYYY-MM-DD；UTC 计算避免时区/DST 问题）。
 * 本地副本：overview-helpers 依赖本文件（overdueDays），不能反向 import 造成循环依赖。
 */
function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d) + days * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/**
 * 未来一周到期（不含今天）：todo、非高优且 dueDate ∈ (today, today+7]，按截止日升序。
 * 口径接在 groupTodayTasks 的"先到先得"链之后：逾期 > 今日到期 > 高优先级 > 进行中 > 未来一周，
 * 高优先级/进行中的任务已在今日视图自己的分组展示，这里排除避免重复。
 */
export function upcomingWeekTasks(tasks: Task[], today: string): Task[] {
  const end = shiftDate(today, 7);
  return tasks
    .filter(
      (t): t is Task & { dueDate: string } =>
        t.status === "todo" &&
        t.priority !== "high" &&
        t.dueDate !== null &&
        t.dueDate > today &&
        t.dueDate <= end,
    )
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

/** 其他未完成（备选区）：不属于今日视图任何分组也不属于未来一周的 todo 任务。 */
export function restActiveTasks(tasks: Task[], today: string): Task[] {
  const end = shiftDate(today, 7);
  return sortTasks(
    tasks.filter(
      (t) =>
        t.status === "todo" &&
        t.priority !== "high" &&
        (t.dueDate === null || t.dueDate > end),
    ),
  );
}
