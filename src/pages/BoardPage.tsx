import { useEffect, useMemo, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useDroppable,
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
import { WarningOctagon } from "@phosphor-icons/react";
import { useNavStore, useTaskStore } from "../store";
import {
  boardColumns,
  insertedSortOrder,
  SORT_ORDER_STEP,
  taskColumn,
  type BoardColumn,
  type BoardColumnKey,
} from "../lib/board-helpers";
import { FLOW_TEMPLATES } from "../lib/flow-helpers";
import { localToday, overdueDays } from "../lib/today-groups";
import { PRIORITY_LABELS } from "../lib/task-row-meta";
import { GroupHeader } from "../components/GroupSection";
import {
  Badge,
  Button,
  ErrorBanner,
  FieldLabel,
  Input,
  Modal,
  NativeSelect,
  Tooltip,
} from "../components/ui/primitives";
import type { Task, TaskStatus } from "../api";

const COLUMN_KEYS: BoardColumnKey[] = ["todo", "in_progress", "blocked", "done"];

const COLUMN_META: Record<BoardColumnKey, { dot: string; emptyHint: string }> = {
  todo: { dot: "#A59E92", emptyHint: "拖入任务到待办" },
  in_progress: { dot: "var(--accent)", emptyHint: "拖入开始推进" },
  blocked: { dot: "var(--semantic-blocked)", emptyHint: "无阻塞任务" },
  done: { dot: "var(--semantic-done)", emptyHint: "近 7 天暂无完成" },
};

// 模块级常量：避免每次渲染重建 sensor listeners
const POINTER_ACTIVATION = { activationConstraint: { distance: 5 } };

/** 碰撞检测：指针直接命中卡片/列优先，无命中回落矩形相交 */
const boardCollisionDetection: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  return within.length > 0 ? within : rectIntersection(args);
};

function CardBody({ task, today }: { task: Task; today: string }) {
  const openTaskDetail = useNavStore((s) => s.openTaskDetail);
  const done = task.status === "done";
  const overdue = !done && task.dueDate !== null && task.dueDate < today;
  const flowSteps = task.flowTemplate ? FLOW_TEMPLATES[task.flowTemplate] : undefined;

  return (
    <div className="flex flex-col gap-2">
      {/* 顶行：项目 + 阻塞/优先级胶囊 */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="h-2 w-2 rounded-full shrink-0"
            style={{ backgroundColor: task.projectColor || "#8C857B" }}
          />
          <span className="text-[11.5px] text-[var(--text-muted)] truncate">
            {task.projectName}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {task.blocked && !done && (
            <Tooltip content={task.blockedReason ? `阻塞原因：${task.blockedReason}` : "阻塞中"}>
              <span>
                <Badge tone="blocked">阻塞</Badge>
              </span>
            </Tooltip>
          )}
          {task.priority !== "medium" && (
            <Badge tone={task.priority === "high" ? "warm" : "neutral"}>
              {PRIORITY_LABELS[task.priority]}
            </Badge>
          )}
        </div>
      </div>

      {/* 标题（点击打开右侧详情抽屉；超过 5px 位移自动切换为拖拽） */}
      <button
        type="button"
        onClick={() => openTaskDetail(task.id)}
        className="text-left cursor-pointer"
      >
        <p
          className={clsx(
            "text-[13.5px] leading-[1.45] transition-colors",
            done
              ? "text-[var(--text-muted)] line-through"
              : "text-[var(--text-primary)] font-[450] hover:text-[var(--accent)]",
          )}
        >
          {task.title}
        </p>
      </button>

      {/* 流转进度微点条 */}
      {flowSteps && (
        <div className="flex items-center gap-1">
          {flowSteps.map((_, idx) => (
            <span
              key={idx}
              className="h-1 flex-1 rounded-full"
              style={{
                backgroundColor:
                  idx + 1 <= task.flowStep ? "var(--accent)" : "var(--bg-hover)",
              }}
            />
          ))}
        </div>
      )}

      {/* 底行：日期 + 联系人缩写头像 */}
      {(task.dueDate || task.contacts.length > 0) && (
        <div className="flex items-center justify-between gap-2 pt-0.5">
          {task.dueDate ? (
            <span
              className={clsx(
                "text-[11px] font-mono tabular-nums",
                overdue
                  ? "text-[var(--semantic-overdue)] font-semibold"
                  : "text-[var(--text-muted)]",
              )}
            >
              {overdue ? `逾期 ${overdueDays(task.dueDate, today)} 天` : task.dueDate.slice(5)}
            </span>
          ) : (
            <span />
          )}
          {task.contacts.length > 0 && (
            <div className="flex items-center -space-x-1">
              {task.contacts.slice(0, 3).map((name) => (
                <Tooltip key={name} content={name}>
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-white bg-[var(--bg-subtle)] text-[10px] font-semibold text-[var(--text-secondary)]">
                    {name.slice(0, 1)}
                  </span>
                </Tooltip>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function BoardCard({ task, today }: { task: Task; today: string }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
  });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3 shadow-[var(--shadow-card)] hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-card-hover)] transition-shadow cursor-grab active:cursor-grabbing touch-none"
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.35 : 1,
      }}
    >
      <CardBody task={task} today={today} />
    </div>
  );
}

function BoardColumnView({ column, today }: { column: BoardColumn; today: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: column.key });
  const meta = COLUMN_META[column.key];
  return (
    <div className="flex flex-col min-h-0 h-full">
      <GroupHeader
        label={column.label}
        count={column.tasks.length}
        dimmed={column.key === "done"}
        accentColor={meta.dot}
        className="px-1 mb-2.5 shrink-0"
      />
      <div
        ref={setNodeRef}
        className={clsx(
          "flex-1 min-h-0 overflow-y-auto rounded-[12px] p-2 transition-all duration-150 flex flex-col gap-2 border",
          isOver
            ? "bg-[var(--accent-soft)]/55 border-[var(--accent)]/40 ring-2 ring-[var(--accent-ring)]"
            : "bg-[var(--bg-subtle)]/75 border-transparent",
        )}
      >
        <SortableContext
          items={column.tasks.map((t) => t.id)}
          strategy={verticalListSortingStrategy}
        >
          {column.tasks.map((t) => (
            <BoardCard key={t.id} task={t} today={today} />
          ))}
        </SortableContext>
        {column.tasks.length === 0 && (
          <div className="flex-1 min-h-[120px] flex items-center justify-center rounded-[9px] border border-dashed border-[var(--border-hairline)] text-[12px] text-[var(--text-muted)]">
            {meta.emptyHint}
          </div>
        )}
      </div>
    </div>
  );
}

/** 看板视图：完整保留 Phase 5 碰撞检测、整列落点与分数插入排序算法 */
export default function BoardPage() {
  const { tasks, projects, error, loadAll, updateTask, completeTask, renumberSortOrders } =
    useTaskStore();
  const [projectId, setProjectId] = useState<string>("");
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [activeWidth, setActiveWidth] = useState<number | null>(null);
  const [blockingTask, setBlockingTask] = useState<Task | null>(null);
  const [blockReason, setBlockReason] = useState("");
  const [blockSortOrder, setBlockSortOrder] = useState<number | null>(null);

  const today = useMemo(() => localToday(), []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const columns = useMemo(
    () => boardColumns(tasks, today, projectId || null),
    [tasks, today, projectId],
  );

  const sensors = useSensors(useSensor(PointerSensor, POINTER_ACTIVATION));

  const handleDragStart = (e: DragStartEvent) => {
    setActiveTask(tasks.find((t) => t.id === e.active.id) ?? null);
    setActiveWidth(e.active.rect.current.initial?.width ?? null);
  };

  const resolveTargetColumn = (e: DragEndEvent): BoardColumnKey | null => {
    const overId = e.over?.id;
    if (!overId) return null;
    if (COLUMN_KEYS.includes(overId as BoardColumnKey)) return overId as BoardColumnKey;
    const col = columns.find((c) => c.tasks.some((t) => t.id === overId));
    return col ? col.key : null;
  };

  const handleDragEnd = async (e: DragEndEvent) => {
    setActiveTask(null);
    setActiveWidth(null);
    const task = tasks.find((t) => t.id === e.active.id);
    const target = resolveTargetColumn(e);
    if (!task || !target) return;

    const overId = e.over?.id;
    const overCardId =
      overId && !COLUMN_KEYS.includes(overId as BoardColumnKey) ? String(overId) : null;
    if (overCardId === task.id) return;

    const current = taskColumn(task);
    const targetTasks = columns.find((c) => c.key === target)?.tasks ?? [];

    const emptyOrderOf = (list: Task[]) => {
      const others = list.filter((t) => t.id !== task.id);
      return others.length > 0
        ? Math.min(...others.map((t) => t.sortOrder)) - SORT_ORDER_STEP
        : task.sortOrder;
    };

    let sortOrder = insertedSortOrder(targetTasks, task.id, overCardId, emptyOrderOf(tasks));
    if (sortOrder === null) {
      await renumberSortOrders();
      const freshTasks = useTaskStore.getState().tasks;
      const freshCol = boardColumns(freshTasks, today, projectId || null).find(
        (c) => c.key === target,
      );
      sortOrder =
        insertedSortOrder(freshCol?.tasks ?? [], task.id, overCardId, emptyOrderOf(freshTasks)) ??
        task.sortOrder;
    }

    if (current === target) {
      void updateTask({ id: task.id, sortOrder });
      return;
    }
    if (target === "blocked") {
      setBlockReason(task.blockedReason);
      setBlockSortOrder(sortOrder);
      setBlockingTask(task);
    } else if (target === "done") {
      if (task.blocked) {
        void updateTask({ id: task.id, blocked: false, blockedReason: "", sortOrder }).then(() =>
          completeTask(task.id),
        );
      } else {
        void updateTask({ id: task.id, sortOrder }).then(() => completeTask(task.id));
      }
    } else {
      void updateTask({
        id: task.id,
        status: target as TaskStatus,
        blocked: false,
        blockedReason: "",
        sortOrder,
      });
    }
  };

  const handleBlockConfirm = () => {
    if (!blockingTask) return;
    void updateTask({
      id: blockingTask.id,
      blocked: true,
      blockedReason: blockReason.trim(),
      sortOrder: blockSortOrder ?? undefined,
    });
    setBlockingTask(null);
    setBlockReason("");
    setBlockSortOrder(null);
  };

  return (
    <div className="flex flex-col h-full min-h-0 px-6 py-5 gap-4">
      {/* 页头 */}
      <div className="flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-baseline gap-3">
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
            看板
          </h1>
          <span className="text-[12px] text-[var(--text-muted)]">已完成列仅显示近 7 天</span>
        </div>
        <NativeSelect
          value={projectId}
          onChange={(e) => setProjectId(e.currentTarget.value)}
          className="h-8 w-auto min-w-[140px] text-[12.5px]"
        >
          <option value="">全部项目</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </NativeSelect>
      </div>

      {error && <ErrorBanner message={`出错：${error}`} />}

      <DndContext
        sensors={sensors}
        collisionDetection={boardCollisionDetection}
        onDragStart={handleDragStart}
        onDragEnd={(e) => void handleDragEnd(e)}
        onDragCancel={() => {
          setActiveTask(null);
          setActiveWidth(null);
        }}
      >
        <div className="flex-1 min-h-0 grid grid-cols-4 gap-3.5">
          {columns.map((c) => (
            <BoardColumnView key={c.key} column={c} today={today} />
          ))}
        </div>
        <DragOverlay>
          {activeTask && (
            <div
              className="rounded-[10px] border border-[var(--accent)]/40 bg-[var(--bg-elevated)] p-3 shadow-[var(--shadow-float)] rotate-[1.5deg]"
              style={{ width: activeWidth ?? undefined }}
            >
              <CardBody task={activeTask} today={today} />
            </div>
          )}
        </DragOverlay>
      </DndContext>

      {/* 置阻原因弹窗 */}
      <Modal
        open={blockingTask !== null}
        onClose={() => setBlockingTask(null)}
        title={
          <span className="inline-flex items-center gap-1.5">
            <WarningOctagon size={16} className="text-[var(--semantic-blocked)]" />
            标记为阻塞中
          </span>
        }
        size="sm"
      >
        <div className="flex flex-col gap-3.5">
          <p className="text-[13px] text-[var(--text-secondary)] line-clamp-2">
            {blockingTask?.title}
          </p>
          <FieldLabel label="阻塞原因（可留空）">
            <Input
              placeholder="如：等张工回复基础图"
              value={blockReason}
              onChange={(e) => setBlockReason(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) handleBlockConfirm();
              }}
            />
          </FieldLabel>
          <div className="flex items-center justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={() => setBlockingTask(null)}>
              取消
            </Button>
            <Button variant="primary" onClick={handleBlockConfirm}>
              确认置阻
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
