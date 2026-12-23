import type { Priority, Task } from "../api";
import { flowBadgeText } from "./flow-helpers";
import { overdueDays } from "./today-groups";

/** 优先级文案（UI 易用性优化：自 components/TaskRow 迁入 lib，供多处复用） */
export const PRIORITY_LABELS: Record<Priority, string> = {
  high: "高",
  medium: "中",
  low: "低",
};

/**
 * R3 任务行次行的静态元信息片段（按显示顺序；无内容的字段省略）。
 * 交互元素（推进/会议跳转/编辑/删除）由组件渲染，不在此列。
 */
export interface TaskMetaParts {
  phase?: string;
  flowText?: string;
  priority?: string;
  contacts?: string;
  filesText?: string;
}

export function taskMetaParts(task: Task): TaskMetaParts {
  const parts: TaskMetaParts = {};
  if (task.phase) parts.phase = task.phase;
  const flow = flowBadgeText(task.flowTemplate, task.flowStep);
  if (flow) parts.flowText = flow;
  if (task.priority !== "medium") parts.priority = PRIORITY_LABELS[task.priority];
  if (task.contacts.length > 0) parts.contacts = task.contacts.join("/");
  if (task.fileNames.length > 0) {
    parts.filesText = `📄 ${task.fileNames[0]}${task.fileNames.length > 1 ? ` +${task.fileNames.length - 1}` : ""}`;
  }
  return parts;
}

/** 主行尾部日期文案：逾期合并显示；已完成显示完成日期；普通显示截止（MM-DD）。无日期返回 null。 */
export function dueLabel(task: Task, today: string): { text: string; overdue: boolean } | null {
  const closed = task.status === "done" || task.status === "cancelled";
  if (!closed && task.dueDate !== null) {
    if (task.dueDate < today) {
      return { text: `逾期 ${overdueDays(task.dueDate, today)} 天 · 截止 ${task.dueDate.slice(5)}`, overdue: true };
    }
    return { text: `截止 ${task.dueDate.slice(5)}`, overdue: false };
  }
  if (closed && task.completedDate) {
    return { text: `完成 ${task.completedDate.slice(5)}`, overdue: false };
  }
  return null;
}
