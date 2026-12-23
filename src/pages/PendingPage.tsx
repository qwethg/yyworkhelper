import { useMemo, useState } from "react";
import {
  Badge,
  Box,
  Button,
  Checkbox,
  Collapse,
  ColorSwatch,
  Group,
  ScrollArea,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { useTaskStore } from "../store";
import {
  formToUpdateInput,
  isAllSelected,
  pendingTasks,
  selectAllIds,
  taskToParsed,
  toggleId,
} from "../lib/pending-helpers";
import QuickConfirmModal from "../components/QuickConfirmModal";
import type { Task } from "../api";
import type { QuickFormValues } from "../lib/quick-input";

const STATUS_LABEL: Record<Task["status"], string> = {
  todo: "待办",
  in_progress: "进行中",
  done: "已完成",
  cancelled: "已取消",
};

function PendingRow({
  task,
  selected,
  onToggle,
  onEdit,
  onIgnore,
}: {
  task: Task;
  selected: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onIgnore: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <Box py={4}>
      <Group gap="sm" wrap="nowrap">
        <Checkbox
          checked={selected}
          onChange={onToggle}
          aria-label={`选择 ${task.title}`}
        />
        <ColorSwatch color={task.projectColor || "#868e96"} size={14} />
        <Text size="sm" c="dimmed" style={{ flexShrink: 0 }}>
          {task.projectName}
        </Text>
        <Text size="sm" style={{ flex: 1 }}>
          {task.title}
        </Text>
        <Badge size="sm" variant="light" color="gray">
          {STATUS_LABEL[task.status] ?? task.status}
        </Badge>
        {task.description && (
          <UnstyledButton onClick={() => setExpanded((e) => !e)}>
            <Text size="xs" c="dimmed">
              {expanded ? "收起原文" : "展开原文"}
            </Text>
          </UnstyledButton>
        )}
        <Button size="compact-sm" variant="light" onClick={onEdit}>
          编辑确认
        </Button>
        <Button size="compact-sm" variant="subtle" color="gray" onClick={onIgnore}>
          忽略
        </Button>
      </Group>
      {task.description && (
        <Collapse expanded={expanded}>
          <Text
            size="xs"
            c="dimmed"
            ml={30}
            mt={2}
            style={{ whiteSpace: "pre-wrap", wordBreak: "break-all" }}
          >
            {task.description}
          </Text>
        </Collapse>
      )}
    </Box>
  );
}

/**
 * 卡 7：待确认视图（aiParsed=false 的任务，允许长期存在，不强迫处理）。
 * 每条支持编辑补全后确认 / 忽略；支持全选 + 批量忽略。
 */
export default function PendingPage() {
  const { tasks, projects, updateTask } = useTaskStore();
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<Task | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);

  const pending = useMemo(() => pendingTasks(tasks), [tasks]);
  // 已确认/忽略的任务从视图消失后，其选中态一并清掉
  const selectedInView = useMemo(
    () => selected.filter((id) => pending.some((t) => t.id === id)),
    [selected, pending],
  );

  const ignoreOne = async (id: string) => {
    await updateTask({ id, aiParsed: true }); // 保留原样，仅置已确认
  };

  const ignoreSelected = async () => {
    setBatchRunning(true);
    try {
      for (const id of selectedInView) {
        await updateTask({ id, aiParsed: true });
      }
      setSelected([]);
    } finally {
      setBatchRunning(false);
    }
  };

  const toggleAll = () =>
    setSelected(isAllSelected(pending, selectedInView) ? [] : selectAllIds(pending));

  const handleEditConfirm = async (values: QuickFormValues) => {
    if (!editing) return;
    try {
      await updateTask(formToUpdateInput(editing.id, values));
    } finally {
      setEditing(null);
    }
  };

  return (
    <ScrollArea h="100vh" p="md">
      <Group mb="md">
        <Title order={3}>待确认</Title>
        {pending.length > 0 && <Badge color="orange">{pending.length}</Badge>}
      </Group>
      <Text size="sm" c="dimmed" mb="md">
        这些任务来自导入或录入时解析不确定的内容，原文保留在备注里。
        可以编辑补全后确认，也可以直接忽略；不处理也会一直留在这里。
      </Text>

      {pending.length > 0 && (
        <Group mb="sm">
          <Checkbox
            label="全选"
            checked={isAllSelected(pending, selectedInView)}
            onChange={toggleAll}
          />
          <Button
            size="compact-sm"
            variant="light"
            color="gray"
            disabled={selectedInView.length === 0}
            loading={batchRunning}
            onClick={() => void ignoreSelected()}
          >
            批量忽略（{selectedInView.length}）
          </Button>
        </Group>
      )}

      {pending.length === 0 ? (
        <Text c="dimmed" size="sm">
          没有待确认的任务。
        </Text>
      ) : (
        <Stack gap={2}>
          {pending.map((t) => (
            <PendingRow
              key={t.id}
              task={t}
              selected={selectedInView.includes(t.id)}
              onToggle={() => setSelected((s) => toggleId(s, t.id))}
              onEdit={() => setEditing(t)}
              onIgnore={() => void ignoreOne(t.id)}
            />
          ))}
        </Stack>
      )}

      <QuickConfirmModal
        opened={editing !== null}
        parsed={editing ? taskToParsed(editing, projects.map((p) => p.name)) : null}
        projectNames={projects.map((p) => p.name)}
        title="编辑待确认任务"
        confirmLabel="保存并确认"
        showFlow
        flowTemplate={editing?.flowTemplate}
        onConfirm={(v) => void handleEditConfirm(v)}
        onCancel={() => setEditing(null)}
      />
    </ScrollArea>
  );
}
