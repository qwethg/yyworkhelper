import { describe, expect, it } from "vitest";
import type { Trip } from "../api";
import { sortTrips, tripDateRange, tripStatus } from "./trip-helpers";

let seq = 0;
function makeTrip(overrides: Partial<Trip>): Trip {
  seq += 1;
  return {
    id: seq,
    title: `出差${seq}`,
    startDate: "2026-10-01",
    endDate: null,
    location: "",
    notes: "",
    wikiLink: "",
    createdDate: "2026-09-01",
    ...overrides,
  };
}

describe("tripStatus", () => {
  const today = "2026-10-10";

  it("今天 < 开始 → 计划中", () => {
    expect(tripStatus(makeTrip({ startDate: "2026-10-11" }), today)).toBe("planned");
    expect(tripStatus(makeTrip({ startDate: "2026-10-11", endDate: "2026-10-12" }), today)).toBe(
      "planned",
    );
  });

  it("开始 ≤ 今天 ≤ 结束 → 进行中；结束为空且开始 ≤ 今天也 → 进行中", () => {
    expect(tripStatus(makeTrip({ startDate: "2026-10-10" }), today)).toBe("ongoing");
    expect(tripStatus(makeTrip({ startDate: "2026-10-01", endDate: "2026-10-10" }), today)).toBe(
      "ongoing",
    );
    expect(tripStatus(makeTrip({ startDate: "2026-10-01", endDate: null }), today)).toBe(
      "ongoing",
    );
  });

  it("今天 > 结束 → 已结束", () => {
    expect(tripStatus(makeTrip({ startDate: "2026-10-01", endDate: "2026-10-09" }), today)).toBe(
      "finished",
    );
  });
});

describe("sortTrips", () => {
  const today = "2026-10-10";

  it("进行中置顶，其余按开始日期倒序", () => {
    const ongoing = makeTrip({ id: 1, startDate: "2026-09-01", endDate: null });
    const future = makeTrip({ id: 2, startDate: "2026-11-01", endDate: "2026-11-03" });
    const past = makeTrip({ id: 3, startDate: "2026-09-20", endDate: "2026-09-25" });
    const sorted = sortTrips([past, future, ongoing], today);
    expect(sorted.map((t) => t.id)).toEqual([1, 2, 3]);
  });

  it("多条进行中之间也按开始日期倒序；同开始日期按标题升序", () => {
    const a = makeTrip({ id: 1, title: "乙出差", startDate: "2026-10-01", endDate: null });
    const b = makeTrip({ id: 2, title: "甲出差", startDate: "2026-10-01", endDate: "2026-10-20" });
    const c = makeTrip({ id: 3, title: "丙出差", startDate: "2026-10-05", endDate: null });
    const sorted = sortTrips([a, b, c], today);
    expect(sorted.map((t) => t.id)).toEqual([3, 2, 1]);
  });
});

describe("tripDateRange", () => {
  it("有结束日期显示区间；无结束日期只显示开始日期", () => {
    expect(tripDateRange(makeTrip({ startDate: "2026-10-01", endDate: "2026-10-05" }))).toBe(
      "2026-10-01 ~ 2026-10-05",
    );
    expect(tripDateRange(makeTrip({ startDate: "2026-10-01", endDate: null }))).toBe(
      "2026-10-01",
    );
  });
});
