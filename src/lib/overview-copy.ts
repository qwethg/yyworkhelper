import type { OverviewStats } from "./overview-helpers";

/** 时段问候（hour 0-23）。口吻：温和专业、带一点俏皮的女助理。 */
export function greeting(hour: number): string {
  if (hour < 6) return "夜深了";
  if (hour < 11) return "早上好";
  if (hour < 14) return "中午好";
  if (hour < 18) return "下午好";
  return "晚上好";
}

/** 问候语下方的一句人性化摘要：有风险逐项列出；盘面干净时给正反馈。 */
export function summaryLine(s: OverviewStats): string {
  const parts: string[] = [];
  if (s.overdue > 0) parts.push(`有 ${s.overdue} 项逾期等着你看一眼`);
  if (s.dueToday > 0) parts.push(`今天 ${s.dueToday} 项到期`);
  if (s.blocked > 0) parts.push(`另有 ${s.blocked} 项被阻塞`);
  if (parts.length > 0) return parts.join("，") + "。";
  return s.doneToday > 0
    ? `今天已完成 ${s.doneToday} 项，盘面很干净，继续保持。`
    : "盘面很干净，没有逾期和阻塞，可以自由安排。";
}

/** hero 格（今日完成）的鼓励文案，按完成数分档。 */
export function heroLine(doneToday: number): string {
  if (doneToday <= 0) return "还没开胡，挑一件最小的开始？";
  if (doneToday >= 3) return "节奏不错，给自己点个赞 👏";
  return "好的开始，继续。";
}
