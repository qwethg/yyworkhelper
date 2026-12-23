import { useEffect, useMemo, useState } from "react";
import { Box, Group, Paper, RingProgress, ScrollArea, SegmentedControl, Stack, Text, UnstyledButton } from "@mantine/core";
import { useNavStore, useTaskStore } from "../store";
import { attentionDigest, doneHeatmap, overviewStats, pickList, projectOverviewRows, weeklyDoneSeries } from "../lib/overview-helpers";
import { greeting, heroLine, summaryLine } from "../lib/overview-copy";
import { localToday } from "../lib/today-groups";
import QuickInput from "../components/QuickInput";

/**
 * 总览工作台（默认首页）。
 * 设计共识 2026-08-28：正面数字做大、负面数字做小；0 是成就不是空值；
 * 配色仅本页局部生效（冷灰白底 + 靛蓝强调 + 陶土橙点缀），不改全局主题。
 */
const C = {
  bg: "#F8F9FB",
  accent: "#5B5FC7",
  warm: "#D97643",
  overdue: "#E5484D",
  dueToday: "#E8930C",
  blocked: "#8E6BA8",
  done: "#46A758",
  pending: "#5B7FA6",
  textPrimary: "#1A1A1A",
  textMuted: "#8A8A8A",
  border: "#EDEDEF",
} as const;

/** 完成热力色阶（0→3 由浅到深，完成绿系） */
const HEAT = ["#EFF0F3", "#C7E3CD", "#7CC38D", "#46A758"] as const;

/** 热力图顶部星期表头（周一到周日，列索引即 weekday） */
const WEEKDAY_LABELS = ["一", "二", "三", "四", "五", "六", "日"] as const;

/** 问候带右侧：近 7 天完成量 sparkline（纯 div 柱条，今天用陶土橙高亮） */
function Sparkline({ data }: { data: number[] }) {
  const max = Math.max(...data, 1);
  return (
    <Stack gap={6} align="flex-end">
      <Group gap={4} align="flex-end" h={36} wrap="nowrap">
        {data.map((v, i) => (
          <Box
            key={i}
            w={8}
            h={Math.max(3, (v / max) * 36)}
            style={{
              borderRadius: 3,
              background: i === data.length - 1 ? C.warm : "#D8DAE8",
            }}
          />
        ))}
      </Group>
      <Text size="xs" c={C.textMuted}>
        近 7 天完成
      </Text>
    </Stack>
  );
}

/** bento 小格：负面指标。celebrateZero 且为 0 时显示绿色清零庆祝态。 */
function MiniStat(props: {
  label: string;
  count: number;
  color: string;
  celebrateZero?: boolean;
  onClick: () => void;
}) {
  const { label, count, color, celebrateZero = false, onClick } = props;
  const celebrated = celebrateZero && count === 0;
  return (
    <UnstyledButton
      onClick={onClick}
      aria-label={celebrated ? `${label}：已清零` : `${label}：${count}，点击查看`}
      style={{ gridColumn: "span 3" }}
      h="100%"
    >
      <Paper bg="white" radius={16} p={20} h="100%" style={{ border: `1px solid ${C.border}` }}>
        <Text size="xs" c={C.textMuted} mb={6}>
          {label}
        </Text>
        {celebrated ? (
          <Text fz={24} fw={700} lh={1.2} c={C.done}>
            ✓ 清零
          </Text>
        ) : (
          <Text fz={32} fw={600} lh={1.2} c={count > 0 ? color : C.textMuted}>
            {count}
          </Text>
        )}
      </Paper>
    </UnstyledButton>
  );
}

export default function OverviewPage() {
  const { tasks, projects, loading, error, loadAll } = useTaskStore();
  const setPage = useNavStore((s) => s.setPage);

  const today = useMemo(() => localToday(), []);
  const hour = useMemo(() => new Date().getHours(), []);
  const stats = useMemo(() => overviewStats(tasks, today), [tasks, today]);
  const series = useMemo(() => weeklyDoneSeries(tasks, today), [tasks, today]);

  const planned = stats.dueToday + stats.doneToday;
  const pct = planned > 0 ? Math.round((stats.doneToday / planned) * 100) : 100;

  const [typeFilter, setTypeFilter] = useState<"all" | "work" | "personal">("all");
  const rows = useMemo(
    () => projectOverviewRows(tasks, projects, today),
    [tasks, projects, today],
  );
  const digest = useMemo(() => attentionDigest(tasks, today, 5), [tasks, today]);
  const filteredRows = rows.filter((r) =>
    typeFilter === "all"
      ? true
      : typeFilter === "work"
        ? r.project.type === "work"
        : r.project.type !== "work",
  );

  const [pickFilter, setPickFilter] = useState<"all" | "work" | "personal">("all");
  const pickTasks = useMemo(
    () => pickList(tasks, projects, pickFilter),
    [tasks, projects, pickFilter],
  );
  const heatmap = useMemo(() => doneHeatmap(tasks, today, 8), [tasks, today]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  return (
    <ScrollArea h="100vh" style={{ background: C.bg }}>
      <Box maw={1200} mx="auto" px={32} py={40}>
        {/* 快速任务输入框（与今日页同一组件 QuickInput） */}
        <Box mb={40}>
          <QuickInput />
        </Box>
        {/* 问候带：通栏无卡片，左问候右 sparkline */}
        <Group justify="space-between" align="flex-end" mb={48} wrap="nowrap">
          <Box>
            <Text fz={30} fw={700} c={C.textPrimary} lh={1.3}>
              {greeting(hour)}
            </Text>
            <Text size="sm" c={C.textMuted} mt={4}>
              {today}
              {!(loading && tasks.length === 0) && <> · {summaryLine(stats)}</>}
            </Text>
          </Box>
          <Sparkline data={series} />
        </Group>
        {/* bento 统计区：hero（今日完成）做大，负面指标做小 */}
        {loading && (
          <Text c="dimmed" size="sm" mb="md">
            加载中…
          </Text>
        )}
        {error && (
          <Text c="red" size="sm" mb="md">
            出错：{error}
          </Text>
        )}
        {/* 首次加载中（尚无任务数据）不渲染统计区与第三行，避免全零误显示"清零"庆祝态 */}
        {!(loading && tasks.length === 0) && (
        <>
        <Box
          mb={48}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(12, 1fr)",
            gridAutoRows: "minmax(96px, auto)",
            gap: 16,
          }}
        >
          <Paper
            bg="white"
            radius={16}
            p={24}
            style={{
              gridColumn: "span 6",
              gridRow: "span 2",
              border: `1px solid ${C.border}`,
            }}
          >
            <Text size="xs" c={C.textMuted} mb={8}>
              今日完成
            </Text>
            <Group justify="space-between" align="center" wrap="nowrap">
              <Box>
                <Text fz={48} fw={700} lh={1.1} c={C.accent}>
                  {stats.doneToday}
                </Text>
                <Text size="sm" c="dimmed" mt={8}>
                  本周已完成 {stats.doneThisWeek} 项
                </Text>
                <Text size="sm" c={C.warm} mt={4}>
                  {heroLine(stats.doneToday)}
                </Text>
              </Box>
              {planned > 0 && (
                <RingProgress
                  size={96}
                  thickness={8}
                  roundCaps
                  sections={[{ value: pct, color: C.done }]}
                  label={
                    <Text size="sm" fw={600} ta="center" c={C.done}>
                      {pct}%
                    </Text>
                  }
                />
              )}
            </Group>
          </Paper>
          <MiniStat
            label="逾期"
            count={stats.overdue}
            color={C.overdue}
            celebrateZero
            onClick={() => setPage("today")}
          />
          <MiniStat
            label="今日到期"
            count={stats.dueToday}
            color={C.dueToday}
            onClick={() => setPage("today")}
          />
          <MiniStat
            label="阻塞"
            count={stats.blocked}
            color={C.blocked}
            celebrateZero
            onClick={() => setPage("today")}
          />
          <MiniStat
            label="待确认"
            count={stats.pending}
            color={C.pending}
            onClick={() => setPage("pending")}
          />
        </Box>

        {/* 从一件事开始（7/12） + 完成热力（5/12） */}
        <Box
          mb={48}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(12, 1fr)",
            gap: 16,
            alignItems: "stretch",
          }}
        >
          <Paper
            bg="white"
            radius={16}
            p={24}
            h={340}
            style={{
              gridColumn: "span 7",
              border: `1px solid ${C.border}`,
              display: "flex",
              flexDirection: "column",
            }}
          >
            <Group justify="space-between" mb={12}>
              <Text fw={700} size="sm" c={C.textPrimary}>
                从一件事开始？
              </Text>
              <SegmentedControl
                size="xs"
                aria-label="待办类型筛选"
                value={pickFilter}
                onChange={(v) => setPickFilter(v as "all" | "work" | "personal")}
                data={[
                  { value: "all", label: "全部" },
                  { value: "work", label: "工作" },
                  { value: "personal", label: "个人" },
                ]}
              />
            </Group>
            {pickTasks.length === 0 ? (
              <Text size="sm" c={C.done}>
                没有待办啦，全部搞定 ✓
              </Text>
            ) : (
              <ScrollArea style={{ flex: 1 }}>
                {pickTasks.map((t) => (
                  <UnstyledButton
                    key={t.id}
                    onClick={() => setPage("list")}
                    w="100%"
                    py={6}
                    aria-label={`待办 ${t.title}，查看列表页`}
                  >
                    <Group gap={8} wrap="nowrap" justify="space-between">
                      <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
                        <Box
                          w={8}
                          h={8}
                          style={{ borderRadius: 999, background: t.projectColor, flexShrink: 0 }}
                        />
                        <Text size="sm" lineClamp={1}>
                          {t.title}
                        </Text>
                      </Group>
                      {t.dueDate && (
                        <Text
                          size="xs"
                          c={t.dueDate < today ? C.overdue : C.textMuted}
                          style={{ flexShrink: 0 }}
                        >
                          {t.dueDate.slice(5)}
                        </Text>
                      )}
                    </Group>
                  </UnstyledButton>
                ))}
              </ScrollArea>
            )}
          </Paper>

          <Paper
            bg="white"
            radius={16}
            p={24}
            h={340}
            style={{
              gridColumn: "span 5",
              border: `1px solid ${C.border}`,
              display: "flex",
              flexDirection: "column",
            }}
          >
            <Text fw={700} size="sm" c={C.textPrimary} mb={4}>
              完成热力
            </Text>
            <Text size="xs" c={C.textMuted} mb={8}>
              近 8 周，颜色越深完成越多
            </Text>
            {/* 网格区：垂直水平居中，顶星期表头 + 左月份标签，每周一横行 */}
            <Box
              style={{
                flex: 1,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Box>
                {/* 星期表头行（一~日），左侧留 28px 与下方月份标签列对齐 */}
                <Group gap={4} wrap="nowrap" mb={4}>
                  <Box w={28} />
                  {WEEKDAY_LABELS.map((label) => (
                    <Text
                      key={label}
                      w={20}
                      ta="center"
                      c={C.textMuted}
                      style={{ fontSize: 10, lineHeight: "14px" }}
                    >
                      {label}
                    </Text>
                  ))}
                </Group>
                <Stack gap={4}>
                  {heatmap.map((week, wi) => {
                    const showMonth =
                      wi === 0 ||
                      week[3].date.slice(0, 7) !== heatmap[wi - 1][3].date.slice(0, 7);
                    return (
                      <Group key={wi} gap={4} wrap="nowrap">
                        {/* 月份标签列：该周周四与上一行不同月时显示（首行总显示） */}
                        <Box w={28}>
                          {showMonth && (
                            <Text
                              c={C.textMuted}
                              style={{ fontSize: 10, lineHeight: "20px", whiteSpace: "nowrap" }}
                            >
                              {Number(week[3].date.slice(5, 7))}月
                            </Text>
                          )}
                        </Box>
                        {week.map((d) => (
                          <Box
                            key={d.date}
                            w={20}
                            h={20}
                            title={`${Number(d.date.slice(5, 7))}月${Number(d.date.slice(8, 10))}日 完成 ${d.count} 项`}
                            style={{
                              borderRadius: 5,
                              background: d.future ? "transparent" : HEAT[d.level],
                              outline: d.date === today ? `2px solid ${C.warm}` : undefined,
                              outlineOffset: 1,
                            }}
                          />
                        ))}
                      </Group>
                    );
                  })}
                </Stack>
              </Box>
            </Box>
            <Group gap={4} justify="flex-end" mt={8} align="center">
              <Text size="xs" c={C.textMuted}>
                少
              </Text>
              {HEAT.map((color) => (
                <Box key={color} w={10} h={10} style={{ borderRadius: 2, background: color }} />
              ))}
              <Text size="xs" c={C.textMuted}>
                多
              </Text>
            </Group>
          </Paper>
        </Box>

        {/* 第三行：项目一览表（8/12） + 需要关注便签（4/12） */}
        <Box
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(12, 1fr)",
            gap: 16,
            alignItems: "start",
          }}
        >
          <Paper
            bg="white"
            radius={16}
            p={24}
            h={400}
            style={{
              gridColumn: "span 8",
              border: `1px solid ${C.border}`,
              display: "flex",
              flexDirection: "column",
            }}
          >
            <Group justify="space-between" mb={12}>
              <Text fw={700} size="sm" c={C.textPrimary}>
                项目一览
              </Text>
              <SegmentedControl
                size="xs"
                aria-label="项目类型筛选"
                value={typeFilter}
                onChange={(v) => setTypeFilter(v as "all" | "work" | "personal")}
                data={[
                  { value: "all", label: "全部" },
                  { value: "work", label: "工作" },
                  { value: "personal", label: "个人" },
                ]}
              />
            </Group>
            {/* 表头 */}
            <Box
              pb={8}
              style={{
                display: "grid",
                gridTemplateColumns: "minmax(140px, 1.4fr) 48px 48px 48px 48px minmax(200px, 2fr)",
                borderBottom: `1px solid ${C.border}`,
              }}
            >
              {["项目", "进行中", "待办", "逾期", "阻塞", "最近完成"].map((h, i) => (
                <Text
                  key={h}
                  size="xs"
                  c={C.textMuted}
                  ta={i === 0 || i === 5 ? "left" : "center"}
                  pl={i === 5 ? 8 : 0}
                >
                  {h}
                </Text>
              ))}
            </Box>
            <ScrollArea style={{ flex: 1 }}>
              {filteredRows.length === 0 && (
                <Text size="sm" c="dimmed" py="md">
                  没有符合条件的项目。
                </Text>
              )}
              {filteredRows.map((r) => (
              <UnstyledButton
                key={r.project.id}
                onClick={() => setPage("projects")}
                w="100%"
                py={10}
                aria-label={`项目 ${r.project.name}，查看项目页`}
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(140px, 1.4fr) 48px 48px 48px 48px minmax(200px, 2fr)",
                  alignItems: "center",
                  borderBottom: `1px solid #F4F4F6`,
                }}
              >
                <Group gap={8} wrap="nowrap">
                  <Box w={10} h={10} style={{ borderRadius: 999, background: r.project.color }} />
                  <Text size="sm" fw={600} lineClamp={1}>
                    {r.project.name}
                  </Text>
                  {r.project.currentPhase && (
                    <Text size="xs" c={C.textMuted} lineClamp={1}>
                      {r.project.currentPhase}
                    </Text>
                  )}
                </Group>
                <Text size="sm" ta="center" c={r.inProgress > 0 ? C.textPrimary : C.textMuted}>
                  {r.inProgress}
                </Text>
                <Text size="sm" ta="center" c={r.todo > 0 ? C.textPrimary : C.textMuted}>
                  {r.todo}
                </Text>
                <Text size="sm" ta="center" fw={r.overdue > 0 ? 700 : 400} c={r.overdue > 0 ? C.overdue : C.textMuted}>
                  {r.overdue}
                </Text>
                <Text size="sm" ta="center" fw={r.blocked > 0 ? 700 : 400} c={r.blocked > 0 ? C.blocked : C.textMuted}>
                  {r.blocked}
                </Text>
                {r.lastDoneTitle !== null ? (
                  <Box pl={8}>
                    <Text size="xs" lineClamp={1} c={C.textPrimary}>
                      ✓ {r.lastDoneTitle}
                    </Text>
                    <Text size="xs" c={C.textMuted}>
                      {r.lastDoneDate}
                    </Text>
                  </Box>
                ) : (
                  <Text size="xs" c={C.textMuted} pl={8}>
                    —
                  </Text>
                )}
              </UnstyledButton>
              ))}
            </ScrollArea>
          </Paper>

          <Paper
            bg="white"
            radius={16}
            p={24}
            h={400}
            style={{
              gridColumn: "span 4",
              border: `1px solid ${C.border}`,
              display: "flex",
              flexDirection: "column",
            }}
          >
            <Text fw={700} size="sm" c={C.textPrimary} mb={8}>
              需要关注
            </Text>
            <ScrollArea style={{ flex: 1 }}>
            <Text size="xs" fw={700} c={C.overdue} mb={4} style={{ letterSpacing: 1 }}>
              逾期
            </Text>
            {digest.overdue.length === 0 ? (
              <Text size="xs" c={C.done}>
                无逾期，清爽 ✓
              </Text>
            ) : (
              digest.overdue.map((x) => (
                <UnstyledButton key={x.id} onClick={() => setPage("today")} w="100%" py={4} aria-label={`逾期任务 ${x.title}，查看今日页`}>
                  <Group gap={6} wrap="nowrap" justify="space-between">
                    <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
                      <Box w={6} h={6} style={{ borderRadius: 999, background: x.projectColor, flexShrink: 0 }} />
                      <Text size="xs" lineClamp={1}>
                        {x.title}
                      </Text>
                    </Group>
                    <Text size="xs" c={C.overdue} style={{ flexShrink: 0 }}>
                      逾期 {x.overdueDays} 天
                    </Text>
                  </Group>
                </UnstyledButton>
              ))
            )}
            <Text size="xs" fw={700} c={C.blocked} mt="md" mb={4} style={{ letterSpacing: 1 }}>
              阻塞
            </Text>
            {digest.blocked.length === 0 ? (
              <Text size="xs" c={C.done}>
                无阻塞 ✓
              </Text>
            ) : (
              digest.blocked.map((x) => (
                <UnstyledButton key={x.id} onClick={() => setPage("today")} w="100%" py={4} aria-label={`阻塞任务 ${x.title}，查看今日页`}>
                  <Group gap={6} wrap="nowrap" justify="space-between">
                    <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
                      <Box w={6} h={6} style={{ borderRadius: 999, background: x.projectColor, flexShrink: 0 }} />
                      <Text size="xs" lineClamp={1}>
                        {x.title}
                      </Text>
                    </Group>
                    {x.blockedReason && (
                      <Text size="xs" c={C.textMuted} lineClamp={1} style={{ flexShrink: 0, maxWidth: "40%" }}>
                        {x.blockedReason}
                      </Text>
                    )}
                  </Group>
                </UnstyledButton>
              ))
            )}
            </ScrollArea>
          </Paper>
        </Box>
        </>
        )}
      </Box>
    </ScrollArea>
  );
}
