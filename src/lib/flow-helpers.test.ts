import { describe, expect, it } from "vitest";
import {
  FLOW_TEMPLATES,
  FLOW_TEMPLATE_NAMES,
  canAdvanceFlow,
  flowBadgeText,
} from "./flow-helpers";

/**
 * P3 卡 6：词表一致性背书（前端一侧）。
 * 本文件的词表断言与 src-tauri/src/flow.rs tests::templates_match_frontend_fixture
 * 逐字一致——任一侧改动模板名/步骤/顺序都会有一边变红（仿卡 8 brief 一致性方式）。
 */
describe("P3 卡 6：流转模板词表（对侧：flow.rs）", () => {
  it("模板名与步骤数组与 v3 规律3 原文逐字相同", () => {
    expect(FLOW_TEMPLATE_NAMES).toEqual(["可研", "初步设计", "变更设计", "施工图"]);
    expect(FLOW_TEMPLATES["可研"]).toEqual([
      "素材",
      "概算",
      "互提",
      "文件编制",
      "审查",
      "修改",
      "上会",
    ]);
    expect(FLOW_TEMPLATES["初步设计"]).toEqual([
      "素材",
      "概算",
      "互提",
      "文件编制",
      "院审",
      "修改",
      "送审",
    ]);
    expect(FLOW_TEMPLATES["变更设计"]).toEqual([
      "研究工程量",
      "写素材",
      "做概算",
      "编制文件",
      "送审",
      "按意见修改",
      "发正式",
      "等回复",
    ]);
    expect(FLOW_TEMPLATES["施工图"]).toEqual([
      "互提资料",
      "画图",
      "审查",
      "按意见修改",
      "盖章",
      "发送",
      "现场配合",
    ]);
  });
});

describe("P3 卡 6：流转徽标文案与推进可见性", () => {
  it("未关联 / 未知模板不渲染徽标", () => {
    expect(flowBadgeText("", 0)).toBeNull();
    expect(flowBadgeText("自定义模板", 1)).toBeNull();
    expect(canAdvanceFlow("", 0)).toBe(false);
  });

  it("中间步：第 N/M 步 · 下一步：X", () => {
    // 可研 7 步：第 1 步「素材」，下一步「概算」
    expect(flowBadgeText("可研", 1)).toBe("第 1/7 步 · 下一步：概算");
    expect(flowBadgeText("可研", 6)).toBe("第 6/7 步 · 下一步：上会");
    // 变更设计 8 步
    expect(flowBadgeText("变更设计", 5)).toBe("第 5/8 步 · 下一步：按意见修改");
  });

  it("末步：流转完成，不再推进", () => {
    expect(flowBadgeText("可研", 7)).toBe("流转完成");
    expect(flowBadgeText("变更设计", 8)).toBe("流转完成");
    expect(canAdvanceFlow("可研", 7)).toBe(false);
    expect(canAdvanceFlow("变更设计", 8)).toBe(false);
  });

  it("未到末步可推进", () => {
    expect(canAdvanceFlow("可研", 1)).toBe(true);
    expect(canAdvanceFlow("施工图", 6)).toBe(true);
  });
});
