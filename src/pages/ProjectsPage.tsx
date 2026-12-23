import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { CaretDown, CaretRight, Check, FolderSimple } from "@phosphor-icons/react";
import { useNavStore, useTaskStore } from "../store";
import {
  allProjectStats,
  canAdvancePhase,
  splitProjects,
} from "../lib/project-helpers";
import { groupListTasks } from "../lib/list-helpers";
import { localToday } from "../lib/today-groups";
import TaskRow from "../components/TaskRow";
import { GroupSection } from "../components/GroupSection";
import { MasterDetailLayout, MasterListItem } from "../components/ui/MasterDetailLayout";
import { Badge, ConfirmPopover, EmptyState, ErrorBanner } from "../components/ui/primitives";
import { showToast } from "../components/ui/toast-store";
import type { Project } from "../api";

/** 可视化工程阶段步进器（已过打勾、当前高亮环、后续点击弹出 ConfirmPopover 推进） */
function PhasePipeline({ project }: { project: Project }) {
  const updateProjectPhase = useTaskStore((s) => s.updateProjectPhase);
  const chain = useTaskStore((s) => s.phases).map((p) => p.name);
  const currentIdx = chain.indexOf(project.currentPhase);
  const unset = currentIdx < 0;

  const advance = async (phase: string) => {
    try {
      await updateProjectPhase(project.id, phase);
      showToast(`已将「${project.name}」推进到「${phase}」`, "success");
    } catch (e) {
      showToast(`推进失败：${String(e)}`, "error");
    }
  };

  if (chain.length === 0) return null;

  return (
    <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-4 py-3.5 shadow-[var(--shadow-card)] overflow-x-auto">
      <div className="flex items-center justify-between mb-3">
        <span className="text-[11.5px] font-semibold tracking-[0.05em] text-[var(--text-muted)]">
          工程阶段推进链
        </span>
        {unset && <Badge tone="neutral">当前未设置</Badge>}
      </div>
      <div className="flex items-center min-w-max">
        {chain.map((phase, idx) => {
          const isPast = !unset && idx < currentIdx;
          const isCurrent = !unset && idx === currentIdx;
          const advanceable = !unset && canAdvancePhase(chain, project.currentPhase, phase);

          const nodeContent = (
            <div
              className={clsx(
                "flex flex-col items-center gap-1.5 px-2",
                advanceable && "cursor-pointer group",
              )}
            >
              <span
                className={clsx(
                  "flex h-6 w-6 items-center justify-center rounded-full border-2 text-[11px] font-bold transition-all",
                  isPast && "border-[var(--accent)] bg-[var(--accent)] text-white",
                  isCurrent &&
                    "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] ring-4 ring-[var(--accent-ring)]",
                  !isPast &&
                    !isCurrent &&
                    "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-muted)] group-hover:border-[var(--accent)] group-hover:text-[var(--accent)]",
                )}
              >
                {isPast ? <Check size={12} weight="bold" /> : idx + 1}
              </span>
              <span
                className={clsx(
                  "text-[11.5px] whitespace-nowrap",
                  isCurrent
                    ? "font-semibold text-[var(--accent)]"
                    : isPast
                      ? "text-[var(--text-secondary)]"
                      : "text-[var(--text-muted)] group-hover:text-[var(--text-primary)]",
                )}
              >
                {phase}
              </span>
            </div>
          );

          return (
            <div key={phase} className="flex items-center">
              {idx > 0 && (
                <div
                  className={clsx(
                    "h-[2px] w-7 -mt-5 rounded-full",
                    !unset && idx <= currentIdx ? "bg-[var(--accent)]" : "bg-[var(--border-hairline)]",
                  )}
                />
              )}
              {advanceable ? (
                <ConfirmPopover
                  title={`推进到「${phase}」？`}
                  description={`将「${project.name}」当前阶段更新为「${phase}」`}
                  confirmLabel="确认推进"
                  tone="primary"
                  onConfirm={() => advance(phase)}
                  align="center"
                >
                  <button type="button" className="cursor-pointer focus:outline-none">
                    {nodeContent}
                  </button>
                </ConfirmPopover>
              ) : (
                nodeContent
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** 项目页：统一 MasterDetail 双栏 + 可视化阶段步进器 + 紧凑指标条 */
export default function ProjectsPage() {
  const { tasks, projects, loading, error, loadAll } = useTaskStore();
  const focusProjectId = useNavStore((s) => s.focusProjectId);
  const clearFocusProject = useNavStore((s) => s.clearFocusProject);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [query, setQuery] = useState("");

  const today = useMemo(() => localToday(), []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // 消费来自总览/命令面板的项目直达信号
  useEffect(() => {
    if (!focusProjectId) return;
    if (!projects.some((p) => p.id === focusProjectId)) return;
    setSelectedId(focusProjectId);
    const target = projects.find((p) => p.id === focusProjectId);
    if (target?.status === "archived") setArchivedOpen(true);
    clearFocusProject();
  }, [focusProjectId, projects, clearFocusProject]);

  const { main, archived } = useMemo(() => splitProjects(projects), [projects]);
  const q = query.trim().toLowerCase();
  const filteredMain = main.filter((p) => !q || p.name.toLowerCase().includes(q));
  const filteredArchived = archived.filter((p) => !q || p.name.toLowerCase().includes(q));

  const statsMap = useMemo(() => allProjectStats(tasks, projects, today), [tasks, projects, today]);
  const selected = projects.find((p) => p.id === selectedId) ?? filteredMain[0] ?? main[0] ?? archived[0] ?? null;
  const selectedStats = selected ? statsMap.get(selected.id) : undefined;

  const detailGroups = useMemo(
    () =>
      selected
        ? groupListTasks(
            tasks.filter((t) => t.projectId === selected.id),
            "status",
          )
        : [],
    [tasks, selected],
  );

  const donePct =
    selectedStats && selectedStats.total > 0
      ? Math.round((selectedStats.done / selectedStats.total) * 100)
      : 0;

  return (
    <MasterDetailLayout
      title="项目"
      searchValue={query}
      onSearchChange={setQuery}
      searchPlaceholder="搜索项目…"
      sidebar={
        <div className="flex flex-col gap-0.5">
          {filteredMain.map((p) => {
            const st = statsMap.get(p.id);
            return (
              <MasterListItem
                key={p.id}
                selected={selected?.id === p.id}
                onClick={() => setSelectedId(p.id)}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: p.color || "#8C857B" }}
                  />
                  <span className="flex-1 truncate text-[13px] font-medium">{p.name}</span>
                  {p.currentPhase && (
                    <span className="text-[10.5px] text-[var(--text-muted)] shrink-0">
                      {p.currentPhase}
                    </span>
                  )}
                  {st && st.unfinished > 0 && (
                    <span className="rounded-[5px] bg-[var(--bg-subtle)] px-1.5 py-[1px] text-[11px] font-medium text-[var(--text-secondary)] tabular-nums shrink-0">
                      {st.unfinished}
                    </span>
                  )}
                </div>
              </MasterListItem>
            );
          })}

          {filteredArchived.length > 0 && (
            <div className="mt-3 pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setArchivedOpen((o) => !o)}
                className="flex w-full items-center gap-1.5 px-2 py-1 text-[11.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-secondary)] cursor-pointer"
              >
                {archivedOpen ? <CaretDown size={12} /> : <CaretRight size={12} />}
                <span>已归档</span>
                <span className="tabular-nums">{filteredArchived.length}</span>
              </button>
              {archivedOpen && (
                <div className="mt-1 flex flex-col gap-0.5">
                  {filteredArchived.map((p) => {
                    const st = statsMap.get(p.id);
                    return (
                      <MasterListItem
                        key={p.id}
                        selected={selected?.id === p.id}
                        onClick={() => setSelectedId(p.id)}
                      >
                        <div className="flex items-center gap-2 min-w-0 opacity-75">
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: p.color || "#8C857B" }}
                          />
                          <span className="flex-1 truncate text-[13px]">{p.name}</span>
                          {st && st.unfinished > 0 && (
                            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                              {st.unfinished}
                            </span>
                          )}
                        </div>
                      </MasterListItem>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      }
    >
      <div className="mx-auto max-w-[880px] px-7 py-6 flex flex-col gap-5">
        {error && <ErrorBanner message={`出错：${error}`} />}
        {!loading && !selected && (
          <EmptyState icon={<FolderSimple size={22} />} title="暂无项目" />
        )}
        {selected && selectedStats && (
          <>
            {/* 头部 */}
            <div className="flex items-center gap-3">
              <span
                className="h-4 w-4 rounded-full shrink-0"
                style={{ backgroundColor: selected.color || "#8C857B" }}
              />
              <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
                {selected.name}
              </h2>
              {selected.currentPhase && <Badge tone="accent">{selected.currentPhase}</Badge>}
              {selected.status === "archived" && <Badge tone="neutral">已归档</Badge>}
              {selected.status === "paused" && <Badge tone="due">已暂停</Badge>}
            </div>

            {/* 可视化阶段步进器 */}
            <PhasePipeline project={selected} />

            {/* 四项紧凑统计条 */}
            <div className="grid grid-cols-4 gap-3">
              <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 py-2.5">
                <p className="text-[11.5px] text-[var(--text-muted)]">总任务</p>
                <p className="mt-0.5 text-[20px] font-semibold text-[var(--text-primary)] tabular-nums">
                  {selectedStats.total}
                </p>
              </div>
              <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 py-2.5">
                <div className="flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
                  <span>已完成</span>
                  <span className="font-mono text-[var(--semantic-done)]">{donePct}%</span>
                </div>
                <p className="mt-0.5 text-[20px] font-semibold text-[var(--semantic-done)] tabular-nums">
                  {selectedStats.done}
                </p>
              </div>
              <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 py-2.5">
                <p className="text-[11.5px] text-[var(--text-muted)]">进行中</p>
                <p className="mt-0.5 text-[20px] font-semibold text-[var(--accent)] tabular-nums">
                  {selectedStats.inProgress}
                </p>
              </div>
              <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-3.5 py-2.5">
                <p className="text-[11.5px] text-[var(--text-muted)]">逾期</p>
                <p
                  className={clsx(
                    "mt-0.5 text-[20px] font-semibold tabular-nums",
                    selectedStats.overdue > 0
                      ? "text-[var(--semantic-overdue)]"
                      : "text-[var(--text-muted)]",
                  )}
                >
                  {selectedStats.overdue}
                </p>
              </div>
            </div>

            {detailGroups.length === 0 ? (
              <EmptyState title="该项目暂无任务" description="在快速录入中输入项目名即可归入。" />
            ) : (
              <div className="flex flex-col gap-4 pb-6">
                {detailGroups.map((g) => (
                  <GroupSection
                    key={g.key}
                    label={g.label}
                    count={g.tasks.length}
                    dimmed={g.key === "done" || g.key === "cancelled"}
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
