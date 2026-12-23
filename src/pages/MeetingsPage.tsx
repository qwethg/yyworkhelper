import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import {
  CheckSquareOffset,
  FloppyDisk,
  LinkSimple,
  Notebook,
  Plus,
  Sparkle,
  Trash,
} from "@phosphor-icons/react";
import {
  api,
  MEETING_TYPES,
  type Meeting,
  type MeetingType,
  type ParsedTask,
  type Task,
} from "../api";
import { useMeetingStore, useNavStore, useTaskStore } from "../store";
import {
  formToCreateInput,
  splitContacts,
  type QuickFormValues,
} from "../lib/quick-input";
import { tasksForMeeting } from "../lib/wikilink-helpers";
import { localToday } from "../lib/today-groups";
import MarkdownPreview from "../components/MarkdownPreview";
import QuickConfirmModal from "../components/QuickConfirmModal";
import { MasterDetailLayout, MasterListItem } from "../components/ui/MasterDetailLayout";
import {
  Badge,
  Button,
  ConfirmPopover,
  EmptyState,
  ErrorBanner,
  Input,
  NativeSelect,
  SegmentedControl,
} from "../components/ui/primitives";
import { showToast } from "../components/ui/toast-store";

const TASK_STATUS_LABEL: Record<Task["status"], string> = {
  todo: "待办",
  in_progress: "进行中",
  done: "已完成",
  cancelled: "已取消",
};
const TASK_STATUS_TONE: Record<Task["status"], "neutral" | "accent" | "done"> = {
  todo: "neutral",
  in_progress: "accent",
  done: "done",
  cancelled: "neutral",
};

/**
 * 会议页（重大升级：左时间轴列表 + 右沉浸式 Markdown 纪要双栏工作台）：
 * 支持 编辑 / 分屏 / 预览 三模式、行内决议一键转任务、关联任务直开详情抽屉与 [[双链]] 直跳。
 */
export default function MeetingsPage() {
  const {
    meetings,
    loading,
    error,
    loadMeetings,
    createMeeting,
    updateMeeting,
    deleteMeeting,
    focusMeetingId,
    clearFocusMeeting,
  } = useMeetingStore();
  const projects = useTaskStore((s) => s.projects);
  const tasks = useTaskStore((s) => s.tasks);
  const createTask = useTaskStore((s) => s.createTask);
  const loadAll = useTaskStore((s) => s.loadAll);
  const openWikiTopic = useNavStore((s) => s.openWikiTopic);
  const openTaskDetail = useNavStore((s) => s.openTaskDetail);

  const [query, setQuery] = useState("");
  // "new" = 右侧新建草稿态；null = 未选；string = 会议 id
  const [selectedKey, setSelectedKey] = useState<string | "new" | null>(null);
  const [notesMode, setNotesMode] = useState<"edit" | "split" | "preview">("split");

  // 编辑草稿状态
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(localToday());
  const [type, setType] = useState<MeetingType>("其他");
  const [projectName, setProjectName] = useState("");
  const [attendeesText, setAttendeesText] = useState("");
  const [notes, setNotes] = useState("");
  const [wikiLink, setWikiLink] = useState("");
  const [saving, setSaving] = useState(false);

  // 决议生成任务
  const [decisionText, setDecisionText] = useState("");
  const [parsed, setParsed] = useState<ParsedTask | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);

  useEffect(() => {
    void loadMeetings();
    void loadAll();
  }, [loadMeetings, loadAll]);

  // 消费来自任务行/双链页的定位信号
  useEffect(() => {
    if (!focusMeetingId) return;
    clearFocusMeeting();
    if (meetings.some((m) => m.id === focusMeetingId)) {
      setSelectedKey(focusMeetingId);
    }
  }, [focusMeetingId, meetings, clearFocusMeeting]);

  const filteredMeetings = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return meetings;
    return meetings.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        (m.projectName ?? "").toLowerCase().includes(q) ||
        m.notes.toLowerCase().includes(q) ||
        m.wikiLink.toLowerCase().includes(q),
    );
  }, [meetings, query]);

  // 默认选中第一条会议
  const activeMeeting: Meeting | null =
    selectedKey === "new"
      ? null
      : (meetings.find((m) => m.id === selectedKey) ?? meetings[0] ?? null);

  const isCreating = selectedKey === "new";

  // 切换选中会议时回填编辑器
  useEffect(() => {
    if (isCreating) {
      setTitle("");
      setDate(localToday());
      setType("其他");
      setProjectName("");
      setAttendeesText("");
      setNotes("");
      setWikiLink("");
      setNotesMode("split");
      setDecisionText("");
      return;
    }
    if (!activeMeeting) return;
    setTitle(activeMeeting.title);
    setDate(activeMeeting.date);
    setType(activeMeeting.type);
    setProjectName(activeMeeting.projectName ?? "");
    setAttendeesText(activeMeeting.attendees.join(" "));
    setNotes(activeMeeting.notes);
    setWikiLink(activeMeeting.wikiLink);
    setDecisionText("");
  }, [isCreating, activeMeeting?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 计算是否存在未保存更改
  const isDirty = useMemo(() => {
    if (isCreating) return Boolean(title.trim() || notes.trim());
    if (!activeMeeting) return false;
    return (
      title !== activeMeeting.title ||
      date !== activeMeeting.date ||
      type !== activeMeeting.type ||
      projectName !== (activeMeeting.projectName ?? "") ||
      attendeesText !== activeMeeting.attendees.join(" ") ||
      notes !== activeMeeting.notes ||
      wikiLink !== activeMeeting.wikiLink
    );
  }, [isCreating, activeMeeting, title, date, type, projectName, attendeesText, notes, wikiLink]);

  const linkedTasks = activeMeeting ? tasksForMeeting(tasks, activeMeeting.wikiLink) : [];

  const handleSave = async () => {
    if (!title.trim() || !date.trim()) {
      showToast("请填写会议主题与日期", "warn");
      return;
    }
    setSaving(true);
    const attendees = splitContacts(attendeesText);
    const projectId = projectName
      ? projects.find((p) => p.name === projectName)?.id ?? null
      : null;
    try {
      if (isCreating) {
        const created = await createMeeting({
          title: title.trim(),
          date: date.trim(),
          type,
          projectId: projectId ?? undefined,
          attendees: attendees.length > 0 ? attendees : undefined,
          notes: notes || undefined,
          wikiLink: wikiLink.trim() || undefined,
        });
        setSelectedKey(created.id);
        showToast("已新建会议", "success");
      } else if (activeMeeting) {
        await updateMeeting({
          id: activeMeeting.id,
          title: title.trim(),
          date: date.trim(),
          type,
          projectId,
          attendees,
          notes,
          wikiLink: wikiLink.trim(),
        });
        showToast("会议纪要已保存", "success");
      }
    } catch (e) {
      showToast(`保存失败：${String(e)}`, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!activeMeeting) return;
    try {
      await deleteMeeting(activeMeeting.id);
      setSelectedKey(null);
      showToast("已删除会议", "default");
    } catch (e) {
      showToast(`删除失败：${String(e)}`, "error");
    }
  };

  const handleParseDecision = async () => {
    const text = decisionText.trim();
    if (!text) return;
    try {
      setParsed(await api.parseTaskInput(text));
      setQuickOpen(true);
    } catch (e) {
      showToast(`解析决议失败：${String(e)}`, "error");
    }
  };

  const handleConfirmTask = async (values: QuickFormValues) => {
    try {
      await createTask(formToCreateInput(values));
      setDecisionText("");
      showToast("已从决议创建任务", "success");
    } catch (e) {
      showToast(`创建任务失败：${String(e)}`, "error");
    }
    setQuickOpen(false);
  };

  return (
    <MasterDetailLayout
      title="会议"
      sidebarWidthClass="w-[296px]"
      searchValue={query}
      onSearchChange={setQuery}
      searchPlaceholder="搜索会议主题/纪要…"
      headerAction={
        <Button size="xs" variant="primary" onClick={() => setSelectedKey("new")}>
          <Plus size={13} weight="bold" />
          <span>新建</span>
        </Button>
      }
      sidebar={
        <div className="flex flex-col gap-1">
          {filteredMeetings.length === 0 && !loading && (
            <p className="px-2 py-8 text-center text-[12.5px] text-[var(--text-muted)]">
              暂无匹配会议
            </p>
          )}
          {filteredMeetings.map((m) => (
            <MasterListItem
              key={m.id}
              selected={!isCreating && activeMeeting?.id === m.id}
              onClick={() => setSelectedKey(m.id)}
              className="py-2.5"
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                  {m.date}
                </span>
                <Badge tone="accent">{m.type}</Badge>
              </div>
              <p className="text-[13px] font-medium text-[var(--text-primary)] line-clamp-1">
                {m.title}
              </p>
              <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--text-muted)] truncate">
                {m.projectName && <span>{m.projectName}</span>}
                {m.attendees.length > 0 && (
                  <span className="truncate">{m.attendees.join("、")}</span>
                )}
              </div>
            </MasterListItem>
          ))}
        </div>
      }
    >
      {error && (
        <div className="px-6 pt-4">
          <ErrorBanner message={`出错：${error}`} />
        </div>
      )}

      {!isCreating && !activeMeeting ? (
        <EmptyState
          icon={<Notebook size={24} weight="duotone" />}
          title="选择左侧会议或新建一条会议纪要"
          description="支持分屏编辑 Markdown 纪要、点击 [[双链]] 跳转、并将决议一键转为任务。"
          action={
            <Button variant="primary" size="sm" onClick={() => setSelectedKey("new")}>
              <Plus size={14} weight="bold" />
              <span>新建会议</span>
            </Button>
          }
        />
      ) : (
        <div
          className="flex flex-col h-full min-h-0"
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
              e.preventDefault();
              void handleSave();
            }
          }}
        >
          {/* 顶部元数据与操作栏 */}
          <div className="shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-6 py-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <input
                value={title}
                onChange={(e) => setTitle(e.currentTarget.value)}
                placeholder="输入会议主题…"
                className="flex-1 min-w-0 bg-transparent text-[20px] font-bold tracking-[-0.02em] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              <div className="flex items-center gap-2 shrink-0">
                {isDirty && (
                  <span className="text-[11.5px] text-[var(--warm)] font-medium">未保存</span>
                )}
                {!isCreating && activeMeeting && (
                  <ConfirmPopover
                    title={`删除会议「${activeMeeting.title}」？`}
                    confirmLabel="删除"
                    onConfirm={handleDelete}
                  >
                    <Button size="sm" variant="ghost" aria-label="删除会议">
                      <Trash size={14} className="text-[var(--semantic-overdue)]" />
                    </Button>
                  </ConfirmPopover>
                )}
                <Button
                  size="sm"
                  variant="primary"
                  loading={saving}
                  disabled={!title.trim() || !date.trim()}
                  onClick={() => void handleSave()}
                >
                  <FloppyDisk size={14} />
                  <span>{isCreating ? "创建会议" : "保存"}</span>
                </Button>
              </div>
            </div>

            {/* 紧凑属性行 */}
            <div className="grid grid-cols-12 gap-2.5">
              <div className="col-span-3">
                <Input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.currentTarget.value)}
                  className="h-8 text-[12.5px]"
                />
              </div>
              <div className="col-span-2">
                <NativeSelect
                  value={type}
                  onChange={(e) => setType((e.currentTarget.value as MeetingType) ?? "其他")}
                  className="h-8 text-[12.5px]"
                >
                  {MEETING_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="col-span-3">
                <NativeSelect
                  value={projectName}
                  onChange={(e) => setProjectName(e.currentTarget.value)}
                  className="h-8 text-[12.5px]"
                >
                  <option value="">不关联项目</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.name}>
                      {p.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="col-span-4">
                <Input
                  value={attendeesText}
                  onChange={(e) => setAttendeesText(e.currentTarget.value)}
                  placeholder="参会人（空格或逗号分隔）"
                  className="h-8 text-[12.5px]"
                />
              </div>
            </div>

            {/* 双链与视图模式栏 */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-1 min-w-[220px] max-w-[420px]">
                <LinkSimple size={14} className="text-[var(--text-muted)] shrink-0" />
                <Input
                  value={wikiLink}
                  onChange={(e) => setWikiLink(e.currentTarget.value)}
                  placeholder="双链名（留空自动取「日期+主题」）"
                  className="h-7 text-[12px] font-mono"
                />
                {!isCreating && activeMeeting?.wikiLink.trim() && (
                  <button
                    type="button"
                    onClick={() => openWikiTopic(activeMeeting.wikiLink.trim())}
                    className="shrink-0 rounded-[6px] bg-[var(--accent-soft)] px-2 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[#D5E9E7] cursor-pointer"
                  >
                    查看双链
                  </button>
                )}
              </div>
              <SegmentedControl
                value={notesMode}
                onChange={setNotesMode}
                ariaLabel="纪要视图模式"
                options={[
                  { value: "edit", label: "编辑" },
                  { value: "split", label: "分屏" },
                  { value: "preview", label: "预览" },
                ]}
              />
            </div>
          </div>

          {/* 中央沉浸式 Markdown 纪要区 */}
          <div className="flex-1 min-h-0 flex overflow-hidden">
            {(notesMode === "edit" || notesMode === "split") && (
              <div
                className={clsx(
                  "flex-1 min-w-0 flex flex-col p-5 overflow-y-auto",
                  notesMode === "split" && "border-r border-[var(--border-hairline)]",
                )}
              >
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.currentTarget.value)}
                  placeholder="在此记录会议纪要（支持 Markdown：标题、列表、表格、加粗、[[双链]]）…&#10;&#10;Ctrl+S 快速保存"
                  className="flex-1 w-full min-h-[220px] resize-none bg-transparent text-[14px] leading-[1.7] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
              </div>
            )}
            {(notesMode === "preview" || notesMode === "split") && (
              <div className="flex-1 min-w-0 overflow-y-auto p-5 bg-[var(--bg-elevated)]/45">
                {notes.trim() ? (
                  <MarkdownPreview onWikiLink={(topic) => openWikiTopic(topic)}>
                    {notes}
                  </MarkdownPreview>
                ) : (
                  <p className="text-[13px] text-[var(--text-muted)]">暂无纪要内容，右侧实时预览。</p>
                )}
              </div>
            )}
          </div>

          {/* 底部行动栏：决议一键转任务 + 关联任务 */}
          {!isCreating && activeMeeting && (
            <div className="shrink-0 border-t border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-6 py-3 flex flex-col gap-2.5">
              <div className="flex items-center gap-2">
                <Sparkle size={15} className="text-[var(--accent)] shrink-0" />
                <Input
                  value={decisionText}
                  onChange={(e) => setDecisionText(e.currentTarget.value)}
                  placeholder="输入会议决议，回车解析生成关联任务…"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void handleParseDecision();
                    }
                  }}
                  className="h-8 flex-1 text-[13px]"
                />
                <Button
                  size="sm"
                  variant="soft"
                  disabled={!decisionText.trim()}
                  onClick={() => void handleParseDecision()}
                >
                  解析决议
                </Button>
              </div>

              {linkedTasks.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                  <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-muted)] shrink-0">
                    <CheckSquareOffset size={13} />
                    关联任务 ({linkedTasks.length})
                  </span>
                  {linkedTasks.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => openTaskDetail(t.id)}
                      className="inline-flex items-center gap-1.5 rounded-[7px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-1 text-[12px] hover:border-[var(--accent)]/40 transition-colors shrink-0 cursor-pointer"
                    >
                      <Badge tone={TASK_STATUS_TONE[t.status]}>
                        {TASK_STATUS_LABEL[t.status]}
                      </Badge>
                      <span
                        className={clsx(
                          "max-w-[180px] truncate",
                          t.status === "done"
                            ? "text-[var(--text-muted)] line-through"
                            : "text-[var(--text-primary)]",
                        )}
                      >
                        {t.title}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <QuickConfirmModal
        opened={quickOpen}
        parsed={parsed}
        projectNames={projects.map((p) => p.name)}
        title="决议生成任务"
        confirmLabel="创建任务"
        showMeetings
        meetings={meetings}
        meetingLinks={activeMeeting?.wikiLink.trim() ? [activeMeeting.wikiLink] : []}
        onConfirm={(v) => void handleConfirmTask(v)}
        onCancel={() => setQuickOpen(false)}
      />
    </MasterDetailLayout>
  );
}
