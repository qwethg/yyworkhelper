import type { CreateTaskInput, ParsedTask, Priority } from "../api";

/** 快速录入未识别项目时的兜底标签：归并到已有"收集箱"项目，没有则由 Rust 侧新建 */
export const INBOX_TAG = "收集箱";

// Phase 5 · C 卡：阶段/类型词表改 DB 驱动（phases/action_types 表），
// 弹窗联想选项从 store（useTaskStore.phases / actionTypes）取，不再维护镜像常量。

export const PRIORITY_OPTIONS: { value: Priority; label: string }[] = [
  { value: "high", label: "高" },
  { value: "medium", label: "中" },
  { value: "low", label: "低" },
];

/** 确认弹窗的表单值（全部字符串化，便于受控编辑） */
export interface QuickFormValues {
  title: string;
  projectTag: string;
  phase: string;
  actionType: string;
  dueDate: string;
  priority: Priority;
  /** 联系人文本（空格/逗号分隔），提交时拆数组 */
  contactsText: string;
  /**
   * P3 卡 5：关联文件名文本（空格/逗号分隔）。可选——仅编辑弹窗（showFileNames）
   * 注入与提交；快速录入/待确认链路为 undefined，formToUpdateInput 不带出（不改）。
   */
  fileNamesText?: string;
  /**
   * P3 卡 6：流转模板名（''=不关联）。可选——仅 showFlow 的弹窗注入与提交；
   * 批量确认链路为 undefined，formToCreateInput/formToUpdateInput 不带出（不改）。
   */
  flowTemplate?: string;
  /**
   * 任务 ↔ 会议关联：选中的会议双链名列表。可选——仅 showMeetings 的弹窗注入；
   * 创建路径由 formToCreateInput 拼成 description（[[名]] 空格连接）；
   * 编辑路径由 EditTaskModal 用 mergeMeetingLinks 合并进既有 description。
   */
  meetingLinks?: string[];
  /**
   * 出差草稿（规则引擎识别到出差时注入）：勾选确认后除建任务外调 create_trip，
   * 并把出差双链 [[名]] 追加进任务 description（互链）。tripEnabled=false → 只建任务。
   */
  tripEnabled?: boolean;
  tripTitle?: string;
  tripStartDate?: string;
  tripEndDate?: string;
  tripLocation?: string;
  needsConfirm: boolean;
}

/** ParsedTask → 表单初始值（null 字段转空字符串，contacts 拼回文本；出差草稿默认勾选） */
export function parsedToForm(p: ParsedTask): QuickFormValues {
  return {
    title: p.title,
    projectTag: p.projectTag ?? "",
    phase: p.phase ?? "",
    actionType: p.actionType,
    dueDate: p.dueDate ?? "",
    priority: p.priority,
    contactsText: p.contacts.join(" "),
    ...(p.trip
      ? {
          tripEnabled: true,
          tripTitle: p.trip.title,
          tripStartDate: p.trip.startDate,
          tripEndDate: p.trip.endDate ?? "",
          tripLocation: p.trip.location ?? "",
        }
      : {}),
    needsConfirm: p.needsConfirm,
  };
}

/** 拆分联系人文本：支持空格 / 中英文逗号 / 顿号分隔，去空去重保序 */
export function splitContacts(text: string): string[] {
  const seen = new Set<string>();
  for (const part of text.split(/[\s,，、]+/)) {
    const name = part.trim();
    if (name) seen.add(name);
  }
  return [...seen];
}

/** P2.5 卡 5：多行粘贴拆行——按换行拆分、去首尾空格、去空行（编号等内容保留给解析层） */
export function splitInputLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

/** 出差双链名（与 trips.rs default_wiki_link 同口径）：YYYYMMDD出差+标题 */
export function tripWikiLink(startDate: string, title: string): string {
  return `${startDate.replace(/-/g, "")}出差${title}`;
}

/**
 * 表单值 → CreateTaskInput：
 * - 项目为空兜底收集箱（与卡 4 行为一致）
 * - 空 phase/dueDate 不传（Rust 侧沿用项目 currentPhase / 无截止日）
 * - 弹窗确认即人工确认，aiParsed = true
 * - 出差草稿勾选时，把出差双链 [[YYYYMMDD出差+标题]] 并入 description（与 meetings 同槽）
 */
export function formToCreateInput(f: QuickFormValues): CreateTaskInput {
  const contacts = splitContacts(f.contactsText);
  const wikiLinks: string[] = [
    // 出差双链在前（与出差记录互链）；startDate 缺失时不拼（弹窗已禁确认，这里兜底）
    ...(f.tripEnabled && f.tripStartDate?.trim()
      ? [tripWikiLink(f.tripStartDate.trim(), (f.tripTitle ?? "").trim())]
      : []),
    ...(f.meetingLinks ?? []),
  ];
  return {
    title: f.title.trim(),
    projectTag: f.projectTag.trim() || INBOX_TAG,
    phase: f.phase.trim() || undefined,
    actionType: f.actionType || undefined,
    priority: f.priority,
    dueDate: f.dueDate.trim() || undefined,
    contacts: contacts.length > 0 ? contacts : undefined,
    // P3 卡 6：仅表单带 flowTemplate（showFlow 弹窗）才提交；'' = 不关联（不传）
    ...(f.flowTemplate !== undefined && f.flowTemplate.trim()
      ? { flowTemplate: f.flowTemplate.trim() }
      : {}),
    // 任务 ↔ 会议/出差关联：非空拼 [[名]] 进 description，空数组不带（新任务无备注）
    ...(wikiLinks.length > 0
      ? { description: wikiLinks.map((l) => `[[${l}]]`).join(" ") }
      : {}),
    aiParsed: true,
  };
}
