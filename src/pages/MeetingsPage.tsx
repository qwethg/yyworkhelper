import MarkdownPreview from "../components/MarkdownPreview";
import { useEffect, useState } from "react";
import {
  Badge,
  Box,
  Button,
  Divider,
  Group,
  Modal,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
  UnstyledButton,
} from "@mantine/core";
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
import QuickConfirmModal from "../components/QuickConfirmModal";
import { GroupSection } from "../components/GroupSection";

/** 关联任务列表的状态文案/配色（与 QuickConfirmModal 相似任务区块同口径） */
const TASK_STATUS_LABEL: Record<Task["status"], string> = {
  todo: "待办",
  in_progress: "进行中",
  done: "已完成",
  cancelled: "已取消",
};
const TASK_STATUS_COLOR: Record<Task["status"], string> = {
  todo: "gray",
  in_progress: "blue",
  done: "green",
  cancelled: "gray",
};

/** 会议表单（新建/编辑共用一个弹窗；meeting 为 null = 新建） */
function MeetingFormModal({
  meeting,
  onClose,
}: {
  meeting: Meeting | null;
  onClose: () => void;
}) {
  const projects = useTaskStore((s) => s.projects);
  const tasks = useTaskStore((s) => s.tasks);
  const createTask = useTaskStore((s) => s.createTask);
  const requestFocusTask = useTaskStore((s) => s.requestFocusTask);
  const { meetings, createMeeting, updateMeeting, deleteMeeting } = useMeetingStore();
  const setPage = useNavStore((s) => s.setPage);
  const openWikiTopic = useNavStore((s) => s.openWikiTopic);

  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [type, setType] = useState<MeetingType>("其他");
  const [projectName, setProjectName] = useState<string | null>(null);
  const [attendeesText, setAttendeesText] = useState("");
  const [notes, setNotes] = useState("");
  // 纪要是主输入区：支持 Markdown，提供编辑/预览切换
  const [notesMode, setNotesMode] = useState<"edit" | "preview">("edit");
  const [wikiLink, setWikiLink] = useState("");
  // 决议生成任务：输入决议文本 → parseTaskInput → QuickConfirmModal → createTask
  const [decisionText, setDecisionText] = useState("");
  const [parsed, setParsed] = useState<ParsedTask | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);

  // 父组件仅在 editing !== undefined 时挂载本组件（null = 新建），挂载即打开；
  // 新建时 meeting 为 null，不能用 meeting !== null 当 opened（否则新建弹窗永远不显示）
  useEffect(() => {
    setTitle(meeting?.title ?? "");
    setDate(meeting?.date ?? localToday());
    setType(meeting?.type ?? "其他");
    setProjectName(meeting?.projectName ?? null);
    setAttendeesText((meeting?.attendees ?? []).join(" "));
    setNotes(meeting?.notes ?? "");
    setNotesMode("edit");
    setWikiLink(meeting?.wikiLink ?? "");
    setDecisionText("");
  }, [meeting]);

  const projectIdOf = (name: string | null) =>
    name ? (projects.find((p) => p.name === name)?.id ?? null) : null;

  // 关联任务：title/description 引用了本会议双链（用 store 里的保存值，未保存的改名不影响列表）
  const linkedTasks = meeting ? tasksForMeeting(tasks, meeting.wikiLink) : [];

  const handleSave = async () => {
    const attendees = splitContacts(attendeesText);
    try {
      if (meeting) {
        await updateMeeting({
          id: meeting.id,
          title: title.trim(),
          date: date.trim(),
          type,
          projectId: projectIdOf(projectName), // 表单带项目字段即总是提交；清空 = 解除关联
          attendees,
          notes,
          wikiLink: wikiLink.trim(),
        });
      } else {
        await createMeeting({
          title: title.trim(),
          date: date.trim(),
          type,
          projectId: projectIdOf(projectName) ?? undefined,
          attendees: attendees.length > 0 ? attendees : undefined,
          notes: notes || undefined,
          wikiLink: wikiLink.trim() || undefined, // 留空 → Rust 侧自动「YYYYMMDD + 标题」
        });
      }
      onClose();
    } catch (e) {
      useMeetingStore.setState({ error: String(e) });
    }
  };

  const handleDelete = async () => {
    if (!meeting) return;
    if (!window.confirm(`删除会议「${meeting.title}」？`)) return;
    try {
      await deleteMeeting(meeting.id);
      onClose();
    } catch (e) {
      useMeetingStore.setState({ error: String(e) });
    }
  };

  /** 决议 → 复用快速录入解析链路（零新解析逻辑） */
  const handleParseDecision = async () => {
    const text = decisionText.trim();
    if (!text) return;
    try {
      setParsed(await api.parseTaskInput(text));
      setQuickOpen(true);
    } catch (e) {
      useMeetingStore.setState({ error: String(e) });
    }
  };

  /** 确认创建：关联会议多选默认带本会议双链（可增删），description 由 formToCreateInput 拼 */
  const handleConfirmTask = async (values: QuickFormValues) => {
    if (!meeting) return;
    try {
      await createTask(formToCreateInput(values));
      setDecisionText("");
    } catch (e) {
      useMeetingStore.setState({ error: String(e) });
    }
    setQuickOpen(false);
  };

  /** 点击关联任务 → 关弹窗，跳列表页定位该任务行 */
  const jumpToTask = (taskId: string) => {
    requestFocusTask(taskId);
    setPage("list");
    onClose();
  };

  /** 纪要预览里点击 [[双链]] → 关弹窗，跳双链页选中该主题 */
  const handleWikiLinkClick = (topic: string) => {
    onClose();
    openWikiTopic(topic);
  };

  return (
    <Modal
      opened
      onClose={onClose}
      title={meeting ? "编辑会议" : "新建会议"}
      centered
      size={840}
      padding="lg"
    >
      <Stack gap="md">
        <TextInput
          label="主题"
          value={title}
          onChange={(e) => setTitle(e.currentTarget.value)}
        />
        <Group grow>
          <TextInput
            label="日期"
            value={date}
            onChange={(e) => setDate(e.currentTarget.value)}
            placeholder="YYYY-MM-DD"
          />
          <Select
            label="类型"
            data={[...MEETING_TYPES]}
            value={type}
            onChange={(v) => setType((v as MeetingType) ?? "其他")}
          />
        </Group>
        <Select
          label="项目"
          data={projects.map((p) => p.name)}
          value={projectName}
          onChange={setProjectName}
          placeholder="不关联"
          clearable
        />
        <TextInput
          label="参会人"
          value={attendeesText}
          onChange={(e) => setAttendeesText(e.currentTarget.value)}
          placeholder="多个用空格或逗号分隔"
        />
        {/* 纪要：主输入区，支持 Markdown，编辑/预览切换 */}
        <Box>
          <Group justify="space-between" mb={4}>
            <Text size="sm" fw={500}>
              纪要
            </Text>
            <SegmentedControl
              size="xs"
              value={notesMode}
              onChange={(v) => setNotesMode(v as "edit" | "preview")}
              data={[
                { label: "编辑", value: "edit" },
                { label: "预览", value: "preview" },
              ]}
            />
          </Group>
          {notesMode === "edit" ? (
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.currentTarget.value)}
              autosize
              minRows={8}
              placeholder="支持 Markdown 格式（标题、列表、加粗、[[双链]] 等）"
            />
          ) : (
            <Box
              p="md"
              style={{
                border: "1px solid var(--mantine-color-default-border)",
                borderRadius: "var(--mantine-radius-sm)",
                minHeight: 220,
              }}
            >
              {notes.trim() ? (
                <MarkdownPreview onWikiLink={handleWikiLinkClick}>{notes}</MarkdownPreview>
              ) : (
                <Text size="sm" c="dimmed">
                  暂无纪要内容
                </Text>
              )}
            </Box>
          )}
        </Box>
        <TextInput
          label="双链名"
          value={wikiLink}
          onChange={(e) => setWikiLink(e.currentTarget.value)}
          placeholder="留空自动取「日期+主题」"
          description={wikiLink.trim() ? `展示为 [[${wikiLink.trim()}]]` : undefined}
        />
        {/* 关联任务：title/description 引用了本会议双链的全部任务（派生，零新表） */}
        {meeting && linkedTasks.length > 0 && (
          <>
            <Divider label={`关联任务（${linkedTasks.length}）`} labelPosition="left" />
            <Stack gap={2}>
              {linkedTasks.map((t) => {
                const closed = t.status === "done" || t.status === "cancelled";
                return (
                  <Group key={t.id} gap="xs" wrap="nowrap">
                    <Badge size="sm" variant="light" color={TASK_STATUS_COLOR[t.status]}>
                      {TASK_STATUS_LABEL[t.status]}
                    </Badge>
                    {/* 点击跳列表页定位该任务行 */}
                    <UnstyledButton
                      style={{ flex: 1, minWidth: 0 }}
                      onClick={() => jumpToTask(t.id)}
                    >
                      <Text
                        size="sm"
                        td={closed ? "line-through" : undefined}
                        c={closed ? "dimmed" : undefined}
                        lineClamp={1}
                      >
                        {t.title}
                      </Text>
                    </UnstyledButton>
                    {t.dueDate && !closed && (
                      <Text size="xs" c="dimmed">
                        截止 {t.dueDate}
                      </Text>
                    )}
                  </Group>
                );
              })}
            </Stack>
          </>
        )}
        {/* 决议生成任务：仅编辑既有会议时可用（需已有 wikiLink） */}
        {meeting && (
          <>
            <Divider label="决议生成任务" labelPosition="left" />
            <Group wrap="nowrap" align="flex-end">
              <TextInput
                style={{ flex: 1 }}
                value={decisionText}
                onChange={(e) => setDecisionText(e.currentTarget.value)}
                placeholder="输入决议文本，解析后确认生成任务"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleParseDecision();
                  }
                }}
              />
              <Button
                variant="light"
                disabled={!decisionText.trim()}
                onClick={() => void handleParseDecision()}
              >
                解析决议
              </Button>
            </Group>
            <Text size="xs" c="dimmed">
              生成的任务默认关联本会议（确认弹窗里可增删关联）
            </Text>
          </>
        )}
        <Group justify="space-between" mt="xs">
          {meeting ? (
            <Button variant="subtle" color="red" onClick={() => void handleDelete()}>
              删除
            </Button>
          ) : (
            <span />
          )}
          <Group gap="sm">
            <Button variant="default" onClick={onClose}>
              取消
            </Button>
            <Button
              disabled={!title.trim() || !date.trim()}
              onClick={() => void handleSave()}
            >
              保存
            </Button>
          </Group>
        </Group>
      </Stack>
      <QuickConfirmModal
        opened={quickOpen}
        parsed={parsed}
        projectNames={projects.map((p) => p.name)}
        title="决议生成任务"
        confirmLabel="创建任务"
        showMeetings
        meetings={meetings}
        meetingLinks={meeting?.wikiLink.trim() ? [meeting.wikiLink] : []}
        onConfirm={(v) => void handleConfirmTask(v)}
        onCancel={() => setQuickOpen(false)}
      />
    </Modal>
  );
}

function MeetingRow({ meeting, onEdit }: { meeting: Meeting; onEdit: () => void }) {
  const openWikiTopic = useNavStore((s) => s.openWikiTopic);
  return (
    <Group gap="sm" wrap="nowrap" py={2}>
      <Text size="sm" c="dimmed" style={{ flexShrink: 0 }}>
        {meeting.date}
      </Text>
      <Badge size="sm" variant="light" color="teal">
        {meeting.type}
      </Badge>
      <Text size="sm" style={{ flex: 1 }} lineClamp={1}>
        {meeting.title}
      </Text>
      {meeting.projectName && (
        <Badge size="sm" variant="light" color="gray">
          {meeting.projectName}
        </Badge>
      )}
      {meeting.attendees.length > 0 && (
        <Text size="xs" c="dimmed" lineClamp={1}>
          {meeting.attendees.join("、")}
        </Text>
      )}
      {/* 双链名可点：跳双链页选中该主题 */}
      {meeting.wikiLink.trim() && (
        <UnstyledButton
          style={{ flexShrink: 0 }}
          onClick={() => openWikiTopic(meeting.wikiLink.trim())}
        >
          <Text size="xs" c="teal">
            [[{meeting.wikiLink}]]
          </Text>
        </UnstyledButton>
      )}
      <UnstyledButton onClick={onEdit}>
        <Text size="xs" c="dimmed">
          编辑
        </Text>
      </UnstyledButton>
    </Group>
  );
}

/** P3 卡 7：会议页（按日期倒序列表 + 新建/编辑弹窗 + 决议生成任务）。 */
export default function MeetingsPage() {
  const { meetings, loading, error, loadMeetings, focusMeetingId, clearFocusMeeting } =
    useMeetingStore();
  const loadProjects = useTaskStore((s) => s.loadProjects);
  const loadAll = useTaskStore((s) => s.loadAll); // 会议弹窗「关联任务」列表的数据源
  // undefined = 弹窗关闭；null = 新建；Meeting = 编辑
  const [editing, setEditing] = useState<Meeting | null | undefined>(undefined);
  // P3 卡 8：双链页跳入时短暂高亮目标会议行
  const [highlightId, setHighlightId] = useState<string | null>(null);

  useEffect(() => {
    void loadMeetings();
    void loadProjects(); // 项目下拉 + 决议确认弹窗联想用
    void loadAll(); // 任务列表（关联任务派生）+ 项目
  }, [loadMeetings, loadProjects, loadAll]);

  // 消费双链页定位信号：滚动到目标行并短暂高亮
  useEffect(() => {
    if (!focusMeetingId) return;
    clearFocusMeeting();
    if (!meetings.some((m) => m.id === focusMeetingId)) return;
    document.getElementById(`meeting-row-${focusMeetingId}`)?.scrollIntoView({ block: "center" });
    setHighlightId(focusMeetingId);
    const timer = setTimeout(() => setHighlightId(null), 2000);
    return () => clearTimeout(timer);
  }, [focusMeetingId, meetings, clearFocusMeeting]);

  // 编辑中的对象跟 store 同步（保存后取最新值），已删除则关弹窗
  const current =
    editing == null ? null : (meetings.find((m) => m.id === editing.id) ?? null);

  return (
    <ScrollArea h="100vh" p="md">
      <Group mb="md" justify="space-between">
        <Title order={3}>会议</Title>
        <Button size="compact-sm" variant="light" onClick={() => setEditing(null)}>
          新建会议
        </Button>
      </Group>
      {error && <Text c="red">出错：{error}</Text>}
      {loading && <Text c="dimmed">加载中…</Text>}
      {!loading && meetings.length === 0 && (
        <Text c="dimmed" size="sm">
          暂无会议，点右上角「新建会议」开始记录。
        </Text>
      )}
      {meetings.length > 0 && (
        <GroupSection label="会议记录" count={meetings.length}>
          {meetings.map((m) => (
            <Box
              key={m.id}
              id={`meeting-row-${m.id}`}
              bg={highlightId === m.id ? "teal.0" : undefined}
              style={{ borderRadius: "var(--mantine-radius-sm)" }}
            >
              <MeetingRow meeting={m} onEdit={() => setEditing(m)} />
            </Box>
          ))}
        </GroupSection>
      )}
      {editing !== undefined && (
        <MeetingFormModal
          meeting={editing === null ? null : current}
          onClose={() => setEditing(undefined)}
        />
      )}
    </ScrollArea>
  );
}
