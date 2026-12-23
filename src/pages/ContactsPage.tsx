import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { Users } from "@phosphor-icons/react";
import { useTaskStore } from "../store";
import {
  contactIndex,
  contactTasks,
  groupContactTasks,
  sortedContacts,
} from "../lib/contact-helpers";
import { localToday } from "../lib/today-groups";
import TaskRow from "../components/TaskRow";
import { GroupSection } from "../components/GroupSection";
import { MasterDetailLayout, MasterListItem } from "../components/ui/MasterDetailLayout";
import { Badge, EmptyState, ErrorBanner } from "../components/ui/primitives";

/** 联系人页（统一 MasterDetail 双栏，等待回复高亮置顶） */
export default function ContactsPage() {
  const { tasks, loading, error, loadAll } = useTaskStore();
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const today = useMemo(() => localToday(), []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const contacts = useMemo(() => sortedContacts(contactIndex(tasks, today)), [tasks, today]);
  const q = query.trim().toLowerCase();
  const filtered = contacts.filter((c) => !q || c.name.toLowerCase().includes(q));
  const selected = contacts.find((c) => c.name === selectedName) ?? filtered[0] ?? contacts[0] ?? null;

  const detailGroups = useMemo(
    () => (selected ? groupContactTasks(contactTasks(tasks, selected.name)) : []),
    [tasks, selected],
  );

  return (
    <MasterDetailLayout
      title="联系人"
      searchValue={query}
      onSearchChange={setQuery}
      searchPlaceholder="搜索联系人…"
      sidebar={
        <div className="flex flex-col gap-0.5">
          {filtered.length === 0 && !loading && (
            <p className="px-2 py-8 text-center text-[12.5px] text-[var(--text-muted)]">
              暂无联系人（在任务上填写联系人后自动出现）
            </p>
          )}
          {filtered.map((c) => (
            <MasterListItem
              key={c.name}
              selected={selected?.name === c.name}
              onClick={() => setSelectedName(c.name)}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[11px] font-semibold text-[var(--accent)]">
                  {c.name.slice(0, 1)}
                </span>
                <span className="flex-1 truncate text-[13px] font-medium">{c.name}</span>
                {c.blocked > 0 && <Badge tone="blocked">等 {c.blocked}</Badge>}
                {c.unfinished > 0 && (
                  <span className="rounded-[5px] bg-[var(--bg-subtle)] px-1.5 py-[1px] text-[11px] text-[var(--text-secondary)] tabular-nums">
                    {c.unfinished}
                  </span>
                )}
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
            icon={<Users size={22} />}
            title="暂无联系人"
            description="在录入或编辑任务时添加联系人，这里会自动按待办数聚合。"
          />
        )}
        {selected && (
          <>
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[15px] font-bold text-[var(--accent)]">
                {selected.name.slice(0, 1)}
              </span>
              <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
                {selected.name}
              </h2>
            </div>

            <div className="grid grid-cols-4 gap-3">
              <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 py-2.5">
                <p className="text-[11.5px] text-[var(--text-muted)]">未完成</p>
                <p className="mt-0.5 text-[20px] font-semibold text-[var(--text-primary)] tabular-nums">
                  {selected.unfinished}
                </p>
              </div>
              <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 py-2.5">
                <p className="text-[11.5px] text-[var(--text-muted)]">进行中</p>
                <p className="mt-0.5 text-[20px] font-semibold text-[var(--accent)] tabular-nums">
                  {selected.inProgress}
                </p>
              </div>
              <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 py-2.5">
                <p className="text-[11.5px] text-[var(--text-muted)]">等待回复</p>
                <p
                  className={clsx(
                    "mt-0.5 text-[20px] font-semibold tabular-nums",
                    selected.blocked > 0
                      ? "text-[var(--semantic-blocked)]"
                      : "text-[var(--text-muted)]",
                  )}
                >
                  {selected.blocked}
                </p>
              </div>
              <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 py-2.5">
                <p className="text-[11.5px] text-[var(--text-muted)]">近 30 天完成</p>
                <p className="mt-0.5 text-[20px] font-semibold text-[var(--semantic-done)] tabular-nums">
                  {selected.recentDone}
                </p>
              </div>
            </div>

            {detailGroups.length === 0 ? (
              <EmptyState title="该联系人暂无相关任务" />
            ) : (
              <div className="flex flex-col gap-4 pb-6">
                {detailGroups.map((g) => (
                  <GroupSection
                    key={g.key}
                    label={g.label}
                    count={g.tasks.length}
                    dimmed={g.key === "done"}
                    accentColor={g.key === "waiting" ? "var(--semantic-blocked)" : undefined}
                  >
                    {g.tasks.map((t) => (
                      <TaskRow key={t.id} task={t} today={today} />
                    ))}
                  </GroupSection>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </MasterDetailLayout>
  );
}
