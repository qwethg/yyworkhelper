import QuickConfirmModal from "./QuickConfirmModal";
import { formToUpdateInput, taskToParsed } from "../lib/pending-helpers";
import { useMeetingStore, useTaskStore } from "../store";
import { meetingsForTask, mergeMeetingLinks } from "../lib/wikilink-helpers";
import type { Task } from "../api";
import type { QuickFormValues } from "../lib/quick-input";

/**
 * 既有任务编辑弹窗（2026-08-09 试用反馈：已录入任务无处修改，只能删除重建）。
 * 复用待确认页（卡 7）的编辑链路：taskToParsed → QuickConfirmModal → formToUpdateInput，
 * 保存 = update_task 部分更新。不传 tasks（编辑自身不触发查重提醒，同待确认页语义）。
 * 备注（description）的自由文本不在表单内，保持原值不动；
 * 其中的会议双链 [[...]] 通过「关联会议」多选维护（mergeMeetingLinks 剥离旧关联再追加新选）。
 */
export default function EditTaskModal({
  task,
  onClose,
}: {
  task: Task | null;
  onClose: () => void;
}) {
  const projects = useTaskStore((s) => s.projects);
  const updateTask = useTaskStore((s) => s.updateTask);
  const meetings = useMeetingStore((s) => s.meetings);

  const handleConfirm = async (values: QuickFormValues) => {
    if (!task) return;
    try {
      await updateTask({
        ...formToUpdateInput(task.id, values),
        // 会议关联写回 description：剥离所有会议双链旧 token，追加当前选中
        ...(values.meetingLinks !== undefined
          ? { description: mergeMeetingLinks(task.description, meetings, values.meetingLinks) }
          : {}),
      });
    } finally {
      onClose();
    }
  };

  return (
    <QuickConfirmModal
      opened={task !== null}
      parsed={task ? taskToParsed(task, projects.map((p) => p.name)) : null}
      projectNames={projects.map((p) => p.name)}
      title="编辑任务"
      confirmLabel="保存"
      showFileNames
      fileNames={task?.fileNames}
      showFlow
      flowTemplate={task?.flowTemplate}
      showMeetings
      meetings={meetings}
      meetingLinks={task ? meetingsForTask(task, meetings).map((m) => m.wikiLink) : undefined}
      onConfirm={(v) => void handleConfirm(v)}
      onCancel={onClose}
    />
  );
}
