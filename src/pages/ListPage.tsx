import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import clsx from "clsx";
import {
  DotsSixVertical,
  FunnelSimple,
  ListBullets,
  LockSimple,
  MagnifyingGlass,
  X,
} from "@phosphor-icons/react";
import { useTaskStore } from "../store";
import {
  filterListTasks,
  groupListTasks,
  STATUS_LABELS,
  type ListFilter,
  type ListGroupBy,
  type TimeRange,
} from "../lib/list-helpers";
import { insertedSortOrder } from "../lib/board-helpers";
import { localToday } from "../lib/today-groups";
import TaskRow from "../components/TaskRow";
import { GroupSection } from "../components/GroupSection";
import {
  Button,
  EmptyState,
  ErrorBanner,
  NativeSelect,
  SegmentedControl,
  Tooltip,
} from "../components/ui/primitives";
import { api, type ListSortMode, type Priority, type Task, type TaskStatus } from "../api";

/** 碰撞检测：指针直接命中优先，无命中回落矩形相交 */
const listCollisionDetection: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  return within.length > 0 ? within : rectIntersection(args);
};

/** 手动排序区仅含未完成（已完成/已取消沉底不参与拖动） */
const sortableInManual = (t: Task) => t.status !== "done" && t.status !== "cancelled";

/** 模块级常量：避免每次渲染重建 sensor 击穿 TaskRow memo */
const POINTER_ACTIVATION = { activationConstraint: { distance: 5 } };

const SortableListRow = memo(function SortableListRow({
  task,
  today,
  highlight,
}: {
  task: Task;
  today: string;
  highlight: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
  });
  const dragHandle = useMemo(
    () => (
      <span
        {...attributes}
        {...listeners}
        title="拖动排序"
        className="inline-flex h-5 w-4 items-center justify-center text-[var(--text-muted)]/60 hover:text-[var(--text-secondary)] cursor-grab active:cursor-grabbing select-none touch-none"
      >
        <DotsSixVertical size={14} weight="bold" />
      </span>
    ),
    [attributes, listeners],
  );
  return (
    <div
      ref={setNodeRef}
      id={`task-row-${task.id}`}
      className={clsx(
        "rounded-[7px] transition-colors",
        highlight && "bg-[var(--accent-soft)]/80 -mx-2 px-2",
      )}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.35 : 1,
      }}
    >
      <TaskRow task={task} today={today} dragHandle={dragHandle} />
    </div>
  );
});

const GROUP_ACCENT: Record<string, string> = {
  in_progress: "var(--accent)",
  todo: "#A59E92",
  done: "var(--semantic-done)",
  cancelled: "#C7C1B6",
};

/** 列表视图：紧凑筛选胶囊条 + 排序/分组切换 + 分组内手动拖拽 */
export default function ListPage() {
  const {
    tasks,
    projects,
    loading,
    error,
    loadAll,
    focusTaskId,
    clearFocusTask,
    updateTask,
    renumberSortOrders,
  } = useTaskStore();

  const [projectId, setProjectId] = useState<string>("");
  const [status, setStatus] = useState<string>("");
  const [priority, setPriority] = useState<string>("");
  const [timeRange, setTimeRange] = useState<TimeRange>("all");
  const [groupBy, setGroupBy] = useState<ListGroupBy>("status");
  const [sortMode, setSortMode] = useState<ListSortMode>("manual");
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [activeWidth, setActiveWidth] = useState<number | null>(null);
  const [keyword, setKeyword] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const today = useMemo(() => localToday(), []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    api
      .getListSortMode()
      .then(setSortMode)
      .catch(() => {});
  }, []);

  const changeSortMode = (mode: ListSortMode) => {
    const prev = sortMode;
    setSortMode(mode);
    api.setListSortMode(mode).catch(() => setSortMode(prev));
  };

  // 消费定位信号
  useEffect(() => {
    if (!focusTaskId) return;
    if (!tasks.some((t) => t.id === focusTaskId)) return;
    clearFocusTask();
    setProjectId("");
    setStatus("");
    setPriority("");
    setTimeRange("all");
    setKeyword("");
    setHighlightId(focusTaskId);
    window.setTimeout(() => {
      document.getElementById(`task-row-${focusTaskId}`)?.scrollIntoView({ block: "center" });
    }, 0);
  }, [focusTaskId, tasks, clearFocusTask]);

  useEffect(() => {
    if (!highlightId) return;
    const timer = window.setTimeout(() => setHighlightId(null), 2000);
    return () => window.clearTimeout(timer);
  }, [highlightId]);

  // 应用内 Ctrl+F 聚焦搜索框
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const filter: ListFilter = useMemo(
    () => ({
      projectId: projectId || null,
      status: (status || null) as TaskStatus | null,
      priority: (priority || null) as Priority | null,
      timeRange,
      keyword,
    }),
    [projectId, status, priority, timeRange, keyword],
  );

  const groups = useMemo(
    () => groupListTasks(filterListTasks(tasks, filter, today), groupBy, sortMode),
    [tasks, filter, today, groupBy, sortMode],
  );
  const shownCount = useMemo(() => groups.reduce((n, g) => n + g.tasks.length, 0), [groups]);

  const filterActive =
    projectId !== "" ||
    status !== "" ||
    priority !== "" ||
    timeRange !== "all" ||
    keyword.trim() !== "";
  const dragEnabled = sortMode === "manual" && !filterActive;

  const clearFilters = () => {
    setProjectId("");
    setStatus("");
    setPriority("");
    setTimeRange("all");
    setKeyword("");
  };

  const sensors = useSensors(useSensor(PointerSensor, POINTER_ACTIVATION));

  const handleDragStart = (e: DragStartEvent) => {
    setActiveTask(tasks.find((t) => t.id === e.active.id) ?? null);
    setActiveWidth(e.active.rect.current.initial?.width ?? null);
  };

  const handleDragEnd = async (e: DragEndEvent) => {
    setActiveTask(null);
    setActiveWidth(null);
    const task = tasks.find((t) => t.id === e.active.id);
    const overId = e.over?.id ? String(e.over.id) : null;
    if (!task || !overId || overId === task.id) return;
    const group = groups.find((g) => g.tasks.some((t) => t.id === overId));
    if (!group || !group.tasks.some((t) => t.id === task.id)) return;
    const sortables = group.tasks.filter(sortableInManual);
    if (!sortables.some((t) => t.id === overId)) return;

    let sortOrder = insertedSortOrder(sortables, task.id, overId);
    if (sortOrder === null) {
      await renumberSortOrders();
      const freshGroups = groupListTasks(
        filterListTasks(useTaskStore.getState().tasks, filter, today),
        groupBy,
        sortMode,
      );
      const freshSortables = (freshGroups.find((g) => g.key === group.key)?.tasks ?? []).filter(
        sortableInManual,
      );
      sortOrder = insertedSortOrder(freshSortables, task.id, overId) ?? task.sortOrder;
    }
    void updateTask({ id: task.id, sortOrder });
  };

  const listContent = (
    <div className="flex flex-col gap-4 pb-6">
      {groups.map((g) => {
        const sortableIds = new Set(g.tasks.filter(sortableInManual).map((t) => t.id));
        const rows = g.tasks.map((t) =>
          dragEnabled && sortableIds.has(t.id) ? (
            <SortableListRow key={t.id} task={t} today={today} highlight={highlightId === t.id} />
          ) : (
            <div
              key={t.id}
              id={`task-row-${t.id}`}
              className={clsx(
                "rounded-[7px] transition-colors",
                highlightId === t.id && "bg-[var(--accent-soft)]/80 -mx-2 px-2",
              )}
            >
              <TaskRow task={t} today={today} />
            </div>
          ),
        );
        return (
          <GroupSection
            key={g.key}
            label={g.label}
            count={g.tasks.length}
            dimmed={g.key === "done" || g.key === "cancelled"}
            accentColor={groupBy === "status" ? GROUP_ACCENT[g.key] : undefined}
          >
            {dragEnabled ? (
              <SortableContext items={[...sortableIds]} strategy={verticalListSortingStrategy}>
                {rows}
              </SortableContext>
            ) : (
              rows
            )}
          </GroupSection>
        );
      })}
    </div>
  );

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1060px] px-7 py-6 flex flex-col gap-4">
        {/* 页头 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
              列表
            </h1>
            <span className="text-[12.5px] text-[var(--text-muted)] tabular-nums">
              共 {shownCount} 条
            </span>
          </div>
          <div className="flex items-center gap-2">
            <SegmentedControl
              value={sortMode}
              onChange={changeSortMode}
              ariaLabel="排序方式"
              options={[
                { value: "manual", label: "手动" },
                { value: "dueDate", label: "截止日" },
                { value: "priority", label: "优先级" },
              ]}
            />
            <SegmentedControl
              value={groupBy}
              onChange={setGroupBy}
              ariaLabel="分组方式"
              options={[
                { value: "status", label: "按状态" },
                { value: "project", label: "按项目" },
              ]}
            />
          </div>
        </div>

        {/* 紧凑筛选工具栏 */}
        <div className="flex flex-wrap items-center gap-2 rounded-[11px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3 py-2 shadow-[var(--shadow-card)]">
          <div className="relative flex-1 min-w-[180px] max-w-[260px]">
            <MagnifyingGlass
              size={14}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
            />
            <input
              ref={searchRef}
              value={keyword}
              onChange={(e) => setKeyword(e.currentTarget.value)}
              placeholder="搜索标题或备注 (Ctrl+F)"
              className="h-7.5 w-full rounded-[7px] bg-[var(--bg-subtle)] pl-8 pr-2.5 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--bg-elevated)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)] transition-colors"
            />
          </div>
          <div className="h-4 w-px bg-[var(--border-hairline)]" />
          <NativeSelect
            value={projectId}
            onChange={(e) => setProjectId(e.currentTarget.value)}
            className="h-7.5 w-auto min-w-[110px] text-[12.5px]"
          >
            <option value="">全部项目</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            value={status}
            onChange={(e) => setStatus(e.currentTarget.value)}
            className="h-7.5 w-auto min-w-[100px] text-[12.5px]"
          >
            <option value="">全部状态</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            value={priority}
            onChange={(e) => setPriority(e.currentTarget.value)}
            className="h-7.5 w-auto min-w-[96px] text-[12.5px]"
          >
            <option value="">全部优先级</option>
            <option value="high">高</option>
            <option value="medium">中</option>
            <option value="low">低</option>
          </NativeSelect>
          <NativeSelect
            value={timeRange}
            onChange={(e) => setTimeRange(e.currentTarget.value as TimeRange)}
            className="h-7.5 w-auto min-w-[96px] text-[12.5px]"
          >
            <option value="all">全部时间</option>
            <option value="week">本周</option>
            <option value="month">本月</option>
          </NativeSelect>
          <div className="ml-auto flex items-center gap-1.5">
            {filterActive && (
              <>
                <Tooltip content="筛选激活时已暂停手动拖拽排序，避免顺序错乱">
                  <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--bg-subtle)] px-2 py-1 text-[11px] text-[var(--text-muted)]">
                    <LockSimple size={12} />
                    已锁定排序
                  </span>
                </Tooltip>
                <Button size="xs" variant="ghost" onClick={clearFilters}>
                  <X size={12} />
                  <span>清空</span>
                </Button>
              </>
            )}
          </div>
        </div>

        {error && <ErrorBanner message={`出错：${error}`} />}

        {!loading && groups.length === 0 && (
          <EmptyState
            icon={filterActive ? <FunnelSimple size={22} /> : <ListBullets size={22} />}
            title="当前筛选条件下没有任务"
            action={
              filterActive ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  清空筛选条件
                </Button>
              ) : undefined
            }
          />
        )}

        {groups.length > 0 &&
          (dragEnabled ? (
            <DndContext
              sensors={sensors}
              collisionDetection={listCollisionDetection}
              onDragStart={handleDragStart}
              onDragEnd={(e) => void handleDragEnd(e)}
              onDragCancel={() => {
                setActiveTask(null);
                setActiveWidth(null);
              }}
            >
              {listContent}
              <DragOverlay>
                {activeTask && (
                  <div
                    className="rounded-[10px] border border-[var(--accent)]/40 bg-[var(--bg-elevated)] px-3.5 py-2.5 shadow-[var(--shadow-float)] rotate-[1deg]"
                    style={{ width: activeWidth ?? undefined }}
                  >
                    <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                      {activeTask.title}
                    </p>
                  </div>
                )}
              </DragOverlay>
            </DndContext>
          ) : (
            listContent
          ))}
      </div>
    </div>
  );
}
