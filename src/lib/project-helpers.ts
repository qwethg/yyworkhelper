import type { Project, Task } from "../api";

/** 项目统计行数据（口径与列表页筛选一致：未完成 = todo + in_progress） */
export interface ProjectStats {
  /** 全部任务数（含已取消） */
  total: number;
  /** 已完成（status = done） */
  done: number;
  /** 进行中（status = in_progress） */
  inProgress: number;
  /** 未完成且截止日早于 today */
  overdue: number;
  /** 未完成（todo + in_progress，不含已取消）——左侧徽标用 */
  unfinished: number;
}

const isActive = (t: Task) => t.status !== "done" && t.status !== "cancelled";

/** 单项目任务统计（纯函数，today 注入便于测试）。 */
export function projectStats(tasks: Task[], projectId: string, today: string): ProjectStats {
  const own = tasks.filter((t) => t.projectId === projectId);
  return {
    total: own.length,
    done: own.filter((t) => t.status === "done").length,
    inProgress: own.filter((t) => t.status === "in_progress").length,
    overdue: own.filter((t) => isActive(t) && t.dueDate !== null && t.dueDate < today).length,
    unfinished: own.filter(isActive).length,
  };
}

/** 全部项目的统计索引：projectId → ProjectStats（徽标批量取数）。 */
export function allProjectStats(
  tasks: Task[],
  projects: Project[],
  today: string,
): Map<string, ProjectStats> {
  return new Map(projects.map((p) => [p.id, projectStats(tasks, p.id, today)]));
}

/**
 * 项目列表分组（纯函数）：归档项目（status = archived）折叠到底部，
 * 其余（active/paused）保持传入顺序。
 */
export function splitProjects(projects: Project[]): { main: Project[]; archived: Project[] } {
  return {
    main: projects.filter((p) => p.status !== "archived"),
    archived: projects.filter((p) => p.status === "archived"),
  };
}

/**
 * P3 卡 4：项目阶段链。Phase 5 · C 卡起改 DB 驱动（phases 表 sort_order 即链顺序，
 * 设置页标签管理拖动排序即推进链顺序），调用方传入词表（store.phases 的 name 列表）。
 */

/**
 * 是否允许从 currentPhase 推进到 target（纯函数）：
 * 仅当两者都在链内且 target 严格靠后。当前未设置/链外值一律不可点（轻量，不做回退）。
 */
export function canAdvancePhase(
  chain: readonly string[],
  currentPhase: string,
  target: string,
): boolean {
  const from = chain.indexOf(currentPhase);
  const to = chain.indexOf(target);
  return from >= 0 && to > from;
}
