import { memo, useState, type ReactNode } from "react";
import clsx from "clsx";
import {
  ArrowRight,
  CalendarDots,
  Check,
  Flag,
  GitBranch,
  Paperclip,
  PencilSimple,
  Trash,
  User,
} from "@phosphor-icons/react";
import { useMeetingStore, useNavStore, useTaskStore } from "../store";
import { canAdvanceFlow, flowBadgeText } from "../lib/flow-helpers";
import { dueLabel, PRIORITY_LABELS } from "../lib/task-row-meta";
import { meetingsForTask } from "../lib/wikilink-helpers";
import { Badge, ConfirmPopover, Tooltip } from "./ui/primitives";
import { showToast } from "./ui/toast-store";
import type { Task } from "../api";

/**
 * 静谧双行任务行（Things 3 呼吸感 × Linear 渐进披露）：
 * - 圆形定制勾选环（高优带赤陶暖边，勾选时微弹 + 划线淡出 0.55s）
 * - 主行纯粹：标题为主角（点击直开右侧详情抽屉），阻塞/日期/项目色点克制右对齐
 * - 次行按需显示：仅在存在阶段/流转/联系人/文件/会议时渲染，零原生彩色 Emoji
 * - 编辑/删除/推进改为悬停浮现，删除走内联 ConfirmPopover（彻底告别 window.confirm）
 */
function TaskRow({
  task,
  today,
  dragHandle,
}: {
  task: Task;
  today: string;
  /** 列表手动排序拖动手柄（由调用方 useMemo 稳定传入） */
  dragHandle?: ReactNode;
}) {
  const completeTask = useTaskStore((s) => s.completeTask);
  const deleteTask = useTaskStore((s) => s.deleteTask);
  const updateTask = useTaskStore((s) => s.updateTask);
  const meetings = useMeetingStore((s) => s.meetings);
  const requestFocusMeeting = useMeetingStore((s) => s.requestFocusMeeting);
  const setPage = useNavStore((s) => s.setPage);
  const openTaskDetail = useNavStore((s) => s.openTaskDetail);

  const [completing, setCompleting] = useState(false);

  const done = task.status === "done";
  const cancelled = task.status === "cancelled";
  const closed = done || cancelled;
  const due = dueLabel(task, today);
  const dueIsToday = !closed && task.dueDate === today;
  const flowText = flowBadgeText(task.flowTemplate, task.flowStep);
  const flowAdvanceable = !closed && canAdvanceFlow(task.flowTemplate, task.flowStep);
  const linkedMeetings = meetingsForTask(task, meetings);

  const hasSubMeta =
    Boolean(task.phase) ||
    Boolean(flowText) ||
    task.priority !== "medium" ||
    task.contacts.length > 0 ||
    task.fileNames.length > 0 ||
    linkedMeetings.length > 0;

  const handleComplete = () => {
    if (completing) return;
    setCompleting(true);
    window.setTimeout(() => void completeTask(task.id), 520);
  };

  const handleToggle = () => {
    if (cancelled) return;
    if (done) {
      void updateTask({ id: task.id, status: "todo" });
      return;
    }
    handleComplete();
  };

  const handleDelete = async () => {
    try {
      await deleteTask(task.id);
      showToast("已删除任务", "default");
    } catch (e) {
      showToast(`删除失败：${String(e)}`, "error");
    }
  };

  return (
    <div
      className={clsx(
        "group relative py-2 transition-opacity duration-300",
        completing ? "opacity-0" : "opacity-100",
      )}
    >
      {/* 主行 */}
      <div className="flex items-center gap-2.5 min-w-0">
        {dragHandle && <div className="shrink-0 -ml-1">{dragHandle}</div>}

        {/* 定制圆形勾选框 */}
        <button
          type="button"
          disabled={cancelled || completing}
          onClick={handleToggle}
          aria-label={done ? "取消完成" : "标记完成"}
          className={clsx(
            "relative flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-all duration-150 cursor-pointer active:scale-90 disabled:opacity-40 disabled:cursor-not-allowed",
            done || completing
              ? "border-[var(--semantic-done)] bg-[var(--semantic-done)] text-white"
              : task.priority === "high"
                ? "border-[var(--warm)] bg-white hover:bg-[var(--warm-soft)]"
                : task.priority === "low"
                  ? "border-[var(--border-strong)] bg-white hover:bg-[var(--bg-subtle)]"
                  : "border-[#B8B1A6] bg-white hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]",
          )}
        >
          {(done || completing) && <Check size={11} weight="bold" />}
        </button>

        {/* 任务标题（点击打开右侧详情抽屉；悬浮显示备注预览） */}
        <Tooltip
          content={task.description ? task.description.slice(0, 260) : null}
          side="top"
        >
          <button
            type="button"
            onClick={() => openTaskDetail(task.id)}
            className="flex-1 min-w-0 text-left cursor-pointer"
          >
            <span
              className={clsx(
                "text-[14.5px] leading-[1.45] transition-colors",
                closed || completing
                  ? "text-[var(--text-muted)] line-through"
                  : "text-[var(--text-primary)] font-[450] group-hover:text-[var(--accent)]",
              )}
              style={
                !closed
                  ? {
                      backgroundImage: "linear-gradient(currentColor, currentColor)",
                      backgroundRepeat: "no-repeat",
                      backgroundPosition: "0 55%",
                      backgroundSize: completing ? "100% 1.5px" : "0% 1.5px",
                      transition: "background-size 0.28s ease, color 0.15s ease",
                    }
                  : undefined
              }
            >
              {task.title}
            </span>
          </button>
        </Tooltip>

        {/* 阻塞胶囊（低饱和紫灰，悬浮展示原因） */}
        {task.blocked && !closed && (
          <Tooltip content={task.blockedReason || "当前任务被阻塞"}>
            <span className="shrink-0">
              <Badge tone="blocked">阻塞</Badge>
            </span>
          </Tooltip>
        )}

        {/* 右侧默认信息（悬停时给快捷操作让位或淡出） */}
        <div className="flex items-center gap-2 shrink-0 group-hover:opacity-0 transition-opacity duration-150">
          {due && (
            <Badge tone={due.overdue ? "overdue" : dueIsToday ? "due" : "neutral"}>
              {due.text}
            </Badge>
          )}
          <div className="flex items-center gap-1.5 max-w-[120px]">
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: task.projectColor || "#8C857B" }}
            />
            <span className="text-[12px] text-[var(--text-muted)] truncate">
              {task.projectName}
            </span>
          </div>
        </div>

        {/* 悬停浮现快捷操作组 */}
        <div className="absolute right-0 top-1.5 hidden group-hover:flex items-center gap-0.5 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/95 px-1 py-0.5 shadow-[var(--shadow-card)] backdrop-blur-sm">
          {flowAdvanceable && (
            <Tooltip content="推进到流转下一步">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void updateTask({ id: task.id, flowStep: task.flowStep + 1 });
                }}
                className="h-6 px-1.5 inline-flex items-center gap-0.5 rounded-[6px] text-[11.5px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-pointer"
              >
                <span>推进</span>
                <ArrowRight size={11} weight="bold" />
              </button>
            </Tooltip>
          )}
          <Tooltip content="详情 / 编辑备注">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openTaskDetail(task.id);
              }}
              className="h-6 w-6 inline-flex items-center justify-center rounded-[6px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="编辑任务"
            >
              <PencilSimple size={13} />
            </button>
          </Tooltip>
          <ConfirmPopover
            title="确认删除该任务？"
            description={task.title}
            confirmLabel="删除"
            onConfirm={handleDelete}
          >
            <button
              type="button"
              onClick={(e) => e.stopPropagation()}
              className="h-6 w-6 inline-flex items-center justify-center rounded-[6px] text-[var(--text-muted)] hover:bg-[var(--semantic-overdue-soft)] hover:text-[var(--semantic-overdue)] cursor-pointer"
              aria-label="删除任务"
            >
              <Trash size={13} />
            </button>
          </ConfirmPopover>
        </div>
      </div>

      {/* 按需静谧次行（无附加元信息则保持单行） */}
      {hasSubMeta && (
        <div
          className={clsx(
            "mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-[var(--text-muted)]",
            dragHandle ? "pl-[48px]" : "pl-[28px]",
          )}
        >
          {task.phase && (
            <span className="text-[var(--text-secondary)]">{task.phase}</span>
          )}
          {task.priority !== "medium" && (
            <span
              className={clsx(
                "inline-flex items-center gap-1",
                task.priority === "high"
                  ? "text-[var(--warm)] font-medium"
                  : "text-[var(--text-muted)]",
              )}
            >
              <Flag size={11.5} weight={task.priority === "high" ? "fill" : "regular"} />
              {PRIORITY_LABELS[task.priority]}优先级
            </span>
          )}
          {flowText && (
            <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
              <GitBranch size={11.5} />
              <span>{flowText}</span>
            </span>
          )}
          {task.contacts.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <User size={11.5} />
              <span>{task.contacts.join(" / ")}</span>
            </span>
          )}
          {task.fileNames.length > 0 && (
            <Tooltip content={task.fileNames.join("\n")}>
              <span className="inline-flex items-center gap-1 cursor-default">
                <Paperclip size={11.5} />
                <span className="max-w-[160px] truncate">{task.fileNames[0]}</span>
                {task.fileNames.length > 1 && <span>+{task.fileNames.length - 1}</span>}
              </span>
            </Tooltip>
          )}
          {linkedMeetings.map((m) => (
            <Tooltip key={m.id} content={`[[${m.wikiLink}]]`}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  requestFocusMeeting(m.id);
                  setPage("meetings");
                }}
                className="inline-flex items-center gap-1 rounded-[5px] bg-[var(--accent-soft)]/70 px-1.5 py-0.2 text-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
              >
                <CalendarDots size={11.5} />
                <span className="max-w-[140px] truncate">{m.title}</span>
              </button>
            </Tooltip>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * memo 优化：列表/今日等页常一次渲染上百行，父级状态变动时浅比较跳过无关行。
 */
export default memo(TaskRow);
