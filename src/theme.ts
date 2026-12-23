import { createTheme } from "@mantine/core";

/**
 * P2.5 卡 6：主题层。
 * UI 易用性优化（2026-08-12）：字号阶梯再上调一档（正文基准 sm 16px），
 * 配合行距与卡片留白解决"素、平、密"。
 * - 主色深青 teal（primaryShade 7）
 * - 系统字体栈：雅黑 UI 优先，不嵌字体；数字等宽回退见 src/global.css（tabular-nums）
 * - 行距放松；圆角统一 md
 */
export const theme = createTheme({
  primaryColor: "teal",
  primaryShade: 7,
  fontFamily:
    '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Segoe UI", system-ui, sans-serif',
  fontFamilyMonospace: '"Cascadia Mono", Consolas, "Courier New", monospace',
  fontSizes: {
    xs: "14px",
    sm: "16px",
    md: "18px",
    lg: "20px",
    xl: "23px",
  },
  lineHeights: {
    xs: "1.5",
    sm: "1.6",
    md: "1.65",
    lg: "1.7",
    xl: "1.75",
  },
  defaultRadius: "md",
  headings: {
    fontWeight: "700",
    sizes: {
      h3: { fontSize: "26px", lineHeight: "1.4" },
      h5: { fontSize: "18px", lineHeight: "1.5" },
    },
  },
});
