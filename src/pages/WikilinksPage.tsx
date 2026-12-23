import { useEffect, useMemo, useState } from "react";
import { Badge, Box, Flex, Group, ScrollArea, Stack, Text, Title, UnstyledButton } from "@mantine/core";
import type { Meeting, Trip } from "../api";
import { useMeetingStore, useNavStore, useTaskStore, useTripStore } from "../store";
import { sortedWikiLinks, wikiLinkIndex, type WikiLinkEntry } from "../lib/wikilink-helpers";
import { tripDateRange } from "../lib/trip-helpers";
import { localToday } from "../lib/today-groups";
import TaskRow from "../components/TaskRow";
import { GroupSection } from "../components/GroupSection";

function WikiLinkNavItem({
  entry,
  selected,
  onSelect,
}: {
  entry: WikiLinkEntry;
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
        <Text size="sm" style={{ flex: 1 }} truncate>
          [[{entry.topic}]]
        </Text>
        <Badge size="sm" color="teal" variant="light" circle>
          {entry.count}
        </Badge>
      </Group>
    </UnstyledButton>
  );
}

/** 会议引用行：标题/日期/类型，点击跳会议页并定位到该会议 */
function MeetingRefRow({ meeting, onJump }: { meeting: Meeting; onJump: () => void }) {
  return (
    <UnstyledButton onClick={onJump} style={{ display: "block", width: "100%" }}>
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
        <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
          跳到会议 →
        </Text>
      </Group>
    </UnstyledButton>
  );
}

/** 出差引用行：标题/日期区间/地点，点击跳出差页并定位到该出差（Phase 5 · D 卡） */
function TripRefRow({ trip, onJump }: { trip: Trip; onJump: () => void }) {
  return (
    <UnstyledButton onClick={onJump} style={{ display: "block", width: "100%" }}>
      <Group gap="sm" wrap="nowrap" py={2}>
        <Text size="sm" c="dimmed" style={{ flexShrink: 0 }}>
          {tripDateRange(trip)}
        </Text>
        <Text size="sm" style={{ flex: 1 }} lineClamp={1}>
          {trip.title}
        </Text>
        {trip.location && (
          <Text size="xs" c="dimmed" style={{ flexShrink: 0 }} lineClamp={1}>
            {trip.location}
          </Text>
        )}
        <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}>
          跳到出差 →
        </Text>
      </Group>
    </UnstyledButton>
  );
}

/**
 * P3 卡 8：双链页（零新表派生）。提取/索引逻辑在 src/lib/wikilink-helpers.ts。
 * 左侧双链列表按引用数降序；右侧引用该双链的任务 + 会议 + 出差列表（Phase 5 · D 卡）；
 * 会议/出差引用点击分别跳会议页/出差页定位。
 */
export default function WikilinksPage() {
  const { tasks, loadAll } = useTaskStore();
  const { meetings, loading, error, loadMeetings, requestFocusMeeting } = useMeetingStore();
  const { trips, loadTrips, requestFocusTrip } = useTripStore();
  const setPage = useNavStore((s) => s.setPage);
  const focusWikiTopic = useNavStore((s) => s.focusWikiTopic);
  const clearFocusWikiTopic = useNavStore((s) => s.clearFocusWikiTopic);
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);

  const today = useMemo(() => localToday(), []);

  useEffect(() => {
    void loadAll();
    void loadMeetings();
    void loadTrips();
  }, [loadAll, loadMeetings, loadTrips]);

  const links = useMemo(
    () => sortedWikiLinks(wikiLinkIndex(tasks, meetings, trips)),
    [tasks, meetings, trips],
  );

  // 消费双链定位信号（[[主题]] 点击跳入）：数据可能还没加载完，等主题出现在索引里再选中
  useEffect(() => {
    if (!focusWikiTopic) return;
    if (!links.some((l) => l.topic === focusWikiTopic)) return;
    setSelectedTopic(focusWikiTopic);
    clearFocusWikiTopic();
  }, [focusWikiTopic, links, clearFocusWikiTopic]);

  // 默认选中第一个双链；选中项消失（改名/删除）时回落
  const selected = links.find((l) => l.topic === selectedTopic) ?? links[0] ?? null;

  const jumpToMeeting = (id: string) => {
    requestFocusMeeting(id);
    setPage("meetings");
  };

  const jumpToTrip = (id: number) => {
    requestFocusTrip(id);
    setPage("trips");
  };

  return (
    <Flex h="100vh">
      <Box
        w={260}
        p="xs"
        style={{ borderRight: "1px solid var(--mantine-color-gray-3)", flexShrink: 0 }}
      >
        <ScrollArea h="100%">
          <Text fw={700} p="xs" mb={4}>
            双链
          </Text>
          {links.length === 0 && !loading && (
            <Text c="dimmed" size="sm" p="xs">
              暂无双链（在任务或会议里写 [[主题]] 后自动出现）。
            </Text>
          )}
          <Stack gap={2}>
            {links.map((l) => (
              <WikiLinkNavItem
                key={l.topic}
                entry={l}
                selected={selected?.topic === l.topic}
                onSelect={() => setSelectedTopic(l.topic)}
              />
            ))}
          </Stack>
        </ScrollArea>
      </Box>
      <ScrollArea style={{ flex: 1 }} p="md">
        {error && <Text c="red">出错：{error}</Text>}
        {loading && <Text c="dimmed">加载中…</Text>}
        {selected && (
          <>
            <Group mb="lg">
              <Title order={3}>[[{selected.topic}]]</Title>
              <Badge variant="light" color="teal">
                {selected.count} 处引用
              </Badge>
            </Group>
            <Stack gap="lg">
              {selected.tasks.length > 0 && (
                <GroupSection label="任务" count={selected.tasks.length}>
                  {selected.tasks.map((t) => (
                    <TaskRow key={t.id} task={t} today={today} />
                  ))}
                </GroupSection>
              )}
              {selected.meetings.length > 0 && (
                <GroupSection label="会议" count={selected.meetings.length}>
                  {selected.meetings.map((m) => (
                    <MeetingRefRow key={m.id} meeting={m} onJump={() => jumpToMeeting(m.id)} />
                  ))}
                </GroupSection>
              )}
              {selected.trips.length > 0 && (
                <GroupSection label="出差" count={selected.trips.length}>
                  {selected.trips.map((t) => (
                    <TripRefRow key={t.id} trip={t} onJump={() => jumpToTrip(t.id)} />
                  ))}
                </GroupSection>
              )}
            </Stack>
          </>
        )}
      </ScrollArea>
    </Flex>
  );
}
