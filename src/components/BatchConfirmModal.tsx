import { useEffect, useMemo, useState } from "react";
import {
  Autocomplete,
  Badge,
  Button,
  Checkbox,
  Group,
  Modal,
  ScrollArea,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import type { ParsedTask, Task } from "../api";
import { findSimilarTasks } from "../lib/dup-helpers";
import {
  PRIORITY_OPTIONS,
  parsedToForm,
  type QuickFormValues,
} from "../lib/quick-input";
import { localToday } from "../lib/today-groups";

interface Props {
  opened: boolean;
  /** 拆解出的任务列表（AI 或规则引擎逐行降级，同一 ParsedTask 中间格式） */
  items: ParsedTask[];
  /** 全量任务（P2.5 卡 1 查重数据源，纯展示不阻断） */
  tasks: Task[];
  /** 已有项目名，供项目字段联想 */
  projectNames: string[];
  onConfirm: (selected: QuickFormValues[]) => void;
  onCancel: () => void;
}

/** P2.5 卡 5：多行粘贴拆解的批量确认弹窗。逐条勾选、行内直接编辑，确认后批量创建。 */
export default function BatchConfirmModal({
  opened,
  items,
  tasks,
  projectNames,
  onConfirm,
  onCancel,
}: Props) {
  const [drafts, setDrafts] = useState<QuickFormValues[]>([]);
  const [checked, setChecked] = useState<boolean[]>([]);
  const today = useMemo(() => localToday(), []);

  // 每次打开用最新解析结果重置草稿，默认全选
  useEffect(() => {
    if (opened) {
      setDrafts(items.map(parsedToForm));
      setChecked(items.map(() => true));
    }
  }, [opened, items]);

  const selectedCount = checked.filter(Boolean).length;
  const hasEmptyCheckedTitle = drafts.some(
    (d, i) => (checked[i] ?? false) && !d.title.trim(),
  );

  const toggle = (i: number) =>
    setChecked((c) => c.map((v, j) => (j === i ? !v : v)));

  const setDraft = <K extends keyof QuickFormValues>(
    i: number,
    key: K,
    value: QuickFormValues[K],
  ) =>
    setDrafts((ds) =>
      ds.map((d, j) => (j === i ? { ...d, [key]: value } : d)),
    );

  return (
    <Modal
      opened={opened}
      onClose={onCancel}
      title={`拆解出 ${items.length} 条任务，可直接编辑`}
      centered
      size="xl"
    >
      <ScrollArea.Autosize mah="65vh">
        <Stack gap="md">
          {drafts.map((d, i) => {
            // 随编辑实时查重（纯展示，不阻断创建）
            const similar = findSimilarTasks(tasks, d.title, d.projectTag, today);
            const unknownProject =
              d.projectTag.trim() !== "" && !projectNames.includes(d.projectTag.trim());
            const hasMeta =
              similar.length > 0 ||
              d.phase !== "" ||
              d.actionType !== "" ||
              d.contactsText.trim() !== "";
            return (
              <Group key={i} gap="sm" wrap="nowrap" align="flex-start">
                <Checkbox
                  mt={6}
                  checked={checked[i] ?? false}
                  onChange={() => toggle(i)}
                  aria-label={`勾选第 ${i + 1} 条`}
                />
                <Stack gap={4} style={{ flex: 1, minWidth: 0 }}>
                  <TextInput
                    value={d.title}
                    onChange={(e) => setDraft(i, "title", e.currentTarget.value)}
                    error={!d.title.trim() ? "标题不能为空" : undefined}
                    aria-label={`第 ${i + 1} 条标题`}
                  />
                  <Group gap="xs" wrap="nowrap">
                    <Autocomplete
                      data={projectNames}
                      value={d.projectTag}
                      onChange={(v) => setDraft(i, "projectTag", v)}
                      placeholder="收集箱"
                      error={unknownProject ? "未识别项目" : undefined}
                      style={{ flex: 1 }}
                      aria-label={`第 ${i + 1} 条项目`}
                    />
                    <TextInput
                      w={130}
                      value={d.dueDate}
                      onChange={(e) => setDraft(i, "dueDate", e.currentTarget.value)}
                      placeholder="截止 YYYY-MM-DD"
                      aria-label={`第 ${i + 1} 条截止日`}
                    />
                    <Select
                      w={84}
                      data={PRIORITY_OPTIONS}
                      value={d.priority}
                      onChange={(v) =>
                        setDraft(
                          i,
                          "priority",
                          (v as QuickFormValues["priority"]) ?? "medium",
                        )
                      }
                      aria-label={`第 ${i + 1} 条优先级`}
                    />
                  </Group>
                  {/* 解析结果徽标：阶段/动作类型/联系人保持解析值展示；疑重复随编辑实时算 */}
                  {hasMeta && (
                    <Group gap={6}>
                      {similar.length > 0 && (
                        <Tooltip
                          label={`相似任务：${similar.map((t) => t.title).join("；")}`}
                          withArrow
                          multiline
                          w={260}
                        >
                          <Badge size="sm" color="orange" variant="light">
                            疑重复 {similar.length}
                          </Badge>
                        </Tooltip>
                      )}
                      {d.phase && (
                        <Badge size="sm" variant="light" color="gray">
                          {d.phase}
                        </Badge>
                      )}
                      <Badge size="sm" variant="light" color="gray">
                        {d.actionType}
                      </Badge>
                      {d.contactsText.trim() && (
                        <Text size="xs" c="dimmed">
                          {d.contactsText}
                        </Text>
                      )}
                      {/* 出差草稿：批量行不展开编辑，徽标提示将随任务一并登记 */}
                      {d.tripEnabled && (
                        <Badge size="sm" variant="light" color="teal">
                          出差 {d.tripStartDate}
                          {d.tripEndDate ? ` ~ ${d.tripEndDate}` : ""}
                          {d.tripLocation ? ` · ${d.tripLocation}` : ""}
                        </Badge>
                      )}
                    </Group>
                  )}
                </Stack>
              </Group>
            );
          })}
        </Stack>
      </ScrollArea.Autosize>
      <Group justify="flex-end" gap="sm" mt="xs">
        <Button variant="default" onClick={onCancel}>
          取消
        </Button>
        <Button
          disabled={selectedCount === 0 || hasEmptyCheckedTitle}
          onClick={() => onConfirm(drafts.filter((_, i) => checked[i] ?? false))}
        >
          创建选中 {selectedCount} 条
        </Button>
      </Group>
    </Modal>
  );
}
