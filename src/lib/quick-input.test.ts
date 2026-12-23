import { describe, expect, it } from "vitest";
import type { ParsedTask } from "../api";
import {
  formToCreateInput,
  INBOX_TAG,
  parsedToForm,
  splitContacts,
  splitInputLines,
  tripWikiLink,
} from "./quick-input";

const baseParsed: ParsedTask = {
  projectTag: "滨海",
  phase: "施工图",
  actionType: "互提",
  title: "有线通信互提资料 提站前站后",
  dueDate: "2026-08-06",
  priority: "high",
  contacts: ["张工"],
  needsConfirm: false,
};

describe("parsedToForm", () => {
  it("完整解析结果逐字段映射", () => {
    expect(parsedToForm(baseParsed)).toEqual({
      title: "有线通信互提资料 提站前站后",
      projectTag: "滨海",
      phase: "施工图",
      actionType: "互提",
      dueDate: "2026-08-06",
      priority: "high",
      contactsText: "张工",
      needsConfirm: false,
    });
  });

  it("null 字段转空字符串，contacts 拼文本，needsConfirm 透传", () => {
    const form = parsedToForm({
      ...baseParsed,
      projectTag: null,
      phase: null,
      dueDate: null,
      contacts: ["张工", "李工"],
      needsConfirm: true,
    });
    expect(form.projectTag).toBe("");
    expect(form.phase).toBe("");
    expect(form.dueDate).toBe("");
    expect(form.contactsText).toBe("张工 李工");
    expect(form.needsConfirm).toBe(true);
  });
});

describe("splitContacts", () => {
  it("支持空格/中英文逗号/顿号分隔，去空去重", () => {
    expect(splitContacts("张工 李工，王工、张工")).toEqual(["张工", "李工", "王工"]);
    expect(splitContacts("")).toEqual([]);
    expect(splitContacts("  张工  ")).toEqual(["张工"]);
  });
});

describe("splitInputLines（P2.5 卡 5）", () => {
  it("按换行拆分、去空行与首尾空格", () => {
    expect(splitInputLines("任务一\n\n  任务二  \r\n任务三")).toEqual([
      "任务一",
      "任务二",
      "任务三",
    ]);
  });

  it("单行/空白输入", () => {
    expect(splitInputLines("单行")).toEqual(["单行"]);
    expect(splitInputLines("  \n\n  ")).toEqual([]);
  });

  it("编号内容原样保留（留给解析层）", () => {
    expect(splitInputLines("1. 滨海 提资料\n2. 买牛奶")).toEqual([
      "1. 滨海 提资料",
      "2. 买牛奶",
    ]);
  });
});

describe("formToCreateInput", () => {
  it("表单值映射为创建入参，aiParsed=true（弹窗确认即人工确认）", () => {
    const input = formToCreateInput(parsedToForm(baseParsed));
    expect(input).toEqual({
      title: "有线通信互提资料 提站前站后",
      projectTag: "滨海",
      phase: "施工图",
      actionType: "互提",
      priority: "high",
      dueDate: "2026-08-06",
      contacts: ["张工"],
      aiParsed: true,
    });
  });

  it("项目为空兜底收集箱；空 phase/dueDate/contacts 不传", () => {
    const input = formToCreateInput({
      title: "随便记一笔",
      projectTag: "  ",
      phase: "",
      actionType: "其他",
      dueDate: "",
      priority: "medium",
      contactsText: "",
      needsConfirm: false,
    });
    expect(input.projectTag).toBe(INBOX_TAG);
    expect(input.phase).toBeUndefined();
    expect(input.dueDate).toBeUndefined();
    expect(input.contacts).toBeUndefined();
    expect(input.aiParsed).toBe(true);
  });
});

describe("出差草稿", () => {
  const tripParsed: ParsedTask = {
    ...baseParsed,
    actionType: "出差",
    title: "出差踏勘",
    dueDate: null,
    trip: {
      title: "踏勘",
      startDate: "2026-10-09",
      endDate: "2026-10-12",
      location: "西城",
    },
  };

  it("tripWikiLink 与 Rust 侧默认双链名同口径（YYYYMMDD出差+标题）", () => {
    expect(tripWikiLink("2026-10-09", "踏勘")).toBe("20261009出差踏勘");
  });

  it("parsedToForm：草稿注入表单、默认勾选，null 字段转空串", () => {
    const form = parsedToForm(tripParsed);
    expect(form.tripEnabled).toBe(true);
    expect(form.tripTitle).toBe("踏勘");
    expect(form.tripStartDate).toBe("2026-10-09");
    expect(form.tripEndDate).toBe("2026-10-12");
    expect(form.tripLocation).toBe("西城");
    // 无草稿 → 不带出差字段（弹窗不渲染出差区块）
    expect(parsedToForm(baseParsed).tripEnabled).toBeUndefined();
  });

  it("formToCreateInput：勾选草稿时出差双链并入 description（在会议双链前）", () => {
    const input = formToCreateInput({
      ...parsedToForm(tripParsed),
      meetingLinks: ["20261010月度例会"],
    });
    expect(input.description).toBe("[[20261009出差踏勘]] [[20261010月度例会]]");
  });

  it("formToCreateInput：取消勾选/缺开始日期 → 不拼出差双链", () => {
    const off = formToCreateInput({
      ...parsedToForm(tripParsed),
      tripEnabled: false,
    });
    expect(off.description).toBeUndefined();
    const noStart = formToCreateInput({
      ...parsedToForm(tripParsed),
      tripStartDate: "",
    });
    expect(noStart.description).toBeUndefined();
  });
});
