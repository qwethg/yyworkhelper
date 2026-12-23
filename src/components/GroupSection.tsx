import { Group, Paper, Stack, Text } from "@mantine/core";
import type { ReactNode } from "react";

/**
 * UI 易用性优化（2026-08-12）：分组头降级为小号加粗 + 字距拉开，
 * 计数改为灰色小字（不再用彩色 Badge），不与任务标题抢视觉重量。
 */
export function GroupHeader({
  label,
  count,
  dimmed = false,
}: {
  label: string;
  count: number;
  dimmed?: boolean;
}) {
  return (
    <Group gap={6} mb={8}>
      <Text fw={700} size="sm" c={dimmed ? "dimmed" : "dark.8"} style={{ letterSpacing: 1 }}>
        {label}
      </Text>
      <Text size="xs" c="dimmed">
        · {count}
      </Text>
    </Group>
  );
}

/**
 * 统一分组容器：白卡片（白底 + 细边框 + 轻阴影 + 12px 圆角），
 * 组与组之间靠外层间距分界。七个页面共用，信息架构不动。
 */
export function GroupSection({
  label,
  count,
  dimmed = false,
  children,
}: {
  label: string;
  count: number;
  dimmed?: boolean;
  children: ReactNode;
}) {
  return (
    <Paper bg="white" radius={12} px="lg" py="md" withBorder shadow="xs">
      <GroupHeader label={label} count={count} dimmed={dimmed} />
      <Stack gap={6}>{children}</Stack>
    </Paper>
  );
}
