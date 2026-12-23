/**
 * P3 卡 6：流转模板（内置 4 模板，v3 规律3 原文写死）。
 * 词表与 src-tauri/src/flow.rs FLOW_TEMPLATES 逐字一致，一致性由本文件测试与
 * flow.rs tests::templates_match_frontend_fixture 双边核对背书（仿卡 8 brief 方式）。
 * 语义约定：flowTemplate='' = 未关联（flowStep 无意义）；关联时 flowStep 从 1 起（第 1 步）。
 */

/** 内置流转模板：模板名 → 步骤数组（顺序即流转顺序） */
export const FLOW_TEMPLATES: Record<string, string[]> = {
  可研: ["素材", "概算", "互提", "文件编制", "审查", "修改", "上会"],
  初步设计: ["素材", "概算", "互提", "文件编制", "院审", "修改", "送审"],
  变更设计: [
    "研究工程量",
    "写素材",
    "做概算",
    "编制文件",
    "送审",
    "按意见修改",
    "发正式",
    "等回复",
  ],
  施工图: ["互提资料", "画图", "审查", "按意见修改", "盖章", "发送", "现场配合"],
};

/** 弹窗 Select 用的模板名列表（保序） */
export const FLOW_TEMPLATE_NAMES = Object.keys(FLOW_TEMPLATES);

/**
 * 任务行流转徽标文案：
 * - 未关联 / 未知模板 → null（不渲染）
 * - 已到末步 → 「流转完成」
 * - 其余 → 「第 N/M 步 · 下一步：X」（X 为下一步名）
 */
export function flowBadgeText(template: string, step: number): string | null {
  const steps = FLOW_TEMPLATES[template];
  if (!steps) return null;
  if (step >= steps.length) return "流转完成";
  return `第 ${step}/${steps.length} 步 · 下一步：${steps[step]}`;
}

/** 是否可推进（未到末步）；推进 = updateTask flowStep+1，末步由后端校验兜底 */
export function canAdvanceFlow(template: string, step: number): boolean {
  const steps = FLOW_TEMPLATES[template];
  return !!steps && step >= 1 && step < steps.length;
}
