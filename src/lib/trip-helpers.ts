import type { Trip } from "../api";

/**
 * Phase 5 · D 卡：出差记录的状态推导与列表排序（纯函数）。
 * 状态不落库，由日期相对今天自动推导（Q8 拍板）；日期均为 YYYY-MM-DD 字符串，字典序即时间序。
 */

export type TripStatus = "planned" | "ongoing" | "finished";

export const TRIP_STATUS_LABEL: Record<TripStatus, string> = {
  planned: "计划中",
  ongoing: "进行中",
  finished: "已结束",
};

export const TRIP_STATUS_COLOR: Record<TripStatus, string> = {
  planned: "gray",
  ongoing: "blue",
  finished: "green",
};

/**
 * 状态自动推导（today 为 YYYY-MM-DD）：
 * - 今天 < 开始 → 计划中
 * - 开始 ≤ 今天 且（结束为空 或 今天 ≤ 结束）→ 进行中
 * - 结束非空且今天 > 结束 → 已结束
 */
export function tripStatus(
  trip: Pick<Trip, "startDate" | "endDate">,
  today: string,
): TripStatus {
  if (today < trip.startDate) return "planned";
  if (trip.endDate !== null && today > trip.endDate) return "finished";
  return "ongoing";
}

/**
 * 列表排序：进行中置顶（开始日期倒序），其余按开始日期倒序；
 * 同开始日期按标题升序（与 Rust 侧 list 排序口径一致）。
 */
export function sortTrips(trips: Trip[], today: string): Trip[] {
  return [...trips].sort((a, b) => {
    const aOngoing = tripStatus(a, today) === "ongoing" ? 0 : 1;
    const bOngoing = tripStatus(b, today) === "ongoing" ? 0 : 1;
    return (
      aOngoing - bOngoing ||
      b.startDate.localeCompare(a.startDate) ||
      a.title.localeCompare(b.title, "zh")
    );
  });
}

/** 日期区间展示：有结束日期显示「起 ~ 止」，单日/未结束只显示开始日期。 */
export function tripDateRange(trip: Pick<Trip, "startDate" | "endDate">): string {
  return trip.endDate ? `${trip.startDate} ~ ${trip.endDate}` : trip.startDate;
}
