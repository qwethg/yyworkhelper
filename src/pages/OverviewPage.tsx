import { useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";
import clsx from "clsx";
import {
  Check,
  CheckCircle,
  CopySimple,
  Sparkle,
} from "@phosphor-icons/react";
import { api } from "../api";
import { useNavStore, useTaskStore } from "../store";
import {
  attentionDigest,
  doneHeatmap,
  overviewStats,
  pickList,
  projectOverviewRows,
  weeklyDoneSeries,
} from "../lib/overview-helpers";
import { greeting, heroLine, summaryLine } from "../lib/overview-copy";
import { localToday } from "../lib/today-groups";
import QuickInput from "../components/QuickInput";
import { Badge, Button, Card, ErrorBanner, SegmentedControl, Tooltip } from "../components/ui/primitives";
import { showToast } from "../components/ui/toast-store";

dayjs.locale("zh-cn");

/** 完成热力色阶（暖砂 → 松烟青墨，4 档递增） */
const HEAT = ["#EFECE6", "#CBE2DF", "#6EA8A3", "#1F5E5B"] as const;
const WEEKDAY_LABELS = ["一", "二", "三", "四", "五", "六", "日"] as const;

/** 近 7 天完成量微柱图（今天用赤陶暖橘高亮） */
function Sparkline({ data, today }: { data: number[]; today: string }) {
  const max = Math.max(...data, 1);
  return (
    <div className="flex flex-col items-end gap-1.5 shrink-0">
      <div className="flex items-end gap-1 h-9">
        {data.map((v, i) => {
          const isToday = i === data.length - 1;
          const dateLabel = dayjs(today)
            .subtract(data.length - 1 - i, "day")
            .format("M月D日");
          return (
            <Tooltip key={i} content={`${dateLabel} · 完成 ${v} 项`}>
              <div
                className="w-2 rounded-[3px] transition-all duration-200 hover:opacity-80 cursor-default"
                style={{
                  height: `${Math.max(4, Math.round((v / max) * 34))}px`,
                  backgroundColor: isToday
                    ? "var(--warm)"
                    : v > 0
                      ? "var(--accent)"
                      : "#E3DDD2",
                  opacity: isToday || v === 0 ? 1 : 0.45,
                }}
              />
            </Tooltip>
          );
        })}
      </div>
      <span className="text-[11px] text-[var(--text-muted)]">近 7 天完成</span>
    </div>
  );
}

/** 优雅 SVG 环形进度（替代 Mantine RingProgress） */
function ProgressRing({ pct }: { pct: number }) {
  const size = 92;
  const stroke = 8;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, pct));
  const offset = c - (clamped / 100) * c;
  return (
    <div className="relative flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#E8E3D9"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--semantic-done)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          style={{ transition: "stroke-dashoffset 0.55s cubic-bezier(0.22, 1, 0.36, 1)" }}
        />
      </svg>
      <span className="absolute text-[15px] font-semibold text-[var(--semantic-done)] tabular-nums">
        {clamped}%
      </span>
    </div>
  );
}

/** Bento 负面指标小格：0 是成就（✓ 清零），非空值点击跳转处理 */
function MiniStat({
  label,
  count,
  toneColor,
  celebrateZero = false,
  onClick,
}: {
  label: string;
  count: number;
  toneColor: string;
  celebrateZero?: boolean;
  onClick: () => void;
}) {
  const celebrated = celebrateZero && count === 0;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={celebrated ? `${label}：已清零` : `${label}：${count}，点击查看`}
      className={clsx(
        "col-span-3 flex flex-col justify-between rounded-[12px] border p-4 text-left transition-all duration-150 cursor-pointer hover:-translate-y-[1px] hover:shadow-[var(--shadow-card-hover)]",
        celebrated
          ? "border-[#CBE5D4] bg-[var(--semantic-done-soft)]/60"
          : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] shadow-[var(--shadow-card)]",
      )}
    >
      <span className="text-[12px] font-medium text-[var(--text-muted)]">{label}</span>
      {celebrated ? (
        <span className="mt-2 inline-flex items-center gap-1.5 text-[20px] font-bold text-[var(--semantic-done)] leading-none">
          <CheckCircle size={20} weight="fill" />
          清零
        </span>
      ) : (
        <span
          className="mt-1.5 text-[30px] font-semibold leading-[1.15] tabular-nums"
          style={{ color: count > 0 ? toneColor : "var(--text-muted)" }}
        >
          {count}
        </span>
      )}
    </button>
  );
}

/** 总览工作台（暖砂与松烟墨统一设计语言；保留「正面做大、负面做小、0 是成就」） */
export default function OverviewPage() {
  const { tasks, projects, loading, error, loadAll, completeTask } = useTaskStore();
  const setPage = useNavStore((s) => s.setPage);
  const openProject = useNavStore((s) => s.openProject);
  const openTaskDetail = useNavStore((s) => s.openTaskDetail);

  const today = useMemo(() => localToday(), []);
  const hour = useMemo(() => new Date().getHours(), []);
  const stats = useMemo(() => overviewStats(tasks, today), [tasks, today]);
  const series = useMemo(() => weeklyDoneSeries(tasks, today), [tasks, today]);

  const planned = stats.dueToday + stats.doneToday;
  const pct = planned > 0 ? Math.round((stats.doneToday / planned) * 100) : 100;

  const [typeFilter, setTypeFilter] = useState<"all" | "work" | "personal">("all");
  const rows = useMemo(() => projectOverviewRows(tasks, projects, today), [tasks, projects, today]);
  const digest = useMemo(() => attentionDigest(tasks, today, 6), [tasks, today]);
  const filteredRows = rows.filter((r) =>
    typeFilter === "all"
      ? true
      : typeFilter === "work"
        ? r.project.type === "work"
        : r.project.type !== "work",
  );

  const [pickFilter, setPickFilter] = useState<"all" | "work" | "personal">("all");
  const pickTasks = useMemo(() => pickList(tasks, projects, pickFilter), [tasks, projects, pickFilter]);
  const heatmap = useMemo(() => doneHeatmap(tasks, today, 8), [tasks, today]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleBrief = async () => {
    try {
      const text = await api.renderTodayBrief();
      await api.copyText(text);
      showToast("今日速报已复制，可粘贴到微信", "success");
    } catch (e) {
      showToast(`生成速报失败：${String(e)}`, "error");
    }
  };

  // 移除文案末尾 emoji 保持全站图标克制统一
  const heroMessage = heroLine(stats.doneToday).replace(/\s*👏/g, "");

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1160px] px-7 py-6 flex flex-col gap-6">
        {/* 顶部快速录入命令舱 */}
        <QuickInput />

        {/* 问候带：左问候与摘要，右 7 日柱图与一键速报 */}
        <div className="flex flex-wrap items-end justify-between gap-4 pt-1">
          <div>
            <h1 className="text-[26px] font-bold tracking-[-0.025em] text-[var(--text-primary)] leading-[1.25]">
              {greeting(hour)}
            </h1>
            <p className="mt-1 text-[13.5px] text-[var(--text-secondary)]">
              <span className="font-mono text-[12.5px] text-[var(--text-muted)]">
                {dayjs(today).format("YYYY年M月D日 dddd")}
              </span>
              {!(loading && tasks.length === 0) && (
                <>
                  <span className="mx-2 text-[var(--border-strong)]">·</span>
                  <span>{summaryLine(stats)}</span>
                </>
              )}
            </p>
          </div>
          <div className="flex items-end gap-5">
            <Button variant="secondary" size="sm" onClick={() => void handleBrief()}>
              <CopySimple size={14} />
              <span>复制今日速报</span>
            </Button>
            <Sparkline data={series} today={today} />
          </div>
        </div>

        {error && <ErrorBanner message={`出错：${error}`} />}

        {loading && tasks.length === 0 && (
          <div className="grid grid-cols-12 gap-4">
            <div className="col-span-6 h-[188px] rounded-[12px] bg-[var(--bg-subtle)] animate-pulse" />
            <div className="col-span-3 h-[86px] rounded-[12px] bg-[var(--bg-subtle)] animate-pulse" />
            <div className="col-span-3 h-[86px] rounded-[12px] bg-[var(--bg-subtle)] animate-pulse" />
          </div>
        )}

        {!(loading && tasks.length === 0) && (
          <>
            {/* 第一行 Bento：Hero 今日完成（6×2）+ 2×2 风险指标小格 */}
            <div className="grid grid-cols-12 gap-3.5 auto-rows-[minmax(88px,auto)]">
              <div
                className="col-span-6 row-span-2 flex flex-col justify-between rounded-[14px] border border-[var(--border-hairline)] p-5 shadow-[var(--shadow-card)] relative overflow-hidden"
                style={{
                  background:
                    "radial-gradient(circle at 92% 16%, rgba(31,94,91,0.08), transparent 52%), #FFFFFF",
                }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold tracking-[0.04em] text-[var(--text-muted)]">
                    今日完成
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11.5px] text-[var(--text-secondary)]">
                    本周已完成 <b className="font-semibold text-[var(--text-primary)]">{stats.doneThisWeek}</b> 项
                  </span>
                </div>
                <div className="mt-3 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[46px] font-bold leading-none tracking-[-0.03em] text-[var(--accent)] tabular-nums">
                      {stats.doneToday}
                    </div>
                    <p className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--warm)]">
                      {stats.doneToday >= 3 && <Sparkle size={14} weight="fill" />}
                      <span>{heroMessage}</span>
                    </p>
                  </div>
                  {planned > 0 && <ProgressRing pct={pct} />}
                </div>
              </div>

              <MiniStat
                label="逾期"
                count={stats.overdue}
                toneColor="var(--semantic-overdue)"
                celebrateZero
                onClick={() => setPage("today")}
              />
              <MiniStat
                label="今日到期"
                count={stats.dueToday}
                toneColor="var(--semantic-due)"
                onClick={() => setPage("today")}
              />
              <MiniStat
                label="阻塞"
                count={stats.blocked}
                toneColor="var(--semantic-blocked)"
                celebrateZero
                onClick={() => setPage("board")}
              />
              <MiniStat
                label="待确认"
                count={stats.pending}
                toneColor="var(--accent)"
                onClick={() => setPage("pending")}
              />
            </div>

            {/* 第二行：从一件事开始（7/12）+ 近 8 周完成热力（5/12） */}
            <div className="grid grid-cols-12 gap-3.5">
              <Card className="col-span-7 flex flex-col h-[310px] p-5">
                <div className="flex items-center justify-between mb-3 shrink-0">
                  <div>
                    <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                      从一件事开始
                    </h2>
                    <p className="text-[11.5px] text-[var(--text-muted)]">
                      可直接勾选完成，或点击标题打开详情
                    </p>
                  </div>
                  <SegmentedControl
                    value={pickFilter}
                    onChange={setPickFilter}
                    ariaLabel="待办类型筛选"
                    options={[
                      { value: "all", label: "全部" },
                      { value: "work", label: "工作" },
                      { value: "personal", label: "个人" },
                    ]}
                  />
                </div>
                {pickTasks.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-[var(--semantic-done)] text-[13px] gap-1.5">
                    <CheckCircle size={24} weight="duotone" />
                    <span>没有待办啦，全部搞定</span>
                  </div>
                ) : (
                  <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-divider)] pr-1">
                    {pickTasks.map((t) => (
                      <div
                        key={t.id}
                        className="group flex items-center gap-2.5 py-2 hover:bg-[var(--bg-subtle)]/50 -mx-2 px-2 rounded-[7px] transition-colors"
                      >
                        <button
                          type="button"
                          aria-label={`完成 ${t.title}`}
                          onClick={() => void completeTask(t.id)}
                          className="h-4 w-4 rounded-full border-[1.5px] border-[#B8B1A6] hover:border-[var(--semantic-done)] hover:bg-[var(--semantic-done-soft)] shrink-0 flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Check size={9} weight="bold" className="opacity-0 group-hover:opacity-60 text-[var(--semantic-done)]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openTaskDetail(t.id)}
                          className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: t.projectColor || "#8C857B" }}
                          />
                          <span className="truncate text-[13.5px] text-[var(--text-primary)] group-hover:text-[var(--accent)]">
                            {t.title}
                          </span>
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          {t.dueDate && (
                            <span
                              className={clsx(
                                "text-[11.5px] font-mono tabular-nums",
                                t.dueDate < today
                                  ? "text-[var(--semantic-overdue)] font-medium"
                                  : "text-[var(--text-muted)]",
                              )}
                            >
                              {t.dueDate.slice(5)}
                            </span>
                          )}
                          <span className="text-[11.5px] text-[var(--text-muted)] max-w-[76px] truncate">
                            {t.projectName}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="col-span-5 flex flex-col h-[310px] p-5">
                <div className="shrink-0">
                  <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    完成热力
                  </h2>
                  <p className="text-[11.5px] text-[var(--text-muted)]">
                    近 8 周 · 颜色越深完成越多
                  </p>
                </div>
                <div className="flex-1 flex items-center justify-center">
                  <div>
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <div className="w-7" />
                      {WEEKDAY_LABELS.map((l) => (
                        <span
                          key={l}
                          className="w-[22px] text-center text-[10.5px] text-[var(--text-muted)]"
                        >
                          {l}
                        </span>
                      ))}
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {heatmap.map((week, wi) => {
                        const showMonth =
                          wi === 0 ||
                          week[3].date.slice(0, 7) !== heatmap[wi - 1][3].date.slice(0, 7);
                        return (
                          <div key={wi} className="flex items-center gap-1.5">
                            <div className="w-7 text-[10.5px] text-[var(--text-muted)] whitespace-nowrap">
                              {showMonth ? `${Number(week[3].date.slice(5, 7))}月` : ""}
                            </div>
                            {week.map((d) => (
                              <Tooltip
                                key={d.date}
                                content={
                                  d.future
                                    ? null
                                    : `${Number(d.date.slice(5, 7))}月${Number(d.date.slice(8, 10))}日 · 完成 ${d.count} 项`
                                }
                              >
                                <div
                                  className="h-[22px] w-[22px] rounded-[5px] transition-transform hover:scale-110"
                                  style={{
                                    backgroundColor: d.future ? "transparent" : HEAT[d.level],
                                    outline:
                                      d.date === today ? "2px solid var(--warm)" : undefined,
                                    outlineOffset: "1px",
                                  }}
                                />
                              </Tooltip>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-1.5 text-[11px] text-[var(--text-muted)] shrink-0">
                  <span>少</span>
                  {HEAT.map((c) => (
                    <span
                      key={c}
                      className="h-2.5 w-2.5 rounded-[3px]"
                      style={{ backgroundColor: c }}
                    />
                  ))}
                  <span>多</span>
                </div>
              </Card>
            </div>

            {/* 第三行：项目一览（8/12）+ 需要关注（4/12） */}
            <div className="grid grid-cols-12 gap-3.5 pb-4">
              <Card className="col-span-8 flex flex-col h-[360px] p-5">
                <div className="flex items-center justify-between mb-3 shrink-0">
                  <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    项目一览
                  </h2>
                  <SegmentedControl
                    value={typeFilter}
                    onChange={setTypeFilter}
                    ariaLabel="项目类型筛选"
                    options={[
                      { value: "all", label: "全部" },
                      { value: "work", label: "工作" },
                      { value: "personal", label: "个人" },
                    ]}
                  />
                </div>
                <div className="grid grid-cols-[minmax(130px,1.4fr)_86px_44px_44px_44px_44px_minmax(140px,1.6fr)] items-center pb-2 border-b border-[var(--border-hairline)] text-[11.5px] font-medium text-[var(--text-muted)] shrink-0">
                  <span>项目</span>
                  <span>结构分布</span>
                  <span className="text-center">进行</span>
                  <span className="text-center">待办</span>
                  <span className="text-center">逾期</span>
                  <span className="text-center">阻塞</span>
                  <span className="pl-3">最近完成</span>
                </div>
                <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-divider)]">
                  {filteredRows.length === 0 && (
                    <p className="py-8 text-center text-[13px] text-[var(--text-muted)]">
                      没有符合条件的项目
                    </p>
                  )}
                  {filteredRows.map((r) => {
                    const activeTotal = r.inProgress + r.todo;
                    const overduePct = activeTotal > 0 ? Math.min(100, (r.overdue / activeTotal) * 100) : 0;
                    const progPct = activeTotal > 0 ? (r.inProgress / activeTotal) * 100 : 0;
                    return (
                      <button
                        key={r.project.id}
                        type="button"
                        onClick={() => openProject(r.project.id)}
                        className="grid w-full grid-cols-[minmax(130px,1.4fr)_86px_44px_44px_44px_44px_minmax(140px,1.6fr)] items-center py-2.5 text-left hover:bg-[var(--bg-subtle)]/55 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0 pr-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: r.project.color || "#8C857B" }}
                          />
                          <span className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
                            {r.project.name}
                          </span>
                          {r.project.currentPhase && (
                            <span className="text-[11px] text-[var(--text-muted)] truncate hidden xl:inline">
                              {r.project.currentPhase}
                            </span>
                          )}
                        </div>
                        {/* 迷你项目任务结构条 */}
                        <div className="pr-3">
                          <div className="h-1.5 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden flex">
                            {overduePct > 0 && (
                              <span
                                className="h-full bg-[var(--semantic-overdue)]"
                                style={{ width: `${overduePct}%` }}
                              />
                            )}
                            {progPct > 0 && (
                              <span
                                className="h-full bg-[var(--accent)]"
                                style={{ width: `${Math.max(0, Math.min(100 - overduePct, progPct))}%` }}
                              />
                            )}
                          </div>
                        </div>
                        <span className={clsx("text-center text-[13px] tabular-nums", r.inProgress > 0 ? "text-[var(--text-primary)] font-medium" : "text-[var(--text-muted)]")}>
                          {r.inProgress}
                        </span>
                        <span className={clsx("text-center text-[13px] tabular-nums", r.todo > 0 ? "text-[var(--text-secondary)]" : "text-[var(--text-muted)]")}>
                          {r.todo}
                        </span>
                        <span className={clsx("text-center text-[13px] tabular-nums", r.overdue > 0 ? "text-[var(--semantic-overdue)] font-semibold" : "text-[var(--text-muted)]")}>
                          {r.overdue}
                        </span>
                        <span className={clsx("text-center text-[13px] tabular-nums", r.blocked > 0 ? "text-[var(--semantic-blocked)] font-semibold" : "text-[var(--text-muted)]")}>
                          {r.blocked}
                        </span>
                        <div className="pl-3 min-w-0">
                          {r.lastDoneTitle ? (
                            <>
                              <p className="truncate text-[12px] text-[var(--text-secondary)]">
                                {r.lastDoneTitle}
                              </p>
                              <p className="text-[11px] font-mono text-[var(--text-muted)]">
                                {r.lastDoneDate}
                              </p>
                            </>
                          ) : (
                            <span className="text-[12px] text-[var(--text-muted)]">—</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </Card>

              <Card className="col-span-4 flex flex-col h-[360px] p-5">
                <h2 className="text-[14px] font-semibold text-[var(--text-primary)] mb-3 shrink-0">
                  需要关注
                </h2>
                <div className="flex-1 overflow-y-auto flex flex-col gap-4 pr-1">
                  <div>
                    <p className="text-[11px] font-semibold tracking-[0.06em] text-[var(--semantic-overdue)] mb-1.5">
                      逾期
                    </p>
                    {digest.overdue.length === 0 ? (
                      <p className="inline-flex items-center gap-1 text-[12.5px] text-[var(--semantic-done)]">
                        <CheckCircle size={14} weight="fill" />
                        无逾期，清爽
                      </p>
                    ) : (
                      <div className="flex flex-col gap-0.5">
                        {digest.overdue.map((x) => (
                          <button
                            key={x.id}
                            type="button"
                            onClick={() => openTaskDetail(x.id)}
                            className="flex items-center justify-between gap-2 rounded-[7px] px-2 py-1.5 text-left hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="h-1.5 w-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: x.projectColor || "#8C857B" }}
                              />
                              <span className="truncate text-[12.5px] text-[var(--text-primary)]">
                                {x.title}
                              </span>
                            </div>
                            <Badge tone="overdue">{x.overdueDays}天</Badge>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <p className="text-[11px] font-semibold tracking-[0.06em] text-[var(--semantic-blocked)] mb-1.5">
                      阻塞
                    </p>
                    {digest.blocked.length === 0 ? (
                      <p className="inline-flex items-center gap-1 text-[12.5px] text-[var(--semantic-done)]">
                        <CheckCircle size={14} weight="fill" />
                        无阻塞
                      </p>
                    ) : (
                      <div className="flex flex-col gap-0.5">
                        {digest.blocked.map((x) => (
                          <button
                            key={x.id}
                            type="button"
                            onClick={() => openTaskDetail(x.id)}
                            className="flex items-center justify-between gap-2 rounded-[7px] px-2 py-1.5 text-left hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="h-1.5 w-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: x.projectColor || "#8C857B" }}
                              />
                              <span className="truncate text-[12.5px] text-[var(--text-primary)]">
                                {x.title}
                              </span>
                            </div>
                            {x.blockedReason && (
                              <span className="truncate text-[11px] text-[var(--text-muted)] max-w-[90px] shrink-0">
                                {x.blockedReason}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
