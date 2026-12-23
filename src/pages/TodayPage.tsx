import { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Collapse,
  Group,
  Paper,
  ScrollArea,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { useAlertStore, useTaskStore } from "../store";
import { groupTodayTasks, localToday, partitionTodayGroups, restActiveTasks, upcomingWeekTasks, type TodayGroup } from "../lib/today-groups";
import { digestAlertText } from "../lib/digest-helpers";
import QuickInput from "../components/QuickInput";
import TaskRow from "../components/TaskRow";
import { GroupSection as SharedGroupSection } from "../components/GroupSection";
import { api, type OverdueDigest, type Task } from "../api";

function GroupSection({ group, today }: { group: TodayGroup; today: string }) {
  const [opened, setOpened] = useState(group.key !== "doneToday");

  // 「今日已完成」默认折叠；白卡片分块（UI 易用性优化 2026-08-12）
  if (group.key === "doneToday") {
    return (
      <Paper bg="white" radius={12} px="lg" py="md" withBorder shadow="xs">
        <UnstyledButton onClick={() => setOpened((o) => !o)} w="100%">
          <Group gap="xs" mb={opened ? 6 : 0}>
            <Text fw={700} size="sm" c="dimmed" style={{ letterSpacing: 1 }}>
              {group.label}
            </Text>
            <Text size="xs" c="dimmed">
              · {group.tasks.length}
            </Text>
            <Text size="xs" c="dimmed" ml="auto">
              {opened ? "收起" : "展开"}
            </Text>
          </Group>
        </UnstyledButton>
        <Collapse expanded={opened}>
          <Stack gap={4}>
            {group.tasks.map((t) => (
              <TaskRow key={t.id} task={t} today={today} />
            ))}
          </Stack>
        </Collapse>
      </Paper>
    );
  }

  return (
    <SharedGroupSection label={group.label} count={group.tasks.length}>
      {group.tasks.map((t) => (
        <TaskRow key={t.id} task={t} today={today} />
      ))}
    </SharedGroupSection>
  );
}

/** 「其他未完成」备选区：默认收起的折叠卡，展开内容淡化（备选，不强提醒） */
function RestActiveSection({ tasks, today }: { tasks: Task[]; today: string }) {
  const [opened, setOpened] = useState(false);

  return (
    <Paper bg="white" radius={12} px="lg" py="md" withBorder shadow="xs">
      <UnstyledButton onClick={() => setOpened((o) => !o)} w="100%">
        <Group gap="xs" mb={opened ? 6 : 0}>
          <Text fw={700} size="sm" c="dimmed" style={{ letterSpacing: 1 }}>
            其他未完成
          </Text>
          <Text size="xs" c="dimmed">
            · {tasks.length}
          </Text>
          <Text size="xs" c="dimmed" ml="auto">
            {opened ? "收起" : "展开"}
          </Text>
        </Group>
      </UnstyledButton>
      <Collapse expanded={opened}>
        <Box style={{ opacity: 0.55 }}>
          <Stack gap={4}>
            {tasks.map((t) => (
              <TaskRow key={t.id} task={t} today={today} />
            ))}
          </Stack>
        </Box>
      </Collapse>
    </Paper>
  );
}

/** 卡 4：今日视图（正式首页）。分组逻辑在 src/lib/today-groups.ts。 */
export default function TodayPage() {
  const { tasks, loading, error, loadAll } = useTaskStore();
  // 卡 8：速报复制反馈（"已复制"提示 2 秒后自动消失）
  const [copied, setCopied] = useState(false);
  // P3 卡 1：启动时查一次逾期/阻塞摘要；关闭标记在内存（本次会话不再弹）
  const [digest, setDigest] = useState<OverdueDigest | null>(null);
  const digestDismissed = useAlertStore((s) => s.digestDismissed);
  const dismissDigest = useAlertStore((s) => s.dismissDigest);
  const today = useMemo(() => localToday(), []);
  const groups = useMemo(() => groupTodayTasks(tasks, today), [tasks, today]);
  const { important, rest } = useMemo(() => partitionTodayGroups(groups), [groups]);
  const importantCount = important.reduce((n, g) => n + g.tasks.length, 0);
  const upcoming = useMemo(() => upcomingWeekTasks(tasks, today), [tasks, today]);
  const restActive = useMemo(() => restActiveTasks(tasks, today), [tasks, today]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // P3 卡 1：启动时调用一次 overdue_digest（系统通知由 Rust 侧启动时另行发送）
  useEffect(() => {
    api
      .overdueDigest()
      .then(setDigest)
      .catch(() => setDigest(null)); // 摘要失败静默，不影响今日页
  }, []);

  const digestText = digest ? digestAlertText(digest) : "";

  /** 卡 8：生成今日速报（Rust 渲染）→ 复制到剪贴板 → "已复制"提示 */
  const handleBrief = async () => {
    try {
      const text = await api.renderTodayBrief();
      await api.copyText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      useTaskStore.setState({ error: String(e) });
    }
  };

  return (
    <ScrollArea h="100vh">
      <Box maw={760} mx="auto" p="md">
        <Group mb="md" justify="space-between">
          <Group>
            <Title order={3}>今日</Title>
            <Text size="sm" c="dimmed">
              {today}
            </Text>
          </Group>
          <Group gap="xs">
            {copied && (
              <Text size="sm" c="green">
                已复制
              </Text>
            )}
            <Button size="compact-sm" variant="light" onClick={() => void handleBrief()}>
              生成今日速报
            </Button>
          </Group>
        </Group>
        {/* W1：焦点录入框，标题下方第一位（逻辑已抽取为共享组件 QuickInput）；挂载即聚焦 */}
        <QuickInput autoFocus />
        {/* P3 卡 1：逾期/阻塞提醒条（柔和：白底描边 + 可关闭；关闭标记仅内存，本次会话不再弹） */}
        {digestText && !digestDismissed && (
          <Alert
            variant="outline"
            color={digest && digest.overdueCount > 0 ? "red" : "orange"}
            withCloseButton
            onClose={dismissDigest}
            mb="md"
            bg="white"
          >
            {digestText}
          </Alert>
        )}
        {error && <Text c="red">出错：{error}</Text>}
        {loading && <Text c="dimmed">加载中…</Text>}
        {!loading && groups.length === 0 && upcoming.length === 0 && restActive.length === 0 && (
          <Text c="dimmed" size="sm">
            今天暂无任务，从上方输入框开始吧。
          </Text>
        )}
        <Stack gap="lg">
          {/* 要事卡：逾期 + 今日到期合并展示（展示层合并，分组/速报口径不变） */}
          {important.length > 0 && (
            <Paper bg="white" radius={12} px="lg" py="md" withBorder shadow="xs">
              <Group gap={6} mb={8}>
                <Text fw={700} size="sm" c="dark.8" style={{ letterSpacing: 1 }}>
                  要事
                </Text>
                <Text size="xs" c="dimmed">
                  · {importantCount}
                </Text>
              </Group>
              {important.map((g, gi) => (
                <Box key={g.key} mt={gi > 0 ? "sm" : 0}>
                  <Text
                    fw={700}
                    size="xs"
                    c={g.key === "overdue" ? "red" : "teal"}
                    mb={4}
                    style={{ letterSpacing: 2 }}
                  >
                    {g.label}
                  </Text>
                  <Stack gap={4}>
                    {g.tasks.map((t) => (
                      <TaskRow key={t.id} task={t} today={today} />
                    ))}
                  </Stack>
                </Box>
              ))}
            </Paper>
          )}
          {/* 未来一周：仅非空时渲染（要事卡之后、其余分组之前） */}
          {upcoming.length > 0 && (
            <Paper bg="white" radius={12} px="lg" py="md" withBorder shadow="xs">
              <Group gap={6} mb={8}>
                <Text fw={700} size="sm" c="dark.8" style={{ letterSpacing: 1 }}>
                  🗓 未来一周
                </Text>
                <Text size="xs" c="dimmed">
                  · {upcoming.length}
                </Text>
              </Group>
              <Stack gap={4}>
                {upcoming.map((t) => (
                  <TaskRow key={t.id} task={t} today={today} />
                ))}
              </Stack>
            </Paper>
          )}
          {rest.map((g) => (
            <GroupSection key={g.key} group={g} today={today} />
          ))}
          {/* 其他未完成：备选区，默认收起，内容淡化（仅非空时渲染） */}
          {restActive.length > 0 && <RestActiveSection tasks={restActive} today={today} />}
        </Stack>
      </Box>
    </ScrollArea>
  );
}
