import { describe, expect, it } from "vitest";
import type { Meeting, Task, Trip } from "../api";
import {
  extractWikiLinks,
  meetingsForTask,
  mergeMeetingLinks,
  sortedWikiLinks,
  tasksForMeeting,
  WIKILINK_PROTOCOL,
  wikiLinkIndex,
  wikiLinksToMarkdown,
} from "./wikilink-helpers";

let seq = 0;
function makeTask(overrides: Partial<Task>): Task {
  seq += 1;
  return {
    id: `t${seq}`,
    title: `任务${seq}`,
    projectId: "p1",
    projectName: "项目甲",
    projectColor: "#123456",
    phase: "",
    actionType: "",
    status: "todo",
    priority: "medium",
    dueDate: null,
    startDate: null,
    completedDate: null,
    createdDate: "2026-08-01",
    description: "",
    contacts: [],
    fileNames: [],
    flowTemplate: "",
    flowStep: 0,
    aiParsed: true,
    blocked: false,
    blockedReason: "",
    sortOrder: 0,
    ...overrides,
  };
}

function makeMeeting(overrides: Partial<Meeting>): Meeting {
  seq += 1;
  return {
    id: `m${seq}`,
    title: `会议${seq}`,
    date: "2026-08-01",
    type: "其他",
    projectId: null,
    projectName: null,
    attendees: [],
    notes: "",
    wikiLink: "",
    ...overrides,
  };
}

function makeTrip(overrides: Partial<Trip>): Trip {
  seq += 1;
  return {
    id: seq,
    title: `出差${seq}`,
    startDate: "2026-10-01",
    endDate: null,
    location: "",
    notes: "",
    wikiLink: "",
    createdDate: "2026-09-01",
    ...overrides,
  };
}

describe("wikiLinksToMarkdown", () => {
  it("[[主题]] 改写成 wikilink: 链接，链接文本保留 [[]] 形态", () => {
    expect(wikiLinksToMarkdown("决议见 [[A项目]]")).toBe(
      `决议见 [\\[\\[A项目\\]\\]](${WIKILINK_PROTOCOL}${encodeURIComponent("A项目")})`,
    );
  });

  it("主题 trim；空主题与非双链文本原样保留", () => {
    expect(wikiLinksToMarkdown("[[ B项目 ]]")).toContain(
      `${WIKILINK_PROTOCOL}${encodeURIComponent("B项目")}`,
    );
    expect(wikiLinksToMarkdown("[[]] 和 [[  ]] 和 普通文本")).toBe("[[]] 和 [[  ]] 和 普通文本");
  });
});

describe("extractWikiLinks", () => {
  it("一行多个双链全部提取；主题 trim；空主题忽略", () => {
    expect(extractWikiLinks("对齐 [[A项目]] 和 [[ B项目 ]]，[[]] 与 [[  ]] 不算")).toEqual([
      "A项目",
      "B项目",
    ]);
  });

  it("无双链返回空；未闭合的 [[ 不提取", () => {
    expect(extractWikiLinks("普通文本")).toEqual([]);
    expect(extractWikiLinks("[[未闭合")).toEqual([]);
  });
});

describe("wikiLinkIndex", () => {
  it("任务 title 和 description 都扫描；同一任务同一主题去重只计一次", () => {
    const tasks = [
      makeTask({ id: "a", title: "跟进 [[A项目]] 进度", description: "背景见 [[A项目]] 与 [[B项目]]" }),
    ];
    const index = wikiLinkIndex(tasks, []);
    expect(index.get("A项目")!.tasks.map((t) => t.id)).toEqual(["a"]);
    expect(index.get("A项目")!.count).toBe(1);
    expect(index.get("B项目")!.count).toBe(1);
    expect(index.size).toBe(2);
  });

  it("会议 wikiLink 非空计一次引用；空字符串不算", () => {
    const meetings = [
      makeMeeting({ id: "m1", wikiLink: "20260801 周会" }),
      makeMeeting({ id: "m2", wikiLink: "" }),
    ];
    const index = wikiLinkIndex([], meetings);
    expect(index.get("20260801 周会")!.meetings.map((m) => m.id)).toEqual(["m1"]);
    expect(index.size).toBe(1);
  });

  it("会议 notes 里的 [[...]] 计入；与 wikiLink 同主题时同一会议只计一次", () => {
    const meetings = [
      makeMeeting({ id: "m1", wikiLink: "A项目", notes: "决议见 [[A项目]] 与 [[C项目]]" }),
    ];
    const index = wikiLinkIndex([], meetings);
    expect(index.get("A项目")!.count).toBe(1);
    expect(index.get("C项目")!.count).toBe(1);
    expect(index.size).toBe(2);
  });

  it("任务与会议共同引用同一主题时合并计数", () => {
    const tasks = [makeTask({ id: "a", title: "[[A项目]] 排期" })];
    const meetings = [makeMeeting({ id: "m1", wikiLink: "A项目" })];
    const e = wikiLinkIndex(tasks, meetings).get("A项目")!;
    expect(e.tasks).toHaveLength(1);
    expect(e.meetings).toHaveLength(1);
    expect(e.count).toBe(2);
  });

  it("Phase 5 · D 卡：出差 wikiLink 非空计一次引用；空字符串不算", () => {
    const trips = [
      makeTrip({ id: 1, wikiLink: "20261001出差滨海" }),
      makeTrip({ id: 2, wikiLink: "" }),
    ];
    const index = wikiLinkIndex([], [], trips);
    expect(index.get("20261001出差滨海")!.trips.map((t) => t.id)).toEqual([1]);
    expect(index.size).toBe(1);
  });

  it("出差 notes 里的 [[...]] 计入；与 wikiLink 同主题时同一出差只计一次", () => {
    const trips = [
      makeTrip({ id: 1, wikiLink: "A项目", notes: "现场见 [[A项目]] 与 [[C项目]]" }),
    ];
    const index = wikiLinkIndex([], [], trips);
    expect(index.get("A项目")!.count).toBe(1);
    expect(index.get("C项目")!.count).toBe(1);
    expect(index.size).toBe(2);
  });

  it("任务 + 会议 + 出差三源共同引用同一主题时合并计数", () => {
    const tasks = [makeTask({ id: "a", title: "[[A项目]] 排期" })];
    const meetings = [makeMeeting({ id: "m1", wikiLink: "A项目" })];
    const trips = [makeTrip({ id: 1, wikiLink: "A项目" })];
    const e = wikiLinkIndex(tasks, meetings, trips).get("A项目")!;
    expect(e.tasks).toHaveLength(1);
    expect(e.meetings).toHaveLength(1);
    expect(e.trips).toHaveLength(1);
    expect(e.count).toBe(3);
  });

  it("无引用时索引为空", () => {
    expect(wikiLinkIndex([makeTask({})], [makeMeeting({})], [makeTrip({})]).size).toBe(0);
  });
});

describe("sortedWikiLinks", () => {
  it("按引用数降序，并列按主题名升序", () => {
    const tasks = [
      makeTask({ title: "[[B主题]]" }),
      makeTask({ title: "[[A主题]]" }),
      makeTask({ title: "[[B主题]] 再引用", description: "" }),
    ];
    const sorted = sortedWikiLinks(wikiLinkIndex(tasks, []));
    expect(sorted.map((e) => e.topic)).toEqual(["B主题", "A主题"]);
    expect(sorted[0].count).toBe(2);
  });
});

describe("任务 ↔ 会议关联", () => {
  const meetings = [
    makeMeeting({ id: "m1", wikiLink: "20260801周会" }),
    makeMeeting({ id: "m2", wikiLink: "滨海施工图对接" }),
    makeMeeting({ id: "m3", wikiLink: "" }), // 无双链名，永不匹配
  ];

  it("meetingsForTask：title/description 命中即关联；无双链名的会议不匹配", () => {
    const t = makeTask({ title: "跟进 [[20260801周会]]", description: "背景 [[滨海施工图对接]]" });
    expect(meetingsForTask(t, meetings).map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(meetingsForTask(makeTask({}), meetings)).toEqual([]);
  });

  it("tasksForMeeting：引用该双链的任务全部列出；空 wikiLink 返回 []", () => {
    const tasks = [
      makeTask({ id: "a", description: "[[20260801周会]] 决议落实" }),
      makeTask({ id: "b", title: "[[滨海施工图对接]] 提资" }),
      makeTask({ id: "c", title: "无关任务" }),
    ];
    expect(tasksForMeeting(tasks, "20260801周会").map((t) => t.id)).toEqual(["a"]);
    expect(tasksForMeeting(tasks, "")).toEqual([]);
  });

  it("mergeMeetingLinks：剥旧关联留非会议双链与自由文本，追加新关联", () => {
    const merged = mergeMeetingLinks("见 [[20260801周会]] 和 [[知识主题]]\n备注文字", meetings, [
      "滨海施工图对接",
    ]);
    expect(merged).toBe("见 和 [[知识主题]]\n备注文字 [[滨海施工图对接]]");
  });

  it("mergeMeetingLinks：选中为空 = 清除全部会议关联；可多空余白收敛", () => {
    expect(mergeMeetingLinks("[[20260801周会]]", meetings, [])).toBe("");
    expect(mergeMeetingLinks("", meetings, ["20260801周会"])).toBe("[[20260801周会]]");
  });
});
