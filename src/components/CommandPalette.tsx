import { useEffect, useMemo, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import clsx from "clsx";
import {
  AirplaneTilt,
  CalendarBlank,
  CopySimple,
  FolderSimple,
  GearSix,
  Kanban,
  LinkSimple,
  ListBullets,
  MagnifyingGlass,
  Notebook,
  Plus,
  SquaresFour,
  SunHorizon,
  Tray,
  Users,
} from "@phosphor-icons/react";
import { api } from "../api";
import { useNavStore, useTaskStore, useTripStore, useMeetingStore, type PageKey } from "../store";
import { sortedWikiLinks, wikiLinkIndex } from "../lib/wikilink-helpers";
import { showToast } from "./ui/toast-store";

interface CommandItem {
  id: string;
  group: string;
  label: string;
  sub?: string;
  colorDot?: string;
  icon?: React.ReactNode;
  run: () => void;
}

const PAGE_ENTRIES: { key: PageKey; label: string; icon: React.ReactNode }[] = [
  { key: "overview", label: "总览", icon: <SquaresFour size={15} /> },
  { key: "today", label: "今日", icon: <SunHorizon size={15} /> },
  { key: "list", label: "列表", icon: <ListBullets size={15} /> },
  { key: "board", label: "看板", icon: <Kanban size={15} /> },
  { key: "calendar", label: "日历", icon: <CalendarBlank size={15} /> },
  { key: "projects", label: "项目", icon: <FolderSimple size={15} /> },
  { key: "contacts", label: "联系人", icon: <Users size={15} /> },
  { key: "meetings", label: "会议", icon: <Notebook size={15} /> },
  { key: "trips", label: "出差", icon: <AirplaneTilt size={15} /> },
  { key: "wikilinks", label: "双链", icon: <LinkSimple size={15} /> },
  { key: "pending", label: "待确认", icon: <Tray size={15} /> },
  { key: "settings", label: "设置", icon: <GearSix size={15} /> },
];

/** 全局 Ctrl+K 命令面板：快捷动作 / 页面跳转 / 任务直达 / 项目与双链检索 */
export default function CommandPalette() {
  const open = useNavStore((s) => s.commandOpen);
  const setOpen = useNavStore((s) => s.setCommandOpen);
  const setPage = useNavStore((s) => s.setPage);
  const openProject = useNavStore((s) => s.openProject);
  const openTaskDetail = useNavStore((s) => s.openTaskDetail);
  const openWikiTopic = useNavStore((s) => s.openWikiTopic);
  const setQuickCaptureOpen = useNavStore((s) => s.setQuickCaptureOpen);

  const tasks = useTaskStore((s) => s.tasks);
  const projects = useTaskStore((s) => s.projects);
  const meetings = useMeetingStore((s) => s.meetings);
  const trips = useTripStore((s) => s.trips);

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: CommandItem[] = [];

    const closeAnd = (fn: () => void) => () => {
      setOpen(false);
      fn();
    };

    // 快捷动作
    const actions: CommandItem[] = [
      {
        id: "act-new",
        group: "快捷操作",
        label: "快速新建任务",
        sub: "Ctrl+N",
        icon: <Plus size={15} />,
        run: closeAnd(() => setQuickCaptureOpen(true)),
      },
      {
        id: "act-brief",
        group: "快捷操作",
        label: "复制今日速报",
        sub: "可直接粘贴至微信",
        icon: <CopySimple size={15} />,
        run: closeAnd(() => {
          void (async () => {
            try {
              const text = await api.renderTodayBrief();
              await api.copyText(text);
              showToast("今日速报已复制，可粘贴到微信", "success");
            } catch (e) {
              showToast(`生成速报失败：${String(e)}`, "error");
            }
          })();
        }),
      },
    ];
    for (const a of actions) {
      if (!q || a.label.toLowerCase().includes(q) || (a.sub ?? "").toLowerCase().includes(q)) {
        list.push(a);
      }
    }

    // 页面跳转
    for (const p of PAGE_ENTRIES) {
      if (!q || p.label.toLowerCase().includes(q)) {
        list.push({
          id: `page-${p.key}`,
          group: "页面",
          label: p.label,
          icon: p.icon,
          run: closeAnd(() => setPage(p.key)),
        });
      }
    }

    // 项目匹配
    const matchedProjects = projects.filter(
      (p) => !q || p.name.toLowerCase().includes(q),
    );
    for (const p of matchedProjects.slice(0, q ? 8 : 4)) {
      list.push({
        id: `proj-${p.id}`,
        group: "项目",
        label: p.name,
        sub: p.currentPhase || undefined,
        colorDot: p.color || "#8C857B",
        run: closeAnd(() => openProject(p.id)),
      });
    }

    // 任务匹配（仅输入关键词后展示前 10 条，保持空查询清爽）
    if (q) {
      const matchedTasks = tasks.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.projectName.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q),
      );
      for (const t of matchedTasks.slice(0, 10)) {
        list.push({
          id: `task-${t.id}`,
          group: "任务",
          label: t.title,
          sub: `${t.projectName}${t.dueDate ? ` · ${t.dueDate}` : ""}`,
          colorDot: t.projectColor || "#8C857B",
          run: closeAnd(() => openTaskDetail(t.id)),
        });
      }

      // 双链匹配
      const wikis = sortedWikiLinks(wikiLinkIndex(tasks, meetings, trips)).filter((w) =>
        w.topic.toLowerCase().includes(q),
      );
      for (const w of wikis.slice(0, 5)) {
        list.push({
          id: `wiki-${w.topic}`,
          group: "双链",
          label: `[[${w.topic}]]`,
          sub: `${w.count} 处引用`,
          icon: <LinkSimple size={14} />,
          run: closeAnd(() => openWikiTopic(w.topic)),
        });
      }
    }

    return list;
  }, [query, projects, tasks, meetings, trips, setOpen, setPage, openProject, openTaskDetail, openWikiTopic, setQuickCaptureOpen]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  // 按组渲染保持顺序
  const grouped = useMemo(() => {
    const map = new Map<string, { item: CommandItem; flatIdx: number }[]>();
    items.forEach((item, flatIdx) => {
      const arr = map.get(item.group) ?? [];
      arr.push({ item, flatIdx });
      map.set(item.group, arr);
    });
    return [...map.entries()];
  }, [items]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className="fixed inset-0 bg-[#1C1B18]/25 backdrop-blur-[2px] animate-overlay-in"
          style={{ zIndex: "var(--z-overlay)" }}
        />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[18%] w-[calc(100vw-32px)] max-w-[540px] -translate-x-1/2 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] shadow-[var(--shadow-float)] overflow-hidden animate-popover-in"
          style={{ zIndex: "var(--z-modal)" }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((i) => Math.min(i + 1, Math.max(items.length - 1, 0)));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              items[activeIndex]?.run();
            }
          }}
        >
          <DialogPrimitive.Title className="sr-only">命令面板</DialogPrimitive.Title>
          <div className="flex items-center gap-2.5 border-b border-[var(--border-divider)] px-4 py-3">
            <MagnifyingGlass size={16} className="text-[var(--text-muted)] shrink-0" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
              placeholder="搜索任务、项目、双链，或跳转页面…"
              className="w-full bg-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            <kbd className="rounded-[5px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)]">
              ESC
            </kbd>
          </div>
          <div className="max-h-[360px] overflow-y-auto p-2">
            {items.length === 0 ? (
              <p className="py-10 text-center text-[13px] text-[var(--text-muted)]">
                没有匹配的结果
              </p>
            ) : (
              grouped.map(([groupName, entries]) => (
                <div key={groupName} className="mb-2 last:mb-0">
                  <p className="px-2.5 py-1 text-[11px] font-semibold tracking-[0.06em] text-[var(--text-muted)]">
                    {groupName}
                  </p>
                  {entries.map(({ item, flatIdx }) => {
                    const active = flatIdx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setActiveIndex(flatIdx)}
                        onClick={item.run}
                        className={clsx(
                          "flex w-full items-center justify-between gap-3 rounded-[8px] px-2.5 py-2 text-left text-[13px] transition-colors cursor-pointer",
                          active
                            ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]",
                        )}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {item.colorDot ? (
                            <span
                              className="h-2.5 w-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: item.colorDot }}
                            />
                          ) : (
                            <span className={active ? "text-[var(--accent)]" : "text-[var(--text-muted)]"}>
                              {item.icon}
                            </span>
                          )}
                          <span className="truncate font-medium">{item.label}</span>
                        </div>
                        {item.sub && (
                          <span className="text-[11.5px] text-[var(--text-muted)] shrink-0 truncate max-w-[180px]">
                            {item.sub}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
