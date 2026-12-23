import { invoke } from "@tauri-apps/api/core";

// ── 类型与 Rust 侧结构对齐（src-tauri/src/commands.rs，camelCase 序列化） ──

export type TaskStatus = "todo" | "in_progress" | "done" | "cancelled";
export type Priority = "high" | "medium" | "low";
/** Phase 5 · B 卡：列表排序方式（settings 表 list_sort_mode 键持久化） */
export type ListSortMode = "manual" | "dueDate" | "priority";
export type ProjectType = "work" | "personal" | "personal_errand";

export interface Project {
  id: string;
  name: string;
  type: ProjectType;
  status: string;
  color: string;
  currentPhase: string;
  createdDate: string;
  /** Phase 5 · C 卡：手动排序序号（标签管理拖动排序，步长 1000） */
  sortOrder: number;
}

/** Phase 5 · C 卡：词表条目（phases / action_types 两表同构） */
export interface TagItem {
  id: number;
  name: string;
  sortOrder: number;
}

/** 任务（连带项目名/颜色） */
export interface Task {
  id: string;
  title: string;
  projectId: string;
  projectName: string;
  projectColor: string;
  phase: string;
  actionType: string;
  status: TaskStatus;
  priority: Priority;
  dueDate: string | null;
  startDate: string | null;
  completedDate: string | null;
  createdDate: string;
  description: string;
  contacts: string[];
  /** P3 卡 5：关联文件名（轻量字段，仅存文件名不存路径） */
  fileNames: string[];
  /** P3 卡 6：流转模板名（''=未关联；内置 4 模板见 src/lib/flow-helpers.ts） */
  flowTemplate: string;
  /** P3 卡 6：当前步序（1 起；未关联时无意义，恒为 0） */
  flowStep: number;
  aiParsed: boolean;
  /** P2.5 卡 3：阻塞标记（看板"阻塞中"列） */
  blocked: boolean;
  blockedReason: string;
  /** Phase 5 · A 卡：手动排序序号（看板列内/列表共用，升序；步长 1000 分数插入） */
  sortOrder: number;
}

/** list_tasks 过滤条件，全部可选 */
export interface TaskFilter {
  statuses?: TaskStatus[];
  dueFrom?: string;
  dueTo?: string;
  projectId?: string;
  aiParsed?: boolean;
}

export interface CreateTaskInput {
  title: string;
  /** 标签文本（如"滨海施工图"），Rust 侧按 v4 4.1 剥离归并/新建项目 */
  projectTag: string;
  /** 显式指定阶段时覆盖剥离/沿用结果 */
  phase?: string;
  /** 新建项目时的类型（归并到已有项目时忽略），默认 work */
  projectType?: ProjectType;
  actionType?: string;
  status?: TaskStatus;
  priority?: Priority;
  dueDate?: string;
  startDate?: string;
  description?: string;
  contacts?: string[];
  /** P3 卡 6：关联流转模板（内置 4 模板名）；关联即 flowStep 从 1 起 */
  flowTemplate?: string;
  aiParsed?: boolean;
}

/** 部分更新：字段不传 = 不改；dueDate/startDate 传 null = 清空 */
export interface UpdateTaskInput {
  id: string;
  title?: string;
  /** 卡 7：编辑待确认任务时可改项目（Rust 侧按 4.1 剥离归并/新建） */
  projectTag?: string;
  phase?: string;
  actionType?: string;
  status?: TaskStatus;
  priority?: Priority;
  dueDate?: string | null;
  startDate?: string | null;
  description?: string;
  contacts?: string[];
  /** P3 卡 5：关联文件名；不传 = 不改 */
  fileNames?: string[];
  aiParsed?: boolean;
  /** P2.5 卡 3：置阻/解阻（看板拖入/拖出阻塞列）；blockedReason 可空串 */
  blocked?: boolean;
  blockedReason?: string;
  /** P3 卡 6：流转模板；传 '' = 解除关联（flowStep 归 0）；不传 = 不改 */
  flowTemplate?: string;
  /** P3 卡 6：推进步序（须在该模板 1..=步骤数 内）；不传 = 不改 */
  flowStep?: number;
  /** Phase 5 · A 卡：手动排序序号（拖拽落点）；不传 = 不改 */
  sortOrder?: number;
}

export interface CreateProjectInput {
  name: string;
  type?: ProjectType;
  color?: string;
  currentPhase?: string;
}

/** 卡 6：导入统计（alreadyImported=true 时其余为 0，表示本次未写库） */
export interface ImportStats {
  success: number;
  needsConfirm: number;
  ignored: number;
  alreadyImported: boolean;
}

/** 会议 md 导入统计（可重复执行、幂等去重） */
export interface MeetingImportStats {
  added: number;
  skipped: number;
}

/**
 * 出差草稿（与 parser.rs TripDraft 对齐）：规则引擎识别到出差时随 ParsedTask 带出；
 * 确认弹窗显示「登记出差记录」区块（可编辑/取消勾选），确认时调 create_trip。
 */
export interface TripDraft {
  title: string;
  startDate: string;
  /** null = 单日/未结束 */
  endDate: string | null;
  /** null = 未提取到地点 */
  location: string | null;
}

/**
 * 录入解析中间格式（与 src-tauri/src/parser.rs ParsedTask 对齐）。
 * 未来 AI 增强输出同一结构，确认弹窗一套 UI 两处复用（v4 4.3）。
 */
export interface ParsedTask {
  /** 已知项目 → 项目名；未知项目 → 原样保留片段（+ needsConfirm）；未识别 → null */
  projectTag: string | null;
  /** null → 建任务时沿用项目 currentPhase */
  phase: string | null;
  actionType: string;
  title: string;
  dueDate: string | null;
  priority: Priority;
  contacts: string[];
  needsConfirm: boolean;
  /** 出差草稿（v1 仅规则引擎路径产出；无 → 弹窗不显示出差区块） */
  trip?: TripDraft | null;
}

/** 卡 9：AI Profile 元数据（永远不含 Key；hasKey 表示系统凭据管理器里已存） */
export interface AiProfileMeta {
  id: string;
  name: string;
  provider: string;
  baseUrl: string;
  model: string;
  /** 截图输入（专项卡 1）：视觉模型；null = 回退主 model */
  visionModel: string | null;
  /** 思考模式：null = 不传 thinking 参数（服务商默认）；true/false = 显式开/关 */
  thinking: boolean | null;
  hasKey: boolean;
  active: boolean;
}

/** 卡 9：保存 Profile 入参（id 空 = 新建；apiKey 不传 = 保留已有 Key，传空串 = 清除） */
export interface SaveAiProfileInput {
  id?: string;
  name: string;
  provider: string;
  baseUrl: string;
  model: string;
  apiKey?: string;
  /** 截图输入（专项卡 1）：不传 = 保留已有值，传空串 = 清除 */
  visionModel?: string;
  /** 思考模式：null = 不传 thinking 参数（服务商默认） */
  thinking?: boolean | null;
}

/** P3 卡 1：逾期/阻塞摘要（计数为全量，titles 为前 N 条） */
export interface OverdueDigest {
  overdueCount: number;
  blockedCount: number;
  /** 按截止日升序（最逾期的在前） */
  overdueTitles: string[];
  /** 按创建日倒序（最新置阻的在前） */
  blockedTitles: string[];
}

/** P3 卡 7：会议类型词表（v3 模块5，与 migration 0007 CHECK / meetings.rs 同源） */
export const MEETING_TYPES = ["审查会", "对接会", "视频会", "经营会", "其他"] as const;
export type MeetingType = (typeof MEETING_TYPES)[number];

/** P3 卡 7：会议（连带项目名；wikiLink 存主题原文不带 [[]]，展示时拼） */
export interface Meeting {
  id: string;
  title: string;
  date: string;
  type: MeetingType;
  projectId: string | null;
  projectName: string | null;
  attendees: string[];
  notes: string;
  wikiLink: string;
}

export interface CreateMeetingInput {
  title: string;
  date: string;
  type?: MeetingType;
  /** 关联项目（可空 = 不关联） */
  projectId?: string;
  attendees?: string[];
  notes?: string;
  /** 双链主题原文（不带 [[]]）；留空 Rust 侧自动取「YYYYMMDD + 标题」 */
  wikiLink?: string;
}

/** 部分更新：字段不传 = 不改；projectId 传 null = 清除关联；wikiLink 传 '' = 清空 */
export interface UpdateMeetingInput {
  id: string;
  title?: string;
  date?: string;
  type?: MeetingType;
  projectId?: string | null;
  attendees?: string[];
  notes?: string;
  wikiLink?: string;
}

/** Phase 5 · D 卡：出差记录（id 为自增整数；endDate 可空 = 未结束） */
export interface Trip {
  id: number;
  title: string;
  startDate: string;
  /** 结束日期；null = 未结束 */
  endDate: string | null;
  location: string;
  notes: string;
  /** 双链主题原文（不带 [[]]）；创建留空 Rust 侧自动取「YYYYMMDD出差+标题」 */
  wikiLink: string;
  createdDate: string;
}

export interface CreateTripInput {
  title: string;
  startDate: string;
  /** 结束日期（可空 = 未结束） */
  endDate?: string;
  location?: string;
  notes?: string;
  /** 双链主题原文（不带 [[]]）；留空自动取「YYYYMMDD出差+标题」 */
  wikiLink?: string;
}

/** 部分更新：字段不传 = 不改；endDate 传 null = 清除（未结束）；wikiLink 传 '' = 清空 */
export interface UpdateTripInput {
  id: number;
  title?: string;
  startDate?: string;
  endDate?: string | null;
  location?: string;
  notes?: string;
  wikiLink?: string;
}

// ── command 调用层（架构红线：前端不碰 SQL/SQLite，一律走这里） ──
export const api = {
  listTasks: (filter?: TaskFilter) =>
    invoke<Task[]>("list_tasks", { filter: filter ?? {} }),
  createTask: (input: CreateTaskInput) => invoke<Task>("create_task", { input }),
  updateTask: (input: UpdateTaskInput) => invoke<Task>("update_task", { input }),
  completeTask: (id: string) => invoke<Task>("complete_task", { id }),
  deleteTask: (id: string) => invoke<void>("delete_task", { id }),
  /** Phase 5 · A 卡：sort_order 间隙耗尽兜底——全表按现顺序以 1000 步长重编号 */
  renumberSortOrders: () => invoke<void>("renumber_sort_orders"),
  /** Phase 5 · B 卡：读列表排序方式（settings 表，无记录/非法值 = "manual"） */
  getListSortMode: () => invoke<ListSortMode>("get_list_sort_mode"),
  /** Phase 5 · B 卡：写列表排序方式 */
  setListSortMode: (mode: ListSortMode) =>
    invoke<void>("set_list_sort_mode", { mode }),
  listProjects: () => invoke<Project[]>("list_projects"),
  createProject: (input: CreateProjectInput) =>
    invoke<Project>("create_project", { input }),
  /** P3 卡 4：项目阶段推进（仅更新 currentPhase；phase 须在 DB 阶段词表内） */
  updateProjectPhase: (projectId: string, phase: string) =>
    invoke<Project>("update_project_phase", { projectId, phase }),
  // ── Phase 5 · C 卡：标签管理（词表 DB 驱动） ──
  listPhases: () => invoke<TagItem[]>("list_phases"),
  listActionTypes: () => invoke<TagItem[]>("list_action_types"),
  createPhase: (name: string) => invoke<TagItem>("create_phase", { name }),
  createActionType: (name: string) => invoke<TagItem>("create_action_type", { name }),
  /** 重命名阶段：级联 tasks.phase 与 projects.currentPhase */
  renamePhase: (id: number, newName: string) =>
    invoke<void>("rename_phase", { id, newName }),
  /** 重命名类型：级联 tasks.actionType */
  renameActionType: (id: number, newName: string) =>
    invoke<void>("rename_action_type", { id, newName }),
  /** 删除语义 c：有引用必须带 transferTo（转移目标名），否则报错附引用数 */
  deletePhase: (id: number, transferTo?: string) =>
    invoke<void>("delete_phase", { id, transferTo: transferTo ?? null }),
  deleteActionType: (id: number, transferTo?: string) =>
    invoke<void>("delete_action_type", { id, transferTo: transferTo ?? null }),
  /** 拖动排序：按传入 id 顺序整表重排（步长 1000）；阶段顺序 = 项目阶段推进链 */
  reorderPhases: (ids: number[]) => invoke<void>("reorder_phases", { ids }),
  reorderActionTypes: (ids: number[]) =>
    invoke<void>("reorder_action_types", { ids }),
  /** 删除项目（语义 c）：有任务/会议引用必须带 transferTo（目标项目 id） */
  deleteProject: (id: string, transferTo?: string) =>
    invoke<void>("delete_project", { id, transferTo: transferTo ?? null }),
  /** 重命名项目（tasks/meetings 走外键，无文本级联） */
  renameProject: (id: string, newName: string) =>
    invoke<Project>("rename_project", { id, newName }),
  reorderProjects: (ids: string[]) => invoke<void>("reorder_projects", { ids }),
  /** 卡 5：规则引擎解析快速录入文本（解析逻辑全部在 Rust 侧） */
  parseTaskInput: (text: string) => invoke<ParsedTask>("parse_task_input", { text }),
  /** 卡 6：一次性导入 2026.md（force 仅供测试重复导入） */
  importMdFile: (path: string, force?: boolean) =>
    invoke<ImportStats>("import_md_file", { path, force: force ?? false }),
  /** 会议 md 导入（可重复、幂等：双链名/日期+标题去重；兼容历史 `#会议 [[...]]` 写法） */
  importMeetingsMd: (path: string) =>
    invoke<MeetingImportStats>("import_meetings_md", { path }),
  /** 卡 6：读取导入状态（未导入 → null） */
  importStatus: () => invoke<ImportStats | null>("import_status"),
  /** 卡 7：导入报告——成功/待确认实时统计 tasks 表，忽略数取导入快照（未导入 → null） */
  importReport: () => invoke<ImportStats | null>("import_report"),  /** 卡 8：读速报模板（未保存过 → Rust 侧返回默认模板） */
  getBriefTemplate: () => invoke<string>("get_brief_template"),
  /** 卡 8：保存速报模板（settings 表 brief_template 键） */
  saveBriefTemplate: (template: string) =>
    invoke<void>("save_brief_template", { template }),
  /** 卡 8：生成今日速报纯文本（分组/渲染全在 Rust 侧，口径同今日视图） */
  renderTodayBrief: () => invoke<string>("render_today_brief"),
  /** 卡 8：复制文本到系统剪贴板（Rust 侧 arboard） */
  copyText: (text: string) => invoke<void>("copy_text", { text }),
  /** 卡 9：AI Profile 列表（元数据，无 Key） */
  listAiProfiles: () => invoke<AiProfileMeta[]>("list_ai_profiles"),
  /** 卡 9：保存 Profile（新建/更新；Key 进系统凭据管理器，不落库） */
  saveAiProfile: (input: SaveAiProfileInput) =>
    invoke<AiProfileMeta>("save_ai_profile", { input }),
  deleteAiProfile: (id: string) => invoke<void>("delete_ai_profile", { id }),
  /** 卡 9：设/清激活 Profile（null = 清除激活） */
  setActiveAiProfile: (id: string | null) =>
    invoke<void>("set_active_ai_profile", { id }),
  /** 卡 9：连通性测试（发一条最小请求，返回模型回复片段） */
  testAiProfile: (id: string) => invoke<string>("test_ai_profile", { id }),
  /** 卡 10 预备：统一 AI 调用（当前激活 Profile） */
  aiChat: (prompt: string) => invoke<string>("ai_chat", { prompt }),
  /** P2.5 卡 4：读 md 导出路径（未配置 → null） */
  getExportPath: () => invoke<string | null>("get_export_path"),
  /** P2.5 卡 4：保存导出路径（空串 = 清除，导出静默暂停；保存后立即重生成一次） */
  setExportPath: (path: string) => invoke<void>("set_export_path", { path }),
  /** P2.5 卡 5：AI 录入解析（多行拆解为多个 ParsedTask）；失败抛错，调用方降级规则引擎 */
  aiParseTasks: (text: string) => invoke<ParsedTask[]>("ai_parse_tasks", { text }),
  /** 截图输入（专项卡 1）：识别截图图片（data URL）；失败抛错，调用方提示（图片不降级规则引擎） */
  aiParseImage: (imageDataUrl: string) =>
    invoke<ParsedTask[]>("ai_parse_image", { imageDataUrl }),
  /** 截图输入（专项卡 1）：读截图识别开关（settings 表，无记录视为关） */
  getScreenshotInputEnabled: () => invoke<boolean>("get_screenshot_input_enabled"),
  /** 截图输入（专项卡 1）：写截图识别开关 */
  setScreenshotInputEnabled: (enabled: boolean) =>
    invoke<void>("set_screenshot_input_enabled", { enabled }),
  /** P3 卡 1：逾期/阻塞摘要（启动时调一次；limit 缺省 Rust 侧取 5） */
  overdueDigest: (limit?: number) =>
    invoke<OverdueDigest>("overdue_digest", { limit: limit ?? null }),
  /** P3 卡 7：会议 CRUD（列表按日期倒序，排序在 Rust 侧） */
  listMeetings: () => invoke<Meeting[]>("list_meetings"),
  createMeeting: (input: CreateMeetingInput) =>
    invoke<Meeting>("create_meeting", { input }),
  updateMeeting: (input: UpdateMeetingInput) =>
    invoke<Meeting>("update_meeting", { input }),
  deleteMeeting: (id: string) => invoke<void>("delete_meeting", { id }),
  /** Phase 5 · D 卡：出差 CRUD（列表按开始日期倒序，排序在 Rust 侧；进行中置顶在前端做） */
  listTrips: () => invoke<Trip[]>("list_trips"),
  createTrip: (input: CreateTripInput) => invoke<Trip>("create_trip", { input }),
  updateTrip: (input: UpdateTripInput) => invoke<Trip>("update_trip", { input }),
  deleteTrip: (id: number) => invoke<void>("delete_trip", { id }),
};
