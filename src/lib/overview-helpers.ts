import type { Project, Task } from "../api";
import { countPending } from "./pending-helpers";
import { overdueDays } from "./today-groups";

/** 日期加减（YYYY-MM-DD 字符串；UTC 计算避免时区/DST 问题） */
export function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d) + days * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** 本周周一（today 为 YYYY-MM-DD） */
export function weekStart(today: string): string {
  const [y, m, d] = today.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=周日
  return shiftDate(today, -((dow + 6) % 7));
}

const isActive = (t: Task) => t.status !== "done" && t.status !== "cancelled";

/** 总览页顶部统计（口径与今日视图/项目统计一致：未完成 = todo + in_progress） */
export interface OverviewStats {
  /** 未完成且截止日早于 today */
  overdue: number;
  /** 未完成且截止日 = today */
  dueToday: number;
  /** 未完成且被标记阻塞 */
  blocked: number;
  /** 待确认（aiParsed=false，口径同侧边栏徽标） */
  pending: number;
  /** 今日完成（completedDate = today） */
  doneToday: number;
  /** 本周完成（completedDate ∈ [本周一, today]） */
  doneThisWeek: number;
}

export function overviewStats(tasks: Task[], today: string): OverviewStats {
  const ws = weekStart(today);
  return {
    overdue: tasks.filter((t) => isActive(t) && t.dueDate !== null && t.dueDate < today).length,
    dueToday: tasks.filter((t) => isActive(t) && t.dueDate === today).length,
    blocked: tasks.filter((t) => isActive(t) && t.blocked).length,
    pending: countPending(tasks),
    doneToday: tasks.filter((t) => t.status === "done" && t.completedDate === today).length,
    doneThisWeek: tasks.filter(
      (t) =>
        t.status === "done" &&
        t.completedDate !== null &&
        t.completedDate >= ws &&
        t.completedDate <= today,
    ).length,
  };
}

/** 近 7 天完成量（含今天，日期升序），供问候带右侧 sparkline。
 *  注意：这是滚动 7 天窗口，与 doneThisWeek 的自然周（周一起算）口径不同。 */
export function weeklyDoneSeries(tasks: Task[], today: string): number[] {
  return Array.from({ length: 7 }, (_, i) => shiftDate(today, i - 6)).map(
    (d) => tasks.filter((t) => t.status === "done" && t.completedDate === d).length,
  );
}


/** 项目一览表行（页面直接渲染用） */
export interface ProjectOverviewRow {
  project: Project;
  /** status = in_progress */
  inProgress: number;
  /** status = todo */
  todo: number;
  /** 未完成且截止日早于 today */
  overdue: number;
  /** 未完成且被标记阻塞 */
  blocked: number;
  /** 该项目 completedDate 最新的 done 任务（无 → null） */
  lastDoneTitle: string | null;
  lastDoneDate: string | null;
}

/**
 * 项目一览表行：
 * - 只收 status = active 的项目（paused/archived 不上总览）
 * - 关注程度排序：有逾期 > 有阻塞 > 有进行中 > 其他；同层逾期多者靠前，再阻塞多者靠前，再按项目名（zh）
 */
export function projectOverviewRows(
  tasks: Task[],
  projects: Project[],
  today: string,
): ProjectOverviewRow[] {
  const rows = projects
    .filter((p) => p.status === "active")
    .map((project) => {
      const own = tasks.filter((t) => t.projectId === project.id);
      const lastDone = own
        .filter((t) => t.status === "done" && t.completedDate !== null)
        .sort((a, b) => b.completedDate!.localeCompare(a.completedDate!))[0];
      return {
        project,
        inProgress: own.filter((t) => t.status === "in_progress").length,
        todo: own.filter((t) => t.status === "todo").length,
        overdue: own.filter((t) => isActive(t) && t.dueDate !== null && t.dueDate < today)
          .length,
        blocked: own.filter((t) => isActive(t) && t.blocked).length,
        lastDoneTitle: lastDone?.title ?? null,
        lastDoneDate: lastDone?.completedDate ?? null,
      };
    });
  const tier = (r: ProjectOverviewRow) =>
    r.overdue > 0 ? 0 : r.blocked > 0 ? 1 : r.inProgress > 0 ? 2 : 3;
  return rows.sort(
    (a, b) =>
      tier(a) - tier(b) ||
      b.overdue - a.overdue ||
      b.blocked - a.blocked ||
      a.project.name.localeCompare(b.project.name, "zh"),
  );
}

/** 逾期/阻塞摘要条目（右侧"需要关注"便签栏） */
export interface AttentionItem {
  id: string;
  title: string;
  projectName: string;
  projectColor: string;
  /** 逾期天数（阻塞条目恒为 null） */
  overdueDays: number | null;
  /** 阻塞原因（逾期条目恒为 null） */
  blockedReason: string | null;
}

/**
 * 逾期/阻塞摘要：逾期按截止日升序（最逾期在前）、阻塞按创建日倒序（最新置阻在前），
 * 各取前 limit 条。口径与 Rust 侧 overdue_digest 对齐（同 dueDate 的条目不保证与 Rust 侧同序，
 * 前端摘要场景无业务意义），但走内存纯函数（前端不碰 SQL）。
 */
export function attentionDigest(
  tasks: Task[],
  today: string,
  limit: number,
): { overdue: AttentionItem[]; blocked: AttentionItem[] } {
  const overdue = tasks
    .filter((t) => isActive(t) && t.dueDate !== null && t.dueDate < today)
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
    .slice(0, limit)
    .map((t) => ({
      id: t.id,
      title: t.title,
      projectName: t.projectName,
      projectColor: t.projectColor,
      overdueDays: overdueDays(t.dueDate!, today),
      blockedReason: null,
    }));
  const blocked = tasks
    .filter((t) => isActive(t) && t.blocked)
    .sort((a, b) => b.createdDate.localeCompare(a.createdDate))
    .slice(0, limit)
    .map((t) => ({
      id: t.id,
      title: t.title,
      projectName: t.projectName,
      projectColor: t.projectColor,
      overdueDays: null,
      blockedReason: t.blockedReason || null,
    }));
  return { overdue, blocked };
}

/** "从一件事开始"清单：todo 任务按创建时间升序（先添加的在前），可按项目类型筛选。 */
export function pickList(
  tasks: Task[],
  projects: Project[],
  filter: "all" | "work" | "personal",
): Task[] {
  const typeOf = new Map(projects.map((p) => [p.id, p.type]));
  return tasks
    .filter((t) => t.status === "todo")
    .filter((t) => {
      if (filter === "all") return true;
      const type = typeOf.get(t.projectId) ?? "work"; // 项目缺失按 work 计
      return filter === "work" ? type === "work" : type !== "work";
    })
    .sort((a, b) => a.createdDate.localeCompare(b.createdDate));
}

/** 热力图单日。level：0=无，1=1 项，2=2-3 项，3=≥4 项；future=还没到的那天（渲染为空白）。 */
export interface HeatmapDay {
  date: string;
  count: number;
  level: 0 | 1 | 2 | 3;
  future: boolean;
}

/**
 * 完成热力图（GitHub 贡献格样式）：返回 weeks 周（每周一横行、7 天，周一起），
 * 从「today 前 weeks-1 周的那周周一」开始，到本周日结束（超过 today 的标记 future）。
 */
export function doneHeatmap(tasks: Task[], today: string, weeks: number): HeatmapDay[][] {
  const countByDate = new Map<string, number>();
  for (const t of tasks) {
    if (t.status === "done" && t.completedDate !== null) {
      countByDate.set(t.completedDate, (countByDate.get(t.completedDate) ?? 0) + 1);
    }
  }
  const levelOf = (n: number): 0 | 1 | 2 | 3 => (n === 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : 3);
  const start = weekStart(shiftDate(today, -7 * (weeks - 1)));
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const date = shiftDate(start, w * 7 + d);
      const count = countByDate.get(date) ?? 0;
      return { date, count, level: levelOf(count), future: date > today };
    }),
  );
}
