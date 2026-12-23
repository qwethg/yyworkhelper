import type { OverdueDigest } from "../api";

/**
 * P3 卡 1：提醒条/系统通知的汇总文案。
 * 两类都为 0 时返回空串（调用方据此不显示提醒条）；
 * 只有一类时只报该类，避免"逾期 0 条"式噪音。
 */
export function digestAlertText(d: OverdueDigest): string {
  const parts: string[] = [];
  if (d.overdueCount > 0) parts.push(`逾期 ${d.overdueCount} 条`);
  if (d.blockedCount > 0) parts.push(`阻塞 ${d.blockedCount} 条`);
  return parts.join("，");
}
