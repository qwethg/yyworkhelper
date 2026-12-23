import { useEffect, useRef, useState } from "react";
import { Box, Group, Image, Paper, Progress, Text, Textarea, UnstyledButton } from "@mantine/core";
import { useHotkeys } from "@mantine/hooks";
import { useMeetingStore, useTaskStore, useTripStore } from "../store";
import { formToCreateInput, splitInputLines, type QuickFormValues } from "../lib/quick-input";
import { checkImageSize, pastedImageFile } from "../lib/screenshot-input";
import QuickConfirmModal from "./QuickConfirmModal";
import BatchConfirmModal from "./BatchConfirmModal";
import { api, type ParsedTask } from "../api";

/**
 * 快速任务输入框（今日页/总览页共用）。
 * 自包含组件：回车/失焦解析（AI 多行拆解优先，降级规则引擎）、截图粘贴识别、
 * 单人/批量确认弹窗、Ctrl+N 聚焦。
 * 行为与 2026-08-28 抽取前 TodayPage 内实现完全一致。
 */
export default function QuickInput({ autoFocus = false }: { autoFocus?: boolean }) {
  const { tasks, projects, createTask } = useTaskStore();
  const meetings = useMeetingStore((s) => s.meetings); // 快速录入确认弹窗「关联会议」下拉
  const [draft, setDraft] = useState("");
  const [parsed, setParsed] = useState<ParsedTask | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  // P2.5 卡 5：多行拆解批量确认
  const [batchItems, setBatchItems] = useState<ParsedTask[]>([]);
  const [batchOpen, setBatchOpen] = useState(false);
  // 截图输入（专项卡 1）：开关状态 / 缩略图预览 / 识别中
  const [screenshotEnabled, setScreenshotEnabled] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageParsing, setImageParsing] = useState(false);
  // AI 解析失败时提示原因（仍已降级规则引擎，不阻断录入）
  const [aiWarn, setAiWarn] = useState<string | null>(null);
  // 文本解析进行中（回车/失焦触发）：进度条 + 锁定输入框，让使用者明确当前状态
  const [parsing, setParsing] = useState(false);
  // 回车/失焦都可能触发解析，弹窗未开期间只发一次
  const submittingRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // 截图输入（专项卡 1）：读截图识别开关（默认关；读取失败按关处理，不影响录入）
  useEffect(() => {
    api
      .getScreenshotInputEnabled()
      .then(setScreenshotEnabled)
      .catch(() => setScreenshotEnabled(false));
  }, []);

  // 卡 5：应用内 Ctrl+N 聚焦快速输入框
  useHotkeys([
    [
      "ctrl+n",
      (e) => {
        e.preventDefault();
        inputRef.current?.focus();
      },
    ],
  ]);

  // autoFocus（今日页传入）：挂载即聚焦输入框；总览页不传，避免抢焦点
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  /**
   * 回车/失焦 → 解析 → 确认弹窗。
   * P2.5 卡 5：优先走 AI（多行逐行拆解，同一 ParsedTask 中间格式）；
   * AI 不可用（未配置/网络/脏响应）静默降级规则引擎——单行走原 parseTaskInput，
   * 多行逐行 parseTaskInput 后进批量确认弹窗。降级不报错不阻断。
   */
  const handleParse = async () => {
    const text = draft.trim();
    if (!text || submittingRef.current) return;
    const lines = splitInputLines(text);
    if (lines.length === 0) return;
    submittingRef.current = true;
    setParsing(true);
    try {
      let aiResults: ParsedTask[] | null = null;
      try {
        const r = await api.aiParseTasks(text);
        if (r.length > 0) aiResults = r;
        setAiWarn(null);
      } catch (e) {
        aiResults = null; // AI 不可用 → 降级规则引擎
        setAiWarn(`AI 识别失败，已用规则引擎兜底：${String(e)}`);
      }

      if (aiResults && aiResults.length === 1) {
        setParsed(aiResults[0]);
        setModalOpen(true);
      } else if (aiResults) {
        setBatchItems(aiResults);
        setBatchOpen(true);
      } else if (lines.length === 1) {
        setParsed(await api.parseTaskInput(lines[0]));
        setModalOpen(true);
      } else {
        setBatchItems(await Promise.all(lines.map((l) => api.parseTaskInput(l))));
        setBatchOpen(true);
      }
    } catch (e) {
      useTaskStore.setState({ error: String(e) });
      submittingRef.current = false;
      // 失败恢复：焦点回到输入框，草稿保留可改后重试
      inputRef.current?.focus();
    } finally {
      setParsing(false);
    }
  };

  /** File → base64 data URL（浏览器 FileReader，截图输入专用） */
  const fileToDataUrl = (file: File) =>
    new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error("图片读取失败"));
      r.readAsDataURL(file);
    });

  /**
   * 截图输入（专项卡 1）：粘贴图片 → 体积校验（拍板点 3）→ AI 识图 → 复用单人/批量确认弹窗。
   * 失败只提示不降级规则引擎（图片无规则可降，拍板点 9）；识别成功开弹窗时清掉预览。
   */
  const handleImagePaste = async (file: File) => {
    const sizeError = checkImageSize(file);
    if (sizeError) {
      useTaskStore.setState({ error: sizeError });
      return;
    }
    if (submittingRef.current) return;
    submittingRef.current = true;
    setImageParsing(true);
    try {
      const dataUrl = await fileToDataUrl(file);
      setImagePreview(dataUrl);
      const tasks = await api.aiParseImage(dataUrl);
      if (tasks.length === 0) {
        useTaskStore.setState({ error: "未识别到任务" });
      } else if (tasks.length === 1) {
        setParsed(tasks[0]);
        setModalOpen(true);
        setImagePreview(null);
      } else {
        setBatchItems(tasks);
        setBatchOpen(true);
        setImagePreview(null);
      }
    } catch (e) {
      useTaskStore.setState({ error: `截图识别失败：${String(e)}` });
    } finally {
      setImageParsing(false);
      submittingRef.current = false;
    }
  };

  /** 出差草稿勾选时登记出差记录（双链已由 formToCreateInput 随 description 写入任务） */
  const maybeCreateTrip = async (f: QuickFormValues) => {
    if (!f.tripEnabled || !f.tripStartDate?.trim()) return;
    await useTripStore.getState().createTrip({
      title: (f.tripTitle ?? "").trim() || "出差",
      startDate: f.tripStartDate.trim(),
      endDate: f.tripEndDate?.trim() || undefined,
      location: f.tripLocation?.trim() || undefined,
    });
  };

  const handleConfirm = async (values: QuickFormValues) => {
    try {
      await createTask(formToCreateInput(values));
      await maybeCreateTrip(values);
      setDraft("");
    } catch (e) {
      useTaskStore.setState({ error: String(e) });
    }
    setModalOpen(false);
    submittingRef.current = false;
    inputRef.current?.focus();
  };

  /** P2.5 卡 5：批量确认——逐条创建（复用单人确认的同一条 createTask 链路；含出差草稿的条目同样登记出差） */
  const handleBatchConfirm = async (selected: QuickFormValues[]) => {
    try {
      for (const f of selected) {
        await createTask(formToCreateInput(f));
        await maybeCreateTrip(f);
      }
      setDraft("");
    } catch (e) {
      useTaskStore.setState({ error: String(e) });
    }
    setBatchOpen(false);
    submittingRef.current = false;
    inputRef.current?.focus();
  };

  /** 取消：草稿保留，可修改后再次触发解析 */
  const handleCancel = () => {
    setModalOpen(false);
    submittingRef.current = false;
    inputRef.current?.focus();
  };

  const handleBatchCancel = () => {
    setBatchOpen(false);
    submittingRef.current = false;
    inputRef.current?.focus();
  };

  return (
    <>
      {/* W1：焦点录入框，标题下方第一位（录入逻辑与旧底部输入框完全一致） */}
      <Paper
        radius={12}
        py={4}
        px="sm"
        mb="md"
        style={{
          border: "2px solid var(--mantine-color-teal-7)",
          boxShadow: "0 2px 6px rgba(12,133,153,0.12)",
          background: "#fff",
        }}
      >
        {/* 截图输入（专项卡 1）：缩略图预览；识别失败保留预览可手动移除（识别中提示并入下方进度条） */}
        {(imagePreview || imageParsing) && (
          <Group gap="xs" mb={6}>
            {imagePreview && <Image src={imagePreview} h={48} w="auto" radius="sm" alt="截图预览" />}
            {imagePreview && !imageParsing && (
              <UnstyledButton onClick={() => setImagePreview(null)}>
                <Text size="xs" c="dimmed">
                  移除
                </Text>
              </UnstyledButton>
            )}
          </Group>
        )}
        {/* 解析进度反馈：不定态条纹进度条 + 状态文字（文本解析/截图识别共用） */}
        {(parsing || imageParsing) && (
          <Box mb={6}>
            <Text size="xs" c="dimmed" mb={2}>
              {imageParsing ? "截图识别中…" : "AI 解析中…"}
            </Text>
            <Progress value={100} animated size="sm" radius="xl" color="teal" />
          </Box>
        )}
        {/* AI 识别失败提示（已降级规则引擎，录入不受影响） */}
        {aiWarn && (
          <Text size="xs" c="orange" mb={4}>
            {aiWarn}
          </Text>
        )}
        <Textarea
          ref={inputRef}
          variant="unstyled"
          autosize
          minRows={1}
          maxRows={6}
          placeholder="✏️ 说句话就记下来，回车解析…（多行/截图粘贴亦可，Shift+Enter 换行）"
          value={draft}
          onChange={(e) => setDraft(e.currentTarget.value)}
          onBlur={() => void handleParse()}
          // 解析期间锁定输入，防止误触失焦/继续打字造成状态混乱
          disabled={parsing || imageParsing}
          onPaste={(e) => {
            // 截图输入（专项卡 1）：开关关 → 默认粘贴行为（拍板点 7）；
            // 遍历 items 判定图片（图文混排时 files 可能为空，拍板点 2）
            if (!screenshotEnabled) return;
            const file = pastedImageFile(e.clipboardData.items);
            if (!file) return; // 无图片 → 默认文本粘贴
            e.preventDefault();
            void handleImagePaste(file);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void handleParse();
            }
          }}
        />
      </Paper>
      <QuickConfirmModal
        opened={modalOpen}
        parsed={parsed}
        projectNames={projects.map((p) => p.name)}
        tasks={tasks}
        showFlow
        showMeetings
        meetings={meetings}
        onConfirm={(v) => void handleConfirm(v)}
        onCancel={handleCancel}
      />
      <BatchConfirmModal
        opened={batchOpen}
        items={batchItems}
        tasks={tasks}
        projectNames={projects.map((p) => p.name)}
        onConfirm={(sel) => void handleBatchConfirm(sel)}
        onCancel={handleBatchCancel}
      />
    </>
  );
}
