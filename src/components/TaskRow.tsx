import { memo, useState, type ReactNode } from "react";
import { Box, Checkbox, ColorSwatch, Group, Text, Tooltip, UnstyledButton } from "@mantine/core";
import { useMeetingStore, useNavStore, useTaskStore } from "../store";
import { canAdvanceFlow } from "../lib/flow-helpers";
import { dueLabel, taskMetaParts } from "../lib/task-row-meta";
import { meetingsForTask } from "../lib/wikilink-helpers";
import EditTaskModal from "./EditTaskModal";
import type { Task } from "../api";

/**
 * R3 双行任务行（UI 易用性优化 2026-08-12，规格见 开发基础文档/开发任务拆解_UI易用性优化_2026-08-12.md）：
 * - 主行：勾选 · 标题（主角，阻塞行内红字）· 截止/逾期合并文案 · 项目色点+名（固定最末尾）
 * - 次行：缩进小字常驻——阶段 · 流转 推进 · 优先级 · 联系人 · 文件 · 会议 · 编辑 删除
 * 交互（tooltip/会议跳转/推进/编辑/删除）与旧版一致。
 */
function TaskRow({
  task,
  today,
  dragHandle,
}: {
  task: Task;
  today: string;
  /** Phase 5 · B 卡：列表手动排序的拖动手柄（仅手动模式且无筛选时传入） */
  dragHandle?: ReactNode;
}) {
  const completeTask = useTaskStore((s) => s.completeTask);
  const deleteTask = useTaskStore((s) => s.deleteTask);
  const updateTask = useTaskStore((s) => s.updateTask);
  const meetings = useMeetingStore((s) => s.meetings);
  const requestFocusMeeting = useMeetingStore((s) => s.requestFocusMeeting);
  const setPage = useNavStore((s) => s.setPage);
  const [editing, setEditing] = useState(false);
  // 完成动效（2026-08-12）：点勾 → 删除线划入 + 短暂停留 → 淡出，约 0.55s 后才真正移组
  const [completing, setCompleting] = useState(false);
  const done = task.status === "done";
  const closed = done || task.status === "cancelled";
  const meta = taskMetaParts(task);
  const due = dueLabel(task, today);
  const flowAdvanceable = !closed && canAdvanceFlow(task.flowTemplate, task.flowStep);
  const linkedMeetings = meetingsForTask(task, meetings);

  const handleDelete = () => {
    if (window.confirm(`确认删除任务「${task.title}」？`)) {
      void deleteTask(task.id);
    }
  };

  /** 点勾完成：先播动效（删除线划入 + 淡出），0.55s 后再真正 completeTask 移组 */
  const handleComplete = () => {
    if (completing) return;
    setCompleting(true);
    window.setTimeout(() => void completeTask(task.id), 550);
  };

  /** 已完成任务再点勾 = 取消完成（2026-08-12 防点错）：回退 todo，后端同步清 completed_date */
  const handleToggle = () => {
    if (done) {
      void updateTask({ id: task.id, status: "todo" });
      return;
    }
    handleComplete();
  };

  // 次行条目（按显示顺序；null 项被过滤）：文本段 + 交互按钮
  const metaItems: (ReactNode | null)[] = [
    meta.phase ?? null,
    meta.flowText ?? null,
    flowAdvanceable ? (
      <UnstyledButton
        key="advance"
        onClick={() => void updateTask({ id: task.id, flowStep: task.flowStep + 1 })}
      >
        <Text size="xs" c="violet">
          推进▸
        </Text>
      </UnstyledButton>
    ) : null,
    meta.priority ?? null,
    meta.contacts ?? null,
    meta.filesText ?? null,
    ...linkedMeetings.map((m) => (
      <Tooltip key={m.id} label={`[[${m.wikiLink}]]`} withArrow>
        <UnstyledButton
          onClick={() => {
            requestFocusMeeting(m.id);
            setPage("meetings");
          }}
        >
          <Text size="xs" c="teal">
            📅 {m.title}
          </Text>
        </UnstyledButton>
      </Tooltip>
    )),
    <UnstyledButton key="edit" onClick={() => setEditing(true)}>
      <Text size="xs" c="teal.5">
        编辑
      </Text>
    </UnstyledButton>,
    <UnstyledButton key="delete" onClick={handleDelete}>
      <Text size="xs" c="red">
        删除
      </Text>
    </UnstyledButton>,
  ].filter((item) => item !== null && item !== undefined);

  return (
    <Box
      py={4}
      style={{
        opacity: completing ? 0 : 1,
        transition: "opacity 0.3s ease 0.25s",
      }}
    >
      {/* 主行 */}
      <Group gap="sm" wrap="nowrap">
        {dragHandle}
        <Checkbox
          checked={done || completing}
          disabled={task.status === "cancelled" || completing}
          onChange={handleToggle}
        />
        {/* 备注不在行内展示，悬浮标题可见 */}
        <Tooltip
          label={task.description}
          multiline
          w={360}
          withArrow
          disabled={!task.description}
        >
          <Text
            size="sm"
            td={closed ? "line-through" : undefined}
            c={closed || completing ? "dimmed" : undefined}
            style={{
              flex: 1,
              // 完成动效：用背景渐变模拟删除线从左到右划入（text-decoration 不可过渡）
              backgroundImage: "linear-gradient(currentColor, currentColor)",
              backgroundRepeat: "no-repeat",
              backgroundPosition: "0 58%",
              backgroundSize: completing && !closed ? "100% 1.5px" : "0% 1.5px",
              transition: "background-size 0.3s ease",
            }}
          >
            {task.title}
            {task.blocked && !closed && (
              <Text span size="sm" c="red" fw={600}>
                　阻塞
              </Text>
            )}
          </Text>
        </Tooltip>
        {due && (
          <Text
            size="sm"
            c={due.overdue ? "red" : "dimmed"}
            fw={due.overdue ? 600 : 400}
            style={{ flexShrink: 0 }}
          >
            {due.text}
          </Text>
        )}
        <Group gap={6} wrap="nowrap" style={{ flexShrink: 0 }}>
          <ColorSwatch color={task.projectColor || "#868e96"} size={12} />
          <Text size="sm" c="dimmed">
            {task.projectName}
          </Text>
        </Group>
      </Group>
      {/* 次行：元信息 + 操作，「·」分隔 */}
      <Group gap={6} wrap="wrap" pl={26}>
        {metaItems.map((item, i) => (
          <Group key={i} gap={6} wrap="nowrap">
            {i > 0 && (
              <Text size="xs" c="gray.4">
                ·
              </Text>
            )}
            {typeof item === "string" ? (
              <Text size="xs" c="dimmed">
                {item}
              </Text>
            ) : (
              item
            )}
          </Group>
        ))}
      </Group>
      <EditTaskModal task={editing ? task : null} onClose={() => setEditing(false)} />
    </Box>
  );
}

/**
 * memo：列表/今日等页一次渲染上百行，父级任何状态变化（如列表拖拽开始 setActiveTask、
 * 行高亮）都会整列重渲染。task 引用在 store 里按 id 不可变替换（upsertTask），
 * today 是字符串、dragHandle 由调用方 useMemo 稳定化，浅比较即可安全跳过。
 */
export default memo(TaskRow);
