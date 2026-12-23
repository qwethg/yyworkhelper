import { useEffect } from "react";
import { AppShell, Badge, NavLink, Text } from "@mantine/core";
import { listen } from "@tauri-apps/api/event";
import { useNavStore, useMeetingStore, useTaskStore, useTripStore, type PageKey } from "./store";
import { countPending } from "./lib/pending-helpers";
import OverviewPage from "./pages/OverviewPage";
import TodayPage from "./pages/TodayPage";
import PendingPage from "./pages/PendingPage";
import SettingsPage from "./pages/SettingsPage";
import ListPage from "./pages/ListPage";
import ProjectsPage from "./pages/ProjectsPage";
import BoardPage from "./pages/BoardPage";
import CalendarPage from "./pages/CalendarPage";
import ContactsPage from "./pages/ContactsPage";
import MeetingsPage from "./pages/MeetingsPage";
import TripsPage from "./pages/TripsPage";
import WikilinksPage from "./pages/WikilinksPage";

/** 可用入口 */
const ENABLED_NAV: { key: PageKey; label: string }[] = [
  { key: "overview", label: "总览" },
  { key: "today", label: "今日" },
  { key: "list", label: "列表" },
  { key: "projects", label: "项目" },
  { key: "board", label: "看板" },
  { key: "calendar", label: "日历" },
  { key: "contacts", label: "联系人" },
  { key: "meetings", label: "会议" },
  { key: "trips", label: "出差" },
  { key: "wikilinks", label: "双链" },
  { key: "pending", label: "待确认" },
  { key: "settings", label: "设置" },
];

export default function App() {
  const { page, setPage } = useNavStore();
  const tasks = useTaskStore((s) => s.tasks);
  // 卡 7：待确认徽标（0 时不显示）
  const pendingCount = countPending(tasks);

  // P2.5 卡 4：Rust 侧 md 导出失败事件 → 记 store.error（不阻断任何操作）
  useEffect(() => {
    const unlisten = listen<string>("export:error", (e) => {
      useTaskStore.setState({ error: e.payload });
    });
    return () => {
      void unlisten.then((f) => f());
    };
  }, []);

  // 任务行会议徽标/编辑弹窗关联会议在所有页都用，启动即加载（后续 mutation 走本地增量）
  // Phase 5 · D 卡：出差记录同样全局加载（日历/双链页数据源）
  useEffect(() => {
    void useMeetingStore.getState().loadMeetings();
    void useTripStore.getState().loadTrips();
  }, []);

  return (
    <AppShell navbar={{ width: 220, breakpoint: 0 }} padding={0}>
      <AppShell.Navbar p="xs" bg="gray.0">
        <Text fw={800} size="lg" c="teal.7" p="xs" mb="xs">
          工作助手
        </Text>
        {ENABLED_NAV.map((item) => (
          <NavLink
            key={item.key}
            label={item.label}
            active={page === item.key}
            onClick={() => setPage(item.key)}
            variant="light"
            color="teal"
            mb={2}
            styles={{
              root: {
                borderRadius: 8,
                ...(page === item.key
                  ? { background: "#fff", boxShadow: "0 1px 2px rgba(0,0,0,0.06)" }
                  : {}),
              },
            }}
            rightSection={
              item.key === "pending" && pendingCount > 0 ? (
                <Badge size="sm" color="orange" circle>
                  {pendingCount}
                </Badge>
              ) : undefined
            }
          />
        ))}
      </AppShell.Navbar>
      <AppShell.Main style={{ background: "#f4f5f7" }}>
        {page === "overview" && <OverviewPage />}
        {page === "today" && <TodayPage />}
        {page === "list" && <ListPage />}
        {page === "projects" && <ProjectsPage />}
        {page === "board" && <BoardPage />}
        {page === "calendar" && <CalendarPage />}
        {page === "contacts" && <ContactsPage />}
        {page === "meetings" && <MeetingsPage />}
        {page === "trips" && <TripsPage />}
        {page === "wikilinks" && <WikilinksPage />}
        {page === "pending" && <PendingPage />}
        {page === "settings" && <SettingsPage />}
      </AppShell.Main>
    </AppShell>
  );
}
