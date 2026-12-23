import { useEffect, useRef, useState } from "react";
import {
  Image as ImageIcon,
  PaperPlaneTilt,
  PencilSimpleLine,
  Sparkle,
  Warning,
  X,
} from "@phosphor-icons/react";
import { useMeetingStore, useTaskStore, useTripStore } from "../store";
import { formToCreateInput, splitInputLines, type QuickFormValues } from "../lib/quick-input";
import { checkImageSize, pastedImageFile } from "../lib/screenshot-input";
import QuickConfirmModal from "./QuickConfirmModal";
import BatchConfirmModal from "./BatchConfirmModal";
import { Button, Modal } from "./ui/primitives";
import { showToast } from "./ui/toast-store";
import { api, type ParsedTask } from "../api";

/** 全局事件名：App 监听 Ctrl+N 时若当前在总览/今日页，派发此事件直接聚焦行内输入框 */
export const FOCUS_QUICK_INPUT_EVENT = "workhelper:focus-quick-input";

const SYNTAX_HINTS = [
  { label: "#滨海施工图", insert: "#滨海施工图 " },
  { label: "明天截止", insert: " 明天截止" },
  { label: "@张工确认", insert: " @张工确认" },
  { label: "出差", insert: " 10.9-10.12 出差" },
];

/**
 * 悬浮式快速录入命令舱（总览页 / 今日页 / 全局 Ctrl+N 浮层共用）。
 * 完整保留双层解析状态机（AI 增强 + 规则引擎兜底）、截图粘贴识别、防并发提交与 IME 保护。
 */
export default function QuickInput({
  autoFocus = false,
  onSuccess,
  showHints = true,
}: {
  autoFocus?: boolean;
  onSuccess?: () => void;
  showHints?: boolean;
}) {
  const { tasks, projects, createTask } = useTaskStore();
  const meetings = useMeetingStore((s) => s.meetings);
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);
  const [parsed, setParsed] = useState<ParsedTask | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [batchItems, setBatchItems] = useState<ParsedTask[]>([]);
  const [batchOpen, setBatchOpen] = useState(false);
  const [screenshotEnabled, setScreenshotEnabled] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageParsing, setImageParsing] = useState(false);
  const [aiWarn, setAiWarn] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);

  const submittingRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    api
      .getScreenshotInputEnabled()
      .then(setScreenshotEnabled)
      .catch(() => setScreenshotEnabled(false));
  }, []);

  useEffect(() => {
    if (autoFocus) {
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [autoFocus]);

  // 响应全局 Ctrl+N 聚焦信号
  useEffect(() => {
    const handler = () => inputRef.current?.focus();
    window.addEventListener(FOCUS_QUICK_INPUT_EVENT, handler);
    return () => window.removeEventListener(FOCUS_QUICK_INPUT_EVENT, handler);
  }, []);

  // 自动调节多行高度
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);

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
        aiResults = null;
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
      inputRef.current?.focus();
    } finally {
      setParsing(false);
    }
  };

  const fileToDataUrl = (file: File) =>
    new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error("图片读取失败"));
      r.readAsDataURL(file);
    });

  const handleImagePaste = async (file: File) => {
    const sizeError = checkImageSize(file);
    if (sizeError) {
      showToast(sizeError, "error");
      return;
    }
    if (submittingRef.current) return;
    submittingRef.current = true;
    setImageParsing(true);
    try {
      const dataUrl = await fileToDataUrl(file);
      setImagePreview(dataUrl);
      const result = await api.aiParseImage(dataUrl);
      if (result.length === 0) {
        showToast("未从截图中识别到任务", "warn");
      } else if (result.length === 1) {
        setParsed(result[0]);
        setModalOpen(true);
        setImagePreview(null);
      } else {
        setBatchItems(result);
        setBatchOpen(true);
        setImagePreview(null);
      }
    } catch (e) {
      showToast(`截图识别失败：${String(e)}`, "error", 3600);
    } finally {
      setImageParsing(false);
      submittingRef.current = false;
    }
  };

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
      showToast("任务已创建", "success");
      onSuccess?.();
    } catch (e) {
      showToast(`创建失败：${String(e)}`, "error");
    }
    setModalOpen(false);
    submittingRef.current = false;
    inputRef.current?.focus();
  };

  const handleBatchConfirm = async (selected: QuickFormValues[]) => {
    try {
      for (const f of selected) {
        await createTask(formToCreateInput(f));
        await maybeCreateTrip(f);
      }
      setDraft("");
      showToast(`已创建 ${selected.length} 条任务`, "success");
      onSuccess?.();
    } catch (e) {
      showToast(`批量创建失败：${String(e)}`, "error");
    }
    setBatchOpen(false);
    submittingRef.current = false;
    inputRef.current?.focus();
  };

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

  const busy = parsing || imageParsing;

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <div
          className="relative overflow-hidden rounded-[12px] bg-[var(--bg-elevated)] transition-all duration-200"
          style={{
            border: focused
              ? "1px solid var(--accent)"
              : "1px solid var(--border-hairline)",
            boxShadow: focused
              ? "0 0 0 3px var(--accent-ring), 0 4px 16px rgba(28,27,24,0.06)"
              : "0 2px 8px rgba(28,27,24,0.04)",
          }}
        >
          {/* AI 解析中顶部精致流光细线 */}
          {busy && <div className="h-[2.5px] w-full animate-shimmer-bar" />}

          <div className="px-3.5 py-2.5">
            {/* 截图缩略图预览 */}
            {imagePreview && (
              <div className="mb-2 flex items-center gap-2">
                <img
                  src={imagePreview}
                  alt="截图预览"
                  className="h-12 w-auto rounded-[6px] border border-[var(--border-hairline)] object-cover"
                />
                {!imageParsing && (
                  <button
                    type="button"
                    onClick={() => setImagePreview(null)}
                    className="inline-flex items-center gap-1 rounded-[6px] px-2 py-1 text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X size={12} />
                    移除
                  </button>
                )}
              </div>
            )}

            {/* AI 失败降级提示（不阻断录入） */}
            {aiWarn && (
              <div className="mb-2 flex items-start gap-1.5 rounded-[7px] bg-[var(--semantic-due-soft)] px-2.5 py-1.5 text-[11.5px] text-[var(--semantic-due)]">
                <Warning size={13} weight="fill" className="mt-0.5 shrink-0" />
                <span className="flex-1 leading-[1.4]">{aiWarn}</span>
                <button
                  type="button"
                  onClick={() => setAiWarn(null)}
                  className="opacity-70 hover:opacity-100 cursor-pointer"
                >
                  <X size={12} />
                </button>
              </div>
            )}

            <div className="flex items-start gap-2.5">
              <span className="mt-[3px] text-[var(--accent)] shrink-0">
                {busy ? (
                  <Sparkle size={16} weight="duotone" className="animate-pulse" />
                ) : (
                  <PencilSimpleLine size={16} weight="regular" />
                )}
              </span>

              <textarea
                ref={inputRef}
                rows={1}
                value={draft}
                disabled={busy}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onChange={(e) => setDraft(e.currentTarget.value)}
                placeholder={
                  busy
                    ? imageParsing
                      ? "正在识别截图中的任务…"
                      : "正在解析任务要素…"
                    : "说句话记下来，回车解析…（支持多行粘贴批量拆解）"
                }
                onPaste={(e) => {
                  if (!screenshotEnabled) return;
                  const file = pastedImageFile(e.clipboardData.items);
                  if (!file) return;
                  e.preventDefault();
                  void handleImagePaste(file);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void handleParse();
                  }
                }}
                className="w-full resize-none bg-transparent text-[14px] leading-[1.55] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none disabled:opacity-60"
              />

              <div className="flex items-center gap-1.5 shrink-0">
                {busy ? (
                  <span className="whitespace-nowrap px-2 py-1 text-[11.5px] font-medium text-[var(--accent)]">
                    {imageParsing ? "识图中…" : "解析中…"}
                  </span>
                ) : (
                  <Button
                    size="xs"
                    variant={draft.trim() ? "primary" : "ghost"}
                    disabled={!draft.trim()}
                    onClick={() => void handleParse()}
                    className="h-7 px-2.5"
                  >
                    <PaperPlaneTilt size={13} weight="fill" />
                    <span>解析</span>
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 语法微提示行 */}
        {showHints && (
          <div className="flex items-center justify-between gap-2 px-1 text-[11.5px] text-[var(--text-muted)]">
            <div className="flex flex-wrap items-center gap-1">
              <span>快捷语法：</span>
              {SYNTAX_HINTS.map((h) => (
                <button
                  key={h.label}
                  type="button"
                  onClick={() => {
                    setDraft((d) => `${d}${h.insert}`);
                    inputRef.current?.focus();
                  }}
                  className="rounded-[5px] px-1.5 py-0.5 text-[11px] font-mono bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {h.label}
                </button>
              ))}
              {screenshotEnabled && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] text-[var(--accent)]">
                  <ImageIcon size={12} />
                  支持 Ctrl+V 贴图
                </span>
              )}
            </div>
            <span className="shrink-0 hidden sm:inline">
              <kbd className="rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1 py-0.2 text-[10px]">
                Enter
              </kbd>{" "}
              解析 ·{" "}
              <kbd className="rounded-[4px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-1 py-0.2 text-[10px]">
                Shift+Enter
              </kbd>{" "}
              换行
            </span>
          </div>
        )}
      </div>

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

/** 全局 Ctrl+N 快速录入浮层（在非总览/今日页随时唤起） */
export function QuickCaptureModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title="快速录入任务" size="lg">
      <QuickInput autoFocus onSuccess={onClose} />
    </Modal>
  );
}
