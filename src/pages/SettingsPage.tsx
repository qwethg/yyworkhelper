import { useEffect, useState } from "react";
import { Alert, Badge, Button, Group, Stack, Tabs, Text, Textarea, TextInput, Title } from "@mantine/core";
import { api, type ImportStats, type MeetingImportStats } from "../api";
import { useMeetingStore, useNavStore, useTaskStore } from "../store";
import AiSettings from "../components/AiSettings";
import TagManager from "../components/TagManager";

/** 默认导入源留空（2026-08-12：曾硬编码开发机样本路径，分发版不应带出），用户自行粘贴自己的 md 路径 */

export default function SettingsPage() {
  const [report, setReport] = useState<ImportStats | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [path, setPath] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 卡 8：速报模板（存 settings 表 brief_template 键，未保存过则显示默认模板）
  const [template, setTemplate] = useState<string | null>(null);
  const [templateSaved, setTemplateSaved] = useState(false);
  // P2.5 卡 4：md 导出路径（存 settings 表 export_path 键；null = 尚未读取完成）
  const [exportPath, setExportPath] = useState<string | null>(null);
  const [exportSaved, setExportSaved] = useState(false);
  // 会议 md 导入（可重复、幂等去重；默认空，粘贴自己的会议 md 路径，扫描其中 #会议 行）
  const [meetingPath, setMeetingPath] = useState("");
  const [meetingStats, setMeetingStats] = useState<MeetingImportStats | null>(null);
  const [meetingRunning, setMeetingRunning] = useState(false);
  const loadAll = useTaskStore((s) => s.loadAll);
  const loadMeetings = useMeetingStore((s) => s.loadMeetings);
  const setPage = useNavStore((s) => s.setPage);

  // 卡 7：报告数字实时统计（成功/待确认按 tasks 表 ai_parsed，忽略数取导入快照），
  // 因此每次进设置页都重新读，确认/忽略处理后会反映在这里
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
    // 卡 8：读速报模板
    api
      .getBriefTemplate()
      .then(setTemplate)
      .catch((e) => setError(String(e)));
    // P2.5 卡 4：读导出路径（未配置 → 空串）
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
        await loadAll(); // 导入完成刷新任务列表
        setReport(await api.importReport()); // 导入后直接显示完整报告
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
      setTemplateSaved(true);
      setTimeout(() => setTemplateSaved(false), 2000);
    } catch (e) {
      setError(String(e));
    }
  };

  /** P2.5 卡 4：保存导出路径（空串 = 清除，导出静默暂停）；保存后 Rust 侧立即重生成一次 */
  const saveExportPath = async () => {
    if (exportPath === null) return;
    setError(null);
    try {
      await api.setExportPath(exportPath.trim());
      setExportSaved(true);
      setTimeout(() => setExportSaved(false), 2000);
    } catch (e) {
      setError(String(e));
    }
  };

  /** 导入会议 md：解析 #会议 行入库（幂等去重），完成后刷新会议列表 */
  const doImportMeetings = async () => {
    setMeetingRunning(true);
    setError(null);
    try {
      const stats = await api.importMeetingsMd(meetingPath.trim());
      setMeetingStats(stats);
      if (stats.added > 0) {
        await loadMeetings();
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setMeetingRunning(false);
    }
  };

  return (
    <Stack p="md" gap="md">
      <Title order={3}>设置</Title>

      <Tabs defaultValue="general">
        <Tabs.List mb="md">
          <Tabs.Tab value="general">常规</Tabs.Tab>
          {/* Phase 5 · C 卡：阶段/类型/项目标签管理 */}
          <Tabs.Tab value="tags">标签管理</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="general">
          <Stack gap="md">

      <AiSettings />

      <Title order={5}>md 导出（Obsidian 只读副本）</Title>
      {exportPath === null ? (
        <Text c="dimmed" size="sm">
          读取导出配置…
        </Text>
      ) : (
        <Stack gap="xs">
          <Group align="flex-end" wrap="nowrap">
            <TextInput
              label="导出目标文件路径（Obsidian vault 内）"
              placeholder="如 D:\Notes\Vault\...\工作记录\2026_导出.md"
              value={exportPath}
              onChange={(e) => setExportPath(e.currentTarget.value)}
              style={{ flex: 1 }}
            />
            <Button onClick={() => void saveExportPath()}>保存路径</Button>
            {exportSaved && (
              <Text size="sm" c="green">
                已保存
              </Text>
            )}
          </Group>
          <Text c="dimmed" size="xs">
            配置后每次写操作（新建/修改/完成/删除任务、新建项目、会议增删改）自动整体重生成该文件，
            并在同目录生成「会议记录.md」（会议只读副本）；清空路径则静默暂停导出。
            这两个文件均为只读副本，Obsidian 里的改动不会回库（会议回库走下方「导入会议 md」）。
          </Text>
        </Stack>
      )}

      <Title order={5}>今日速报模板</Title>
      {template === null ? (
        <Text c="dimmed" size="sm">
          读取模板…
        </Text>
      ) : (
        <Stack gap="xs">
          <Textarea
            value={template}
            onChange={(e) => setTemplate(e.currentTarget.value)}
            autosize
            minRows={7}
            styles={{ input: { fontFamily: "monospace" } }}
          />
          <Group gap="xs">
            <Button size="compact-sm" onClick={() => void saveTemplate()}>
              保存模板
            </Button>
            {templateSaved && (
              <Text size="sm" c="green">
                已保存
              </Text>
            )}
          </Group>
          <Text c="dimmed" size="xs">
            占位符：{"{{date}}"} 日期、{"{{overdue}}"} 逾期、{"{{dueToday}}"} 今日到期、
            {"{{highPriority}}"} 高优先级、{"{{inProgress}}"} 进行中、{"{{doneToday}}"} 今日完成列表、
            {"{{doneCount}}"} 今日完成条数。分组渲染为多行列表（带项目名和标题，逾期标注天数），空分组显示"无"。
          </Text>
        </Stack>
      )}

      <Title order={5}>导入 2026.md（一次性快照）</Title>
      {!loaded && <Text c="dimmed">读取导入状态…</Text>}
      {loaded && report && (
        <Stack gap="xs">
          <Group gap="xs">
            <Text>导入报告：成功 {report.success} 条 / 待确认 {report.needsConfirm} 条 / 忽略 {report.ignored} 条</Text>
            {report.needsConfirm > 0 && (
              <Badge color="orange" variant="light">
                {report.needsConfirm} 条待处理
              </Badge>
            )}
          </Group>
          {report.needsConfirm > 0 && (
            <Group>
              <Button size="compact-sm" variant="light" onClick={() => setPage("pending")}>
                去处理待确认
              </Button>
            </Group>
          )}
          <Text c="dimmed" size="xs">
            成功/待确认为实时统计：处理待确认任务后数字会相应变化；忽略数为导入时的固定快照。
          </Text>
        </Stack>
      )}
      {loaded && !report && (
        <Group align="flex-end" wrap="nowrap">
          <TextInput
            label="工作记录文件路径"
            value={path}
            onChange={(e) => setPath(e.currentTarget.value)}
            style={{ flex: 1 }}
          />
          <Button onClick={doImport} loading={running}>
            导入 2026.md
          </Button>
        </Group>
      )}
      {error && <Alert color="red">{error}</Alert>}

      <Text c="dimmed" size="sm">
        导入是一次性操作：完成后原 md 归档只读，重复导入不会重复写库。
      </Text>

      <Title order={5}>导入会议 md（可重复、幂等）</Title>
      <Stack gap="xs">
        <Group align="flex-end" wrap="nowrap">
          <TextInput
            label="含会议记录的 md 文件路径"
            placeholder="扫描其中所有 #会议 行（含历史 [[双链]] 写法）"
            value={meetingPath}
            onChange={(e) => setMeetingPath(e.currentTarget.value)}
            style={{ flex: 1 }}
          />
          <Button onClick={() => void doImportMeetings()} loading={meetingRunning}>
            导入会议
          </Button>
        </Group>
        {meetingStats && (
          <Text size="sm">
            本次导入：新增 <b>{meetingStats.added}</b> 场 / 已存在跳过 <b>{meetingStats.skipped}</b> 场
          </Text>
        )}
        <Text c="dimmed" size="xs">
          识别 `#会议 标题 [[双链]] #类型 #项目---参会人---` 行及其后续纪要行；历史极简写法
          `#会议 [[20240513 主题]]` 也可识别（标题/日期从双链兜底）。去重口径：双链名非空按双链名，
          否则按 日期+标题；重复执行不会重复入库。
        </Text>
      </Stack>

          </Stack>
        </Tabs.Panel>

        <Tabs.Panel value="tags">
          <TagManager />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}
