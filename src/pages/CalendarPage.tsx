import { useEffect, useMemo, useState } from "react";
import {
  Badge,
  Box,
  Button,
  ColorSwatch,
  Drawer,
  Group,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { DatesProvider, Month } from "@mantine/dates";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";
import { useNavStore, useTaskStore, useTripStore } from "../store";
import {
  buildCalendarIndex,
  buildTripIndex,
  cellItems,
  dayTasks,
} from "../lib/calendar-helpers";
import { TRIP_STATUS_COLOR, TRIP_STATUS_LABEL, tripDateRange, tripStatus } from "../lib/trip-helpers";
import { localToday } from "../lib/today-groups";
import TaskRow from "../components/TaskRow";
import { GroupSection } from "../components/GroupSection";
import type { Task, Trip } from "../api";

function DueChip({ task, today }: { task: Task; today: string }) {
  const overdue = task.status !== "done" && task.dueDate !== null && task.dueDate < today;
  return (
    <Group gap={4} wrap="nowrap">
      <ColorSwatch color={task.projectColor || "#868e96"} size={8} />
      <Text size="xs" c={overdue ? "red" : task.status === "done" ? "dimmed" : undefined} truncate>
        {task.title}
      </Text>
    </Group>
  );
}

/** Phase 5 · D 卡：出差格内 chip（橙色色点 + 标题，样式与 DueChip 协调） */
function TripChip({ trip }: { trip: Trip }) {
  return (
    <Group gap={4} wrap="nowrap">
      <ColorSwatch color="var(--mantine-color-orange-5)" size={8} />
      <Text size="xs" c="orange.7" truncate>
        {trip.title}
      </Text>
    </Group>
  );
}

/** P2 卡 4：日历视图（月视图）。日期索引/截断逻辑在 src/lib/calendar-helpers.ts。 */
export default function CalendarPage() {
  const { tasks, loading, error, loadAll } = useTaskStore();
  const { trips, loadTrips, requestFocusTrip } = useTripStore();
  const setPage = useNavStore((s) => s.setPage);
  const today = useMemo(() => localToday(), []);
  const [month, setMonth] = useState(() => dayjs().startOf("month").format("YYYY-MM-DD"));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  useEffect(() => {
    void loadAll();
    void loadTrips();
  }, [loadAll, loadTrips]);

  const index = useMemo(() => buildCalendarIndex(tasks), [tasks]);
  const tripIndex = useMemo(() => buildTripIndex(trips), [trips]);
  const selected = selectedDate ? dayTasks(index, selectedDate) : null;
  const selectedTrips = selectedDate ? (tripIndex.get(selectedDate) ?? []) : [];

  const jumpToTrip = (id: number) => {
    setSelectedDate(null);
    requestFocusTrip(id);
    setPage("trips");
  };

  const shiftMonth = (n: number) =>
    setMonth((m) => dayjs(m).add(n, "month").format("YYYY-MM-DD"));

  const renderDay = (date: string) => {
    const { due, done } = dayTasks(index, date);
    const dayTrips = tripIndex.get(date) ?? [];
    const dueCell = cellItems(due);
    const doneCell = cellItems(done, 1); // 完成标记最多铺 1 条，其余折叠
    const tripCell = cellItems(dayTrips, 1); // 出差最多铺 1 条，其余折叠
    return (
      <Stack gap={2} align="flex-start" w="100%">
        <Text size="xs" c={date === today ? "blue" : undefined} fw={date === today ? 700 : 400}>
          {dayjs(date).date()}
        </Text>
        {tripCell.shown.map((t) => (
          <TripChip key={t.id} trip={t} />
        ))}
        {tripCell.hiddenCount > 0 && (
          <Text size="xs" c="orange.7">
            +{tripCell.hiddenCount} 出差
          </Text>
        )}
        {dueCell.shown.map((t) => (
          <DueChip key={t.id} task={t} today={today} />
        ))}
        {dueCell.hiddenCount > 0 && (
          <Text size="xs" c="dimmed">
            +{dueCell.hiddenCount}
          </Text>
        )}
        {doneCell.shown.map((t) => (
          <Text key={t.id} size="xs" c="green" truncate w="100%">
            ✅ {t.title}
          </Text>
        ))}
        {doneCell.hiddenCount > 0 && (
          <Text size="xs" c="green">
            ✅ +{doneCell.hiddenCount}
          </Text>
        )}
      </Stack>
    );
  };

  return (
    <Box h="100vh" p="md">
      <Group mb="md" justify="space-between">
        <Group>
          <Title order={3}>日历</Title>
          <Text size="sm" c="dimmed">
            {dayjs(month).format("YYYY年M月")}
          </Text>
        </Group>
        <Group gap="xs">
          <Button size="compact-sm" variant="light" onClick={() => shiftMonth(-1)}>
            上月
          </Button>
          <Button
            size="compact-sm"
            variant="light"
            onClick={() => setMonth(dayjs().startOf("month").format("YYYY-MM-DD"))}
          >
            今天
          </Button>
          <Button size="compact-sm" variant="light" onClick={() => shiftMonth(1)}>
            下月
          </Button>
        </Group>
      </Group>
      {error && <Text c="red">出错：{error}</Text>}
      {loading && <Text c="dimmed">加载中…</Text>}
      <DatesProvider settings={{ locale: "zh-cn", firstDayOfWeek: 1 }}>
        <Month
          month={month}
          fullWidth
          highlightToday
          size="xl"
          hideOutsideDates
          renderDay={renderDay}
          __onDayClick={(_e, date) => setSelectedDate(date)}
        />
      </DatesProvider>
      <Drawer
        opened={selectedDate !== null}
        onClose={() => setSelectedDate(null)}
        title={selectedDate ? `${selectedDate} 当日任务` : ""}
        position="right"
        size="md"
      >
        {selected && (
          <Stack gap="lg">
            <GroupSection label="当日截止" count={selected.due.length}>
              {selected.due.length === 0 && (
                <Text size="sm" c="dimmed">
                  无
                </Text>
              )}
              {selected.due.map((t) => (
                <TaskRow key={t.id} task={t} today={today} />
              ))}
            </GroupSection>
            <GroupSection label="当日完成" count={selected.done.length} dimmed>
              {selected.done.length === 0 && (
                <Text size="sm" c="dimmed">
                  无
                </Text>
              )}
              {selected.done.map((t) => (
                <TaskRow key={t.id} task={t} today={today} />
              ))}
            </GroupSection>
            {/* Phase 5 · D 卡：当日出差（start..end 区间命中即列出），点击跳出差页定位 */}
            <GroupSection label="当日出差" count={selectedTrips.length}>
              {selectedTrips.length === 0 && (
                <Text size="sm" c="dimmed">
                  无
                </Text>
              )}
              {selectedTrips.map((t) => (
                <UnstyledButton
                  key={t.id}
                  onClick={() => jumpToTrip(t.id)}
                  style={{ display: "block", width: "100%" }}
                >
                  <Group gap="sm" wrap="nowrap" py={2}>
                    <Text size="sm" c="dimmed" style={{ flexShrink: 0 }}>
                      {tripDateRange(t)}
                    </Text>
                    <Badge size="sm" variant="light" color={TRIP_STATUS_COLOR[tripStatus(t, today)]}>
                      {TRIP_STATUS_LABEL[tripStatus(t, today)]}
                    </Badge>
                    <Text size="sm" style={{ flex: 1 }} lineClamp={1}>
                      {t.title}
                    </Text>
                    {t.location && (
                      <Text size="xs" c="dimmed" style={{ flexShrink: 0 }} lineClamp={1}>
                        {t.location}
                      </Text>
                    )}
                  </Group>
                </UnstyledButton>
              ))}
            </GroupSection>
          </Stack>
        )}
      </Drawer>
    </Box>
  );
}
