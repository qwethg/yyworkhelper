import type { Meeting, Task, Trip } from "../api";

/**
 * P3 卡 8：双链索引（纯函数，派生视图，零新表）。
 * 从 tasks（title/description）+ meetings（wikiLink/notes）+ trips（wikiLink/notes，Phase 5 · D 卡）
 * 提取全部 [[主题]]，派生 双链 → 引用列表 索引。Obsidian 侧不回读入库（v4 红线）。
 */

/** 提取一段文本中的全部 [[主题]]：主题 = 方括号内原文 trim；一行多个全部提取；空主题忽略。 */
export function extractWikiLinks(text: string): string[] {
  const re = /\[\[([^\]]*)\]\]/g;
  const topics: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const topic = m[1].trim();
    if (topic) topics.push(topic);
  }
  return topics;
}

/** Markdown 渲染层识别双链用的伪协议（href 前缀 + encodeURIComponent(主题)） */
export const WIKILINK_PROTOCOL = "wikilink:";

/**
 * 把 md 文本里的 [[主题]] 改写成 markdown 链接 `[\[\[主题\]\]](wikilink:主题)`，
 * 渲染层（MarkdownPreview）拦截 wikilink: 前缀的 href 转成可点跳转；非双链文本原样保留。
 */
export function wikiLinksToMarkdown(md: string): string {
  return md.replace(/\[\[([^\]]*)\]\]/g, (whole, inner: string) => {
    const topic = inner.trim();
    if (!topic) return whole;
    return `[\\[\\[${topic}\\]\\]](${WIKILINK_PROTOCOL}${encodeURIComponent(topic)})`;
  });
}

/** 单个双链主题的派生索引项 */
export interface WikiLinkEntry {
  /** 双链主题（不带 [[]]） */
  topic: string;
  /** 引用该主题的任务（title/description 合并算一次引用，同主题去重） */
  tasks: Task[];
  /** 引用该主题的会议（wikiLink 非空算一次；notes 里的 [[...]] 也算；同一会议同主题只计一次） */
  meetings: Meeting[];
  /** 引用该主题的出差（口径同会议：wikiLink 非空算一次；notes 里的 [[...]] 也算） */
  trips: Trip[];
  /** 引用数 = tasks.length + meetings.length + trips.length */
  count: number;
}

/**
 * 双链索引：主题 → 引用列表。
 * 去重口径：同一来源（一条任务的 title+description 合并 / 一条会议的 wikiLink+notes 合并 /
 * 一条出差的 wikiLink+notes 合并）重复出现同一主题只计一次。
 */
export function wikiLinkIndex(
  tasks: Task[],
  meetings: Meeting[],
  trips: Trip[] = [],
): Map<string, WikiLinkEntry> {
  const index = new Map<string, WikiLinkEntry>();
  const ensure = (topic: string): WikiLinkEntry => {
    let e = index.get(topic);
    if (!e) {
      e = { topic, tasks: [], meetings: [], trips: [], count: 0 };
      index.set(topic, e);
    }
    return e;
  };

  for (const t of tasks) {
    for (const topic of new Set(extractWikiLinks(`${t.title}\n${t.description}`))) {
      const e = ensure(topic);
      e.tasks.push(t);
      e.count += 1;
    }
  }
  for (const m of meetings) {
    const topics = new Set(extractWikiLinks(m.notes));
    const wikiLink = m.wikiLink.trim();
    if (wikiLink) topics.add(wikiLink); // wikiLink 是主题原文（不带 [[]]），非空即一次引用
    for (const topic of topics) {
      const e = ensure(topic);
      e.meetings.push(m);
      e.count += 1;
    }
  }
  for (const t of trips) {
    const topics = new Set(extractWikiLinks(t.notes));
    const wikiLink = t.wikiLink.trim();
    if (wikiLink) topics.add(wikiLink); // 口径同会议
    for (const topic of topics) {
      const e = ensure(topic);
      e.trips.push(t);
      e.count += 1;
    }
  }
  return index;
}

/** 左侧双链列表排序：引用数降序，并列按主题名升序。 */
export function sortedWikiLinks(index: Map<string, WikiLinkEntry>): WikiLinkEntry[] {
  return [...index.values()].sort(
    (a, b) => b.count - a.count || a.topic.localeCompare(b.topic, "zh"),
  );
}

// ── 任务 ↔ 会议关联（2026-08-10 讨论确认：文本双链方案，零新表） ──

/** 全部会议的双链名集合（trim 去空），供匹配/剥离用 */
export function meetingWikiLinkSet(meetings: Meeting[]): Set<string> {
  return new Set(meetings.map((m) => m.wikiLink.trim()).filter((w) => w.length > 0));
}

/** 任务（title/description）引用到的会议，保持 meetings 传入顺序 */
export function meetingsForTask(
  task: Pick<Task, "title" | "description">,
  meetings: Meeting[],
): Meeting[] {
  const links = new Set(extractWikiLinks(`${task.title}\n${task.description}`));
  return meetings.filter((m) => m.wikiLink.trim() && links.has(m.wikiLink.trim()));
}

/** 引用了某会议双链的全部任务（会议弹窗「关联任务」列表用）；wikiLink 为空返回 [] */
export function tasksForMeeting(tasks: Task[], wikiLink: string): Task[] {
  const link = wikiLink.trim();
  if (!link) return [];
  return tasks.filter((t) => extractWikiLinks(`${t.title}\n${t.description}`).includes(link));
}

/**
 * 编辑任务时合并会议关联：
 * 从 description 剥离所有匹配会议双链的 [[token]]（非会议双链与自由文本保留），
 * 再按选中列表追加 [[新关联]]。选中为空 = 清除全部会议关联。
 */
export function mergeMeetingLinks(
  description: string,
  meetings: Meeting[],
  selected: string[],
): string {
  const all = meetingWikiLinkSet(meetings);
  const stripped = description
    .replace(/\[\[([^\]]*)\]\]/g, (whole, inner: string) =>
      all.has(inner.trim()) ? "" : whole,
    )
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const tokens = selected.map((l) => `[[${l}]]`);
  return [stripped, ...tokens].filter((s) => s.length > 0).join(" ");
}
