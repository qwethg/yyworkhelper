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
import {
  Box,
  Group,
  Paper,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useHotkeys } from "@mantine/hooks";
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
import { api, type ListSortMode, type Priority, type Task, type TaskStatus } from "../api";

/** Phase 5 · B 卡：碰撞检测同看板——指针直接命中优先，无命中回落矩形相交 */
const listCollisionDetection: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  return within.length > 0 ? within : rectIntersection(args);
};

/** 手动排序区只含未完成（todo/in_progress，含阻塞）；已完成/已取消沉底不参与拖动 */
const sortableInManual = (t: Task) => t.status !== "done" && t.status !== "cancelled";

/**
 * 5px 位移才触发拖拽（同看板）。options 必须是模块级常量：
 * useSensor 以 [sensor, options] 做 useMemo 依赖，内联对象会让每次 ListPage 渲染
 * 都重建 sensor → activators → 全部 200 行的 listeners 引用全变，击穿 TaskRow 的 memo。
 */
const POINTER_ACTIVATION = { activationConstraint: { distance: 5 } };

/**
 * Phase 5 · B 卡：手动排序模式下的可拖动行（拖动手柄在 TaskRow 内，行体随动）。
 * memo + useMemo 手柄：拖拽开始时 DndContext 内部状态变化会让所有 useSortable 行重渲染
 * （约 200 行），这里把重渲染成本限制在轻量 Box 上，TaskRow 靠 memo 跳过；
 * 手柄元素若不 useMemo，每次渲染都是新元素，TaskRow 的 memo 会永远失效。
 */
const SortableListRow = memo(function SortableListRow({
  task,
  today,
  highlight,
}: {
  task: Task;
  today: string;
  highlight: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: task.id });
  // attributes/listeners 由 dnd-kit 内部 useMemo，引用稳定
  const dragHandle = useMemo(
    () => (
      <Text
        size="sm"
        c="dimmed"
        {...attributes}
        {...listeners}
        style={{ cursor: "grab", userSelect: "none", touchAction: "none" }}
      >
        ⠿
      </Text>
    ),
    [attributes, listeners],
  );
  return (
    <Box
      ref={setNodeRef}
      id={`task-row-${task.id}`}
      bg={highlight ? "teal.0" : undefined}
      style={{
        borderRadius: "var(--mantine-radius-sm)",
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.4 : 1,
      }}
    >
      <TaskRow task={task} today={today} dragHandle={dragHandle} />
    </Box>
  );
});

/** P2 卡 1：列表视图——全部任务（含历史已完成），分组/筛选逻辑在 src/lib/list-helpers.ts。 */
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
  const [projectId, setProjectId] = useState<string | null>(null);
  const [status, setStatus] = useState<TaskStatus | null>(null);
  const [priority, setPriority] = useState<Priority | null>(null);
  const [timeRange, setTimeRange] = useState<TimeRange>("all");
  const [groupBy, setGroupBy] = useState<ListGroupBy>("status");
  // Phase 5 · B 卡：排序方式（手动/截止日/优先级），持久化到 settings 表，默认手动
  const [sortMode, setSortMode] = useState<ListSortMode>("manual");
  // Phase 5 · B 卡：拖拽中的任务（DragOverlay 用）
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [activeWidth, setActiveWidth] = useState<number | null>(null);
  // P2.5 卡 2：关键词搜索（标题/备注模糊匹配，与筛选条叠加）
  const [keyword, setKeyword] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  // 会议弹窗点击关联任务跳入时短暂高亮目标任务行
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const today = useMemo(() => localToday(), []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Phase 5 · B 卡：读持久化的排序方式；失败按默认"手动"，不阻断页面
  useEffect(() => {
    api
      .getListSortMode()
      .then(setSortMode)
      .catch(() => {});
  }, []);

  /** 切换排序方式：先乐观更新，写库失败回滚（同 AiSettings 开关模式） */
  const changeSortMode = (mode: ListSortMode) => {
    const prev = sortMode;
    setSortMode(mode);
    api.setListSortMode(mode).catch(() => setSortMode(prev));
  };

  // 消费任务定位信号：任务可能还没加载完，等它出现在 tasks 里再处理；
  // 清掉全部筛选确保目标行可见，重渲染后滚动定位并短暂高亮
  useEffect(() => {
    if (!focusTaskId) return;
    if (!tasks.some((t) => t.id === focusTaskId)) return;
    clearFocusTask();
    setProjectId(null);
    setStatus(null);
    setPriority(null);
    setTimeRange("all");
    setKeyword("");
    setHighlightId(focusTaskId);
    setTimeout(() => {
      document.getElementById(`task-row-${focusTaskId}`)?.scrollIntoView({ block: "center" });
    }, 0);
  }, [focusTaskId, tasks, clearFocusTask]);

  // 高亮 2 秒后自动消退（独立 effect，避免 tasks 变化打断计时）
  useEffect(() => {
    if (!highlightId) return;
    const timer = setTimeout(() => setHighlightId(null), 2000);
    return () => clearTimeout(timer);
  }, [highlightId]);

  // P2.5 卡 2：应用内 Ctrl+F 聚焦搜索框（同今日页 Ctrl+N 模式）
  useHotkeys([
    [
      "ctrl+f",
      (e) => {
        e.preventDefault();
        searchRef.current?.focus();
      },
    ],
  ]);

  const filter: ListFilter = useMemo(
    () => ({ projectId, status, priority, timeRange, keyword }),
    [projectId, status, priority, timeRange, keyword],
  );
  const groups = useMemo(
    () => groupListTasks(filterListTasks(tasks, filter, today), groupBy, sortMode),
    [tasks, filter, today, groupBy, sortMode],
  );
  const shownCount = useMemo(
    () => groups.reduce((n, g) => n + g.tasks.length, 0),
    [groups],
  );

  // Phase 5 · B 卡：有筛选/关键词激活时禁拖（筛选后排序语义混乱）；
  // 仅手动模式可拖，"截止日/优先级"为固定规则排序
  const filterActive =
    projectId !== null ||
    status !== null ||
    priority !== null ||
    timeRange !== "all" ||
    keyword.trim() !== "";
  const dragEnabled = sortMode === "manual" && !filterActive;

  // 5px 位移才触发拖拽，避免轻微鼠标抖动误拖（同看板）
  const sensors = useSensors(useSensor(PointerSensor, POINTER_ACTIVATION));

  const handleDragStart = (e: DragStartEvent) => {
    setActiveTask(tasks.find((t) => t.id === e.active.id) ?? null);
    setActiveWidth(e.active.rect.current.initial?.width ?? null);
  };

  /**
   * Phase 5 · B 卡：落点解析。只允许同分组内拖动（每组一个 SortableContext，
   * 跨组落点直接无效）；落点须是未完成行（已完成/取消沉底区不参与）。
   * 间隙耗尽时全表重编号后用刷新数据重算（同看板 handleDragEnd 模式）。
   */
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
      const freshSortables = (
        freshGroups.find((g) => g.key === group.key)?.tasks ?? []
      ).filter(sortableInManual);
      sortOrder = insertedSortOrder(freshSortables, task.id, overId) ?? task.sortOrder;
    }
    void updateTask({ id: task.id, sortOrder });
  };

  return (
    <ScrollArea h="100vh" p="md">
      <Group mb="md" justify="space-between">
        <Group>
          <Title order={3}>列表</Title>
          <Text size="sm" c="dimmed">
            共 {shownCount} 条
          </Text>
        </Group>
        <Group gap="xs">
          <SegmentedControl
            size="xs"
            value={sortMode}
            onChange={(v) => changeSortMode(v as ListSortMode)}
            data={[
              { value: "manual", label: "手动" },
              { value: "dueDate", label: "截止日" },
              { value: "priority", label: "优先级" },
            ]}
          />
          <SegmentedControl
            size="xs"
            value={groupBy}
            onChange={(v) => setGroupBy(v as ListGroupBy)}
            data={[
              { value: "status", label: "按状态分组" },
              { value: "project", label: "按项目分组" },
            ]}
          />
        </Group>
      </Group>
      <Group mb="md" gap="xs">
        <TextInput
          ref={searchRef}
          size="xs"
          placeholder="搜索标题/备注（Ctrl+F）"
          value={keyword}
          onChange={(e) => setKeyword(e.currentTarget.value)}
          style={{ width: 200 }}
        />
        <Select
          size="xs"
          placeholder="全部项目"
          clearable
          value={projectId}
          onChange={setProjectId}
          data={projects.map((p) => ({ value: p.id, label: p.name }))}
        />
        <Select
          size="xs"
          placeholder="全部状态"
          clearable
          value={status}
          onChange={(v) => setStatus(v as TaskStatus | null)}
          data={Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label }))}
        />
        <Select
          size="xs"
          placeholder="全部优先级"
          clearable
          value={priority}
          onChange={(v) => setPriority(v as Priority | null)}
          data={[
            { value: "high", label: "高" },
            { value: "medium", label: "中" },
            { value: "low", label: "低" },
          ]}
        />
        <Select
          size="xs"
          value={timeRange}
          onChange={(v) => setTimeRange((v as TimeRange) ?? "all")}
          data={[
            { value: "all", label: "全部时间" },
            { value: "week", label: "本周" },
            { value: "month", label: "本月" },
          ]}
        />
      </Group>
      {error && <Text c="red">出错：{error}</Text>}
      {loading && <Text c="dimmed">加载中…</Text>}
      {!loading && groups.length === 0 && (
        <Text c="dimmed" size="sm">
          当前筛选条件下没有任务。
        </Text>
      )}
      {(() => {
        const listContent = (
          <Stack gap="lg">
            {groups.map((g) => {
              // 手动排序区只含未完成；已完成/已取消沉底行不挂拖拽
              const sortableIds = new Set(
                g.tasks.filter(sortableInManual).map((t) => t.id),
              );
              const rows = g.tasks.map((t) =>
                dragEnabled && sortableIds.has(t.id) ? (
                  <SortableListRow
                    key={t.id}
                    task={t}
                    today={today}
                    highlight={highlightId === t.id}
                  />
                ) : (
                  <Box
                    key={t.id}
                    id={`task-row-${t.id}`}
                    bg={highlightId === t.id ? "teal.0" : undefined}
                    style={{ borderRadius: "var(--mantine-radius-sm)" }}
                  >
                    <TaskRow task={t} today={today} />
                  </Box>
                ),
              );
              return (
                <GroupSection key={g.key} label={g.label} count={g.tasks.length}>
                  {dragEnabled ? (
                    <SortableContext
                      items={[...sortableIds]}
                      strategy={verticalListSortingStrategy}
                    >
                      {rows}
                    </SortableContext>
                  ) : (
                    rows
                  )}
                </GroupSection>
              );
            })}
          </Stack>
        );
        // 禁拖时（非手动模式或有筛选/关键词）不挂 DndContext，行不显示手柄
        if (!dragEnabled) return listContent;
        return (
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
                <Paper
                  withBorder
                  p="xs"
                  shadow="md"
                  style={{ width: activeWidth ?? undefined }}
                >
                  <Text size="sm">{activeTask.title}</Text>
                </Paper>
              )}
            </DragOverlay>
          </DndContext>
        );
      })()}
    </ScrollArea>
  );
}
