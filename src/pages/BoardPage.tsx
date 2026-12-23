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
import {
  Badge,
  Box,
  Button,
  ColorSwatch,
  Group,
  Modal,
  Paper,
  ScrollArea,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
  Tooltip,
} from "@mantine/core";
import { useTaskStore } from "../store";
import {
  boardColumns,
  insertedSortOrder,
  SORT_ORDER_STEP,
  taskColumn,
  type BoardColumn,
  type BoardColumnKey,
} from "../lib/board-helpers";
import { localToday, overdueDays } from "../lib/today-groups";
import { PRIORITY_LABELS } from "../lib/task-row-meta";
import { GroupHeader } from "../components/GroupSection";
import type { Task, TaskStatus } from "../api";

const COLUMN_KEYS: BoardColumnKey[] = ["todo", "in_progress", "blocked", "done"];

// 模块级常量：useSensor 的 options 引用必须稳定，否则每次渲染重建所有 listeners
const POINTER_ACTIVATION = { activationConstraint: { distance: 5 } };

/**
 * Phase 5 · A 卡 F1：碰撞检测——优先指针直接命中的卡片/列
 * （治长列 IoU 漂移），无命中时回落矩形相交（治列头/列间隙死区）。
 * 参照 dnd-kit 官方多容器示例；不用 closestCenter（嵌套容器下大容器系统性输）。
 */
const boardCollisionDetection: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  return within.length > 0 ? within : rectIntersection(args);
};

function CardBody({ task, today }: { task: Task; today: string }) {
  const done = task.status === "done";
  const overdue = !done && task.dueDate !== null && task.dueDate < today;
  return (
    <>
      <Group gap={6} wrap="nowrap">
        <ColorSwatch color={task.projectColor || "#868e96"} size={12} />
        <Text size="xs" c="dimmed" truncate>
          {task.projectName}
        </Text>
        {task.blocked && !done && (
          <Tooltip
            label={task.blockedReason ? `阻塞原因：${task.blockedReason}` : "阻塞中"}
            withArrow
          >
            <Badge size="sm" color="red" ml="auto">
              阻塞
            </Badge>
          </Tooltip>
        )}
        {task.priority !== "medium" && (
          <Badge size="sm" variant="light" color={task.priority === "high" ? "red" : "gray"} ml={task.blocked && !done ? 0 : "auto"}>
            {PRIORITY_LABELS[task.priority]}
          </Badge>
        )}
      </Group>
      <Text size="sm" mt={4} td={done ? "line-through" : undefined} c={done ? "dimmed" : undefined}>
        {task.title}
      </Text>
      {task.dueDate && (
        <Text size="xs" c={overdue ? "red" : "dimmed"} mt={4}>
          {overdue ? `逾期 ${overdueDays(task.dueDate, today)} 天 · ` : ""}截止 {task.dueDate}
        </Text>
      )}
    </>
  );
}

function BoardCard({ task, today }: { task: Task; today: string }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: task.id });
  return (
    <Paper
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      withBorder
      p="xs"
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.4 : 1,
        cursor: "grab",
      }}
    >
      <CardBody task={task} today={today} />
    </Paper>
  );
}

function BoardColumnView({
  column,
  today,
}: {
  column: BoardColumn;
  today: string;
}) {
  // Phase 5 · A 卡 F2：droppable 挂 ScrollArea（整个可视列高），空列整列可放
  const { setNodeRef, isOver } = useDroppable({ id: column.key });
  return (
    <Stack gap="xs">
      <GroupHeader label={column.label} count={column.tasks.length} dimmed={column.key === "done"} />
      <ScrollArea
        ref={setNodeRef}
        h="calc(100vh - 160px)"
        style={(theme) => ({
          backgroundColor: isOver ? theme.colors.gray[1] : theme.colors.gray[0],
          borderRadius: theme.radius.sm,
        })}
      >
        <Stack gap="xs" p="xs">
          <SortableContext
            items={column.tasks.map((t) => t.id)}
            strategy={verticalListSortingStrategy}
          >
            {column.tasks.map((t) => (
              <BoardCard key={t.id} task={t} today={today} />
            ))}
          </SortableContext>
        </Stack>
      </ScrollArea>
    </Stack>
  );
}

/** P2 卡 3：看板视图。分列/过滤逻辑在 src/lib/board-helpers.ts，拖拽用 @dnd-kit。 */
export default function BoardPage() {
  const { tasks, projects, loading, error, loadAll, updateTask, completeTask, renumberSortOrders } =
    useTaskStore();
  const [projectId, setProjectId] = useState<string | null>(null);
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  // Phase 5 · A 卡 F3：DragOverlay 宽度对齐被拖卡片实际宽度
  const [activeWidth, setActiveWidth] = useState<number | null>(null);
  // P2.5 卡 3：拖入阻塞列时弹小窗填原因（可留空）
  const [blockingTask, setBlockingTask] = useState<Task | null>(null);
  const [blockReason, setBlockReason] = useState("");
  // Phase 5 · A 卡：拖入阻塞列的落点序号，确认置阻时一并落盘
  const [blockSortOrder, setBlockSortOrder] = useState<number | null>(null);

  const today = useMemo(() => localToday(), []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const columns = useMemo(
    () => boardColumns(tasks, today, projectId),
    [tasks, today, projectId],
  );

  // 5px 位移才触发拖拽，避免轻微鼠标抖动误拖
  // options 必须是稳定引用：内联字面量会让 useSensor 每次渲染重建 listeners（同 ListPage 的 POINTER_ACTIVATION）
  const sensors = useSensors(
    useSensor(PointerSensor, POINTER_ACTIVATION),
  );

  const handleDragStart = (e: DragStartEvent) => {
    setActiveTask(tasks.find((t) => t.id === e.active.id) ?? null);
    setActiveWidth(e.active.rect.current.initial?.width ?? null);
  };

  /** 落点解析：落在列空白处 over.id = 列 key；落在卡片上则取该卡所在列 */
  const resolveTargetColumn = (e: DragEndEvent): BoardColumnKey | null => {
    const overId = e.over?.id;
    if (!overId) return null;
    if (COLUMN_KEYS.includes(overId as BoardColumnKey)) return overId as BoardColumnKey;
    const col = columns.find((c) => c.tasks.some((t) => t.id === overId));
    return col ? col.key : null;
  };

  /**
   * Phase 5 · A 卡 F4：落点解析 + 列内手动排序。
   * over.id 是卡片时计算插入序号；同列拖动仅改序号（不再早退）；
   * 跨列 = 改 status + 目标列序号。间隙过小时先全表重编号再重算。
   */
  const handleDragEnd = async (e: DragEndEvent) => {
    setActiveTask(null);
    setActiveWidth(null);
    const task = tasks.find((t) => t.id === e.active.id);
    const target = resolveTargetColumn(e);
    if (!task || !target) return;
    // 落点是卡片（而非列空白）时取其 id；落在自己身上 = 无操作
    const overId = e.over?.id;
    const overCardId =
      overId && !COLUMN_KEYS.includes(overId as BoardColumnKey) ? String(overId) : null;
    if (overCardId === task.id) return;
    // P2.5 卡 3：当前列按 taskColumn 判定（阻塞中的未完成任务在阻塞列）
    const current = taskColumn(task);
    const targetTasks = columns.find((c) => c.key === target)?.tasks ?? [];

    // 空列落点：对齐新任务口径取全局 MIN(sortOrder) - 1000
    //（不留 helper 默认 0 硬撞迁移初值）；全表只剩被拖任务时保持原值
    const emptyOrderOf = (list: Task[]) => {
      const others = list.filter((t) => t.id !== task.id);
      return others.length > 0
        ? Math.min(...others.map((t) => t.sortOrder)) - SORT_ORDER_STEP
        : task.sortOrder;
    };
    let sortOrder = insertedSortOrder(targetTasks, task.id, overCardId, emptyOrderOf(tasks));
    if (sortOrder === null) {
      // 相邻间隙耗尽：全表按 1000 步长重编号后用刷新后的数据重算
      await renumberSortOrders();
      const freshTasks = useTaskStore.getState().tasks;
      const freshCol = boardColumns(freshTasks, today, projectId).find(
        (c) => c.key === target,
      );
      sortOrder =
        insertedSortOrder(freshCol?.tasks ?? [], task.id, overCardId, emptyOrderOf(freshTasks)) ??
        task.sortOrder;
    }

    if (current === target) {
      // 同列拖动：仅更新序号，状态/阻塞标记不动
      void updateTask({ id: task.id, sortOrder });
      return;
    }
    if (target === "blocked") {
      // 拖入阻塞列：先弹小窗选填原因，确认后才置阻（落点序号随确认一并落盘）
      setBlockReason(task.blockedReason);
      setBlockSortOrder(sortOrder);
      setBlockingTask(task);
    } else if (target === "done") {
      // 落入已完成列走 complete_task（写完成日）；从阻塞列拖入先清阻塞标记
      if (task.blocked) {
        void updateTask({ id: task.id, blocked: false, blockedReason: "", sortOrder }).then(() =>
          completeTask(task.id),
        );
      } else {
        void updateTask({ id: task.id, sortOrder }).then(() => completeTask(task.id));
      }
    } else {
      // 待办/进行中互拖、已完成拖回、阻塞拖出：一律清阻塞标记
      void updateTask({
        id: task.id,
        status: target as TaskStatus,
        blocked: false,
        blockedReason: "",
        sortOrder,
      });
    }
  };

  /** 置阻确认：原因可留空 */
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
    <Box h="100vh" p="md">
      <Group mb="md" justify="space-between">
        <Title order={3}>看板</Title>
        <Group gap="xs">
          <Text size="xs" c="dimmed">
            已完成列只显示近 7 天
          </Text>
          <Select
            size="xs"
            placeholder="全部项目"
            clearable
            value={projectId}
            onChange={setProjectId}
            data={projects.map((p) => ({ value: p.id, label: p.name }))}
          />
        </Group>
      </Group>
      {error && <Text c="red">出错：{error}</Text>}
      {loading && <Text c="dimmed">加载中…</Text>}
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
        <SimpleGrid cols={4} spacing="md">
          {columns.map((c) => (
            <BoardColumnView key={c.key} column={c} today={today} />
          ))}
        </SimpleGrid>
        <DragOverlay>
          {activeTask && (
            <Paper
              withBorder
              p="xs"
              shadow="md"
              style={{ width: activeWidth ?? undefined }}
            >
              <CardBody task={activeTask} today={today} />
            </Paper>
          )}
        </DragOverlay>
      </DndContext>
      {/* P2.5 卡 3：拖入阻塞列的小弹窗（原因选填，可留空直接确认） */}
      <Modal
        opened={blockingTask !== null}
        onClose={() => setBlockingTask(null)}
        title="标记为阻塞中"
        centered
        size="sm"
      >
        <Stack gap="sm">
          <Text size="sm" c="dimmed" lineClamp={2}>
            {blockingTask?.title}
          </Text>
          <TextInput
            label="阻塞原因（可留空）"
            placeholder="如：等张工回复"
            value={blockReason}
            onChange={(e) => setBlockReason(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) handleBlockConfirm();
            }}
          />
          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={() => setBlockingTask(null)}>
              取消
            </Button>
            <Button color="red" onClick={handleBlockConfirm}>
              确认置阻
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Box>
  );
}
