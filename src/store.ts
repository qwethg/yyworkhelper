import { create } from "zustand";
import {
  api,
  type CreateMeetingInput,
  type CreateProjectInput,
  type CreateTaskInput,
  type CreateTripInput,
  type Meeting,
  type Project,
  type TagItem,
  type Task,
  type TaskFilter,
  type Trip,
  type UpdateMeetingInput,
  type UpdateTaskInput,
  type UpdateTripInput,
} from "./api";
import { sortTasks, upsertTask } from "./lib/task-helpers";
import { sortTrips } from "./lib/trip-helpers";
import { localToday } from "./lib/today-groups";

/** 应用内页面（总览工作台为默认首页，2026-08-28；其余见各 Phase 拆解文档） */
export type PageKey =
  | "overview"
  | "today"
  | "pending"
  | "list"
  | "projects"
  | "board"
  | "calendar"
  | "contacts"
  | "meetings"
  | "trips"
  | "wikilinks"
  | "settings";

interface NavState {
  page: PageKey;
  /** 点击 [[双链]] → 跳双链页并选中该主题的信号，WikilinksPage 消费后清空 */
  focusWikiTopic: string | null;
  /** 从总览/命令面板跳转到指定项目的信号，ProjectsPage 消费后清空 */
  focusProjectId: string | null;
  /** 全局右侧任务详情抽屉选中的任务 ID */
  selectedTaskId: string | null;
  /** 全局 Ctrl+N 快速录入浮层开关 */
  quickCaptureOpen: boolean;
  /** 全局 Ctrl+K 命令面板开关 */
  commandOpen: boolean;
  /** 侧栏折叠状态 */
  sidebarCollapsed: boolean;
  setPage: (page: PageKey) => void;
  /** 跳双链页并定位主题（一页一信号，无需调用方再 setPage） */
  openWikiTopic: (topic: string) => void;
  clearFocusWikiTopic: () => void;
  /** 跳项目页并选中指定项目 */
  openProject: (projectId: string) => void;
  clearFocusProject: () => void;
  /** 打开/关闭右侧任务详情抽屉 */
  openTaskDetail: (taskId: string) => void;
  closeTaskDetail: () => void;
  setQuickCaptureOpen: (open: boolean) => void;
  setCommandOpen: (open: boolean) => void;
  toggleSidebar: () => void;
}

export const useNavStore = create<NavState>((set) => ({
  page: "overview",
  focusWikiTopic: null,
  focusProjectId: null,
  selectedTaskId: null,
  quickCaptureOpen: false,
  commandOpen: false,
  sidebarCollapsed: false,
  setPage: (page) => set({ page }),
  openWikiTopic: (topic) => set({ page: "wikilinks", focusWikiTopic: topic }),
  clearFocusWikiTopic: () => set({ focusWikiTopic: null }),
  openProject: (projectId) => set({ page: "projects", focusProjectId: projectId }),
  clearFocusProject: () => set({ focusProjectId: null }),
  openTaskDetail: (taskId) => set({ selectedTaskId: taskId }),
  closeTaskDetail: () => set({ selectedTaskId: null }),
  setQuickCaptureOpen: (quickCaptureOpen) => set({ quickCaptureOpen }),
  setCommandOpen: (commandOpen) => set({ commandOpen }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
}));

// ── P3 卡 1：逾期/阻塞提醒条关闭标记（仅内存，当天会话内不再弹，不落库） ──

interface AlertState {
  digestDismissed: boolean;
  dismissDigest: () => void;
}

export const useAlertStore = create<AlertState>((set) => ({
  digestDismissed: false,
  dismissDigest: () => set({ digestDismissed: true }),
}));

// ── 卡 3：任务/项目 store（前端唯一数据入口，底层走 Tauri command） ──

interface TaskState {
  tasks: Task[];
  projects: Project[];
  /** Phase 5 · C 卡：阶段/类型词表（DB 驱动；阶段顺序 = 项目阶段推进链） */
  phases: TagItem[];
  actionTypes: TagItem[];
  loading: boolean;
  error: string | null;
  /** 会议弹窗点击关联任务 → 列表页定位（清筛选+滚动+短暂高亮）的信号，消费后清空 */
  focusTaskId: string | null;

  loadAll: () => Promise<void>;
  loadTasks: (filter?: TaskFilter) => Promise<void>;
  loadProjects: () => Promise<void>;
  /** Phase 5 · C 卡：加载阶段/类型词表 */
  loadTags: () => Promise<void>;
  createTask: (input: CreateTaskInput) => Promise<Task>;
  updateTask: (input: UpdateTaskInput) => Promise<Task>;
  completeTask: (id: string) => Promise<Task>;
  deleteTask: (id: string) => Promise<void>;
  /** Phase 5 · A 卡：sort_order 间隙耗尽时全表重编号并刷新本地任务 */
  renumberSortOrders: () => Promise<void>;
  createProject: (input: CreateProjectInput) => Promise<Project>;
  updateProjectPhase: (projectId: string, phase: string) => Promise<Project>;
  // ── Phase 5 · C 卡：标签管理（删除语义 c：transferTo 为转移目标） ──
  createPhase: (name: string) => Promise<TagItem>;
  createActionType: (name: string) => Promise<TagItem>;
  renamePhase: (id: number, newName: string) => Promise<void>;
  renameActionType: (id: number, newName: string) => Promise<void>;
  deletePhase: (id: number, transferTo?: string) => Promise<void>;
  deleteActionType: (id: number, transferTo?: string) => Promise<void>;
  reorderPhases: (ids: number[]) => Promise<void>;
  reorderActionTypes: (ids: number[]) => Promise<void>;
  renameProject: (id: string, newName: string) => Promise<Project>;
  deleteProject: (id: string, transferTo?: string) => Promise<void>;
  reorderProjects: (ids: string[]) => Promise<void>;
  requestFocusTask: (id: string) => void;
  clearFocusTask: () => void;
}

export const useTaskStore = create<TaskState>((set, get) => ({
  tasks: [],
  projects: [],
  phases: [],
  actionTypes: [],
  loading: false,
  error: null,
  focusTaskId: null,

  loadAll: async () => {
    set({ loading: true, error: null });
    try {
      const [tasks, projects, phases, actionTypes] = await Promise.all([
        api.listTasks(),
        api.listProjects(),
        api.listPhases(),
        api.listActionTypes(),
      ]);
      set({ tasks: sortTasks(tasks), projects, phases, actionTypes, loading: false });
    } catch (e) {
      set({ loading: false, error: String(e) });
    }
  },

  loadTasks: async (filter) => {
    const tasks = await api.listTasks(filter);
    set({ tasks: sortTasks(tasks) });
  },

  loadProjects: async () => {
    const projects = await api.listProjects();
    set({ projects });
  },

  loadTags: async () => {
    const [phases, actionTypes] = await Promise.all([
      api.listPhases(),
      api.listActionTypes(),
    ]);
    set({ phases, actionTypes });
  },

  createTask: async (input) => {
    const task = await api.createTask(input);
    set((s) => ({ tasks: sortTasks(upsertTask(s.tasks, task)) }));
    // 标签可能触发了新建项目，本地列表没有则刷新项目
    if (!get().projects.some((p) => p.id === task.projectId)) {
      await get().loadProjects();
    }
    // Phase 5 · C 卡：阶段/类型新值会被 Rust 侧收进词表，本地词表没有则刷新
    const s = get();
    if (
      (task.phase && !s.phases.some((p) => p.name === task.phase)) ||
      (task.actionType && !s.actionTypes.some((a) => a.name === task.actionType))
    ) {
      await get().loadTags();
    }
    return task;
  },

  updateTask: async (input) => {
    const task = await api.updateTask(input);
    set((s) => ({ tasks: sortTasks(upsertTask(s.tasks, task)) }));
    const s = get();
    if (
      (task.phase && !s.phases.some((p) => p.name === task.phase)) ||
      (task.actionType && !s.actionTypes.some((a) => a.name === task.actionType))
    ) {
      await get().loadTags();
    }
    return task;
  },

  completeTask: async (id) => {
    const task = await api.completeTask(id);
    set((s) => ({ tasks: sortTasks(upsertTask(s.tasks, task)) }));
    return task;
  },

  deleteTask: async (id) => {
    await api.deleteTask(id);
    set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) }));
  },

  renumberSortOrders: async () => {
    await api.renumberSortOrders();
    await get().loadTasks();
  },

  createProject: async (input) => {
    const project = await api.createProject(input);
    if (!get().projects.some((p) => p.id === project.id)) {
      set((s) => ({ projects: [...s.projects, project] }));
    }
    return project;
  },

  updateProjectPhase: async (projectId, phase) => {
    const project = await api.updateProjectPhase(projectId, phase);
    set((s) => ({
      projects: s.projects.map((p) => (p.id === project.id ? project : p)),
    }));
    return project;
  },

  // ── Phase 5 · C 卡：标签管理。重命名/删除有级联（Rust 侧改 tasks/projects），
  // 成功后刷新词表 + 受影响数据；删除有引用未带 transferTo 时 Rust 报错（附引用数），原样上抛。
  createPhase: async (name) => {
    const item = await api.createPhase(name);
    await get().loadTags();
    return item;
  },
  createActionType: async (name) => {
    const item = await api.createActionType(name);
    await get().loadTags();
    return item;
  },
  renamePhase: async (id, newName) => {
    await api.renamePhase(id, newName);
    await Promise.all([get().loadTags(), get().loadTasks(), get().loadProjects()]);
  },
  renameActionType: async (id, newName) => {
    await api.renameActionType(id, newName);
    await Promise.all([get().loadTags(), get().loadTasks()]);
  },
  deletePhase: async (id, transferTo) => {
    await api.deletePhase(id, transferTo);
    await Promise.all([get().loadTags(), get().loadTasks(), get().loadProjects()]);
  },
  deleteActionType: async (id, transferTo) => {
    await api.deleteActionType(id, transferTo);
    await Promise.all([get().loadTags(), get().loadTasks()]);
  },
  reorderPhases: async (ids) => {
    await api.reorderPhases(ids);
    await get().loadTags();
  },
  reorderActionTypes: async (ids) => {
    await api.reorderActionTypes(ids);
    await get().loadTags();
  },
  renameProject: async (id, newName) => {
    const project = await api.renameProject(id, newName);
    // tasks/meetings 连带 projectName，需刷新
    await Promise.all([get().loadProjects(), get().loadTasks()]);
    await useMeetingStore.getState().loadMeetings();
    return project;
  },
  deleteProject: async (id, transferTo) => {
    await api.deleteProject(id, transferTo);
    await Promise.all([get().loadProjects(), get().loadTasks()]);
    await useMeetingStore.getState().loadMeetings();
  },
  reorderProjects: async (ids) => {
    await api.reorderProjects(ids);
    await get().loadProjects();
  },

  requestFocusTask: (id) => set({ focusTaskId: id }),
  clearFocusTask: () => set({ focusTaskId: null }),
}));

// ── P3 卡 7：会议 store（轻量版；mutation 后本地增量更新，模式同 tasks） ──

/** 日期倒序 + 同日标题升序（与 Rust 侧 list 排序口径一致；本地增量更新后重排用） */
function sortMeetings(list: Meeting[]): Meeting[] {
  return [...list].sort(
    (a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title, "zh"),
  );
}

interface MeetingState {
  meetings: Meeting[];
  loading: boolean;
  error: string | null;
  /** P3 卡 8：双链页点击会议引用 → 会议页定位（滚动+短暂高亮）的信号，消费后清空 */
  focusMeetingId: string | null;

  loadMeetings: () => Promise<void>;
  createMeeting: (input: CreateMeetingInput) => Promise<Meeting>;
  updateMeeting: (input: UpdateMeetingInput) => Promise<Meeting>;
  deleteMeeting: (id: string) => Promise<void>;
  requestFocusMeeting: (id: string) => void;
  clearFocusMeeting: () => void;
}

export const useMeetingStore = create<MeetingState>((set, get) => ({
  meetings: [],
  loading: false,
  error: null,
  focusMeetingId: null,

  loadMeetings: async () => {
    set({ loading: true, error: null });
    try {
      const meetings = await api.listMeetings();
      set({ meetings, loading: false });
    } catch (e) {
      set({ loading: false, error: String(e) });
    }
  },

  createMeeting: async (input) => {
    const meeting = await api.createMeeting(input);
    set((s) => ({ meetings: sortMeetings([...s.meetings, meeting]) }));
    return meeting;
  },

  updateMeeting: async (input) => {
    const before = get().meetings.find((m) => m.id === input.id);
    const meeting = await api.updateMeeting(input);
    set((s) => ({
      meetings: sortMeetings(s.meetings.map((m) => (m.id === meeting.id ? meeting : m))),
    }));
    // 双链改名会在 Rust 侧级联改写任务 title/description，本地任务需刷新
    if (before && before.wikiLink !== meeting.wikiLink) {
      await useTaskStore.getState().loadTasks();
    }
    return meeting;
  },

  deleteMeeting: async (id) => {
    await api.deleteMeeting(id);
    set((s) => ({ meetings: s.meetings.filter((m) => m.id !== id) }));
  },

  requestFocusMeeting: (id) => set({ focusMeetingId: id }),
  clearFocusMeeting: () => set({ focusMeetingId: null }),
}));

// ── Phase 5 · D 卡：出差 store（轻量版；mutation 后本地增量更新，模式同 meetings） ──

interface TripState {
  trips: Trip[];
  loading: boolean;
  error: string | null;
  /** 双链页/日历点击出差引用 → 出差页定位（滚动+短暂高亮）的信号，消费后清空 */
  focusTripId: number | null;

  loadTrips: () => Promise<void>;
  createTrip: (input: CreateTripInput) => Promise<Trip>;
  updateTrip: (input: UpdateTripInput) => Promise<Trip>;
  deleteTrip: (id: number) => Promise<void>;
  requestFocusTrip: (id: number) => void;
  clearFocusTrip: () => void;
}

export const useTripStore = create<TripState>((set, get) => ({
  trips: [],
  loading: false,
  error: null,
  focusTripId: null,

  loadTrips: async () => {
    set({ loading: true, error: null });
    try {
      const trips = await api.listTrips();
      set({ trips: sortTrips(trips, localToday()), loading: false });
    } catch (e) {
      set({ loading: false, error: String(e) });
    }
  },

  createTrip: async (input) => {
    const trip = await api.createTrip(input);
    set((s) => ({ trips: sortTrips([...s.trips, trip], localToday()) }));
    return trip;
  },

  updateTrip: async (input) => {
    const before = get().trips.find((t) => t.id === input.id);
    const trip = await api.updateTrip(input);
    set((s) => ({
      trips: sortTrips(s.trips.map((t) => (t.id === trip.id ? trip : t)), localToday()),
    }));
    // 双链改名会在 Rust 侧级联改写任务 title/description，本地任务需刷新
    if (before && before.wikiLink !== trip.wikiLink) {
      await useTaskStore.getState().loadTasks();
    }
    return trip;
  },

  deleteTrip: async (id) => {
    await api.deleteTrip(id);
    set((s) => ({ trips: s.trips.filter((t) => t.id !== id) }));
  },

  requestFocusTrip: (id) => set({ focusTripId: id }),
  clearFocusTrip: () => set({ focusTripId: null }),
}));
