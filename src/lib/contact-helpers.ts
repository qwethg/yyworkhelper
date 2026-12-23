import type { Task } from "../api";
import { addDays, groupListTasks, type ListGroup } from "./list-helpers";
import { sortTasks } from "./task-helpers";

/** 近 30 天已完成窗口（参照 dup-helpers 的 DUP_RECENT_DONE_DAYS=30 口径） */
export const CONTACT_RECENT_DONE_DAYS = 30;

/**
 * 单个联系人的派生统计（口径与列表页筛选一致：未完成 = todo + in_progress，不含已取消）。
 */
export interface ContactEntry {
  /** 联系人姓名（取任务 contacts 原值） */
  name: string;
  /** 名下全部任务数（含已取消） */
  total: number;
  /** 待办（status = todo） */
  todo: number;
  /** 进行中（status = in_progress） */
  inProgress: number;
  /** 等待回复：未完成且 blocked */
  blocked: number;
  /** 近 30 天已完成（status = done 且 completedDate 落在 [today-30, today]；无完成日期不计） */
  recentDone: number;
  /** 未完成（todo + in_progress，不含已取消）——左侧排序与徽标用 */
  unfinished: number;
}

const isUnfinished = (t: Task) => t.status === "todo" || t.status === "in_progress";
/** 「等待回复」口径：未完成且置阻 */
const isWaiting = (t: Task) => isUnfinished(t) && t.blocked;

/** 近 30 天已完成判定：done 且 completedDate 落在 [today-30, today] 闭区间。 */
function isRecentDone(t: Task, today: string): boolean {
  if (t.status !== "done" || t.completedDate === null) return false;
  return t.completedDate >= addDays(today, -CONTACT_RECENT_DONE_DAYS) && t.completedDate <= today;
}

/**
 * 联系人索引（纯函数，today 注入便于测试）：从 tasks 派生，零新表。
 * 一条任务挂在多个联系人名下时，每个联系人都计入。
 */
export function contactIndex(tasks: Task[], today: string): Map<string, ContactEntry> {
  const index = new Map<string, ContactEntry>();
  const ensure = (name: string): ContactEntry => {
    let e = index.get(name);
    if (!e) {
      e = { name, total: 0, todo: 0, inProgress: 0, blocked: 0, recentDone: 0, unfinished: 0 };
      index.set(name, e);
    }
    return e;
  };

  for (const t of tasks) {
    for (const name of t.contacts) {
      const e = ensure(name);
      e.total += 1;
      if (t.status === "todo") e.todo += 1;
      if (t.status === "in_progress") e.inProgress += 1;
      if (isUnfinished(t)) e.unfinished += 1;
      if (isWaiting(t)) e.blocked += 1;
      if (isRecentDone(t, today)) e.recentDone += 1;
    }
  }
  return index;
}

/** 左侧联系人列表排序：未完成任务数降序，并列按姓名升序（稳定、可读）。 */
export function sortedContacts(index: Map<string, ContactEntry>): ContactEntry[] {
  return [...index.values()].sort(
    (a, b) => b.unfinished - a.unfinished || a.name.localeCompare(b.name, "zh"),
  );
}

/** 取某联系人名下全部任务（保持传入顺序）。 */
export function contactTasks(tasks: Task[], name: string): Task[] {
  return tasks.filter((t) => t.contacts.includes(name));
}

/**
 * 右侧详情分组（纯函数）：
 * - 第一组「等待回复」= 该联系人名下未完成且 blocked 的任务（置顶）
 * - 其余未完成任务按状态分组（进行中 > 待办）
 * - 最后一组「已完成」= 全部已完成任务（按完成日倒序，复用 sortTasks），
 *   避免只有历史完成任务的联系人详情页空白
 * - 已取消不进联系人视图；空组剔除
 */
export function groupContactTasks(tasks: Task[]): ListGroup[] {
  const waiting = sortTasks(tasks.filter(isWaiting));
  const rest = tasks.filter((t) => isUnfinished(t) && !t.blocked);
  const done = sortTasks(tasks.filter((t) => t.status === "done"));

  return [
    { key: "waiting", label: "等待回复", tasks: waiting },
    ...groupListTasks(rest, "status"),
    { key: "done", label: "已完成", tasks: done },
  ].filter((g) => g.tasks.length > 0);
}
