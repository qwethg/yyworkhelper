import dayjs from "dayjs";
import type { Task, Trip } from "../api";

/** 某日的两类任务：当日截止（dueDate）+ 当日完成（completedDate） */
export interface DayTasks {
  due: Task[];
  done: Task[];
}

/** 格内最多直接铺几条，超出折叠为 "+N" */
export const CELL_MAX_ITEMS = 3;

/**
 * 日期 → 任务索引（纯函数）：
 * - dueDate 命中的进 due（未完成/已完成都算，各自日期独立）；completedDate 命中的进 done
 * - 已取消任务两类都不进（日历不收噪音）
 * - 无 dueDate/completedDate 的任务不进索引
 * - 索引与月份无关（跨月天然支持），逾期未完成也只挂在原截止日一格
 */
export function buildCalendarIndex(tasks: Task[]): Map<string, DayTasks> {
  const index = new Map<string, DayTasks>();
  const bucket = (date: string): DayTasks => {
    let b = index.get(date);
    if (!b) {
      b = { due: [], done: [] };
      index.set(date, b);
    }
    return b;
  };

  for (const t of tasks) {
    if (t.status === "cancelled") continue;
    if (t.dueDate !== null) bucket(t.dueDate).due.push(t);
    if (t.completedDate !== null) bucket(t.completedDate).done.push(t);
  }
  return index;
}

/** 取某日任务（无记录返回空组，避免调用方判空）。 */
export function dayTasks(index: Map<string, DayTasks>, date: string): DayTasks {
  return index.get(date) ?? { due: [], done: [] };
}

/**
 * Phase 5 · D 卡：日期 → 出差索引（纯函数）。
 * start..end 闭区间内每天挂上该 trip；end 为空只挂 start 当天；
 * end 早于 start（脏数据）按 start 当天处理。跨月天然支持（索引与月份无关）。
 */
export function buildTripIndex(trips: Trip[]): Map<string, Trip[]> {
  const index = new Map<string, Trip[]>();
  const push = (date: string, trip: Trip) => {
    const list = index.get(date);
    if (list) {
      list.push(trip);
    } else {
      index.set(date, [trip]);
    }
  };

  for (const trip of trips) {
    const end = trip.endDate !== null && trip.endDate >= trip.startDate
      ? trip.endDate
      : trip.startDate;
    let date = trip.startDate;
    while (date <= end) {
      push(date, trip);
      date = dayjs(date).add(1, "day").format("YYYY-MM-DD");
    }
  }
  return index;
}

/** 格内截断：前 max 条直接显示，其余折叠计数（泛型：任务/出差条目共用）。 */
export function cellItems<T>(tasks: T[], max: number = CELL_MAX_ITEMS): { shown: T[]; hiddenCount: number } {
  const shown = tasks.slice(0, max);
  return { shown, hiddenCount: tasks.length - shown.length };
}
