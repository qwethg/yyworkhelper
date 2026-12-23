import type { Task } from "../api";
import { addDays } from "./list-helpers";

/** 看板列 key（P2.5 卡 3：4 列，新增"阻塞中"） */
export type BoardColumnKey = "todo" | "in_progress" | "blocked" | "done";

export interface BoardColumn {
  key: BoardColumnKey;
  label: string;
  tasks: Task[];
}

export const BOARD_COLUMN_LABELS: Record<BoardColumnKey, string> = {
  todo: "待办",
  in_progress: "进行中",
  blocked: "阻塞中",
  done: "已完成",
};

const COLUMN_ORDER: BoardColumnKey[] = ["todo", "in_progress", "blocked", "done"];

/** 已完成列窗口天数（只显示近 N 天完成，防无限增长） */
export const BOARD_DONE_WINDOW_DAYS = 7;

/**
 * 是否近 7 天完成：completedDate 落在 [today-6, today] 闭区间。
 * 无完成日期的已完成任务不进看板（口径保守，防止老数据涌出）。
 */
export function recentlyCompleted(task: Task, today: string): boolean {
  if (task.completedDate === null) return false;
  return task.completedDate >= addDays(today, -(BOARD_DONE_WINDOW_DAYS - 1)) && task.completedDate <= today;
}

/** P2.5 卡 3：任务所在看板列——阻塞中的未完成任务从原状态列移到阻塞列 */
export function taskColumn(t: Task): BoardColumnKey {
  if (t.blocked && (t.status === "todo" || t.status === "in_progress")) return "blocked";
  return t.status as BoardColumnKey;
}

/**
 * 看板分列（纯函数，today 注入便于测试）：
 * - 已取消任务不进看板；已完成列只收近 7 天完成
 * - blocked 的 todo/in_progress 任务进"阻塞中"列（从原状态列移出）
 * - projectId 非空时只留该项目
 * - 列内按 sortOrder 升序（Phase 5 · A 卡手动排序；同值保持原数组顺序）
 */
export function boardColumns(tasks: Task[], today: string, projectId?: string | null): BoardColumn[] {
  const visible = tasks.filter((t) => {
    if (t.status === "cancelled") return false;
    if (projectId && t.projectId !== projectId) return false;
    if (t.status === "done" && !recentlyCompleted(t, today)) return false;
    return true;
  });

  return COLUMN_ORDER.map((key) => ({
    key,
    label: BOARD_COLUMN_LABELS[key],
    tasks: visible
      .filter((t) => taskColumn(t) === key)
      .sort((a, b) => a.sortOrder - b.sortOrder),
  }));
}

/** 手动排序步长与最小间隙（相邻间隙不足时触发全表重编号） */
export const SORT_ORDER_STEP = 1000;
export const SORT_ORDER_MIN_GAP = 0.001;

/**
 * Phase 5 · A 卡：计算拖拽落点的新 sort_order。
 * - columnTasks：目标列任务（可含被拖任务，内部剔除；无需预先排序）
 * - overCardId：落点卡片 id（null = 落在列空白 → 追加列底）
 * - emptyOrder：目标列为空（剔除被拖任务后）时的取值，缺省 0；
 *   看板调用方应传「全局 MIN(sortOrder) - 1000」（对齐新任务口径，避免顶乱列表手动序）
 * - 两卡之间取中点，列顶 min-1000，列底 max+1000
 * - 返回 null = 相邻间隙过小，调用方需先全表重编号再重算
 */
export function insertedSortOrder(
  columnTasks: Task[],
  draggedId: string,
  overCardId: string | null,
  emptyOrder = 0,
): number | null {
  const list = columnTasks
    .filter((t) => t.id !== draggedId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  if (list.length === 0) return emptyOrder;
  let index = list.length; // 默认追加列底
  if (overCardId !== null) {
    const i = list.findIndex((t) => t.id === overCardId);
    if (i !== -1) index = i;
  }
  const prev = index > 0 ? list[index - 1].sortOrder : null;
  const next = index < list.length ? list[index].sortOrder : null;
  if (prev === null && next === null) return 0;
  if (prev === null) return (next as number) - SORT_ORDER_STEP;
  if (next === null) return prev + SORT_ORDER_STEP;
  const gap = next - prev;
  if (gap < SORT_ORDER_MIN_GAP) return null;
  return prev + gap / 2;
}
