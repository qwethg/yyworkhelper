import dayjs from "dayjs";
import type { Trip } from "../api";

/**
 * 日历网格纯函数（自绘 7 列月历，零第三方日历控件依赖）：
 * - 生成周一为首日的完整周数组（5 或 6 周 × 7 天）
 * - 计算每周内的跨天出差连续横条分段与泳道分配
 */

export interface TripSegment {
  trip: Trip;
  /** 周内起始列索引（0=周一 .. 6=周日） */
  startCol: number;
  /** 跨越列数（1..7） */
  span: number;
  /** 是否延续自上一周 */
  continuesLeft: boolean;
  /** 是否延续到下一周 */
  continuesRight: boolean;
  /** 泳道行号（0 起，避免同日多条出差重叠） */
  lane: number;
}

/** 生成某月（YYYY-MM-DD 任意一天）的周一为首日网格周数组 */
export function buildMonthWeeks(monthStr: string): string[][] {
  const first = dayjs(monthStr).startOf("month");
  const last = dayjs(monthStr).endOf("month");
  // dayjs().day(): 0=周日, 1=周一 .. 6=周六 → 转周一为 0
  const startOffset = (first.day() + 6) % 7;
  const endOffset = (7 - ((last.day() + 6) % 7) - 1) % 7;
  const gridStart = first.subtract(startOffset, "day");
  const totalDays = startOffset + last.date() + endOffset;
  const weeks: string[][] = [];
  for (let i = 0; i < totalDays; i += 7) {
    weeks.push(
      Array.from({ length: 7 }, (_, d) => gridStart.add(i + d, "day").format("YYYY-MM-DD")),
    );
  }
  return weeks;
}

/** 计算单周内跨天出差的连续横条分段，自动分配不重叠泳道 */
export function weekTripSegments(weekDates: string[], trips: Trip[]): TripSegment[] {
  if (weekDates.length === 0) return [];
  const weekStart = weekDates[0];
  const weekEnd = weekDates[weekDates.length - 1];

  const raw = trips
    .map((trip) => {
      const effectiveEnd =
        trip.endDate !== null && trip.endDate >= trip.startDate ? trip.endDate : trip.startDate;
      if (effectiveEnd < weekStart || trip.startDate > weekEnd) return null;
      const segStart = trip.startDate < weekStart ? weekStart : trip.startDate;
      const segEnd = effectiveEnd > weekEnd ? weekEnd : effectiveEnd;
      const startCol = weekDates.indexOf(segStart);
      const endCol = weekDates.indexOf(segEnd);
      if (startCol < 0 || endCol < 0) return null;
      return {
        trip,
        startCol,
        span: endCol - startCol + 1,
        continuesLeft: trip.startDate < weekStart,
        continuesRight: effectiveEnd > weekEnd,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    // 起始更早、跨度更长的出差优先占上方泳道，视觉更整洁
    .sort((a, b) => a.startCol - b.startCol || b.span - a.span || a.trip.id - b.trip.id);

  // 每条泳道记录已占用的最大列索引（含）
  const laneEnd: number[] = [];
  const result: TripSegment[] = [];
  for (const item of raw) {
    let lane = laneEnd.findIndex((lastCol) => lastCol < item.startCol);
    if (lane === -1) {
      lane = laneEnd.length;
      laneEnd.push(item.startCol + item.span - 1);
    } else {
      laneEnd[lane] = item.startCol + item.span - 1;
    }
    result.push({ ...item, lane });
  }
  return result;
}

/** 计算出差跨度天数（含首尾；endDate 为空返回 1） */
export function tripDurationDays(trip: Pick<Trip, "startDate" | "endDate">): number {
  if (!trip.endDate || trip.endDate < trip.startDate) return 1;
  return dayjs(trip.endDate).diff(dayjs(trip.startDate), "day") + 1;
}
