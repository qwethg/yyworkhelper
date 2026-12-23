import { useEffect, useMemo, useState } from "react";
import { ArrowRight, LinkSimple, MapPin } from "@phosphor-icons/react";
import type { Meeting, Trip } from "../api";
import { useMeetingStore, useNavStore, useTaskStore, useTripStore } from "../store";
import { sortedWikiLinks, wikiLinkIndex } from "../lib/wikilink-helpers";
import { tripDateRange } from "../lib/trip-helpers";
import { localToday } from "../lib/today-groups";
import TaskRow from "../components/TaskRow";
import { GroupSection } from "../components/GroupSection";
import { MasterDetailLayout, MasterListItem } from "../components/ui/MasterDetailLayout";
import { Badge, EmptyState, ErrorBanner } from "../components/ui/primitives";

function MeetingRefRow({ meeting, onJump }: { meeting: Meeting; onJump: () => void }) {
  return (
    <button
      type="button"
      onClick={onJump}
      className="flex w-full items-center gap-2.5 py-2.5 text-left hover:bg-[var(--bg-subtle)]/50 -mx-2 px-2 rounded-[7px] transition-colors cursor-pointer"
    >
      <span className="font-mono text-[12px] text-[var(--text-muted)] shrink-0 tabular-nums">
        {meeting.date}
      </span>
      <Badge tone="accent">{meeting.type}</Badge>
      <span className="flex-1 truncate text-[13.5px] font-medium text-[var(--text-primary)]">
        {meeting.title}
      </span>
      <span className="inline-flex items-center gap-1 text-[11.5px] text-[var(--accent)] shrink-0">
        前往会议
        <ArrowRight size={11} />
      </span>
    </button>
  );
}

function TripRefRow({ trip, onJump }: { trip: Trip; onJump: () => void }) {
  return (
    <button
      type="button"
      onClick={onJump}
      className="flex w-full items-center gap-2.5 py-2.5 text-left hover:bg-[var(--bg-subtle)]/50 -mx-2 px-2 rounded-[7px] transition-colors cursor-pointer"
    >
      <span className="font-mono text-[12px] text-[var(--text-muted)] shrink-0 tabular-nums">
        {tripDateRange(trip)}
      </span>
      <span className="flex-1 truncate text-[13.5px] font-medium text-[var(--text-primary)]">
        {trip.title}
      </span>
      {trip.location && (
        <span className="inline-flex items-center gap-0.5 text-[12px] text-[var(--text-muted)] shrink-0">
          <MapPin size={12} />
          {trip.location}
        </span>
      )}
      <span className="inline-flex items-center gap-1 text-[11.5px] text-[var(--warm)] shrink-0">
        前往出差
        <ArrowRight size={11} />
      </span>
    </button>
  );
}

/** 双链索引页（统一 MasterDetail 双栏，聚合任务 / 会议 / 出差） */
export default function WikilinksPage() {
  const { tasks, loadAll } = useTaskStore();
  const { meetings, loading, error, loadMeetings, requestFocusMeeting } = useMeetingStore();
  const { trips, loadTrips, requestFocusTrip } = useTripStore();
  const setPage = useNavStore((s) => s.setPage);
  const focusWikiTopic = useNavStore((s) => s.focusWikiTopic);
  const clearFocusWikiTopic = useNavStore((s) => s.clearFocusWikiTopic);
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [query, setQuery] = useState("");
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
  const q = query.trim().toLowerCase();
  const filtered = links.filter((l) => !q || l.topic.toLowerCase().includes(q));

  useEffect(() => {
    if (!focusWikiTopic) return;
    if (!links.some((l) => l.topic === focusWikiTopic)) return;
    setSelectedTopic(focusWikiTopic);
    clearFocusWikiTopic();
  }, [focusWikiTopic, links, clearFocusWikiTopic]);

  const selected = links.find((l) => l.topic === selectedTopic) ?? filtered[0] ?? links[0] ?? null;

  return (
    <MasterDetailLayout
      title="双链"
      searchValue={query}
      onSearchChange={setQuery}
      searchPlaceholder="搜索 [[主题]]…"
      sidebar={
        <div className="flex flex-col gap-0.5">
          {filtered.length === 0 && !loading && (
            <p className="px-2 py-8 text-center text-[12.5px] text-[var(--text-muted)]">
              暂无双链主题
            </p>
          )}
          {filtered.map((l) => (
            <MasterListItem
              key={l.topic}
              selected={selected?.topic === l.topic}
              onClick={() => setSelectedTopic(l.topic)}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="flex-1 truncate text-[12.5px] font-mono">
                  [[{l.topic}]]
                </span>
                <span className="rounded-[5px] bg-[var(--accent-soft)] px-1.5 py-[1px] text-[11px] font-semibold text-[var(--accent)] tabular-nums shrink-0">
                  {l.count}
                </span>
              </div>
            </MasterListItem>
          ))}
        </div>
      }
    >
      <div className="mx-auto max-w-[860px] px-7 py-6 flex flex-col gap-5">
        {error && <ErrorBanner message={`出错：${error}`} />}
        {!loading && !selected && (
          <EmptyState
            icon={<LinkSimple size={22} />}
            title="暂无双链"
            description="在任务、会议纪要或出差备注中写 [[主题]] 后会自动聚合在此。"
          />
        )}
        {selected && (
          <>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-[20px] font-bold font-mono tracking-[-0.01em] text-[var(--text-primary)]">
                [[{selected.topic}]]
              </h2>
              <Badge tone="accent">{selected.count} 处引用</Badge>
            </div>
            <div className="flex flex-col gap-4 pb-6">
              {selected.tasks.length > 0 && (
                <GroupSection label="任务" count={selected.tasks.length}>
                  {selected.tasks.map((t) => (
                    <TaskRow key={t.id} task={t} today={today} />
                  ))}
                </GroupSection>
              )}
              {selected.meetings.length > 0 && (
                <GroupSection label="会议" count={selected.meetings.length} accentColor="var(--accent)">
                  {selected.meetings.map((m) => (
                    <MeetingRefRow
                      key={m.id}
                      meeting={m}
                      onJump={() => {
                        requestFocusMeeting(m.id);
                        setPage("meetings");
                      }}
                    />
                  ))}
                </GroupSection>
              )}
              {selected.trips.length > 0 && (
                <GroupSection label="出差" count={selected.trips.length} accentColor="var(--warm)">
                  {selected.trips.map((t) => (
                    <TripRefRow
                      key={t.id}
                      trip={t}
                      onJump={() => {
                        requestFocusTrip(t.id);
                        setPage("trips");
                      }}
                    />
                  ))}
                </GroupSection>
              )}
            </div>
          </>
        )}
      </div>
    </MasterDetailLayout>
  );
}
