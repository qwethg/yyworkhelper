import type { ParsedTask, Task, UpdateTaskInput } from "../api";
import { splitContacts, type QuickFormValues } from "./quick-input";

/** 待确认任务 = aiParsed=false（允许长期存在，不强迫处理，v4 4.5） */
export function pendingTasks(tasks: Task[]): Task[] {
  return tasks.filter((t) => !t.aiParsed);
}

/** 侧边栏徽标数（0 时不显示） */
export function countPending(tasks: Task[]): number {
  return pendingTasks(tasks).length;
}

/**
 * 待确认任务 → ParsedTask（复用卡 5 的 QuickConfirmModal 做编辑弹窗）。
 * 导入任务 actionType 为空串，弹窗 Select 需要有效值 → 兜底"其他"。
 * needsConfirm 按项目名是否真的不在已知列表计算（2026-08-12 修复：曾写死 true，
 * 导致编辑任何已有任务都误报"未识别项目"）。
 */
export function taskToParsed(task: Task, knownProjects: string[]): ParsedTask {
  return {
    projectTag: task.projectName,
    phase: task.phase || null,
    actionType: task.actionType || "其他",
    title: task.title,
    dueDate: task.dueDate,
    priority: task.priority,
    contacts: task.contacts,
    needsConfirm: !knownProjects.includes(task.projectName),
  };
}

/**
 * 编辑弹窗表单值 → UpdateTaskInput：
 * - aiParsed=true（保存即人工确认）
 * - projectTag 空 = 不改；dueDate 空 = 清空（null）
 * - description 不在表单内，不传（原文保留）
 */
export function formToUpdateInput(id: string, f: QuickFormValues): UpdateTaskInput {
  return {
    id,
    title: f.title.trim(),
    projectTag: f.projectTag.trim() || undefined,
    phase: f.phase.trim() || undefined,
    actionType: f.actionType || undefined,
    priority: f.priority,
    dueDate: f.dueDate.trim() || null,
    contacts: splitContacts(f.contactsText),
    // P3 卡 5：仅编辑弹窗（表单带 fileNamesText）才提交文件名；拆分规则同联系人
    ...(f.fileNamesText !== undefined
      ? { fileNames: splitContacts(f.fileNamesText) }
      : {}),
    // P3 卡 6：仅 showFlow 弹窗（表单带 flowTemplate）才提交；'' = 解除关联
    ...(f.flowTemplate !== undefined
      ? { flowTemplate: f.flowTemplate.trim() }
      : {}),
    aiParsed: true,
  };
}

/** 多选切换（保序去重） */
export function toggleId(selected: string[], id: string): string[] {
  return selected.includes(id)
    ? selected.filter((x) => x !== id)
    : [...selected, id];
}

/** 全选：返回当前列表的全部 id */
export function selectAllIds(tasks: Task[]): string[] {
  return tasks.map((t) => t.id);
}

/** 是否已全选（空列表不算全选） */
export function isAllSelected(tasks: Task[], selected: string[]): boolean {
  return tasks.length > 0 && tasks.every((t) => selected.includes(t.id));
}
