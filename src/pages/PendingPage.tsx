import { useMemo, useState } from "react";
import { CaretDown, CaretRight, CheckCircle, PencilSimple } from "@phosphor-icons/react";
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
import { Badge, Button, Card, EmptyState } from "../components/ui/primitives";
import { showToast } from "../components/ui/toast-store";
import type { Task } from "../api";
import type { QuickFormValues } from "../lib/quick-input";

const STATUS_LABEL: Record<Task["status"], string> = {
  todo: "待办",
  in_progress: "进行中",
  done: "已完成",
  cancelled: "已取消",
};

function PendingCard({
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
    <Card className="p-3.5 transition-colors hover:border-[var(--border-strong)]">
      <div className="flex items-center gap-3 min-w-0">
        <input
          type="checkbox"
          checked={selected}
          onChange={onToggle}
          aria-label={`选择 ${task.title}`}
          className="h-4 w-4 accent-[var(--accent)] cursor-pointer shrink-0"
        />
        <span
          className="h-2.5 w-2.5 rounded-full shrink-0"
          style={{ backgroundColor: task.projectColor || "#8C857B" }}
        />
        <span className="text-[12px] text-[var(--text-muted)] shrink-0">
          {task.projectName}
        </span>
        <span className="flex-1 min-w-0 text-[14px] font-medium text-[var(--text-primary)] truncate">
          {task.title}
        </span>
        <Badge tone="neutral">{STATUS_LABEL[task.status] ?? task.status}</Badge>
        {task.description && (
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="inline-flex items-center gap-0.5 text-[12px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            {expanded ? <CaretDown size={12} /> : <CaretRight size={12} />}
            <span>原文</span>
          </button>
        )}
        <Button size="xs" variant="soft" onClick={onEdit}>
          <PencilSimple size={12} />
          <span>编辑确认</span>
        </Button>
        <Button size="xs" variant="ghost" onClick={onIgnore}>
          忽略
        </Button>
      </div>
      {task.description && expanded && (
        <pre className="mt-2.5 ml-7 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-[12px] leading-[1.55] text-[var(--text-secondary)] whitespace-pre-wrap break-all font-mono">
          {task.description}
        </pre>
      )}
    </Card>
  );
}

/** 待确认视图（静谧复核收件箱，无压力处理导入/解析不确定的条目） */
export default function PendingPage() {
  const { tasks, projects, updateTask } = useTaskStore();
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<Task | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);

  const pending = useMemo(() => pendingTasks(tasks), [tasks]);
  const selectedInView = useMemo(
    () => selected.filter((id) => pending.some((t) => t.id === id)),
    [selected, pending],
  );

  const ignoreOne = async (id: string) => {
    await updateTask({ id, aiParsed: true });
    showToast("已忽略并保留原文", "default");
  };

  const ignoreSelected = async () => {
    setBatchRunning(true);
    try {
      for (const id of selectedInView) {
        await updateTask({ id, aiParsed: true });
      }
      showToast(`已批量忽略 ${selectedInView.length} 条`, "default");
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
      showToast("已确认并更新任务", "success");
    } finally {
      setEditing(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[920px] px-7 py-6 flex flex-col gap-4">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
            待确认
          </h1>
          {pending.length > 0 && <Badge tone="due">{pending.length}</Badge>}
        </div>
        <p className="text-[13px] text-[var(--text-secondary)] max-w-[68ch]">
          来自导入或录入时解析不确定的条目，原文保留在备注里。可以编辑补全后确认，也可以直接忽略；暂不处理也会安静留在这里。
        </p>

        {pending.length > 0 && (
          <div className="flex items-center gap-3">
            <label className="inline-flex items-center gap-2 text-[13px] text-[var(--text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isAllSelected(pending, selectedInView)}
                onChange={toggleAll}
                className="h-4 w-4 accent-[var(--accent)] cursor-pointer"
              />
              <span>全选</span>
            </label>
            <Button
              size="xs"
              variant="secondary"
              disabled={selectedInView.length === 0}
              loading={batchRunning}
              onClick={() => void ignoreSelected()}
            >
              批量忽略 ({selectedInView.length})
            </Button>
          </div>
        )}

        {pending.length === 0 ? (
          <EmptyState
            icon={<CheckCircle size={24} weight="duotone" className="text-[var(--semantic-done)]" />}
            title="全部确认完毕"
            description="没有待复核的任务。"
          />
        ) : (
          <div className="flex flex-col gap-2 pb-6">
            {pending.map((t) => (
              <PendingCard
                key={t.id}
                task={t}
                selected={selectedInView.includes(t.id)}
                onToggle={() => setSelected((s) => toggleId(s, t.id))}
                onEdit={() => setEditing(t)}
                onIgnore={() => void ignoreOne(t.id)}
              />
            ))}
          </div>
        )}
      </div>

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
    </div>
  );
}
