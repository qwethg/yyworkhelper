import type { ReactNode } from "react";
import clsx from "clsx";
import { MagnifyingGlass } from "@phosphor-icons/react";

/**
 * 统一主从双栏布局（项目 / 联系人 / 双链 / 会议 四页共用）：
 * 左侧可筛选微浅底列表栏 + 右侧主内容工作区，视觉与交互完全统一。
 */
export function MasterDetailLayout({
  title,
  headerAction,
  searchValue,
  onSearchChange,
  searchPlaceholder = "筛选…",
  sidebarWidthClass = "w-[264px]",
  sidebar,
  children,
}: {
  title: string;
  headerAction?: ReactNode;
  searchValue?: string;
  onSearchChange?: (v: string) => void;
  searchPlaceholder?: string;
  sidebarWidthClass?: string;
  sidebar: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0">
      <aside
        className={clsx(
          "shrink-0 flex flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 min-h-0",
          sidebarWidthClass,
        )}
      >
        <div className="px-3.5 pt-4 pb-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <h1 className="text-[16px] font-bold tracking-[-0.015em] text-[var(--text-primary)]">
              {title}
            </h1>
            {headerAction}
          </div>
          {onSearchChange !== undefined && (
            <div className="relative">
              <MagnifyingGlass
                size={13.5}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
              />
              <input
                value={searchValue ?? ""}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                className="h-8 w-full rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] pl-8 pr-2.5 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
              />
            </div>
          )}
        </div>
        <div className="flex-1 overflow-y-auto px-2 pb-4 min-h-0">{sidebar}</div>
      </aside>
      <main className="flex-1 min-w-0 min-h-0 overflow-y-auto bg-[var(--bg-surface)]">
        {children}
      </main>
    </div>
  );
}

/** 左侧列表统一选中项样式（白底微投影 + 左侧松烟青短竖条） */
export function MasterListItem({
  selected,
  onClick,
  children,
  className,
}: {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        "relative w-full text-left rounded-[8px] px-2.5 py-2 transition-all duration-150 cursor-pointer",
        selected
          ? "bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(28,27,24,0.06)]"
          : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70",
        className,
      )}
    >
      {selected && (
        <span className="absolute left-0 top-1/2 -translate-y-1/2 h-4 w-[2.5px] rounded-r-full bg-[var(--accent)]" />
      )}
      {children}
    </button>
  );
}
