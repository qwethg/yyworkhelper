import { useEffect, useState } from "react";
import clsx from "clsx";
import {
  AirplaneTilt,
  CalendarBlank,
  LinkSimple,
  MapPin,
  PencilSimple,
  Plus,
  Trash,
} from "@phosphor-icons/react";
import type { Trip } from "../api";
import { useNavStore, useTripStore } from "../store";
import {
  TRIP_STATUS_LABEL,
  tripDateRange,
  tripStatus,
} from "../lib/trip-helpers";
import { tripDurationDays } from "../lib/calendar-grid";
import { localToday } from "../lib/today-groups";
import {
  Badge,
  Button,
  ConfirmPopover,
  EmptyState,
  ErrorBanner,
  FieldLabel,
  Input,
  Modal,
  Textarea,
} from "../components/ui/primitives";
import { showToast } from "../components/ui/toast-store";

function TripFormModal({ trip, onClose }: { trip: Trip | null; onClose: () => void }) {
  const { createTrip, updateTrip, deleteTrip } = useTripStore();
  const [title, setTitle] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [wikiLink, setWikiLink] = useState("");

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
          endDate: endDate.trim() || null,
          location: location.trim(),
          notes,
          wikiLink: wikiLink.trim(),
        });
        showToast("出差记录已更新", "success");
      } else {
        await createTrip({
          title: title.trim(),
          startDate: startDate.trim(),
          endDate: endDate.trim() || undefined,
          location: location.trim() || undefined,
          notes: notes || undefined,
          wikiLink: wikiLink.trim() || undefined,
        });
        showToast("已新建出差记录", "success");
      }
      onClose();
    } catch (e) {
      showToast(`保存失败：${String(e)}`, "error");
    }
  };

  const handleDelete = async () => {
    if (!trip) return;
    try {
      await deleteTrip(trip.id);
      showToast("已删除出差记录", "default");
      onClose();
    } catch (e) {
      showToast(`删除失败：${String(e)}`, "error");
    }
  };

  return (
    <Modal open onClose={onClose} title={trip ? "编辑出差" : "新建出差"} size="md">
      <div className="flex flex-col gap-3.5">
        <FieldLabel label="标题">
          <Input
            value={title}
            onChange={(e) => setTitle(e.currentTarget.value)}
            placeholder="如：滨海施工图现场踏勘"
          />
        </FieldLabel>
        <div className="grid grid-cols-2 gap-3">
          <FieldLabel label="开始日期">
            <Input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.currentTarget.value)}
            />
          </FieldLabel>
          <FieldLabel label="结束日期" hint="留空表示未结束">
            <Input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.currentTarget.value)}
            />
          </FieldLabel>
        </div>
        <FieldLabel label="地点">
          <Input
            value={location}
            onChange={(e) => setLocation(e.currentTarget.value)}
            placeholder="可留空"
          />
        </FieldLabel>
        <FieldLabel label="备注" hint="可写 [[双链]] 引用任务或会议">
          <Textarea
            rows={4}
            value={notes}
            onChange={(e) => setNotes(e.currentTarget.value)}
          />
        </FieldLabel>
        <FieldLabel
          label="双链名"
          hint={wikiLink.trim() ? `展示为 [[${wikiLink.trim()}]]` : "留空自动取「开始日期+出差+标题」"}
        >
          <Input value={wikiLink} onChange={(e) => setWikiLink(e.currentTarget.value)} />
        </FieldLabel>
        <div className="flex items-center justify-between pt-2 border-t border-[var(--border-divider)]">
          {trip ? (
            <ConfirmPopover
              title={`删除出差「${trip.title}」？`}
              confirmLabel="删除"
              onConfirm={handleDelete}
              align="start"
            >
              <Button variant="danger" size="sm">
                <Trash size={14} />
                <span>删除</span>
              </Button>
            </ConfirmPopover>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onClose}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={!title.trim() || !startDate.trim()}
              onClick={() => void handleSave()}
            >
              保存
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** 出差页：行程时间轴卡片（进行中高亮置顶，展示天数跨度与地点） */
export default function TripsPage() {
  const { trips, loading, error, loadTrips, focusTripId, clearFocusTrip } = useTripStore();
  const openWikiTopic = useNavStore((s) => s.openWikiTopic);
  const [today] = useState(() => localToday());
  const [editing, setEditing] = useState<Trip | null | undefined>(undefined);
  const [highlightId, setHighlightId] = useState<number | null>(null);

  useEffect(() => {
    void loadTrips();
  }, [loadTrips]);

  useEffect(() => {
    if (focusTripId === null) return;
    clearFocusTrip();
    if (!trips.some((t) => t.id === focusTripId)) return;
    document.getElementById(`trip-card-${focusTripId}`)?.scrollIntoView({ block: "center" });
    setHighlightId(focusTripId);
    const timer = window.setTimeout(() => setHighlightId(null), 2000);
    return () => window.clearTimeout(timer);
  }, [focusTripId, trips, clearFocusTrip]);

  const current = editing == null ? null : trips.find((t) => t.id === editing.id) ?? null;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[880px] px-7 py-6 flex flex-col gap-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
              出差
            </h1>
            <span className="text-[12.5px] text-[var(--text-muted)] tabular-nums">
              共 {trips.length} 次
            </span>
          </div>
          <Button variant="primary" size="sm" onClick={() => setEditing(null)}>
            <Plus size={14} weight="bold" />
            <span>新建出差</span>
          </Button>
        </div>

        {error && <ErrorBanner message={`出错：${error}`} />}

        {!loading && trips.length === 0 ? (
          <EmptyState
            icon={<AirplaneTilt size={24} weight="duotone" />}
            title="暂无出差记录"
            description="在快速录入中说「10.9-10.12 北环项目 西北出差」也会自动生成出差草稿。"
            action={
              <Button variant="primary" size="sm" onClick={() => setEditing(null)}>
                新建出差
              </Button>
            }
          />
        ) : (
          <div className="flex flex-col gap-3 pb-6">
            {trips.map((t) => {
              const status = tripStatus(t, today);
              const ongoing = status === "ongoing";
              const days = tripDurationDays(t);
              return (
                <div
                  key={t.id}
                  id={`trip-card-${t.id}`}
                  className={clsx(
                    "group rounded-[12px] border p-4 transition-all shadow-[var(--shadow-card)]",
                    highlightId === t.id
                      ? "border-[var(--accent)] ring-2 ring-[var(--accent-ring)] bg-[var(--accent-soft)]/30"
                      : ongoing
                        ? "border-[#E9CBB8] bg-[var(--warm-soft)]/50"
                        : "border-[var(--border-hairline)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)]",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex flex-col gap-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          tone={
                            status === "ongoing"
                              ? "warm"
                              : status === "planned"
                                ? "neutral"
                                : "done"
                          }
                        >
                          {TRIP_STATUS_LABEL[status]}
                        </Badge>
                        <h3 className="text-[15px] font-semibold text-[var(--text-primary)] truncate">
                          {t.title}
                        </h3>
                        <span className="rounded-[5px] bg-[var(--bg-subtle)] px-1.5 py-[1px] text-[11px] font-mono text-[var(--text-secondary)]">
                          {days} 天
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-[var(--text-secondary)]">
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <CalendarBlank size={13} className="text-[var(--text-muted)]" />
                          {tripDateRange(t)}
                        </span>
                        {t.location && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin size={13} className="text-[var(--text-muted)]" />
                            {t.location}
                          </span>
                        )}
                        {t.wikiLink.trim() && (
                          <button
                            type="button"
                            onClick={() => openWikiTopic(t.wikiLink.trim())}
                            className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline cursor-pointer"
                          >
                            <LinkSimple size={12.5} />
                            <span>[[{t.wikiLink}]]</span>
                          </button>
                        )}
                      </div>
                      {t.notes.trim() && (
                        <p className="mt-1 text-[12.5px] text-[var(--text-muted)] line-clamp-2 whitespace-pre-wrap">
                          {t.notes}
                        </p>
                      )}
                    </div>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setEditing(t)}
                      className="opacity-70 group-hover:opacity-100 shrink-0"
                    >
                      <PencilSimple size={13} />
                      <span>编辑</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {editing !== undefined && (
        <TripFormModal
          trip={editing === null ? null : current}
          onClose={() => setEditing(undefined)}
        />
      )}
    </div>
  );
}
