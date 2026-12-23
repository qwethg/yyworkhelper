import type { ListSortMode, Priority, Task, TaskStatus } from "../api";

/** 列表视图时间范围筛选 */
export type TimeRange = "all" | "week" | "month";

/** 列表视图分组方式 */
export type ListGroupBy = "status" | "project";

/** 列表视图筛选组合（字段为 null/undefined = 不筛该维度） */
export interface ListFilter {
  projectId?: string | null;
  status?: TaskStatus | null;
  priority?: Priority | null;
  timeRange?: TimeRange;
  /** P2.5 卡 2：关键词模糊搜索（标题/备注），空串 = 不筛 */
  keyword?: string | null;
}

export interface ListGroup {
  key: string;
  label: string;
  tasks: Task[];
}

export const STATUS_LABELS: Record<TaskStatus, string> = {
  in_progress: "进行中",
  todo: "待办",
  done: "已完成",
  cancelled: "已取消",
};

/** 按状态分组的固定顺序：进行中 > 待办 > 已完成 > 已取消 */
const STATUS_GROUP_ORDER: TaskStatus[] = ["in_progress", "todo", "done", "cancelled"];

const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 };

/** 已完成/已取消沉底区排序：完成日倒序（无完成日排最后），同日按创建日倒序。 */
function closedDesc(a: Task, b: Task): number {
  const ca = a.completedDate ?? "";
  const cb = b.completedDate ?? "";
  if (ca !== cb) return cb.localeCompare(ca);
  return b.createdDate.localeCompare(a.createdDate);
}

/** 未完成区截止日升序（无截止日排后），同截止日按创建日倒序。 */
function undoneByDue(a: Task, b: Task): number {
  if (a.dueDate === null && b.dueDate === null) {
    return b.createdDate.localeCompare(a.createdDate);
  }
  if (a.dueDate === null) return 1;
  if (b.dueDate === null) return -1;
  if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
  return b.createdDate.localeCompare(a.createdDate);
}

/**
 * Phase 5 · B 卡：列表三种排序方式（纯函数）。返回新数组。
 * - manual：未完成按 sortOrder 升序（手动拖动区）
 * - dueDate：未完成按截止日升序（同旧 sortTasks 口径）
 * - priority：未完成按优先级 高>中>低，同级再按截止日升序
 * 三种方式下已完成/已取消都沉底，按完成日倒序，不参与手动排序区。
 */
export function sortListTasks(tasks: Task[], mode: ListSortMode): Task[] {
  const closed = (t: Task) => t.status === "done" || t.status === "cancelled";
  return [...tasks].sort((a, b) => {
    const r = Number(closed(a)) - Number(closed(b));
    if (r !== 0) return r;
    if (closed(a)) return closedDesc(a, b);
    if (mode === "manual") return a.sortOrder - b.sortOrder;
    if (mode === "priority") {
      const p = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      if (p !== 0) return p;
    }
    return undoneByDue(a, b);
  });
}

/** YYYY-MM-DD 加 n 天（按 UTC 日换算，避免本地时区/DST 影响）。 */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d) + n * 24 * 60 * 60 * 1000;
  const t = new Date(ms);
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** 本周范围 [周一, 周日]（ISO 周，today 为 YYYY-MM-DD）。 */
export function weekRange(today: string): [string, string] {
  const [y, m, d] = today.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=周日
  const toMonday = dow === 0 ? -6 : 1 - dow;
  const monday = addDays(today, toMonday);
  return [monday, addDays(monday, 6)];
}

/** 本月范围 [1 号, 月末]。 */
export function monthRange(today: string): [string, string] {
  const [y, m] = today.split("-").map(Number);
  const first = `${y}-${String(m).padStart(2, "0")}-01`;
  return [first, monthEnd(first)];
}

function monthEnd(first: string): string {
  const [y, m] = first.split("-").map(Number);
  // 下月 1 号减 1 天
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  return addDays(next, -1);
}

/**
 * 时间范围筛选用的相关日期：
 * 已完成/已取消看完成日（completedDate），未完成看截止日（dueDate）。
 * 无相关日期的任务在 week/month 范围下被排除。
 */
function relevantDate(t: Task): string | null {
  return t.status === "done" || t.status === "cancelled" ? t.completedDate : t.dueDate;
}

/**
 * P2.5 卡 2：关键词模糊匹配——标题、备注（description）、项目名或联系人
 * 任一包含关键词即命中。大小写不敏感、关键词去首尾空格；空关键词恒真。
 * （2026-08-09 试用反馈：搜人名/项目名搜不到 → 补 contacts/projectName 两个字段）
 */
export function matchesKeyword(t: Task, keyword: string): boolean {
  const kw = keyword.trim().toLowerCase();
  if (!kw) return true;
  return (
    t.title.toLowerCase().includes(kw) ||
    t.description.toLowerCase().includes(kw) ||
    t.projectName.toLowerCase().includes(kw) ||
    t.contacts.some((c) => c.toLowerCase().includes(kw))
  );
}

/**
 * 列表视图筛选组合（纯函数，today 注入便于测试）。
 * projectId/status/priority 精确匹配；timeRange 按 relevantDate 落在本周/本月内判断；
 * keyword 走 matchesKeyword（与既有筛选条叠加）。
 */
export function filterListTasks(tasks: Task[], filter: ListFilter, today: string): Task[] {
  let range: [string, string] | null = null;
  if (filter.timeRange === "week") range = weekRange(today);
  else if (filter.timeRange === "month") range = monthRange(today);

  return tasks.filter((t) => {
    if (filter.projectId && t.projectId !== filter.projectId) return false;
    if (filter.status && t.status !== filter.status) return false;
    if (filter.priority && t.priority !== filter.priority) return false;
    if (filter.keyword && !matchesKeyword(t, filter.keyword)) return false;
    if (range) {
      const d = relevantDate(t);
      if (d === null || d < range[0] || d > range[1]) return false;
    }
    return true;
  });
}

/**
 * 列表视图分组（纯函数）：
 * - status：进行中 > 待办 > 已完成 > 已取消，空组剔除
 * - project：按任务在列表中首次出现的顺序成组，组名 = 项目名
 * - 组内按 mode 排序（Phase 5 · B 卡，见 sortListTasks；缺省 dueDate 保持旧口径）
 */
export function groupListTasks(
  tasks: Task[],
  groupBy: ListGroupBy,
  mode: ListSortMode = "dueDate",
): ListGroup[] {
  if (groupBy === "status") {
    return STATUS_GROUP_ORDER.map((status) => ({
      key: status,
      label: STATUS_LABELS[status],
      tasks: sortListTasks(tasks.filter((t) => t.status === status), mode),
    })).filter((g) => g.tasks.length > 0);
  }

  const byProject = new Map<string, Task[]>();
  for (const t of tasks) {
    const list = byProject.get(t.projectId);
    if (list) list.push(t);
    else byProject.set(t.projectId, [t]);
  }
  return [...byProject.entries()].map(([projectId, list]) => ({
    key: projectId,
    label: list[0].projectName,
    tasks: sortListTasks(list, mode),
  }));
}
