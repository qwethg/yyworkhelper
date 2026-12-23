import { useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";
import {
  CalendarDots,
  CaretDown,
  CaretRight,
  Check,
  CopySimple,
  SunHorizon,
} from "@phosphor-icons/react";
import { api, type Task } from "../api";
import { useTaskStore } from "../store";
import {
  groupTodayTasks,
  localToday,
  partitionTodayGroups,
  restActiveTasks,
  upcomingWeekTasks,
  type TodayGroup,
} from "../lib/today-groups";
import QuickInput from "../components/QuickInput";
import TaskRow from "../components/TaskRow";
import { GroupSection } from "../components/GroupSection";
import { Button, EmptyState, ErrorBanner } from "../components/ui/primitives";
import { showToast } from "../components/ui/toast-store";

dayjs.locale("zh-cn");

/** 可折叠卡片区块（今日已完成 / 其他未完成） */
function CollapsibleGroup({
  label,
  tasks,
  today,
  mutedContent = false,
}: {
  label: string;
  tasks: Task[];
  today: string;
  mutedContent?: boolean;
}) {
  const [opened, setOpened] = useState(false);
  return (
    <section className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] shadow-[var(--shadow-card)] px-4 py-2.5">
      <button
        type="button"
        onClick={() => setOpened((o) => !o)}
        className="flex w-full items-center justify-between gap-2 py-0.5 cursor-pointer text-left"
      >
        <div className="flex items-center gap-1.5">
          <span className="text-[var(--text-muted)]">
            {opened ? <CaretDown size={13} /> : <CaretRight size={13} />}
          </span>
          <span className="text-[12px] font-semibold tracking-[0.05em] text-[var(--text-muted)]">
            {label}
          </span>
          <span className="text-[12px] text-[var(--text-muted)] tabular-nums">
            {tasks.length}
          </span>
        </div>
        <span className="text-[11.5px] text-[var(--text-muted)]">
          {opened ? "收起" : "展开"}
        </span>
      </button>
      {opened && (
        <div
          className={`mt-2 pt-1.5 border-t border-[var(--border-divider)] divide-y divide-[var(--border-divider)] ${
            mutedContent ? "opacity-65" : ""
          }`}
        >
          {tasks.map((t) => (
            <TaskRow key={t.id} task={t} today={today} />
          ))}
        </div>
      )}
    </section>
  );
}

function TodayGroupCard({ group, today }: { group: TodayGroup; today: string }) {
  if (group.key === "doneToday") {
    return <CollapsibleGroup label={group.label} tasks={group.tasks} today={today} />;
  }
  const colorMap: Partial<Record<TodayGroup["key"], string>> = {
    highPriority: "var(--warm)",
    inProgress: "var(--accent)",
  };
  return (
    <GroupSection
      label={group.label}
      count={group.tasks.length}
      accentColor={colorMap[group.key]}
    >
      {group.tasks.map((t) => (
        <TaskRow key={t.id} task={t} today={today} />
      ))}
    </GroupSection>
  );
}

/** 今日视图（聚焦执行台：移除重复红色 Alert，用精致左侧导引色条凸显要事） */
export default function TodayPage() {
  const { tasks, loading, error, loadAll } = useTaskStore();
  const [copied, setCopied] = useState(false);

  const today = useMemo(() => localToday(), []);
  const groups = useMemo(() => groupTodayTasks(tasks, today), [tasks, today]);
  const { important, rest } = useMemo(() => partitionTodayGroups(groups), [groups]);
  const importantCount = important.reduce((n, g) => n + g.tasks.length, 0);
  const upcoming = useMemo(() => upcomingWeekTasks(tasks, today), [tasks, today]);
  const restActive = useMemo(() => restActiveTasks(tasks, today), [tasks, today]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleBrief = async () => {
    try {
      const text = await api.renderTodayBrief();
      await api.copyText(text);
      setCopied(true);
      showToast("今日速报已复制，可粘贴到微信", "success");
      window.setTimeout(() => setCopied(false), 2200);
    } catch (e) {
      showToast(`生成速报失败：${String(e)}`, "error");
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[820px] px-7 py-6 flex flex-col gap-5">
        {/* 页头 */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-baseline gap-3">
            <h1 className="text-[24px] font-bold tracking-[-0.025em] text-[var(--text-primary)]">
              今日
            </h1>
            <span className="text-[13px] font-mono text-[var(--text-muted)]">
              {dayjs(today).format("M月D日 dddd")}
            </span>
          </div>
          <Button
            variant={copied ? "soft" : "secondary"}
            size="sm"
            onClick={() => void handleBrief()}
          >
            {copied ? <Check size={14} weight="bold" /> : <CopySimple size={14} />}
            <span>{copied ? "已复制" : "生成今日速报"}</span>
          </Button>
        </div>

        {/* 顶部焦点快速录入 */}
        <QuickInput autoFocus />

        {error && <ErrorBanner message={`出错：${error}`} />}

        {!loading && groups.length === 0 && upcoming.length === 0 && restActive.length === 0 && (
          <EmptyState
            icon={<SunHorizon size={22} weight="duotone" />}
            title="今天还没有待办"
            description="在上方命令舱说一句话，或按 Ctrl+V 粘贴截图即可快速记下来。"
          />
        )}

        <div className="flex flex-col gap-4 pb-6">
          {/* 要事卡：合并逾期与今日到期，内部细导引色条区分 */}
          {important.length > 0 && (
            <section className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-elevated)] shadow-[var(--shadow-card)] px-4 py-3.5">
              <div className="flex items-center gap-2 mb-3">
                <span className="text-[12px] font-semibold tracking-[0.06em] text-[var(--text-primary)]">
                  要事
                </span>
                <span className="rounded-[6px] bg-[var(--bg-subtle)] px-1.5 py-0.2 text-[11.5px] font-medium text-[var(--text-secondary)] tabular-nums">
                  {importantCount}
                </span>
              </div>
              <div className="flex flex-col gap-4">
                {important.map((g) => {
                  const isOverdue = g.key === "overdue";
                  return (
                    <div
                      key={g.key}
                      className="pl-3 border-l-[3px]"
                      style={{
                        borderColor: isOverdue
                          ? "var(--semantic-overdue)"
                          : "var(--semantic-due)",
                      }}
                    >
                      <div className="flex items-center gap-1.5 mb-1">
                        <span
                          className="text-[11.5px] font-semibold tracking-[0.05em]"
                          style={{
                            color: isOverdue
                              ? "var(--semantic-overdue)"
                              : "var(--semantic-due)",
                          }}
                        >
                          {g.label}
                        </span>
                        <span className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
                          {g.tasks.length}
                        </span>
                      </div>
                      <div className="divide-y divide-[var(--border-divider)]">
                        {g.tasks.map((t) => (
                          <TaskRow key={t.id} task={t} today={today} />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 未来一周 */}
          {upcoming.length > 0 && (
            <GroupSection
              label="未来一周"
              count={upcoming.length}
              icon={<CalendarDots size={14} />}
            >
              {upcoming.map((t) => (
                <TaskRow key={t.id} task={t} today={today} />
              ))}
            </GroupSection>
          )}

          {/* 其余今日分组（高优 / 进行中 / 今日已完成） */}
          {rest.map((g) => (
            <TodayGroupCard key={g.key} group={g} today={today} />
          ))}

          {/* 其他未完成：安静折叠备选 */}
          {restActive.length > 0 && (
            <CollapsibleGroup
              label="其他未完成"
              tasks={restActive}
              today={today}
              mutedContent
            />
          )}
        </div>
      </div>
    </div>
  );
}
