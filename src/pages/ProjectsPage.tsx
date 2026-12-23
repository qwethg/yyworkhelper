import { useEffect, useMemo, useState } from "react";
import {
  Badge,
  Box,
  Button,
  Collapse,
  ColorSwatch,
  Divider,
  Flex,
  Group,
  ScrollArea,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { useTaskStore } from "../store";
import {
  allProjectStats,
  canAdvancePhase,
  splitProjects,
  type ProjectStats,
} from "../lib/project-helpers";
import { groupListTasks } from "../lib/list-helpers";
import { localToday } from "../lib/today-groups";
import TaskRow from "../components/TaskRow";
import { GroupSection } from "../components/GroupSection";
import type { Project } from "../api";

function ProjectNavItem({
  project,
  stats,
  selected,
  onSelect,
}: {
  project: Project;
  stats: ProjectStats | undefined;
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
        <ColorSwatch color={project.color || "#868e96"} size={14} />
        <Text size="sm" style={{ flex: 1 }} truncate>
          {project.name}
        </Text>
        {project.currentPhase && (
          <Badge size="sm" variant="light" color="gray">
            {project.currentPhase}
          </Badge>
        )}
        {stats && stats.unfinished > 0 && (
          <Badge size="sm" color="blue" circle>
            {stats.unfinished}
          </Badge>
        )}
      </Group>
    </UnstyledButton>
  );
}

/** P3 卡 4：项目阶段条。Phase 5 · C 卡起链来自 DB 词表（store.phases，sort_order 即链顺序），
 * 当前高亮；点击后续阶段 = 推进（confirm 确认），点击当前/已过不动作。 */
function PhaseBar({ project }: { project: Project }) {
  const updateProjectPhase = useTaskStore((s) => s.updateProjectPhase);
  const chain = useTaskStore((s) => s.phases).map((p) => p.name);
  const unset = !chain.includes(project.currentPhase);

  const advance = async (phase: string) => {
    if (!window.confirm(`将「${project.name}」推进到「${phase}」？`)) return;
    await updateProjectPhase(project.id, phase);
  };

  return (
    <Group gap={4} mb="md" wrap="nowrap" style={{ overflowX: "auto" }}>
      <Text size="xs" c="dimmed" mr={4} style={{ flexShrink: 0 }}>
        阶段
      </Text>
      {unset && (
        <Badge size="sm" variant="outline" color="gray">
          未设置
        </Badge>
      )}
      {chain.map((phase) => {
        const isCurrent = !unset && phase === project.currentPhase;
        const advanceable = !unset && canAdvancePhase(chain, project.currentPhase, phase);
        return (
          <Button
            key={phase}
            size="compact-xs"
            variant={isCurrent ? "filled" : "light"}
            color={isCurrent ? project.color || "blue" : "gray"}
            disabled={!advanceable}
            onClick={() => void advance(phase)}
          >
            {phase}
          </Button>
        );
      })}
    </Group>
  );
}

/** P2 卡 2：项目页（列表 + 详情）。统计逻辑在 src/lib/project-helpers.ts。 */
export default function ProjectsPage() {
  const { tasks, projects, loading, error, loadAll } = useTaskStore();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [archivedOpen, setArchivedOpen] = useState(false);

  const today = useMemo(() => localToday(), []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const { main, archived } = useMemo(() => splitProjects(projects), [projects]);
  const statsMap = useMemo(
    () => allProjectStats(tasks, projects, today),
    [tasks, projects, today],
  );

  // 默认选中第一个非归档项目；选中项被删/不可见时回落
  const selected =
    projects.find((p) => p.id === selectedId) ?? main[0] ?? archived[0] ?? null;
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

  return (
    <Flex h="100vh">
      <Box
        w={260}
        p="xs"
        style={{ borderRight: "1px solid var(--mantine-color-gray-3)", flexShrink: 0 }}
      >
        <ScrollArea h="100%">
          <Text fw={700} p="xs" mb={4}>
            项目
          </Text>
          <Stack gap={2}>
            {main.map((p) => (
              <ProjectNavItem
                key={p.id}
                project={p}
                stats={statsMap.get(p.id)}
                selected={selected?.id === p.id}
                onSelect={() => setSelectedId(p.id)}
              />
            ))}
          </Stack>
          {archived.length > 0 && (
            <Box mt="sm">
              <Divider mb={4} />
              <UnstyledButton onClick={() => setArchivedOpen((o) => !o)} px="xs">
                <Group gap="xs">
                  <Text size="sm" c="dimmed">
                    已归档
                  </Text>
                  <Badge variant="light" color="gray">
                    {archived.length}
                  </Badge>
                  <Text size="xs" c="dimmed">
                    {archivedOpen ? "收起" : "展开"}
                  </Text>
                </Group>
              </UnstyledButton>
              <Collapse expanded={archivedOpen}>
                <Stack gap={2} mt={4}>
                  {archived.map((p) => (
                    <ProjectNavItem
                      key={p.id}
                      project={p}
                      stats={statsMap.get(p.id)}
                      selected={selected?.id === p.id}
                      onSelect={() => setSelectedId(p.id)}
                    />
                  ))}
                </Stack>
              </Collapse>
            </Box>
          )}
        </ScrollArea>
      </Box>
      <ScrollArea style={{ flex: 1 }} p="md">
        {error && <Text c="red">出错：{error}</Text>}
        {loading && <Text c="dimmed">加载中…</Text>}
        {!loading && !selected && (
          <Text c="dimmed" size="sm">
            暂无项目。
          </Text>
        )}
        {selected && selectedStats && (
          <>
            <Group mb="xs">
              <ColorSwatch color={selected.color || "#868e96"} size={18} />
              <Title order={3}>{selected.name}</Title>
              {selected.currentPhase && (
                <Badge variant="light" color="gray">
                  {selected.currentPhase}
                </Badge>
              )}
              {selected.status === "archived" && <Badge color="gray">已归档</Badge>}
              {selected.status === "paused" && <Badge color="yellow">已暂停</Badge>}
            </Group>
            <PhaseBar project={selected} />
            <Group mb="lg" gap="lg">
              <Text size="sm">
                总任务 <b>{selectedStats.total}</b>
              </Text>
              <Text size="sm" c="green">
                已完成 <b>{selectedStats.done}</b>
              </Text>
              <Text size="sm" c="blue">
                进行中 <b>{selectedStats.inProgress}</b>
              </Text>
              <Text size="sm" c={selectedStats.overdue > 0 ? "red" : undefined}>
                逾期 <b>{selectedStats.overdue}</b>
              </Text>
            </Group>
            {detailGroups.length === 0 && (
              <Text c="dimmed" size="sm">
                该项目暂无任务。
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
