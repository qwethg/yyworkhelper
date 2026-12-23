import { useEffect, useMemo, useState } from "react";
import { AirplaneTilt, WarningCircle } from "@phosphor-icons/react";
import type { ParsedTask, Task } from "../api";
import { findSimilarTasks } from "../lib/dup-helpers";
import {
  PRIORITY_OPTIONS,
  parsedToForm,
  type QuickFormValues,
} from "../lib/quick-input";
import { localToday } from "../lib/today-groups";
import {
  Badge,
  Button,
  ComboboxInput,
  Input,
  Modal,
  NativeSelect,
  Tooltip,
} from "./ui/primitives";

interface Props {
  opened: boolean;
  items: ParsedTask[];
  tasks: Task[];
  projectNames: string[];
  onConfirm: (selected: QuickFormValues[]) => void;
  onCancel: () => void;
}

/** 多行粘贴 / 截图拆解后的批量确认弹窗 */
export default function BatchConfirmModal({
  opened,
  items,
  tasks,
  projectNames,
  onConfirm,
  onCancel,
}: Props) {
  const [drafts, setDrafts] = useState<QuickFormValues[]>([]);
  const [checked, setChecked] = useState<boolean[]>([]);
  const today = useMemo(() => localToday(), []);

  useEffect(() => {
    if (opened) {
      setDrafts(items.map(parsedToForm));
      setChecked(items.map(() => true));
    }
  }, [opened, items]);

  const selectedCount = checked.filter(Boolean).length;
  const hasEmptyCheckedTitle = drafts.some(
    (d, i) => (checked[i] ?? false) && !d.title.trim(),
  );

  const toggle = (i: number) =>
    setChecked((c) => c.map((v, j) => (j === i ? !v : v)));

  const setDraft = <K extends keyof QuickFormValues>(
    i: number,
    key: K,
    value: QuickFormValues[K],
  ) =>
    setDrafts((ds) => ds.map((d, j) => (j === i ? { ...d, [key]: value } : d)));

  return (
    <Modal
      open={opened}
      onClose={onCancel}
      title={`拆解出 ${items.length} 条任务，可直接编辑`}
      size="xl"
    >
      <div className="flex flex-col gap-3 max-h-[60vh] overflow-y-auto pr-1">
        {drafts.map((d, i) => {
          const similar = findSimilarTasks(tasks, d.title, d.projectTag, today);
          const unknownProject =
            d.projectTag.trim() !== "" && !projectNames.includes(d.projectTag.trim());
          const hasMeta =
            similar.length > 0 ||
            d.phase !== "" ||
            d.actionType !== "" ||
            d.contactsText.trim() !== "" ||
            d.tripEnabled;
          return (
            <div
              key={i}
              className="flex items-start gap-3 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3"
            >
              <input
                type="checkbox"
                checked={checked[i] ?? false}
                onChange={() => toggle(i)}
                aria-label={`勾选第 ${i + 1} 条`}
                className="mt-2 h-4 w-4 accent-[var(--accent)] cursor-pointer shrink-0"
              />
              <div className="flex-1 min-w-0 flex flex-col gap-2">
                <Input
                  value={d.title}
                  onChange={(e) => setDraft(i, "title", e.currentTarget.value)}
                  hasError={!d.title.trim()}
                  placeholder="标题不能为空"
                  aria-label={`第 ${i + 1} 条标题`}
                />
                <div className="flex items-center gap-2">
                  <ComboboxInput
                    value={d.projectTag}
                    onChange={(v) => setDraft(i, "projectTag", v)}
                    options={projectNames}
                    placeholder="收集箱"
                    hasError={unknownProject}
                    ariaLabel={`第 ${i + 1} 条项目`}
                    className="flex-1"
                  />
                  <Input
                    type="date"
                    value={d.dueDate}
                    onChange={(e) => setDraft(i, "dueDate", e.currentTarget.value)}
                    aria-label={`第 ${i + 1} 条截止日`}
                    className="w-[144px] shrink-0"
                  />
                  <NativeSelect
                    value={d.priority}
                    onChange={(e) =>
                      setDraft(
                        i,
                        "priority",
                        (e.currentTarget.value as QuickFormValues["priority"]) ?? "medium",
                      )
                    }
                    aria-label={`第 ${i + 1} 条优先级`}
                    className="w-[74px] shrink-0"
                  >
                    {PRIORITY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                {hasMeta && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {similar.length > 0 && (
                      <Tooltip content={`相似任务：${similar.map((t) => t.title).join("；")}`}>
                        <span>
                          <Badge tone="due">
                            <WarningCircle size={12} weight="fill" />
                            疑重复 {similar.length}
                          </Badge>
                        </span>
                      </Tooltip>
                    )}
                    {unknownProject && <Badge tone="overdue">新项目</Badge>}
                    {d.phase && <Badge tone="neutral">{d.phase}</Badge>}
                    {d.actionType && <Badge tone="neutral">{d.actionType}</Badge>}
                    {d.contactsText.trim() && (
                      <span className="text-[11.5px] text-[var(--text-muted)]">
                        {d.contactsText}
                      </span>
                    )}
                    {d.tripEnabled && (
                      <Badge tone="accent">
                        <AirplaneTilt size={12} />
                        出差 {d.tripStartDate}
                        {d.tripEndDate ? ` ~ ${d.tripEndDate}` : ""}
                        {d.tripLocation ? ` · ${d.tripLocation}` : ""}
                      </Badge>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex items-center justify-end gap-2 mt-4 pt-3 border-t border-[var(--border-divider)]">
        <Button variant="ghost" onClick={onCancel}>
          取消
        </Button>
        <Button
          variant="primary"
          disabled={selectedCount === 0 || hasEmptyCheckedTitle}
          onClick={() => onConfirm(drafts.filter((_, i) => checked[i] ?? false))}
        >
          创建选中 {selectedCount} 条
        </Button>
      </div>
    </Modal>
  );
}
