import type { Task } from "../api";

/** 相似判定阈值：归一化标题字符重合度 ≥ 0.7 视为相似（从严宁漏勿滥，先写死，实测不准再调） */
export const DUP_OVERLAP_THRESHOLD = 0.7;
/** 已完成任务的查重窗口：仅 completedDate 落在近 30 天内的 done 参与比对 */
export const DUP_RECENT_DONE_DAYS = 30;

/** 标题归一化：转小写、去全部标点/符号/空白（含中文标点），用于宽松比对 */
export function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, "");
}

/**
 * 字符重合度：两个标题归一化后的多重集交集大小 ÷ 较长者长度。
 * 任一为空串返回 0。
 */
export function charOverlap(a: string, b: string): number {
  const na = normalizeTitle(a);
  const nb = normalizeTitle(b);
  if (!na || !nb) return 0;
  const counts = new Map<string, number>();
  for (const ch of na) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let common = 0;
  for (const ch of nb) {
    const c = counts.get(ch) ?? 0;
    if (c > 0) {
      common += 1;
      counts.set(ch, c - 1);
    }
  }
  return common / Math.max(na.length, nb.length);
}

/** 相似判定：归一化后互相包含，或字符重合度 ≥ 阈值 */
export function isSimilarTitle(a: string, b: string): boolean {
  const na = normalizeTitle(a);
  const nb = normalizeTitle(b);
  if (!na || !nb) return false;
  if (na.includes(nb) || nb.includes(na)) return true;
  return charOverlap(a, b) >= DUP_OVERLAP_THRESHOLD;
}

/** today 往前推 days 天的 YYYY-MM-DD（UTC 日期运算，避免本地时区坑） */
function shiftDays(today: string, days: number): string {
  const [y, m, d] = today.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/**
 * 查重候选过滤 + 相似匹配（Q3b/Q9a：仅同项目内的未完成 + 近 30 天已完成，cancelled 排除）。
 * - projectName 与任务项目名精确相等（去首尾空格）才算同项目；空项目名不比
 * - done 任务须 completedDate 落在 [today-30, today] 内（缺 completedDate 不比）
 * - 返回保持 tasks 原顺序
 */
export function findSimilarTasks(
  tasks: Task[],
  title: string,
  projectName: string,
  today: string,
): Task[] {
  const proj = projectName.trim();
  if (!title.trim() || !proj) return [];
  const windowStart = shiftDays(today, -DUP_RECENT_DONE_DAYS);
  return tasks.filter((t) => {
    if (t.projectName.trim() !== proj) return false;
    if (t.status === "cancelled") return false;
    if (t.status === "done") {
      if (!t.completedDate) return false;
      if (t.completedDate < windowStart || t.completedDate > today) return false;
    }
    return isSimilarTitle(title, t.title);
  });
}
