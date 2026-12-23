import { useEffect, type ReactNode } from "react";
import { listen } from "@tauri-apps/api/event";
import { motion } from "motion/react";
import clsx from "clsx";
import {
  AirplaneTilt,
  CalendarBlank,
  FolderSimple,
  GearSix,
  Kanban,
  LinkSimple,
  ListBullets,
  MagnifyingGlass,
  Notebook,
  Plus,
  SidebarSimple,
  SquaresFour,
  SunHorizon,
  Tray,
  Users,
} from "@phosphor-icons/react";
import {
  useMeetingStore,
  useNavStore,
  useTaskStore,
  useTripStore,
  type PageKey,
} from "./store";
import { countPending } from "./lib/pending-helpers";
import { localToday } from "./lib/today-groups";
import CommandPalette from "./components/CommandPalette";
import TaskDetailDrawer from "./components/TaskDetailDrawer";
import { FOCUS_QUICK_INPUT_EVENT, QuickCaptureModal } from "./components/QuickInput";
import { ToastHost, Tooltip } from "./components/ui/primitives";
import { showToast } from "./components/ui/toast-store";

import OverviewPage from "./pages/OverviewPage";
import TodayPage from "./pages/TodayPage";
import PendingPage from "./pages/PendingPage";
import SettingsPage from "./pages/SettingsPage";
import ListPage from "./pages/ListPage";
import ProjectsPage from "./pages/ProjectsPage";
import BoardPage from "./pages/BoardPage";
import CalendarPage from "./pages/CalendarPage";
import ContactsPage from "./pages/ContactsPage";
import MeetingsPage from "./pages/MeetingsPage";
import TripsPage from "./pages/TripsPage";
import WikilinksPage from "./pages/WikilinksPage";

interface NavItem {
  key: PageKey;
  label: string;
  icon: (active: boolean) => ReactNode;
}

const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: "专注",
    items: [
      {
        key: "overview",
        label: "总览",
        icon: (a) => <SquaresFour size={16} weight={a ? "duotone" : "regular"} />,
      },
      {
        key: "today",
        label: "今日",
        icon: (a) => <SunHorizon size={16} weight={a ? "duotone" : "regular"} />,
      },
      {
        key: "pending",
        label: "待确认",
        icon: (a) => <Tray size={16} weight={a ? "duotone" : "regular"} />,
      },
    ],
  },
  {
    title: "视图",
    items: [
      {
        key: "list",
        label: "列表",
        icon: (a) => <ListBullets size={16} weight={a ? "bold" : "regular"} />,
      },
      {
        key: "board",
        label: "看板",
        icon: (a) => <Kanban size={16} weight={a ? "duotone" : "regular"} />,
      },
      {
        key: "calendar",
        label: "日历",
        icon: (a) => <CalendarBlank size={16} weight={a ? "duotone" : "regular"} />,
      },
    ],
  },
  {
    title: "脉络",
    items: [
      {
        key: "projects",
        label: "项目",
        icon: (a) => <FolderSimple size={16} weight={a ? "duotone" : "regular"} />,
      },
      {
        key: "contacts",
        label: "联系人",
        icon: (a) => <Users size={16} weight={a ? "duotone" : "regular"} />,
      },
      {
        key: "meetings",
        label: "会议",
        icon: (a) => <Notebook size={16} weight={a ? "duotone" : "regular"} />,
      },
      {
        key: "trips",
        label: "出差",
        icon: (a) => <AirplaneTilt size={16} weight={a ? "duotone" : "regular"} />,
      },
      {
        key: "wikilinks",
        label: "双链",
        icon: (a) => <LinkSimple size={16} weight={a ? "bold" : "regular"} />,
      },
    ],
  },
];

export default function App() {
  const {
    page,
    setPage,
    sidebarCollapsed,
    toggleSidebar,
    quickCaptureOpen,
    setQuickCaptureOpen,
    setCommandOpen,
  } = useNavStore();

  const tasks = useTaskStore((s) => s.tasks);
  const pendingCount = countPending(tasks);
  const todayStr = localToday();
  const todayAlertCount = tasks.filter(
    (t) =>
      t.status !== "done" &&
      t.status !== "cancelled" &&
      t.dueDate !== null &&
      t.dueDate <= todayStr,
  ).length;

  // 监听 Rust 侧 md 导出失败事件
  useEffect(() => {
    const unlisten = listen<string>("export:error", (e) => {
      useTaskStore.setState({ error: e.payload });
      showToast(`Obsidian 导出失败：${e.payload}`, "error", 4000);
    });
    return () => {
      void unlisten.then((f) => f());
    };
  }, []);

  // 启动即预加载全局共享数据（会议、出差、任务与项目）
  useEffect(() => {
    void useTaskStore.getState().loadAll();
    void useMeetingStore.getState().loadMeetings();
    void useTripStore.getState().loadTrips();
  }, []);

  // 全局快捷键：Ctrl+K 命令面板、Ctrl+N 快速录入
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        useNavStore.getState().setCommandOpen(!useNavStore.getState().commandOpen);
      } else if (key === "n") {
        e.preventDefault();
        const curPage = useNavStore.getState().page;
        if (curPage === "today" || curPage === "overview") {
          window.dispatchEvent(new CustomEvent(FOCUS_QUICK_INPUT_EVENT));
        } else {
          useNavStore.getState().setQuickCaptureOpen(true);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const renderNavButton = (item: NavItem) => {
    const active = page === item.key;
    const btn = (
      <button
        key={item.key}
        type="button"
        onClick={() => setPage(item.key)}
        className={clsx(
          "relative flex w-full items-center gap-2.5 rounded-[8px] px-2.5 py-[7px] text-[13px] transition-colors cursor-pointer select-none",
          sidebarCollapsed && "justify-center px-0",
          active
            ? "text-[var(--text-primary)] font-semibold"
            : "text-[var(--text-secondary)] font-medium hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]/65",
        )}
      >
        {active && (
          <motion.span
            layoutId="active-nav-pill"
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
            className="absolute inset-0 rounded-[8px] bg-[var(--bg-elevated)] shadow-[0_1px_2px_rgba(28,27,24,0.06)] border border-[var(--border-hairline)]"
          />
        )}
        {active && !sidebarCollapsed && (
          <motion.span
            layoutId="active-nav-bar"
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
            className="absolute left-0 top-1/2 -translate-y-1/2 h-3.5 w-[2.5px] rounded-r-full bg-[var(--accent)]"
          />
        )}
        <span
          className={clsx(
            "relative z-10 shrink-0",
            active ? "text-[var(--accent)]" : "text-[var(--text-muted)]",
          )}
        >
          {item.icon(active)}
        </span>
        {!sidebarCollapsed && (
          <span className="relative z-10 flex-1 text-left truncate">{item.label}</span>
        )}
        {!sidebarCollapsed && item.key === "pending" && pendingCount > 0 && (
          <span className="relative z-10 rounded-[6px] bg-[var(--semantic-due-soft)] px-1.5 py-[1px] text-[11px] font-semibold text-[var(--semantic-due)] tabular-nums">
            {pendingCount}
          </span>
        )}
        {!sidebarCollapsed && item.key === "today" && todayAlertCount > 0 && (
          <span className="relative z-10 h-1.5 w-1.5 rounded-full bg-[var(--warm)]" />
        )}
        {sidebarCollapsed && item.key === "pending" && pendingCount > 0 && (
          <span className="absolute right-1.5 top-1.5 z-10 h-1.5 w-1.5 rounded-full bg-[var(--semantic-due)]" />
        )}
      </button>
    );

    if (sidebarCollapsed) {
      return (
        <Tooltip key={item.key} content={item.label} side="right">
          {btn}
        </Tooltip>
      );
    }
    return btn;
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* 左侧暖砂融底分组导航栏 */}
      <aside
        className={clsx(
          "flex flex-col shrink-0 transition-[width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] px-2.5 py-3",
          sidebarCollapsed ? "w-[60px]" : "w-[216px]",
        )}
      >
        {/* 品牌头与折叠按钮 */}
        <div
          className={clsx(
            "flex items-center mb-3",
            sidebarCollapsed ? "justify-center" : "justify-between px-1.5",
          )}
        >
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setPage("overview")}
              className="flex items-center gap-2 cursor-pointer"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-[7px] bg-[var(--accent)] text-white text-[12px] font-bold tracking-tight shadow-[0_1px_2px_rgba(31,94,91,0.28)]">
                工
              </span>
              <span className="text-[14px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
                工作助手
              </span>
            </button>
          )}
          <Tooltip content={sidebarCollapsed ? "展开侧栏" : "收起侧栏"} side="right">
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={sidebarCollapsed ? "展开侧栏" : "收起侧栏"}
              className="h-7 w-7 inline-flex items-center justify-center rounded-[7px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <SidebarSimple size={16} />
            </button>
          </Tooltip>
        </div>

        {/* 全局 Ctrl+K 搜索入口 */}
        <div className="mb-3">
          {sidebarCollapsed ? (
            <Tooltip content="搜索或跳转 (Ctrl+K)" side="right">
              <button
                type="button"
                onClick={() => setCommandOpen(true)}
                className="flex h-8 w-full items-center justify-center rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/75 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
              >
                <MagnifyingGlass size={15} />
              </button>
            </Tooltip>
          ) : (
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              className="flex h-8 w-full items-center justify-between gap-2 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/75 px-2.5 text-[12.5px] text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2 truncate">
                <MagnifyingGlass size={13.5} />
                <span>搜索或跳转…</span>
              </span>
              <kbd className="rounded-[4px] bg-[var(--bg-subtle)] px-1 py-[1px] text-[10px] font-medium text-[var(--text-muted)] shrink-0">
                Ctrl K
              </kbd>
            </button>
          )}
        </div>

        {/* 三组语义导航 */}
        <nav className="flex-1 overflow-y-auto flex flex-col gap-3.5 min-h-0">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="flex flex-col gap-0.5">
              {!sidebarCollapsed && (
                <p className="px-2.5 pb-1 text-[10.5px] font-semibold tracking-[0.08em] text-[var(--text-muted)]">
                  {group.title}
                </p>
              )}
              {group.items.map(renderNavButton)}
            </div>
          ))}
        </nav>

        {/* 底部锚定区：新建任务 + 设置 */}
        <div className="pt-2 mt-2 border-t border-[var(--border-hairline)] flex flex-col gap-1">
          {sidebarCollapsed ? (
            <Tooltip content="快速录入 (Ctrl+N)" side="right">
              <button
                type="button"
                onClick={() => setQuickCaptureOpen(true)}
                className="flex h-8 w-full items-center justify-center rounded-[8px] bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] cursor-pointer transition-colors"
              >
                <Plus size={15} weight="bold" />
              </button>
            </Tooltip>
          ) : (
            <button
              type="button"
              onClick={() => setQuickCaptureOpen(true)}
              className="flex h-8 w-full items-center justify-between gap-2 rounded-[8px] bg-[var(--accent-soft)] px-2.5 text-[12.5px] font-medium text-[var(--accent)] hover:bg-[#D5E9E7] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <Plus size={14} weight="bold" />
                <span>快速录入</span>
              </span>
              <kbd className="rounded-[4px] bg-white/70 px-1 py-[1px] text-[10px] font-medium">
                Ctrl N
              </kbd>
            </button>
          )}
          {renderNavButton({
            key: "settings",
            label: "设置",
            icon: (a) => <GearSix size={16} weight={a ? "duotone" : "regular"} />,
          })}
        </div>
      </aside>

      {/* 右侧内嵌圆角主画布 */}
      <div className="flex-1 min-w-0 my-2 mr-2 rounded-[14px] bg-[var(--bg-surface)] shadow-[var(--shadow-canvas)] overflow-hidden flex flex-col">
        {page === "overview" && <OverviewPage />}
        {page === "today" && <TodayPage />}
        {page === "list" && <ListPage />}
        {page === "projects" && <ProjectsPage />}
        {page === "board" && <BoardPage />}
        {page === "calendar" && <CalendarPage />}
        {page === "contacts" && <ContactsPage />}
        {page === "meetings" && <MeetingsPage />}
        {page === "trips" && <TripsPage />}
        {page === "wikilinks" && <WikilinksPage />}
        {page === "pending" && <PendingPage />}
        {page === "settings" && <SettingsPage />}
      </div>

      {/* 全局浮层：命令面板 / 快速录入 / 右侧任务详情抽屉 / Toast */}
      <CommandPalette />
      <QuickCaptureModal open={quickCaptureOpen} onClose={() => setQuickCaptureOpen(false)} />
      <TaskDetailDrawer />
      <ToastHost />
    </div>
  );
}
