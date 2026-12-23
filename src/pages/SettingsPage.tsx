import { useEffect, useState, type ReactNode } from "react";
import clsx from "clsx";
import {
  ArrowRight,
  Database,
  Export,
  FileText,
  Sparkle,
  Tag,
} from "@phosphor-icons/react";
import { api, type ImportStats, type MeetingImportStats } from "../api";
import { useMeetingStore, useNavStore, useTaskStore } from "../store";
import AiSettings from "../components/AiSettings";
import TagManager from "../components/TagManager";
import { Badge, Button, Card, ErrorBanner, FieldLabel, Input, Textarea } from "../components/ui/primitives";
import { showToast } from "../components/ui/toast-store";

type SectionKey = "ai" | "tags" | "export" | "brief" | "import";

const SECTIONS: { key: SectionKey; label: string; icon: ReactNode }[] = [
  { key: "ai", label: "AI 与截图识别", icon: <Sparkle size={15} /> },
  { key: "tags", label: "标签管理", icon: <Tag size={15} /> },
  { key: "export", label: "Obsidian 导出", icon: <Export size={15} /> },
  { key: "brief", label: "今日速报模板", icon: <FileText size={15} /> },
  { key: "import", label: "历史数据导入", icon: <Database size={15} /> },
];

/** 设置页：左侧分类导航 + 右侧卡片化配置表单 */
export default function SettingsPage() {
  const [section, setSection] = useState<SectionKey>("ai");
  const [report, setReport] = useState<ImportStats | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [path, setPath] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [template, setTemplate] = useState<string | null>(null);
  const [exportPath, setExportPath] = useState<string | null>(null);
  const [meetingPath, setMeetingPath] = useState("");
  const [meetingStats, setMeetingStats] = useState<MeetingImportStats | null>(null);
  const [meetingRunning, setMeetingRunning] = useState(false);

  const loadAll = useTaskStore((s) => s.loadAll);
  const loadMeetings = useMeetingStore((s) => s.loadMeetings);
  const setPage = useNavStore((s) => s.setPage);

  useEffect(() => {
    api
      .importReport()
      .then((r) => {
        setReport(r);
        setLoaded(true);
      })
      .catch((e) => {
        setError(String(e));
        setLoaded(true);
      });
    api
      .getBriefTemplate()
      .then(setTemplate)
      .catch((e) => setError(String(e)));
    api
      .getExportPath()
      .then((p) => setExportPath(p ?? ""))
      .catch((e) => setError(String(e)));
  }, []);

  const doImport = async () => {
    setRunning(true);
    setError(null);
    try {
      const stats = await api.importMdFile(path);
      if (!stats.alreadyImported) {
        await loadAll();
        setReport(await api.importReport());
        showToast("2026.md 导入完成", "success");
      } else {
        showToast("已导入过，未重复写库", "warn");
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setRunning(false);
    }
  };

  const saveTemplate = async () => {
    if (template === null) return;
    setError(null);
    try {
      await api.saveBriefTemplate(template);
      showToast("速报模板已保存", "success");
    } catch (e) {
      setError(String(e));
    }
  };

  const saveExportPath = async () => {
    if (exportPath === null) return;
    setError(null);
    try {
      await api.setExportPath(exportPath.trim());
      showToast("导出路径已保存", "success");
    } catch (e) {
      setError(String(e));
    }
  };

  const doImportMeetings = async () => {
    setMeetingRunning(true);
    setError(null);
    try {
      const stats = await api.importMeetingsMd(meetingPath.trim());
      setMeetingStats(stats);
      if (stats.added > 0) await loadMeetings();
      showToast(`导入完成：新增 ${stats.added} 场`, "success");
    } catch (e) {
      setError(String(e));
    } finally {
      setMeetingRunning(false);
    }
  };

  return (
    <div className="flex h-full min-h-0">
      {/* 左侧二级分类 */}
      <aside className="w-[210px] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 px-3 py-5 flex flex-col gap-1">
        <h1 className="px-2.5 pb-3 text-[16px] font-bold tracking-[-0.015em] text-[var(--text-primary)]">
          设置
        </h1>
        {SECTIONS.map((s) => {
          const active = section === s.key;
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => setSection(s.key)}
              className={clsx(
                "flex items-center gap-2 rounded-[8px] px-2.5 py-2 text-[13px] transition-colors cursor-pointer text-left",
                active
                  ? "bg-[var(--bg-elevated)] text-[var(--accent)] font-semibold shadow-[0_1px_2px_rgba(28,27,24,0.06)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)] font-medium",
              )}
            >
              <span className={active ? "text-[var(--accent)]" : "text-[var(--text-muted)]"}>
                {s.icon}
              </span>
              <span>{s.label}</span>
            </button>
          );
        })}
      </aside>

      {/* 右侧配置内容区 */}
      <main className="flex-1 min-w-0 overflow-y-auto bg-[var(--bg-surface)]">
        <div className="mx-auto max-w-[780px] px-7 py-6 flex flex-col gap-4">
          {error && <ErrorBanner message={error} onClose={() => setError(null)} />}

          {section === "ai" && <AiSettings />}

          {section === "tags" && <TagManager />}

          {section === "export" && (
            <Card className="p-5 flex flex-col gap-3.5">
              <div>
                <h3 className="text-[14.5px] font-semibold text-[var(--text-primary)]">
                  Obsidian md 单向导出
                </h3>
                <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                  每次写操作自动重新生成任务与「会议记录.md」只读副本；Obsidian 侧修改不会回库。留空即静默暂停。
                </p>
              </div>
              {exportPath === null ? (
                <p className="text-[12.5px] text-[var(--text-muted)]">读取导出配置…</p>
              ) : (
                <div className="flex items-end gap-2.5">
                  <FieldLabel label="目标文件路径（Obsidian vault 内）" className="flex-1">
                    <Input
                      placeholder={"如 D:\\Notes\\Vault\\...\\工作记录\\2026_导出.md"}
                      value={exportPath}
                      onChange={(e) => setExportPath(e.currentTarget.value)}
                      className="font-mono text-[12.5px]"
                    />
                  </FieldLabel>
                  <Button variant="primary" size="md" onClick={() => void saveExportPath()}>
                    保存路径
                  </Button>
                </div>
              )}
            </Card>
          )}

          {section === "brief" && (
            <Card className="p-5 flex flex-col gap-3.5">
              <div>
                <h3 className="text-[14.5px] font-semibold text-[var(--text-primary)]">
                  今日速报模板
                </h3>
                <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                  用于总览与今日页一键生成纯文本速报并复制到剪贴板，发给微信自己。
                </p>
              </div>
              {template === null ? (
                <p className="text-[12.5px] text-[var(--text-muted)]">读取模板…</p>
              ) : (
                <>
                  <Textarea
                    value={template}
                    onChange={(e) => setTemplate(e.currentTarget.value)}
                    rows={9}
                    className="font-mono text-[12.5px]"
                  />
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[11.5px] text-[var(--text-muted)]">
                      占位符：{"{{date}}"} {"{{overdue}}"} {"{{dueToday}}"} {"{{highPriority}}"}{" "}
                      {"{{inProgress}}"} {"{{doneToday}}"} {"{{doneCount}}"}
                    </p>
                    <Button variant="primary" size="sm" onClick={() => void saveTemplate()}>
                      保存模板
                    </Button>
                  </div>
                </>
              )}
            </Card>
          )}

          {section === "import" && (
            <div className="flex flex-col gap-4">
              <Card className="p-5 flex flex-col gap-3.5">
                <div>
                  <h3 className="text-[14.5px] font-semibold text-[var(--text-primary)]">
                    导入 2026.md（一次性快照）
                  </h3>
                  <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                    导入完成后原文件归档只读，重复导入不会重复写库。
                  </p>
                </div>
                {!loaded && <p className="text-[12.5px] text-[var(--text-muted)]">读取导入状态…</p>}
                {loaded && report && (
                  <div className="flex flex-col gap-3">
                    <div className="grid grid-cols-3 gap-3">
                      <div className="rounded-[9px] bg-[var(--semantic-done-soft)] px-3.5 py-2.5">
                        <p className="text-[11.5px] text-[var(--semantic-done)]">成功（实时）</p>
                        <p className="text-[20px] font-semibold text-[var(--semantic-done)] tabular-nums">
                          {report.success}
                        </p>
                      </div>
                      <div className="rounded-[9px] bg-[var(--semantic-due-soft)] px-3.5 py-2.5">
                        <p className="text-[11.5px] text-[var(--semantic-due)]">待确认（实时）</p>
                        <p className="text-[20px] font-semibold text-[var(--semantic-due)] tabular-nums">
                          {report.needsConfirm}
                        </p>
                      </div>
                      <div className="rounded-[9px] bg-[var(--bg-subtle)] px-3.5 py-2.5">
                        <p className="text-[11.5px] text-[var(--text-muted)]">忽略（快照）</p>
                        <p className="text-[20px] font-semibold text-[var(--text-secondary)] tabular-nums">
                          {report.ignored}
                        </p>
                      </div>
                    </div>
                    {report.needsConfirm > 0 && (
                      <div className="flex items-center justify-between">
                        <Badge tone="due">{report.needsConfirm} 条待复核</Badge>
                        <Button size="sm" variant="soft" onClick={() => setPage("pending")}>
                          <span>去处理待确认</span>
                          <ArrowRight size={13} />
                        </Button>
                      </div>
                    )}
                  </div>
                )}
                {loaded && !report && (
                  <div className="flex items-end gap-2.5">
                    <FieldLabel label="工作记录文件路径" className="flex-1">
                      <Input
                        value={path}
                        onChange={(e) => setPath(e.currentTarget.value)}
                        placeholder="粘贴 2026.md 完整路径"
                        className="font-mono text-[12.5px]"
                      />
                    </FieldLabel>
                    <Button
                      variant="primary"
                      size="md"
                      loading={running}
                      disabled={!path.trim()}
                      onClick={() => void doImport()}
                    >
                      开始导入
                    </Button>
                  </div>
                )}
              </Card>

              <Card className="p-5 flex flex-col gap-3.5">
                <div>
                  <h3 className="text-[14.5px] font-semibold text-[var(--text-primary)]">
                    导入会议 md（可重复、幂等）
                  </h3>
                  <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                    扫描其中所有 `#会议` 行（含历史 `[[双链]]` 写法），自动去重。
                  </p>
                </div>
                <div className="flex items-end gap-2.5">
                  <FieldLabel label="含会议记录的 md 文件路径" className="flex-1">
                    <Input
                      value={meetingPath}
                      onChange={(e) => setMeetingPath(e.currentTarget.value)}
                      placeholder="粘贴 md 文件完整路径"
                      className="font-mono text-[12.5px]"
                    />
                  </FieldLabel>
                  <Button
                    variant="secondary"
                    size="md"
                    loading={meetingRunning}
                    disabled={!meetingPath.trim()}
                    onClick={() => void doImportMeetings()}
                  >
                    导入会议
                  </Button>
                </div>
                {meetingStats && (
                  <p className="text-[12.5px] text-[var(--text-secondary)]">
                    本次导入：新增 <b className="font-semibold">{meetingStats.added}</b> 场 /
                    已存在跳过 <b className="font-semibold">{meetingStats.skipped}</b> 场
                  </p>
                )}
              </Card>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
