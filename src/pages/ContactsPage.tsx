import { useEffect, useMemo, useState } from "react";
import { Avatar, Badge, Box, Flex, Group, ScrollArea, Stack, Text, Title, UnstyledButton } from "@mantine/core";
import { useTaskStore } from "../store";
import {
  contactIndex,
  contactTasks,
  groupContactTasks,
  sortedContacts,
  type ContactEntry,
} from "../lib/contact-helpers";
import { localToday } from "../lib/today-groups";
import TaskRow from "../components/TaskRow";
import { GroupSection } from "../components/GroupSection";

function ContactNavItem({
  entry,
  selected,
  onSelect,
}: {
  entry: ContactEntry;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <UnstyledButton
      onClick={onSelect}
      px="xs"
      py={6}
      style={(theme) => ({
        display: "block",
        width: "100%",
        borderRadius: theme.radius.sm,
        backgroundColor: selected ? theme.colors.gray[2] : undefined,
      })}
    >
      <Group gap="xs" wrap="nowrap">
        <Avatar size={22} radius="xl" color="teal" variant="light">
          {entry.name.slice(0, 1)}
        </Avatar>
        <Text size="sm" style={{ flex: 1 }} truncate>
          {entry.name}
        </Text>
        {entry.blocked > 0 && (
          <Badge size="sm" color="red" variant="light">
            等待 {entry.blocked}
          </Badge>
        )}
        {entry.unfinished > 0 && (
          <Badge size="sm" color="blue" circle>
            {entry.unfinished}
          </Badge>
        )}
      </Group>
    </UnstyledButton>
  );
}

/**
 * P3 卡 3：联系人页（零新表派生）。统计/分组逻辑在 src/lib/contact-helpers.ts。
 * 左侧联系人列表按未完成任务数排序；右侧「等待回复」（blocked 未完成）置顶 + 状态分组 + 已完成。
 */
export default function ContactsPage() {
  const { tasks, loading, error, loadAll } = useTaskStore();
  const [selectedName, setSelectedName] = useState<string | null>(null);

  const today = useMemo(() => localToday(), []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const contacts = useMemo(() => sortedContacts(contactIndex(tasks, today)), [tasks, today]);

  // 默认选中第一个联系人；选中项消失（改名/任务删除）时回落
  const selected = contacts.find((c) => c.name === selectedName) ?? contacts[0] ?? null;
  const detailGroups = useMemo(
    () => (selected ? groupContactTasks(contactTasks(tasks, selected.name)) : []),
    [tasks, selected, today],
  );

  return (
    <Flex h="100vh">
      <Box
        w={260}
        p="xs"
        style={{ borderRight: "1px solid var(--mantine-color-gray-3)", flexShrink: 0 }}
      >
        <ScrollArea h="100%">
          <Text fw={700} p="xs" mb={4}>
            联系人
          </Text>
          {contacts.length === 0 && !loading && (
            <Text c="dimmed" size="sm" p="xs">
              暂无联系人（在任务上填写联系人后自动出现）。
            </Text>
          )}
          <Stack gap={2}>
            {contacts.map((c) => (
              <ContactNavItem
                key={c.name}
                entry={c}
                selected={selected?.name === c.name}
                onSelect={() => setSelectedName(c.name)}
              />
            ))}
          </Stack>
        </ScrollArea>
      </Box>
      <ScrollArea style={{ flex: 1 }} p="md">
        {error && <Text c="red">出错：{error}</Text>}
        {loading && <Text c="dimmed">加载中…</Text>}
        {!loading && !selected && null}
        {selected && (
          <>
            <Group mb="xs">
              <Avatar size={28} radius="xl" color="teal" variant="light">
                {selected.name.slice(0, 1)}
              </Avatar>
              <Title order={3}>{selected.name}</Title>
            </Group>
            <Group mb="lg" gap="lg">
              <Text size="sm">
                未完成 <b>{selected.unfinished}</b>
              </Text>
              <Text size="sm" c="blue">
                进行中 <b>{selected.inProgress}</b>
              </Text>
              <Text size="sm" c={selected.blocked > 0 ? "red" : undefined}>
                等待回复 <b>{selected.blocked}</b>
              </Text>
              <Text size="sm" c="green">
                近 30 天已完成 <b>{selected.recentDone}</b>
              </Text>
            </Group>
            {detailGroups.length === 0 && (
              <Text c="dimmed" size="sm">
                该联系人暂无相关任务。
              </Text>
            )}
            <Stack gap="lg">
              {detailGroups.map((g) => (
                <GroupSection key={g.key} label={g.label} count={g.tasks.length}>
                  {g.tasks.map((t) => (
                    <TaskRow key={t.id} task={t} today={today} />
                  ))}
                </GroupSection>
              ))}
            </Stack>
          </>
        )}
      </ScrollArea>
    </Flex>
  );
}
