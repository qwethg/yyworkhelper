import { useState } from "react";
import {
  closestCenter,
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Alert,
  Box,
  Button,
  ColorSwatch,
  Group,
  Modal,
  Paper,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { useTaskStore } from "../store";

/** Phase 5 · C 卡：标签管理（设置页页签）。阶段/类型/项目三维度统一管理：
 * 新增、重命名（级联 tasks）、删除（有引用强制转移，语义 c）、拖动排序（阶段顺序 = 项目阶段推进链）。
 * 排序落盘为整表按 1000 步长重排（量小，不做分数插入）。 */

interface TagRowData {
  /** 行 id（dnd 用；项目为原 id，词表项为 String(id)） */
  id: string;
  name: string;
  color?: string;
  /** 删除转移时下拉选项的 value（词表项 = name；项目 = id） */
  transferValue: string;
}

interface TagGroupProps {
  title: string;
  hint?: string;
  items: TagRowData[];
  onCreate: (name: string) => Promise<unknown>;
  onRename: (id: string, newName: string) => Promise<unknown>;
  /** 删除语义 c：有引用且未带 transferValue 时 Rust 报错（附引用数），组件转移后重试 */
  onDelete: (id: string, transferValue?: string) => Promise<void>;
  onReorder: (ids: string[]) => Promise<void>;
}

function SortableTagRow({
  row,
  onRenameClick,
  onDeleteClick,
}: {
  row: TagRowData;
  onRenameClick: () => void;
  onDeleteClick: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: row.id });
  return (
    <Paper
      ref={setNodeRef}
      withBorder
      px="xs"
      py={4}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.4 : 1,
      }}
    >
      <Group gap="xs" wrap="nowrap">
        <Text
          size="sm"
          c="dimmed"
          {...attributes}
          {...listeners}
          style={{ cursor: "grab", userSelect: "none", touchAction: "none" }}
        >
          ⠿
        </Text>
        {row.color !== undefined && <ColorSwatch color={row.color || "#868e96"} size={14} />}
        <Text size="sm" style={{ flex: 1 }} truncate>
          {row.name}
        </Text>
        <UnstyledButton onClick={onRenameClick}>
          <Text size="xs" c="blue">
            重命名
          </Text>
        </UnstyledButton>
        <UnstyledButton onClick={onDeleteClick}>
          <Text size="xs" c="red">
            删除
          </Text>
        </UnstyledButton>
      </Group>
    </Paper>
  );
}

function TagGroup({ title, hint, items, onCreate, onRename, onDelete, onReorder }: TagGroupProps) {
  const [newName, setNewName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ row: TagRowData; name: string } | null>(null);
  // 删除：无引用直接删；Rust 报"有 N 条引用"时转移弹窗（error 原文 + 目标下拉）
  const [deleting, setDeleting] = useState<{ row: TagRowData; message: string } | null>(null);
  const [transferTo, setTransferTo] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  const handleDragEnd = (e: DragEndEvent) => {
    const overId = e.over?.id ? String(e.over.id) : null;
    const activeId = String(e.active.id);
    if (!overId || overId === activeId) return;
    const from = items.findIndex((t) => t.id === activeId);
    const to = items.findIndex((t) => t.id === overId);
    if (from < 0 || to < 0) return;
    const next = arrayMove(items, from, to).map((t) => t.id);
    void onReorder(next).catch((err) => setError(String(err)));
  };

  const doCreate = async () => {
    const name = newName.trim();
    if (!name) return;
    setError(null);
    try {
      await onCreate(name);
      setNewName("");
    } catch (e) {
      setError(String(e));
    }
  };

  const requestDelete = async (row: TagRowData) => {
    setError(null);
    try {
      await onDelete(row.id);
    } catch (e) {
      const msg = String(e);
      if (msg.includes("条引用")) {
        setDeleting({ row, message: msg });
        setTransferTo(null);
      } else {
        setError(msg);
      }
    }
  };

  const confirmDelete = async () => {
    if (!deleting || !transferTo) return;
    try {
      await onDelete(deleting.row.id, transferTo);
      setDeleting(null);
    } catch (e) {
      setError(String(e));
      setDeleting(null);
    }
  };

  const confirmRename = async () => {
    if (!renaming || !renaming.name.trim()) return;
    setError(null);
    try {
      await onRename(renaming.row.id, renaming.name.trim());
      setRenaming(null);
    } catch (e) {
      setError(String(e));
      setRenaming(null);
    }
  };

  return (
    <Box>
      <Title order={5}>{title}</Title>
      {hint && (
        <Text c="dimmed" size="xs" mb={4}>
          {hint}
        </Text>
      )}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={items.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          <Stack gap={4} mb="xs">
            {items.map((row) => (
              <SortableTagRow
                key={row.id}
                row={row}
                onRenameClick={() => setRenaming({ row, name: row.name })}
                onDeleteClick={() => void requestDelete(row)}
              />
            ))}
          </Stack>
        </SortableContext>
      </DndContext>
      <Group gap="xs" wrap="nowrap">
        <TextInput
          size="xs"
          placeholder={`新增${title}`}
          value={newName}
          onChange={(e) => setNewName(e.currentTarget.value)}
          style={{ flex: 1 }}
        />
        <Button size="compact-sm" variant="light" onClick={() => void doCreate()}>
          添加
        </Button>
      </Group>

      {/* 重命名弹窗 */}
      <Modal
        opened={renaming !== null}
        onClose={() => setRenaming(null)}
        title={`重命名${title}`}
        centered
        size="sm"
      >
        <Stack gap="sm">
          <TextInput
            label="新名称"
            value={renaming?.name ?? ""}
            onChange={(e) =>
              setRenaming((r) => (r ? { ...r, name: e.currentTarget.value } : r))
            }
          />
          <Text c="dimmed" size="xs">
            重命名会级联更新所有引用该值的任务{title === "阶段" ? "与项目当前阶段" : ""}。
          </Text>
          <Group justify="flex-end" gap="sm">
            <Button variant="default" size="compact-sm" onClick={() => setRenaming(null)}>
              取消
            </Button>
            <Button
              size="compact-sm"
              disabled={!renaming?.name.trim()}
              onClick={() => void confirmRename()}
            >
              确认
            </Button>
          </Group>
        </Stack>
      </Modal>

      {/* 删除转移弹窗（语义 c：有引用必须转移） */}
      <Modal
        opened={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`删除${title}「${deleting?.row.name ?? ""}」`}
        centered
        size="sm"
      >
        <Stack gap="sm">
          <Alert color="orange" variant="light">
            {deleting?.message}
          </Alert>
          <Select
            label="转移到"
            placeholder={`选择目标${title}`}
            data={items
              .filter((t) => t.id !== deleting?.row.id)
              .map((t) => ({ value: t.transferValue, label: t.name }))}
            value={transferTo}
            onChange={setTransferTo}
          />
          <Group justify="flex-end" gap="sm">
            <Button variant="default" size="compact-sm" onClick={() => setDeleting(null)}>
              取消
            </Button>
            <Button
              size="compact-sm"
              color="red"
              disabled={!transferTo}
              onClick={() => void confirmDelete()}
            >
              转移并删除
            </Button>
          </Group>
        </Stack>
      </Modal>

      {error && (
        <Alert color="red" mt="xs">
          {error}
        </Alert>
      )}
    </Box>
  );
}

/** Phase 5 · C 卡：标签管理（三分组统一增删改+拖动排序）。数据走 useTaskStore。 */
export default function TagManager() {
  const {
    phases,
    actionTypes,
    projects,
    loadAll,
    createPhase,
    createActionType,
    renamePhase,
    renameActionType,
    deletePhase,
    deleteActionType,
    reorderPhases,
    reorderActionTypes,
    createProject,
    renameProject,
    deleteProject,
    reorderProjects,
  } = useTaskStore();

  return (
    <Stack gap="lg">
      <TagGroup
        title="阶段"
        hint="阶段顺序即项目阶段推进链顺序（项目页阶段条同源）。"
        items={phases.map((p) => ({
          id: String(p.id),
          name: p.name,
          transferValue: p.name,
        }))}
        onCreate={async (name) => void (await createPhase(name))}
        onRename={async (id, name) => void (await renamePhase(Number(id), name))}
        onDelete={async (id, transfer) => deletePhase(Number(id), transfer)}
        onReorder={async (ids) => reorderPhases(ids.map(Number))}
      />
      <TagGroup
        title="类型"
        items={actionTypes.map((a) => ({
          id: String(a.id),
          name: a.name,
          transferValue: a.name,
        }))}
        onCreate={async (name) => void (await createActionType(name))}
        onRename={async (id, name) => void (await renameActionType(Number(id), name))}
        onDelete={async (id, transfer) => deleteActionType(Number(id), transfer)}
        onReorder={async (ids) => reorderActionTypes(ids.map(Number))}
      />
      <TagGroup
        title="项目"
        hint="重命名不影响任务关联（外键）；删除有任务/会议引用的项目须先转移。"
        items={projects.map((p) => ({ id: p.id, name: p.name, color: p.color, transferValue: p.id }))}
        onCreate={async (name) => {
          await createProject({ name });
          await loadAll();
        }}
        onRename={async (id, name) => void (await renameProject(id, name))}
        onDelete={async (id, transfer) => deleteProject(id, transfer)}
        onReorder={async (ids) => reorderProjects(ids)}
      />
    </Stack>
  );
}
