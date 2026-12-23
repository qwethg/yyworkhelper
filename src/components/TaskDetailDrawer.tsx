import { useEffect, useState } from "react";
import clsx from "clsx";
import { ArrowRight, Check, Trash, WarningOctagon } from "@phosphor-icons/react";
import { useMeetingStore, useNavStore, useTaskStore } from "../store";
import { splitContacts } from "../lib/quick-input";
import { FLOW_TEMPLATE_NAMES, FLOW_TEMPLATES, canAdvanceFlow } from "../lib/flow-helpers";
import { meetingsForTask, mergeMeetingLinks } from "../lib/wikilink-helpers";
import type { Priority, TaskStatus } from "../api";
import MarkdownPreview from "./MarkdownPreview";
import {
  Button,
  ComboboxInput,
  ConfirmPopover,
  Drawer,
  FieldLabel,
  Input,
  NativeSelect,
  SegmentedControl,
  Switch,
  Textarea,
} from "./ui/primitives";
import { showToast } from "./ui/toast-store";

const STATUS_OPTS: { value: TaskStatus; label: string }[] = [
  { value: "todo", label: "待办" },
  { value: "in_progress", label: "进行中" },
  { value: "done", label: "已完成" },
  { value: "cancelled", label: "已取消" },
];

const PRIORITY_OPTS: { value: Priority; label: string }[] = [
  { value: "high", label: "高" },
  { value: "medium", label: "中" },
  { value: "low", label: "低" },
];

/**
 * 全局右侧任务详情抽屉（全面取代沉重 EditTaskModal）：
 * 补齐自由 Markdown 备注正文编辑（description），内嵌可视化流转步进器、
 * 阻塞状态开关、关联会议双链芯片、关联文件名与内联删除确认。
 */
export default function TaskDetailDrawer() {
  const selectedTaskId = useNavStore((s) => s.selectedTaskId);
  const closeTaskDetail = useNavStore((s) => s.closeTaskDetail);
  const openWikiTopic = useNavStore((s) => s.openWikiTopic);

  const tasks = useTaskStore((s) => s.tasks);
  const projects = useTaskStore((s) => s.projects);
  const phases = useTaskStore((s) => s.phases);
  const actionTypes = useTaskStore((s) => s.actionTypes);
  const updateTask = useTaskStore((s) => s.updateTask);
  const deleteTask = useTaskStore((s) => s.deleteTask);
  const meetings = useMeetingStore((s) => s.meetings);

  const task = selectedTaskId ? tasks.find((t) => t.id === selectedTaskId) ?? null : null;

  const [title, setTitle] = useState("");
  const [projectTag, setProjectTag] = useState("");
  const [phase, setPhase] = useState("");
  const [actionType, setActionType] = useState("其他");
  const [status, setStatus] = useState<TaskStatus>("todo");
  const [priority, setPriority] = useState<Priority>("medium");
  const [dueDate, setDueDate] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [blockedReason, setBlockedReason] = useState("");
  const [contactsText, setContactsText] = useState("");
  const [fileNamesText, setFileNamesText] = useState("");
  const [flowTemplate, setFlowTemplate] = useState("");
  const [flowStep, setFlowStep] = useState(0);
  const [meetingLinks, setMeetingLinks] = useState<string[]>([]);
  const [description, setDescription] = useState("");
  const [descMode, setDescMode] = useState<"edit" | "preview">("edit");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!task) return;
    setTitle(task.title);
    setProjectTag(task.projectName);
    setPhase(task.phase);
    setActionType(task.actionType || "其他");
    setStatus(task.status);
    setPriority(task.priority);
    setDueDate(task.dueDate ?? "");
    setBlocked(task.blocked);
    setBlockedReason(task.blockedReason);
    setContactsText(task.contacts.join(" "));
    setFileNamesText(task.fileNames.join(" "));
    setFlowTemplate(task.flowTemplate);
    setFlowStep(task.flowStep);
    setMeetingLinks(meetingsForTask(task, meetings).map((m) => m.wikiLink));
    setDescription(task.description);
    setDescMode(task.description.trim() ? "preview" : "edit");
  }, [task?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async () => {
    if (!task || !title.trim()) return;
    setSaving(true);
    try {
      const mergedDescription = mergeMeetingLinks(description, meetings, meetingLinks);
      await updateTask({
        id: task.id,
        title: title.trim(),
        projectTag: projectTag.trim() || undefined,
        phase: phase.trim(),
        actionType: actionType || "其他",
        status,
        priority,
        dueDate: dueDate.trim() || null,
        blocked,
        blockedReason: blocked ? blockedReason.trim() : "",
        contacts: splitContacts(contactsText),
        fileNames: splitContacts(fileNamesText),
        flowTemplate: flowTemplate.trim(),
        ...(flowTemplate.trim() && flowStep >= 1 ? { flowStep } : {}),
        description: mergedDescription,
        aiParsed: true,
      });
      showToast("已保存更改", "success");
      closeTaskDetail();
    } catch (e) {
      showToast(`保存失败：${String(e)}`, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!task) return;
    try {
      await deleteTask(task.id);
      closeTaskDetail();
      showToast("任务已删除", "default");
    } catch (e) {
      showToast(`删除失败：${String(e)}`, "error");
    }
  };

  const toggleMeeting = (wikiLink: string) => {
    setMeetingLinks((prev) =>
      prev.includes(wikiLink) ? prev.filter((x) => x !== wikiLink) : [...prev, wikiLink],
    );
  };

  const steps = flowTemplate ? FLOW_TEMPLATES[flowTemplate] : undefined;

  return (
    <Drawer
      open={Boolean(task)}
      onClose={closeTaskDetail}
      title={task ? "任务详情" : ""}
      widthClass="w-[460px]"
      headerExtra={
        task && (
          <ConfirmPopover
            title="确认删除该任务？"
            description={task.title}
            confirmLabel="删除"
            onConfirm={handleDelete}
          >
            <button
              type="button"
              aria-label="删除任务"
              className="h-7 w-7 inline-flex items-center justify-center rounded-[7px] text-[var(--text-muted)] hover:bg-[var(--semantic-overdue-soft)] hover:text-[var(--semantic-overdue)] cursor-pointer transition-colors"
            >
              <Trash size={15} />
            </button>
          </ConfirmPopover>
        )
      }
    >
      {task && (
        <div
          className="flex flex-col h-full"
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
              e.preventDefault();
              void handleSave();
            }
          }}
        >
          <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-4">
            {/* 标题直编 */}
            <input
              value={title}
              onChange={(e) => setTitle(e.currentTarget.value)}
              placeholder="任务标题"
              className="w-full bg-transparent text-[17px] font-semibold leading-[1.4] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none border-b border-transparent focus:border-[var(--accent)] pb-1 transition-colors"
            />

            {/* 状态 & 优先级 */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SegmentedControl
                value={status}
                onChange={setStatus}
                options={STATUS_OPTS}
                ariaLabel="任务状态"
              />
              <SegmentedControl
                value={priority}
                onChange={setPriority}
                options={PRIORITY_OPTS}
                ariaLabel="优先级"
              />
            </div>

            {/* 阻塞开关与原因 */}
            <div
              className={clsx(
                "rounded-[10px] border p-3 transition-colors",
                blocked
                  ? "border-[var(--semantic-blocked)]/30 bg-[var(--semantic-blocked-soft)]/70"
                  : "border-[var(--border-hairline)] bg-[var(--bg-surface)]",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
                  <WarningOctagon
                    size={15}
                    className={blocked ? "text-[var(--semantic-blocked)]" : "text-[var(--text-muted)]"}
                  />
                  <span>阻塞中 / 等待他人回复</span>
                </div>
                <Switch checked={blocked} onCheckedChange={setBlocked} />
              </div>
              {blocked && (
                <div className="mt-2.5">
                  <Input
                    value={blockedReason}
                    onChange={(e) => setBlockedReason(e.currentTarget.value)}
                    placeholder="阻塞原因，如：等张工回复基础图"
                  />
                </div>
              )}
            </div>

            {/* 核心属性网格 */}
            <div className="grid grid-cols-2 gap-3">
              <FieldLabel label="项目">
                <ComboboxInput
                  value={projectTag}
                  onChange={setProjectTag}
                  options={projects.map((p) => p.name)}
                />
              </FieldLabel>
              <FieldLabel label="截止日期">
                <div className="flex items-center gap-1.5">
                  <Input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.currentTarget.value)}
                  />
                  {dueDate && (
                    <Button size="xs" variant="ghost" onClick={() => setDueDate("")}>
                      清空
                    </Button>
                  )}
                </div>
              </FieldLabel>
              <FieldLabel label="阶段">
                <ComboboxInput
                  value={phase}
                  onChange={setPhase}
                  options={phases.map((p) => p.name)}
                  placeholder="可留空"
                />
              </FieldLabel>
              <FieldLabel label="动作类型">
                <NativeSelect
                  value={actionType}
                  onChange={(e) => setActionType(e.currentTarget.value)}
                >
                  {actionTypes.map((a) => (
                    <option key={a.id} value={a.name}>
                      {a.name}
                    </option>
                  ))}
                  {!actionTypes.some((a) => a.name === actionType) && actionType && (
                    <option value={actionType}>{actionType}</option>
                  )}
                </NativeSelect>
              </FieldLabel>
            </div>

            {/* 流转模板与可视化步进器 */}
            <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  流转链
                </span>
                <NativeSelect
                  value={flowTemplate}
                  onChange={(e) => {
                    const next = e.currentTarget.value;
                    setFlowTemplate(next);
                    setFlowStep(next ? 1 : 0);
                  }}
                  className="w-[150px] h-7 text-[12px]"
                >
                  <option value="">不关联流转</option>
                  {FLOW_TEMPLATE_NAMES.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              {steps && (
                <>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {steps.map((label, idx) => {
                      const stepNo = idx + 1;
                      const isDone = stepNo < flowStep;
                      const isCurrent = stepNo === flowStep;
                      return (
                        <button
                          key={label}
                          type="button"
                          onClick={() => setFlowStep(stepNo)}
                          className={clsx(
                            "inline-flex items-center gap-1 rounded-[6px] px-2 py-1 text-[11.5px] font-medium transition-colors cursor-pointer border",
                            isCurrent
                              ? "bg-[var(--accent)] text-white border-[var(--accent)]"
                              : isDone
                                ? "bg-[var(--accent-soft)] text-[var(--accent)] border-transparent"
                                : "bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]",
                          )}
                        >
                          {isDone && <Check size={10} weight="bold" />}
                          <span>
                            {stepNo}.{label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {canAdvanceFlow(flowTemplate, flowStep) && (
                    <div className="flex justify-end">
                      <Button
                        size="xs"
                        variant="soft"
                        onClick={() => setFlowStep((s) => s + 1)}
                      >
                        <span>推进到：{steps[flowStep]}</span>
                        <ArrowRight size={12} weight="bold" />
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* 联系人 & 关联文件名 */}
            <FieldLabel label="联系人" hint="多个用空格或逗号分隔">
              <Input
                value={contactsText}
                onChange={(e) => setContactsText(e.currentTarget.value)}
                placeholder="如：张工 李总"
              />
            </FieldLabel>

            <FieldLabel label="关联文件名" hint="仅记文件名（可用 Everything 搜索）">
              <Input
                value={fileNamesText}
                onChange={(e) => setFileNamesText(e.currentTarget.value)}
                placeholder="如：雨棚变更单.pdf"
              />
            </FieldLabel>

            {/* 关联会议 */}
            {meetings.some((m) => m.wikiLink.trim()) && (
              <FieldLabel label="关联会议">
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2">
                  {meetings
                    .filter((m) => m.wikiLink.trim())
                    .map((m) => {
                      const active = meetingLinks.includes(m.wikiLink);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => toggleMeeting(m.wikiLink)}
                          className={clsx(
                            "rounded-[6px] px-2 py-0.5 text-[11.5px] font-medium border transition-colors cursor-pointer",
                            active
                              ? "bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/30"
                              : "bg-[var(--bg-elevated)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:border-[var(--border-strong)]",
                          )}
                        >
                          {m.date.slice(5)} {m.title}
                        </button>
                      );
                    })}
                </div>
              </FieldLabel>
            )}

            {/* 完整 Markdown 备注编辑（补齐此前缺失的自由备注编辑能力） */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                  备注（支持 Markdown 与 [[双链]]）
                </span>
                <SegmentedControl
                  value={descMode}
                  onChange={setDescMode}
                  options={[
                    { value: "edit", label: "编辑" },
                    { value: "preview", label: "预览" },
                  ]}
                  ariaLabel="备注视图模式"
                />
              </div>
              {descMode === "edit" ? (
                <Textarea
                  rows={5}
                  value={description}
                  onChange={(e) => setDescription(e.currentTarget.value)}
                  placeholder="补充背景、变更细节、历史状态或 [[双链主题]]…"
                />
              ) : (
                <div className="min-h-[112px] rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2.5">
                  {description.trim() ? (
                    <MarkdownPreview
                      onWikiLink={(topic) => {
                        closeTaskDetail();
                        openWikiTopic(topic);
                      }}
                    >
                      {description}
                    </MarkdownPreview>
                  ) : (
                    <p className="text-[12.5px] text-[var(--text-muted)]">暂无备注</p>
                  )}
                </div>
              )}
            </div>

            <div className="text-[11.5px] text-[var(--text-muted)] pt-1">
              创建于 {task.createdDate}
              {task.completedDate ? ` · 完成于 ${task.completedDate}` : ""}
            </div>
          </div>

          {/* 底部操作栏 */}
          <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-[var(--border-divider)] bg-[var(--bg-surface)] shrink-0">
            <span className="text-[11px] text-[var(--text-muted)]">Ctrl+Enter 快速保存</span>
            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={closeTaskDetail}>
                取消
              </Button>
              <Button
                variant="primary"
                loading={saving}
                disabled={!title.trim()}
                onClick={() => void handleSave()}
              >
                保存更改
              </Button>
            </div>
          </div>
        </div>
      )}
    </Drawer>
  );
}
