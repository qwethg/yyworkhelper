import { useEffect, useMemo, useState } from "react";
import { AirplaneTilt, WarningCircle } from "@phosphor-icons/react";
import type { Meeting, ParsedTask, Task } from "../api";
import {
  PRIORITY_OPTIONS,
  parsedToForm,
  type QuickFormValues,
} from "../lib/quick-input";
import { findSimilarTasks } from "../lib/dup-helpers";
import { FLOW_TEMPLATE_NAMES } from "../lib/flow-helpers";
import { localToday } from "../lib/today-groups";
import { useTaskStore } from "../store";
import {
  Badge,
  Button,
  ComboboxInput,
  FieldLabel,
  Input,
  Modal,
  NativeSelect,
} from "./ui/primitives";

const DUP_STATUS: Record<Task["status"], { label: string; tone: "neutral" | "accent" | "done" }> = {
  todo: { label: "待办", tone: "neutral" },
  in_progress: { label: "进行中", tone: "accent" },
  done: { label: "已完成", tone: "done" },
  cancelled: { label: "已取消", tone: "neutral" },
};

interface Props {
  opened: boolean;
  parsed: ParsedTask | null;
  projectNames: string[];
  tasks?: Task[];
  title?: string;
  confirmLabel?: string;
  showFileNames?: boolean;
  fileNames?: string[];
  showFlow?: boolean;
  flowTemplate?: string;
  showMeetings?: boolean;
  meetings?: Meeting[];
  meetingLinks?: string[];
  onConfirm: (values: QuickFormValues) => void;
  onCancel: () => void;
}

/** 解析预览确认弹窗（快速录入 / 待确认编辑 / 会议决议转任务 三处共用） */
export default function QuickConfirmModal({
  opened,
  parsed,
  projectNames,
  tasks,
  title = "确认任务",
  confirmLabel = "确认创建",
  showFileNames = false,
  fileNames,
  showFlow = false,
  flowTemplate,
  showMeetings = false,
  meetings,
  meetingLinks,
  onConfirm,
  onCancel,
}: Props) {
  const [form, setForm] = useState<QuickFormValues | null>(null);
  const phases = useTaskStore((s) => s.phases);
  const actionTypes = useTaskStore((s) => s.actionTypes);
  const loadTags = useTaskStore((s) => s.loadTags);

  useEffect(() => {
    if (opened && phases.length === 0 && actionTypes.length === 0) {
      void loadTags();
    }
  }, [opened, phases.length, actionTypes.length, loadTags]);

  useEffect(() => {
    if (opened && parsed) {
      let f = parsedToForm(parsed);
      if (showFileNames) f = { ...f, fileNamesText: (fileNames ?? []).join(" ") };
      if (showFlow) f = { ...f, flowTemplate: flowTemplate ?? "" };
      if (showMeetings) f = { ...f, meetingLinks: meetingLinks ?? [] };
      setForm(f);
    }
  }, [opened, parsed, showFileNames, fileNames, showFlow, flowTemplate, showMeetings, meetingLinks]);

  const today = useMemo(() => localToday(), []);
  const similar = useMemo(
    () => (tasks && form ? findSimilarTasks(tasks, form.title, form.projectTag, today) : []),
    [tasks, form, today],
  );

  const set = <K extends keyof QuickFormValues>(key: K, value: QuickFormValues[K]) =>
    setForm((f) => (f ? { ...f, [key]: value } : f));

  const toggleMeetingLink = (wikiLink: string) => {
    if (!form) return;
    const cur = form.meetingLinks ?? [];
    const next = cur.includes(wikiLink)
      ? cur.filter((x) => x !== wikiLink)
      : [...cur, wikiLink];
    set("meetingLinks", next);
  };

  return (
    <Modal open={opened} onClose={onCancel} title={title} size="md">
      {form && (
        <div className="flex flex-col gap-3.5">
          <FieldLabel label="标题">
            <Input
              value={form.title}
              onChange={(e) => set("title", e.currentTarget.value)}
              placeholder="输入任务标题"
            />
          </FieldLabel>

          <FieldLabel
            label="项目"
            error={form.needsConfirm ? "未识别项目，请确认或修改" : undefined}
          >
            <ComboboxInput
              value={form.projectTag}
              onChange={(v) => set("projectTag", v)}
              options={projectNames}
              placeholder={form.needsConfirm ? "未识别项目，请确认或修改" : "留空则放入收集箱"}
              hasError={form.needsConfirm}
            />
          </FieldLabel>

          <div className="grid grid-cols-2 gap-3">
            <FieldLabel label="阶段">
              <ComboboxInput
                value={form.phase}
                onChange={(v) => set("phase", v)}
                options={phases.map((p) => p.name)}
                placeholder="可留空"
              />
            </FieldLabel>
            <FieldLabel label="动作类型">
              <NativeSelect
                value={form.actionType}
                onChange={(e) => set("actionType", e.currentTarget.value)}
              >
                {actionTypes.map((a) => (
                  <option key={a.id} value={a.name}>
                    {a.name}
                  </option>
                ))}
                {!actionTypes.some((a) => a.name === form.actionType) && form.actionType && (
                  <option value={form.actionType}>{form.actionType}</option>
                )}
              </NativeSelect>
            </FieldLabel>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <FieldLabel label="截止日期">
              <Input
                type="date"
                value={form.dueDate}
                onChange={(e) => set("dueDate", e.currentTarget.value)}
              />
            </FieldLabel>
            <FieldLabel label="优先级">
              <NativeSelect
                value={form.priority}
                onChange={(e) =>
                  set("priority", (e.currentTarget.value as QuickFormValues["priority"]) ?? "medium")
                }
              >
                {PRIORITY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </NativeSelect>
            </FieldLabel>
          </div>

          <FieldLabel label="联系人" hint="多个用空格或逗号分隔">
            <Input
              value={form.contactsText}
              onChange={(e) => set("contactsText", e.currentTarget.value)}
              placeholder="如：张工 李总"
            />
          </FieldLabel>

          {showFileNames && (
            <FieldLabel label="关联文件名" hint="仅记文件名，多个用空格或逗号分隔">
              <Input
                value={form.fileNamesText ?? ""}
                onChange={(e) => set("fileNamesText", e.currentTarget.value)}
              />
            </FieldLabel>
          )}

          {showFlow && (
            <FieldLabel label="流转模板">
              <NativeSelect
                value={form.flowTemplate ?? ""}
                onChange={(e) => set("flowTemplate", e.currentTarget.value)}
              >
                <option value="">不关联</option>
                {FLOW_TEMPLATE_NAMES.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </NativeSelect>
            </FieldLabel>
          )}

          {showMeetings && (meetings ?? []).some((m) => m.wikiLink.trim()) && (
            <FieldLabel label="关联会议">
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2">
                {(meetings ?? [])
                  .filter((m) => m.wikiLink.trim())
                  .map((m) => {
                    const checked = (form.meetingLinks ?? []).includes(m.wikiLink);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => toggleMeetingLink(m.wikiLink)}
                        className={`rounded-[6px] px-2 py-0.5 text-[11.5px] font-medium transition-colors cursor-pointer border ${
                          checked
                            ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/30"
                            : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]"
                        }`}
                      >
                        {m.date.slice(5)} {m.title}
                      </button>
                    );
                  })}
              </div>
            </FieldLabel>
          )}

          {/* 出差草稿区块 */}
          {form.tripEnabled !== undefined && (
            <div className="rounded-[10px] border border-[var(--accent)]/30 bg-[var(--accent-soft)]/45 p-3">
              <label className="flex items-center gap-2 text-[13px] font-medium text-[var(--accent)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.tripEnabled}
                  onChange={(e) => set("tripEnabled", e.currentTarget.checked)}
                  className="accent-[var(--accent)] h-4 w-4 rounded"
                />
                <AirplaneTilt size={15} />
                <span>同时登记出差记录</span>
              </label>
              {form.tripEnabled && (
                <div className="mt-2.5 flex flex-col gap-2.5">
                  <FieldLabel label="出差标题">
                    <Input
                      value={form.tripTitle ?? ""}
                      onChange={(e) => set("tripTitle", e.currentTarget.value)}
                    />
                  </FieldLabel>
                  <div className="grid grid-cols-2 gap-2.5">
                    <FieldLabel label="开始日期">
                      <Input
                        type="date"
                        value={form.tripStartDate ?? ""}
                        onChange={(e) => set("tripStartDate", e.currentTarget.value)}
                      />
                    </FieldLabel>
                    <FieldLabel label="结束日期">
                      <Input
                        type="date"
                        value={form.tripEndDate ?? ""}
                        onChange={(e) => set("tripEndDate", e.currentTarget.value)}
                      />
                    </FieldLabel>
                  </div>
                  <FieldLabel label="地点">
                    <Input
                      value={form.tripLocation ?? ""}
                      onChange={(e) => set("tripLocation", e.currentTarget.value)}
                      placeholder="可留空"
                    />
                  </FieldLabel>
                  <p className="text-[11.5px] text-[var(--text-secondary)]">
                    确认后任务备注自动附带 [[出差双链]]，与出差记录互链
                  </p>
                </div>
              )}
            </div>
          )}

          {/* 相似任务查重提醒 */}
          {similar.length > 0 && (
            <div className="rounded-[10px] border border-[#F2DFBA] bg-[var(--semantic-due-soft)]/70 p-3">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--semantic-due)] mb-1.5">
                <WarningCircle size={14} weight="fill" />
                <span>发现 {similar.length} 条相似任务</span>
              </div>
              <div className="flex flex-col gap-1.5">
                {similar.map((t) => (
                  <div key={t.id} className="flex items-center justify-between gap-2 text-[12.5px]">
                    <span className="truncate text-[var(--text-primary)]">{t.title}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge tone={DUP_STATUS[t.status].tone}>{DUP_STATUS[t.status].label}</Badge>
                      <span className="text-[11.5px] text-[var(--text-muted)]">
                        {t.status === "done"
                          ? `完成 ${t.completedDate ?? ""}`
                          : t.dueDate
                            ? `截止 ${t.dueDate}`
                            : ""}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-divider)]">
            <span className="text-[11.5px] text-[var(--text-muted)]">
              配置 AI Key 可获得更准解析（设置 → AI）
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <Button variant="ghost" onClick={onCancel}>
                取消
              </Button>
              <Button
                variant="primary"
                disabled={
                  !form.title.trim() ||
                  (form.tripEnabled === true && !form.tripStartDate?.trim())
                }
                onClick={() => onConfirm(form)}
              >
                {confirmLabel}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
