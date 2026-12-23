import { useEffect, useState } from "react";
import {
  Badge,
  Box,
  Button,
  Group,
  Modal,
  ScrollArea,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
  UnstyledButton,
} from "@mantine/core";
import type { Trip } from "../api";
import { useNavStore, useTripStore } from "../store";
import {
  TRIP_STATUS_COLOR,
  TRIP_STATUS_LABEL,
  tripDateRange,
  tripStatus,
} from "../lib/trip-helpers";
import { localToday } from "../lib/today-groups";
import { GroupSection } from "../components/GroupSection";

/** 出差表单（新建/编辑共用一个弹窗；trip 为 null = 新建） */
function TripFormModal({ trip, onClose }: { trip: Trip | null; onClose: () => void }) {
  const { createTrip, updateTrip, deleteTrip } = useTripStore();

  const [title, setTitle] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [wikiLink, setWikiLink] = useState("");

  // 父组件仅在 editing !== undefined 时挂载本组件（null = 新建），挂载即打开
  useEffect(() => {
    setTitle(trip?.title ?? "");
    setStartDate(trip?.startDate ?? localToday());
    setEndDate(trip?.endDate ?? "");
    setLocation(trip?.location ?? "");
    setNotes(trip?.notes ?? "");
    setWikiLink(trip?.wikiLink ?? "");
  }, [trip]);

  const handleSave = async () => {
    try {
      if (trip) {
        await updateTrip({
          id: trip.id,
          title: title.trim(),
          startDate: startDate.trim(),
          endDate: endDate.trim() || null, // 表单带结束日期字段即总是提交；清空 = 未结束
          location: location.trim(),
          notes,
          wikiLink: wikiLink.trim(),
        });
      } else {
        await createTrip({
          title: title.trim(),
          startDate: startDate.trim(),
          endDate: endDate.trim() || undefined,
          location: location.trim() || undefined,
          notes: notes || undefined,
          wikiLink: wikiLink.trim() || undefined, // 留空 → Rust 侧自动「YYYYMMDD出差+标题」
        });
      }
      onClose();
    } catch (e) {
      useTripStore.setState({ error: String(e) });
    }
  };

  const handleDelete = async () => {
    if (!trip) return;
    if (!window.confirm(`删除出差「${trip.title}」？`)) return;
    try {
      await deleteTrip(trip.id);
      onClose();
    } catch (e) {
      useTripStore.setState({ error: String(e) });
    }
  };

  return (
    <Modal
      opened
      onClose={onClose}
      title={trip ? "编辑出差" : "新建出差"}
      centered
      size={640}
      padding="lg"
    >
      <Stack gap="md">
        <TextInput
          label="标题"
          value={title}
          onChange={(e) => setTitle(e.currentTarget.value)}
        />
        <Group grow>
          <TextInput
            label="开始日期"
            value={startDate}
            onChange={(e) => setStartDate(e.currentTarget.value)}
            placeholder="YYYY-MM-DD"
          />
          <TextInput
            label="结束日期"
            value={endDate}
            onChange={(e) => setEndDate(e.currentTarget.value)}
            placeholder="留空 = 未结束"
          />
        </Group>
        <TextInput
          label="地点"
          value={location}
          onChange={(e) => setLocation(e.currentTarget.value)}
          placeholder="可空"
        />
        <Textarea
          label="备注"
          value={notes}
          onChange={(e) => setNotes(e.currentTarget.value)}
          autosize
          minRows={4}
          placeholder="可写 [[双链]] 引用话题（可空）"
        />
        <TextInput
          label="双链名"
          value={wikiLink}
          onChange={(e) => setWikiLink(e.currentTarget.value)}
          placeholder="留空自动取「开始日期+出差+标题」"
          description={wikiLink.trim() ? `展示为 [[${wikiLink.trim()}]]` : undefined}
        />
        <Group justify="space-between" mt="xs">
          {trip ? (
            <Button variant="subtle" color="red" onClick={() => void handleDelete()}>
              删除
            </Button>
          ) : (
            <span />
          )}
          <Group gap="sm">
            <Button variant="default" onClick={onClose}>
              取消
            </Button>
            <Button disabled={!title.trim() || !startDate.trim()} onClick={() => void handleSave()}>
              保存
            </Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}

function TripRow({
  trip,
  today,
  onEdit,
}: {
  trip: Trip;
  today: string;
  onEdit: () => void;
}) {
  const openWikiTopic = useNavStore((s) => s.openWikiTopic);
  const status = tripStatus(trip, today);
  return (
    <Group gap="sm" wrap="nowrap" py={2}>
      <Text size="sm" c="dimmed" style={{ flexShrink: 0 }}>
        {tripDateRange(trip)}
      </Text>
      <Badge size="sm" variant="light" color={TRIP_STATUS_COLOR[status]}>
        {TRIP_STATUS_LABEL[status]}
      </Badge>
      <Text size="sm" style={{ flex: 1 }} lineClamp={1}>
        {trip.title}
      </Text>
      {trip.location && (
        <Text size="xs" c="dimmed" lineClamp={1}>
          {trip.location}
        </Text>
      )}
      {/* 双链名可点：跳双链页选中该主题 */}
      {trip.wikiLink.trim() && (
        <UnstyledButton
          style={{ flexShrink: 0 }}
          onClick={() => openWikiTopic(trip.wikiLink.trim())}
        >
          <Text size="xs" c="teal">
            [[{trip.wikiLink}]]
          </Text>
        </UnstyledButton>
      )}
      <UnstyledButton onClick={onEdit}>
        <Text size="xs" c="dimmed">
          编辑
        </Text>
      </UnstyledButton>
    </Group>
  );
}

/** Phase 5 · D 卡：出差页（进行中置顶 + 开始日期倒序列表 + 新建/编辑弹窗）。 */
export default function TripsPage() {
  const { trips, loading, error, loadTrips, focusTripId, clearFocusTrip } = useTripStore();
  const today = useState(() => localToday())[0];
  // undefined = 弹窗关闭；null = 新建；Trip = 编辑
  const [editing, setEditing] = useState<Trip | null | undefined>(undefined);
  // 双链页/日历跳入时短暂高亮目标出差行
  const [highlightId, setHighlightId] = useState<number | null>(null);

  useEffect(() => {
    void loadTrips();
  }, [loadTrips]);

  // 消费定位信号：滚动到目标行并短暂高亮
  useEffect(() => {
    if (focusTripId === null) return;
    clearFocusTrip();
    if (!trips.some((t) => t.id === focusTripId)) return;
    document.getElementById(`trip-row-${focusTripId}`)?.scrollIntoView({ block: "center" });
    setHighlightId(focusTripId);
    const timer = setTimeout(() => setHighlightId(null), 2000);
    return () => clearTimeout(timer);
  }, [focusTripId, trips, clearFocusTrip]);

  // 编辑中的对象跟 store 同步（保存后取最新值），已删除则关弹窗
  const current = editing == null ? null : (trips.find((t) => t.id === editing.id) ?? null);

  return (
    <ScrollArea h="100vh" p="md">
      <Group mb="md" justify="space-between">
        <Title order={3}>出差</Title>
        <Button size="compact-sm" variant="light" onClick={() => setEditing(null)}>
          新建出差
        </Button>
      </Group>
      {error && <Text c="red">出错：{error}</Text>}
      {loading && <Text c="dimmed">加载中…</Text>}
      {!loading && trips.length === 0 && (
        <Text c="dimmed" size="sm">
          暂无出差记录，点右上角「新建出差」开始记录。
        </Text>
      )}
      {trips.length > 0 && (
        <GroupSection label="出差记录" count={trips.length}>
          {trips.map((t) => (
            <Box
              key={t.id}
              id={`trip-row-${t.id}`}
              bg={highlightId === t.id ? "teal.0" : undefined}
              style={{ borderRadius: "var(--mantine-radius-sm)" }}
            >
              <TripRow trip={t} today={today} onEdit={() => setEditing(t)} />
            </Box>
          ))}
        </GroupSection>
      )}
      {editing !== undefined && (
        <TripFormModal trip={editing === null ? null : current} onClose={() => setEditing(undefined)} />
      )}
    </ScrollArea>
  );
}
