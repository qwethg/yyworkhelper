import { describe, expect, it } from "vitest";
import type { Trip } from "../api";
import { buildMonthWeeks, tripDurationDays, weekTripSegments } from "./calendar-grid";

function makeTrip(overrides: Partial<Trip>): Trip {
  return {
    id: 1,
    title: "滨海现场踏勘",
    startDate: "2026-12-08",
    endDate: "2026-12-11",
    location: "滨海市",
    notes: "",
    wikiLink: "20261208出差滨海现场踏勘",
    createdDate: "2026-12-01",
    ...overrides,
  };
}

describe("buildMonthWeeks", () => {
  it("2026年12月周一为首日，首尾完整补齐", () => {
    const weeks = buildMonthWeeks("2026-12-01");
    expect(weeks.length).toBe(5);
    expect(weeks[0][0]).toBe("2026-11-30"); // 12月1日是周二
    expect(weeks[0][1]).toBe("2026-12-01");
    expect(weeks[weeks.length - 1][6]).toBe("2027-01-03"); // 12月31日是周四
  });
});

describe("weekTripSegments", () => {
  const week = [
    "2026-12-07",
    "2026-12-08",
    "2026-12-09",
    "2026-12-10",
    "2026-12-11",
    "2026-12-12",
    "2026-12-13",
  ];

  it("周内跨天出差计算正确列与跨度", () => {
    const segs = weekTripSegments(week, [makeTrip({ startDate: "2026-12-08", endDate: "2026-12-11" })]);
    expect(segs).toHaveLength(1);
    expect(segs[0]).toMatchObject({
      startCol: 1,
      span: 4,
      continuesLeft: false,
      continuesRight: false,
      lane: 0,
    });
  });

  it("跨周出差正确标记左右延续", () => {
    const segs = weekTripSegments(week, [makeTrip({ startDate: "2026-12-05", endDate: "2026-12-16" })]);
    expect(segs[0]).toMatchObject({
      startCol: 0,
      span: 7,
      continuesLeft: true,
      continuesRight: true,
      lane: 0,
    });
  });

  it("重叠出差自动分到不同泳道，不重叠则复用第 0 泳道", () => {
    const segs = weekTripSegments(week, [
      makeTrip({ id: 1, startDate: "2026-12-07", endDate: "2026-12-09" }),
      makeTrip({ id: 2, startDate: "2026-12-08", endDate: "2026-12-10" }),
      makeTrip({ id: 3, startDate: "2026-12-11", endDate: "2026-12-12" }),
    ]);
    expect(segs.find((s) => s.trip.id === 1)?.lane).toBe(0);
    expect(segs.find((s) => s.trip.id === 2)?.lane).toBe(1);
    expect(segs.find((s) => s.trip.id === 3)?.lane).toBe(0);
  });

  it("单日/未结束出差仅占一格", () => {
    const segs = weekTripSegments(week, [makeTrip({ startDate: "2026-12-10", endDate: null })]);
    expect(segs[0]).toMatchObject({ startCol: 3, span: 1, lane: 0 });
  });
});

describe("tripDurationDays", () => {
  it("含首尾计算天数", () => {
    expect(tripDurationDays({ startDate: "2026-12-08", endDate: "2026-12-11" })).toBe(4);
    expect(tripDurationDays({ startDate: "2026-12-08", endDate: null })).toBe(1);
  });
});
