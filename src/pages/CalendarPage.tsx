import { useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";
import clsx from "clsx";
import {
  AirplaneTilt,
  CaretLeft,
  CaretRight,
  Check,
  MapPin,
} from "@phosphor-icons/react";
import { useNavStore, useTaskStore, useTripStore } from "../store";
import {
  buildCalendarIndex,
  buildTripIndex,
  cellItems,
  dayTasks,
} from "../lib/calendar-helpers";
import { buildMonthWeeks, tripDurationDays, weekTripSegments } from "../lib/calendar-grid";
import { tripDateRange, TRIP_STATUS_LABEL, tripStatus } from "../lib/trip-helpers";
import { localToday } from "../lib/today-groups";
import TaskRow from "../components/TaskRow";
import { GroupSection } from "../components/GroupSection";
import { Badge, Button, Drawer, ErrorBanner } from "../components/ui/primitives";

const WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"] as const;

/**
 * 自绘现代 7 列月历视图（彻底替代 @mantine/dates）：
 * 支持真正的「跨天出差连续色带（Multi-day Spanning Banner）」与右侧当日日程抽屉。
 */
export default function CalendarPage() {
  const { tasks, error, loadAll } = useTaskStore();
  const { trips, loadTrips, requestFocusTrip } = useTripStore();
  const setPage = useNavStore((s) => s.setPage);
  const today = useMemo(() => localToday(), []);
  const [month, setMonth] = useState(() => dayjs().startOf("month").format("YYYY-MM-DD"));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  useEffect(() => {
    void loadAll();
    void loadTrips();
  }, [loadAll, loadTrips]);

  const monthKey = month.slice(0, 7);
  const weeks = useMemo(() => buildMonthWeeks(month), [month]);
  const index = useMemo(() => buildCalendarIndex(tasks), [tasks]);
  const tripIndex = useMemo(() => buildTripIndex(trips), [trips]);

  const selected = selectedDate ? dayTasks(index, selectedDate) : null;
  const selectedTrips = selectedDate ? tripIndex.get(selectedDate) ?? [] : [];

  const shiftMonth = (n: number) =>
    setMonth((m) => dayjs(m).add(n, "month").format("YYYY-MM-DD"));

  const jumpToTrip = (id: number) => {
    setSelectedDate(null);
    requestFocusTrip(id);
    setPage("trips");
  };

  return (
    <div className="flex flex-col h-full min-h-0 px-6 py-5 gap-4">
      {/* 页头 */}
      <div className="flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-baseline gap-3">
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
            日历
          </h1>
          <span className="text-[14px] font-medium text-[var(--text-secondary)] tabular-nums">
            {dayjs(month).format("YYYY年M月")}
          </span>
        </div>
        <div className="flex items-center gap-1 rounded-[9px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-0.5 shadow-[var(--shadow-card)]">
          <Button size="xs" variant="ghost" onClick={() => shiftMonth(-1)} aria-label="上月">
            <CaretLeft size={14} weight="bold" />
          </Button>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => setMonth(dayjs().startOf("month").format("YYYY-MM-DD"))}
          >
            今天
          </Button>
          <Button size="xs" variant="ghost" onClick={() => shiftMonth(1)} aria-label="下月">
            <CaretRight size={14} weight="bold" />
          </Button>
        </div>
      </div>

      {error && <ErrorBanner message={`出错：${error}`} />}

      {/* 自绘 7 列月历板 */}
      <div className="flex-1 min-h-0 flex flex-col rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] shadow-[var(--shadow-card)] overflow-hidden">
        {/* 星期表头 */}
        <div className="grid grid-cols-7 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 shrink-0">
          {WEEKDAYS.map((w, i) => (
            <div
              key={w}
              className={clsx(
                "px-3 py-2 text-[11.5px] font-semibold tracking-[0.04em]",
                i >= 5 ? "text-[var(--text-muted)]" : "text-[var(--text-secondary)]",
              )}
            >
              {w}
            </div>
          ))}
        </div>

        {/* 周行（每行独立渲染跨天出差连续色带层 + 日期格层） */}
        <div className="flex-1 min-h-0 flex flex-col divide-y divide-[var(--border-hairline)]">
          {weeks.map((week, wi) => {
            const segments = weekTripSegments(week, trips);
            const laneCount =
              segments.length > 0 ? Math.max(...segments.map((s) => s.lane)) + 1 : 0;
            const shownLanes = Math.min(laneCount, 2);

            return (
              <div key={wi} className="relative flex-1 min-h-[108px] flex flex-col">
                {/* 底层 7 列格子骨架与点击区 */}
                <div className="grid grid-cols-7 flex-1 divide-x divide-[var(--border-divider)]">
                  {week.map((date) => {
                    const inMonth = date.startsWith(monthKey);
                    const isToday = date === today;
                    const { due, done } = dayTasks(index, date);
                    const dueCell = cellItems(due, shownLanes > 0 ? 2 : 3);
                    const dayNum = dayjs(date).date();
                    const isSelected = selectedDate === date;

                    return (
                      <button
                        key={date}
                        type="button"
                        onClick={() => setSelectedDate(date)}
                        className={clsx(
                          "flex flex-col text-left p-1.5 transition-colors cursor-pointer min-w-0",
                          !inMonth && "bg-[var(--bg-subtle)]/35",
                          isSelected
                            ? "bg-[var(--accent-soft)]/45"
                            : "hover:bg-[var(--bg-subtle)]/50",
                        )}
                      >
                        {/* 日号 */}
                        <div className="flex items-center justify-between w-full mb-1 shrink-0">
                          <span
                            className={clsx(
                              "inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[12px] font-medium tabular-nums",
                              isToday
                                ? "bg-[var(--accent)] text-white font-semibold"
                                : inMonth
                                  ? "text-[var(--text-primary)]"
                                  : "text-[var(--text-muted)]/70",
                            )}
                          >
                            {dayNum}
                          </span>
                          {done.length > 0 && (
                            <span className="inline-flex items-center gap-0.5 rounded-[5px] bg-[var(--semantic-done-soft)] px-1 py-[1px] text-[10.5px] font-medium text-[var(--semantic-done)] tabular-nums">
                              <Check size={9} weight="bold" />
                              {done.length}
                            </span>
                          )}
                        </div>

                        {/* 为跨天出差横条预留顶部高度 */}
                        {shownLanes > 0 && (
                          <div style={{ height: `${shownLanes * 22}px` }} className="shrink-0" />
                        )}

                        {/* 当日截止任务条 */}
                        <div className="flex flex-col gap-0.5 w-full min-w-0 mt-0.5">
                          {dueCell.shown.map((t) => {
                            const overdue = t.status !== "done" && t.dueDate !== null && t.dueDate < today;
                            return (
                              <div
                                key={t.id}
                                className="flex items-center gap-1 rounded-[4px] px-1 py-[1px] min-w-0 hover:bg-black/4"
                              >
                                <span
                                  className="h-1.5 w-1.5 rounded-full shrink-0"
                                  style={{ backgroundColor: t.projectColor || "#8C857B" }}
                                />
                                <span
                                  className={clsx(
                                    "truncate text-[11px] leading-[1.35]",
                                    overdue
                                      ? "text-[var(--semantic-overdue)] font-medium"
                                      : t.status === "done"
                                        ? "text-[var(--text-muted)] line-through"
                                        : "text-[var(--text-secondary)]",
                                  )}
                                >
                                  {t.title}
                                </span>
                              </div>
                            );
                          })}
                          {dueCell.hiddenCount > 0 && (
                            <span className="px-1 text-[10.5px] text-[var(--text-muted)] tabular-nums">
                              +{dueCell.hiddenCount} 项
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* 浮层：真正的跨天出差连续横条 */}
                {shownLanes > 0 && (
                  <div
                    className="pointer-events-none absolute left-0 right-0 grid grid-cols-7"
                    style={{ top: "33px", rowGap: "2px" }}
                  >
                    {segments
                      .filter((s) => s.lane < shownLanes)
                      .map((seg) => (
                        <button
                          key={`${seg.trip.id}-${wi}`}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            jumpToTrip(seg.trip.id);
                          }}
                          style={{
                            gridColumn: `${seg.startCol + 1} / span ${seg.span}`,
                            gridRow: seg.lane + 1,
                          }}
                          className={clsx(
                            "pointer-events-auto mx-[2px] flex h-[19px] items-center gap-1 px-1.5 text-[11px] font-medium truncate cursor-pointer transition-opacity hover:opacity-90",
                            seg.continuesLeft ? "trip-banner-cont rounded-l-none ml-0" : "trip-banner rounded-l-[5px]",
                            seg.continuesRight ? "rounded-r-none mr-0" : "rounded-r-[5px]",
                          )}
                        >
                          {!seg.continuesLeft && (
                            <AirplaneTilt size={11} weight="fill" className="shrink-0 opacity-85" />
                          )}
                          <span className="truncate">
                            {seg.trip.title}
                            {seg.trip.location && !seg.continuesLeft ? ` · ${seg.trip.location}` : ""}
                          </span>
                        </button>
                      ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 右侧当日日程抽屉 */}
      <Drawer
        open={selectedDate !== null}
        onClose={() => setSelectedDate(null)}
        title={
          selectedDate
            ? `${dayjs(selectedDate).format("YYYY年M月D日 dddd")}`
            : ""
        }
        widthClass="w-[420px]"
      >
        {selected && (
          <div className="p-5 flex flex-col gap-4">
            {selectedTrips.length > 0 && (
              <section className="flex flex-col gap-2">
                <p className="text-[11.5px] font-semibold tracking-[0.05em] text-[var(--warm)]">
                  当日出差 · {selectedTrips.length}
                </p>
                {selectedTrips.map((t) => {
                  const st = tripStatus(t, today);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => jumpToTrip(t.id)}
                      className="rounded-[10px] border border-[#EED9CB] bg-[var(--warm-soft)]/70 p-3 text-left hover:bg-[var(--warm-soft)] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[13.5px] font-semibold text-[#7A3D1D] truncate">
                          {t.title}
                        </span>
                        <Badge tone={st === "ongoing" ? "warm" : st === "planned" ? "neutral" : "done"}>
                          {TRIP_STATUS_LABEL[st]}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-3 text-[11.5px] text-[#9A5B36]">
                        <span className="font-mono">{tripDateRange(t)}</span>
                        <span>{tripDurationDays(t)} 天</span>
                        {t.location && (
                          <span className="inline-flex items-center gap-0.5 truncate">
                            <MapPin size={11} />
                            {t.location}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </section>
            )}

            <GroupSection label="当日截止" count={selected.due.length} accentColor="var(--semantic-due)">
              {selected.due.length === 0 ? (
                <p className="py-3 text-[12.5px] text-[var(--text-muted)]">无截止任务</p>
              ) : (
                selected.due.map((t) => <TaskRow key={t.id} task={t} today={today} />)
              )}
            </GroupSection>

            <GroupSection
              label="当日完成"
              count={selected.done.length}
              accentColor="var(--semantic-done)"
              dimmed
            >
              {selected.done.length === 0 ? (
                <p className="py-3 text-[12.5px] text-[var(--text-muted)]">无完成记录</p>
              ) : (
                selected.done.map((t) => <TaskRow key={t.id} task={t} today={today} />)
              )}
            </GroupSection>
          </div>
        )}
      </Drawer>
    </div>
  );
}
