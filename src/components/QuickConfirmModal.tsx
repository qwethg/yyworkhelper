import { useEffect, useMemo, useState } from "react";
import {
  Autocomplete,
  Badge,
  Box,
  Button,
  Checkbox,
  Group,
  Modal,
  MultiSelect,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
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

/** P2.5 卡 1：相似任务区块的状态徽标配色 */
const DUP_STATUS: Record<Task["status"], { label: string; color: string }> = {
  todo: { label: "待办", color: "gray" },
  in_progress: { label: "进行中", color: "blue" },
  done: { label: "已完成", color: "green" },
  cancelled: { label: "已取消", color: "gray" },
};

interface Props {
  opened: boolean;
  /** 规则引擎解析结果（未来 AI 输出同格式，弹窗复用，v4 4.3） */
  parsed: ParsedTask | null;
  /** 已有项目名，供项目字段联想 */
  projectNames: string[];
  /**
   * P2.5 卡 1：全量任务（查重比对数据源，仅录入路径传入）。
   * 不传则不渲染相似任务区块（编辑既有任务不查重）。
   */
  tasks?: Task[];
  /** 卡 7：编辑待确认任务时复用，可覆盖标题与确认按钮文案 */
  title?: string;
  confirmLabel?: string;
  /**
   * P3 卡 5：编辑既有任务时显示「关联文件名」字段（仅编辑路径传 true），
   * fileNames 为任务当前文件名（注入表单初始值）；不传则表单不带该字段、保存不改。
   */
  showFileNames?: boolean;
  fileNames?: string[];
  /**
   * P3 卡 6：显示「流转模板」选择（录入/编辑链路传 true；批量确认不传）。
   * flowTemplate 为任务当前模板名（注入表单初始值，''=不关联）。
   */
  showFlow?: boolean;
  flowTemplate?: string;
  /**
   * 任务 ↔ 会议关联：显示「关联会议」多选（录入/编辑/决议链路传 true；批量确认不传）。
   * meetings 为全部会议（供下拉，wikiLink 为值）；meetingLinks 为当前已关联的双链名（注入初始值）。
   */
  showMeetings?: boolean;
  meetings?: Meeting[];
  meetingLinks?: string[];
  onConfirm: (values: QuickFormValues) => void;
  onCancel: () => void;
}

/** 卡 5：解析预览确认弹窗。各字段可编辑；needsConfirm 时项目字段高亮提醒。 */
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
  // Phase 5 · C 卡：阶段/类型联想选项来自 DB 词表（store 缓存）
  const phases = useTaskStore((s) => s.phases);
  const actionTypes = useTaskStore((s) => s.actionTypes);
  const loadTags = useTaskStore((s) => s.loadTags);
  // 页面未走过 loadAll 时兜底加载一次词表
  useEffect(() => {
    if (opened && phases.length === 0 && actionTypes.length === 0) {
      void loadTags();
    }
  }, [opened, phases.length, actionTypes.length, loadTags]);

  // 每次打开用最新解析结果重置表单（编辑路径附带既有文件名/流转模板/会议关联）
  useEffect(() => {
    if (opened && parsed) {
      let f = parsedToForm(parsed);
      if (showFileNames) {
        f = { ...f, fileNamesText: (fileNames ?? []).join(" ") };
      }
      if (showFlow) {
        f = { ...f, flowTemplate: flowTemplate ?? "" };
      }
      if (showMeetings) {
        f = { ...f, meetingLinks: meetingLinks ?? [] };
      }
      setForm(f);
    }
  }, [opened, parsed, showFileNames, fileNames, showFlow, flowTemplate, showMeetings, meetingLinks]);

  // P2.5 卡 1：随表单标题/项目实时查重（纯展示，不阻断创建）
  const today = useMemo(() => localToday(), []);
  const similar = useMemo(
    () =>
      tasks && form
        ? findSimilarTasks(tasks, form.title, form.projectTag, today)
        : [],
    [tasks, form, today],
  );

  const set = <K extends keyof QuickFormValues>(key: K, value: QuickFormValues[K]) =>
    setForm((f) => (f ? { ...f, [key]: value } : f));

  return (
    <Modal opened={opened} onClose={onCancel} title={title} centered>
      {form && (
        <Stack gap="sm">
          <TextInput
            label="标题"
            value={form.title}
            onChange={(e) => set("title", e.currentTarget.value)}
          />
          <Autocomplete
            label="项目"
            data={projectNames}
            value={form.projectTag}
            onChange={(v) => set("projectTag", v)}
            placeholder={form.needsConfirm ? "未识别项目，请确认或修改" : "项目名"}
            error={form.needsConfirm ? "未识别项目，请确认或修改" : undefined}
          />
          <Group grow>
            <Autocomplete
              label="阶段"
              data={phases.map((p) => p.name)}
              value={form.phase}
              onChange={(v) => set("phase", v)}
              placeholder="可留空"
            />
            <Select
              label="类型"
              data={actionTypes.map((a) => a.name)}
              value={form.actionType}
              onChange={(v) => set("actionType", v ?? "其他")}
            />
          </Group>
          <Group grow>
            <TextInput
              label="截止"
              value={form.dueDate}
              onChange={(e) => set("dueDate", e.currentTarget.value)}
              placeholder="YYYY-MM-DD，可留空"
            />
            <Select
              label="优先级"
              data={PRIORITY_OPTIONS}
              value={form.priority}
              onChange={(v) =>
                set("priority", (v as QuickFormValues["priority"]) ?? "medium")
              }
            />
          </Group>
          <TextInput
            label="联系人"
            value={form.contactsText}
            onChange={(e) => set("contactsText", e.currentTarget.value)}
            placeholder="多个用空格或逗号分隔"
          />
          {/* P3 卡 5：关联文件名（仅编辑路径显示，快速录入不带） */}
          {showFileNames && (
            <TextInput
              label="关联文件名"
              value={form.fileNamesText ?? ""}
              onChange={(e) => set("fileNamesText", e.currentTarget.value)}
              placeholder="多个用空格或逗号分隔"
            />
          )}
          {/* P3 卡 6：流转模板（默认不关联；关联后从第 1 步起，任务行可推进） */}
          {showFlow && (
            <Select
              label="流转模板"
              data={FLOW_TEMPLATE_NAMES}
              value={form.flowTemplate || null}
              onChange={(v) => set("flowTemplate", v ?? "")}
              placeholder="不关联"
              clearable
            />
          )}
          {/* 任务 ↔ 会议关联：选中即把 [[会议双链]] 写入备注；可关联多个会议 */}
          {showMeetings && (
            <MultiSelect
              label="关联会议"
              data={(meetings ?? [])
                .filter((m) => m.wikiLink.trim())
                .map((m) => ({ value: m.wikiLink, label: `${m.date} ${m.title}` }))}
              value={form.meetingLinks ?? []}
              onChange={(v) => set("meetingLinks", v)}
              placeholder="不关联"
              searchable
              clearable
            />
          )}
          {/* 出差草稿：识别到出差时显示，默认勾选；取消勾选则只建任务不登记出差 */}
          {form.tripEnabled !== undefined && (
            <Box
              p="sm"
              style={{
                border: "1px solid var(--mantine-color-teal-4)",
                borderRadius: 8,
              }}
            >
              <Checkbox
                label="登记出差记录"
                checked={form.tripEnabled}
                onChange={(e) => set("tripEnabled", e.currentTarget.checked)}
                mb={form.tripEnabled ? "xs" : 0}
              />
              {form.tripEnabled && (
                <Stack gap="xs">
                  <TextInput
                    label="出差标题"
                    value={form.tripTitle ?? ""}
                    onChange={(e) => set("tripTitle", e.currentTarget.value)}
                  />
                  <Group grow>
                    <TextInput
                      label="开始日期"
                      value={form.tripStartDate ?? ""}
                      onChange={(e) => set("tripStartDate", e.currentTarget.value)}
                      placeholder="YYYY-MM-DD"
                      required
                    />
                    <TextInput
                      label="结束日期"
                      value={form.tripEndDate ?? ""}
                      onChange={(e) => set("tripEndDate", e.currentTarget.value)}
                      placeholder="可留空"
                    />
                  </Group>
                  <TextInput
                    label="地点"
                    value={form.tripLocation ?? ""}
                    onChange={(e) => set("tripLocation", e.currentTarget.value)}
                    placeholder="可留空"
                  />
                  <Text size="xs" c="dimmed">
                    确认后任务备注自动带上 [[出差双链]]，与出差记录互链
                  </Text>
                </Stack>
              )}
            </Box>
          )}
          {/* P2.5 卡 1：相似任务提醒（纯展示、不阻断创建；无相似时不渲染） */}
          {similar.length > 0 && (
            <Box>
              <Text size="sm" fw={600} mb={4}>
                相似任务（{similar.length}）
              </Text>
              <Stack gap={4}>
                {similar.map((t) => (
                  <Group key={t.id} gap="xs" wrap="nowrap">
                    <Text size="sm" style={{ flex: 1 }} lineClamp={1}>
                      {t.title}
                    </Text>
                    <Badge size="sm" variant="light" color={DUP_STATUS[t.status].color}>
                      {DUP_STATUS[t.status].label}
                    </Badge>
                    <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                      {t.status === "done"
                        ? `完成 ${t.completedDate ?? ""}`
                        : t.dueDate
                          ? `截止 ${t.dueDate}`
                          : ""}
                    </Text>
                  </Group>
                ))}
              </Stack>
            </Box>
          )}
          <Group justify="space-between" align="center" mt="xs">
            {/* 未配置 AI Key 的温和提示：不阻断录入（v4 红线 5） */}
            <Text size="xs" c="dimmed">
              配置 AI 可获得更准的解析（设置页 → AI 配置）
            </Text>
            <Group gap="sm">
              <Button variant="default" onClick={onCancel}>
                取消
              </Button>
              <Button
                disabled={
                  !form.title.trim() ||
                  (form.tripEnabled === true && !form.tripStartDate?.trim())
                }
                onClick={() => onConfirm(form)}
              >
                {confirmLabel}
              </Button>
            </Group>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
