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
import { DotsSixVertical, PencilSimple, Plus, Trash, Warning } from "@phosphor-icons/react";
import { useTaskStore } from "../store";
import {
  Button,
  Card,
  ErrorBanner,
  FieldLabel,
  Input,
  Modal,
  NativeSelect,
} from "./ui/primitives";
import { showToast } from "./ui/toast-store";

interface TagRowData {
  id: string;
  name: string;
  color?: string;
  transferValue: string;
}

interface TagGroupProps {
  title: string;
  hint?: string;
  items: TagRowData[];
  onCreate: (name: string) => Promise<unknown>;
  onRename: (id: string, newName: string) => Promise<unknown>;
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
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: row.id,
  });
  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.35 : 1,
      }}
      className="group flex items-center gap-2.5 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 hover:border-[var(--border-strong)] transition-colors"
    >
      <span
        {...attributes}
        {...listeners}
        className="text-[var(--text-muted)]/60 hover:text-[var(--text-secondary)] cursor-grab active:cursor-grabbing touch-none"
      >
        <DotsSixVertical size={14} weight="bold" />
      </span>
      {row.color !== undefined && (
        <span
          className="h-2.5 w-2.5 rounded-full shrink-0"
          style={{ backgroundColor: row.color || "#8C857B" }}
        />
      )}
      <span className="flex-1 truncate text-[13px] text-[var(--text-primary)]">{row.name}</span>
      <button
        type="button"
        onClick={onRenameClick}
        className="opacity-0 group-hover:opacity-100 h-6 px-1.5 inline-flex items-center gap-1 rounded-[6px] text-[11.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer transition-opacity"
      >
        <PencilSimple size={12} />
        重命名
      </button>
      <button
        type="button"
        onClick={onDeleteClick}
        className="opacity-0 group-hover:opacity-100 h-6 w-6 inline-flex items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--semantic-overdue-soft)] hover:text-[var(--semantic-overdue)] cursor-pointer transition-opacity"
        aria-label="删除"
      >
        <Trash size={12.5} />
      </button>
    </div>
  );
}

function TagGroupCard({
  title,
  hint,
  items,
  onCreate,
  onRename,
  onDelete,
  onReorder,
}: TagGroupProps) {
  const [newName, setNewName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ row: TagRowData; name: string } | null>(null);
  const [deleting, setDeleting] = useState<{ row: TagRowData; message: string } | null>(null);
  const [transferTo, setTransferTo] = useState("");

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
      showToast(`已添加${title}「${name}」`, "success");
    } catch (e) {
      setError(String(e));
    }
  };

  const requestDelete = async (row: TagRowData) => {
    setError(null);
    try {
      await onDelete(row.id);
      showToast(`已删除「${row.name}」`, "default");
    } catch (e) {
      const msg = String(e);
      if (msg.includes("条引用")) {
        setDeleting({ row, message: msg });
        const firstOther = items.find((t) => t.id !== row.id);
        setTransferTo(firstOther?.transferValue ?? "");
      } else {
        setError(msg);
      }
    }
  };

  const confirmDelete = async () => {
    if (!deleting || !transferTo) return;
    try {
      await onDelete(deleting.row.id, transferTo);
      showToast(`已转移并删除「${deleting.row.name}」`, "default");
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
      showToast("重命名完成", "success");
      setRenaming(null);
    } catch (e) {
      setError(String(e));
      setRenaming(null);
    }
  };

  return (
    <Card className="p-4 flex flex-col gap-3">
      <div>
        <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">{title}</h3>
        {hint && <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">{hint}</p>}
      </div>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={items.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          <div className="flex flex-col gap-1.5">
            {items.map((row) => (
              <SortableTagRow
                key={row.id}
                row={row}
                onRenameClick={() => setRenaming({ row, name: row.name })}
                onDeleteClick={() => void requestDelete(row)}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      <div className="flex items-center gap-2 pt-1">
        <Input
          placeholder={`新增${title}名称…`}
          value={newName}
          onChange={(e) => setNewName(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) void doCreate();
          }}
          className="h-8 flex-1 text-[12.5px]"
        />
        <Button size="sm" variant="soft" disabled={!newName.trim()} onClick={() => void doCreate()}>
          <Plus size={13} weight="bold" />
          <span>添加</span>
        </Button>
      </div>

      {error && <ErrorBanner message={error} onClose={() => setError(null)} />}

      {/* 重命名弹窗 */}
      <Modal
        open={renaming !== null}
        onClose={() => setRenaming(null)}
        title={`重命名${title}`}
        size="sm"
      >
        <div className="flex flex-col gap-3">
          <FieldLabel
            label="新名称"
            hint={`重命名会级联更新所有引用该值的任务${title === "阶段" ? "与项目当前阶段" : ""}。`}
          >
            <Input
              value={renaming?.name ?? ""}
              onChange={(e) =>
                setRenaming((r) => (r ? { ...r, name: e.currentTarget.value } : r))
              }
            />
          </FieldLabel>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRenaming(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={!renaming?.name.trim()}
              onClick={() => void confirmRename()}
            >
              确认
            </Button>
          </div>
        </div>
      </Modal>

      {/* 删除转移弹窗（语义 c：有引用强制转移） */}
      <Modal
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`删除${title}「${deleting?.row.name ?? ""}」`}
        size="sm"
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-start gap-2 rounded-[9px] bg-[var(--semantic-due-soft)] p-3 text-[12.5px] text-[var(--semantic-due)]">
            <Warning size={15} weight="fill" className="mt-0.5 shrink-0" />
            <span>{deleting?.message}</span>
          </div>
          <FieldLabel label="将已有引用转移到">
            <NativeSelect value={transferTo} onChange={(e) => setTransferTo(e.currentTarget.value)}>
              {items
                .filter((t) => t.id !== deleting?.row.id)
                .map((t) => (
                  <option key={t.id} value={t.transferValue}>
                    {t.name}
                  </option>
                ))}
            </NativeSelect>
          </FieldLabel>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              取消
            </Button>
            <Button variant="danger" disabled={!transferTo} onClick={() => void confirmDelete()}>
              转移并删除
            </Button>
          </div>
        </div>
      </Modal>
    </Card>
  );
}

/** 标签管理（阶段 / 类型 / 项目三分组统一增删改 + 拖拽排序） */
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
    <div className="flex flex-col gap-4">
      <TagGroupCard
        title="阶段"
        hint="拖动顺序即项目页阶段推进链顺序（DB 同源驱动）。"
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
      <TagGroupCard
        title="类型"
        hint="任务动作类型词表，自动用于快速录入解析与弹窗选项。"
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
      <TagGroupCard
        title="项目"
        hint="重命名不影响外键关联；删除有任务或会议引用的项目须先转移。"
        items={projects.map((p) => ({
          id: p.id,
          name: p.name,
          color: p.color,
          transferValue: p.id,
        }))}
        onCreate={async (name) => {
          await createProject({ name });
          await loadAll();
        }}
        onRename={async (id, name) => void (await renameProject(id, name))}
        onDelete={async (id, transfer) => deleteProject(id, transfer)}
        onReorder={async (ids) => reorderProjects(ids)}
      />
    </div>
  );
}
