import type { Task } from "../api";

/** upsert：按 id 替换或追加，返回新数组（不可变）。 */
export function upsertTask(tasks: Task[], task: Task): Task[] {
  const i = tasks.findIndex((t) => t.id === task.id);
  if (i === -1) return [...tasks, task];
  const next = tasks.slice();
  next[i] = task;
  return next;
}

/**
 * 列表排序：未完成在前按截止日升序（无截止日排最后）；
 * 已完成/已取消沉底，按完成日倒序。返回新数组。
 */
export function sortTasks(tasks: Task[]): Task[] {
  const rank = (t: Task) => (t.status === "done" || t.status === "cancelled" ? 1 : 0);
  return [...tasks].sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r !== 0) return r;
    if (rank(a) === 1) {
      // 已完成区：按完成日倒序（无完成日的排最后）
      const ca = a.completedDate ?? "";
      const cb = b.completedDate ?? "";
      if (ca !== cb) return cb.localeCompare(ca);
      return b.createdDate.localeCompare(a.createdDate);
    }
    // 未完成区：截止日升序，null 排后
    if (a.dueDate === null && b.dueDate === null) {
      return b.createdDate.localeCompare(a.createdDate);
    }
    if (a.dueDate === null) return 1;
    if (b.dueDate === null) return -1;
    if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
    return b.createdDate.localeCompare(a.createdDate);
  });
}
