import type { ReactNode } from "react";
import clsx from "clsx";

/**
 * 统一分组头：小号克制加粗 + 细微字距拉开 + 灰色数字计数（不抢任务标题重量）。
 */
export function GroupHeader({
  label,
  count,
  dimmed = false,
  accentColor,
  icon,
  right,
  className,
}: {
  label: string;
  count: number;
  dimmed?: boolean;
  /** 可选语义色圆点（看板列头 / 逾期 / 进行中） */
  accentColor?: string;
  icon?: ReactNode;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div className={clsx("flex items-center justify-between gap-2 mb-2", className)}>
      <div className="flex items-center gap-2 min-w-0">
        {accentColor && (
          <span
            className="h-2 w-2 rounded-full shrink-0"
            style={{ backgroundColor: accentColor }}
          />
        )}
        {icon && (
          <span className={clsx("shrink-0", dimmed ? "text-[var(--text-muted)]" : "text-[var(--text-secondary)]")}>
            {icon}
          </span>
        )}
        <span
          className={clsx(
            "text-[12px] font-semibold tracking-[0.05em] truncate",
            dimmed ? "text-[var(--text-muted)]" : "text-[var(--text-secondary)]",
          )}
        >
          {label}
        </span>
        <span className="text-[12px] text-[var(--text-muted)] tabular-nums">
          {count}
        </span>
      </div>
      {right}
    </div>
  );
}

/**
 * 统一分组容器：净白微投影卡片，内部任务行用极细暖墨分隔线隔开。
 */
export function GroupSection({
  label,
  count,
  dimmed = false,
  accentColor,
  icon,
  right,
  children,
}: {
  label: string;
  count: number;
  dimmed?: boolean;
  accentColor?: string;
  icon?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] shadow-[var(--shadow-card)] px-4 py-3">
      <GroupHeader
        label={label}
        count={count}
        dimmed={dimmed}
        accentColor={accentColor}
        icon={icon}
        right={right}
        className="mb-1.5"
      />
      <div className="divide-y divide-[var(--border-divider)]">{children}</div>
    </section>
  );
}
