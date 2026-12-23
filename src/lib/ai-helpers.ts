import type { AiProfileMeta, SaveAiProfileInput } from "../api";

/**
 * 卡 9：AI Provider 预设（v4 第五节：6 家，全部走 OpenAI 兼容 chat completions）。
 * model 为默认推荐（各家最便宜/轻量档），用户可改。
 */
export interface ProviderPreset {
  key: string;
  label: string;
  baseUrl: string;
  model: string;
  /** 该家的 Key 获取页面，展示给用户 */
  keyHint: string;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    key: "kimi",
    label: "Kimi（月之暗面）",
    baseUrl: "https://api.moonshot.cn/v1",
    model: "moonshot-v1-8k",
    keyHint: "platform.moonshot.cn → API Key 管理",
  },
  {
    key: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    keyHint: "platform.deepseek.com → API Keys",
  },
  {
    key: "glm",
    label: "GLM（智谱）",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4-flash",
    keyHint: "open.bigmodel.cn → API Keys",
  },
  {
    key: "qwen",
    label: "Qwen（阿里百炼）",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-turbo",
    keyHint: "bailian.console.aliyun.com → API-KEY",
  },
  {
    key: "gemini",
    label: "Gemini（Google）",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.0-flash",
    keyHint: "aistudio.google.com → Get API key",
  },
  {
    key: "openai-compat",
    label: "OpenAI 兼容（自定义）",
    baseUrl: "",
    model: "",
    keyHint: "填写任意 OpenAI 兼容服务的 Base URL",
  },
];

export function presetFor(providerKey: string): ProviderPreset | undefined {
  return PROVIDER_PRESETS.find((p) => p.key === providerKey);
}

/** 表单草稿（apiKey 只在用户主动输入时带值，提交时不传 = 保留已有 Key） */
export interface ProfileDraft {
  id?: string;
  name: string;
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  /** 截图输入（专项卡 1）：视觉模型，空串 = 未设置（回退主 model） */
  visionModel: string;
  /** 思考模式：default = 不传 thinking 参数（服务商默认） */
  thinking: "default" | "on" | "off";
}

export function emptyDraft(): ProfileDraft {
  return {
    name: "",
    provider: "kimi",
    baseUrl: "",
    model: "",
    apiKey: "",
    visionModel: "",
    thinking: "default",
  };
}

/** 新建时选 Provider 自动带默认 Base URL / 模型；openai-compat 留空给用户填 */
export function applyPreset(draft: ProfileDraft, providerKey: string): ProfileDraft {
  const preset = presetFor(providerKey);
  if (!preset) return { ...draft, provider: providerKey };
  return {
    ...draft,
    provider: providerKey,
    baseUrl: preset.baseUrl,
    model: preset.model,
  };
}

/** 已有 Profile → 编辑草稿（apiKey 留空 = 不改动已存 Key） */
export function profileToDraft(p: AiProfileMeta): ProfileDraft {
  return {
    id: p.id,
    name: p.name,
    provider: p.provider,
    baseUrl: p.baseUrl,
    model: p.model,
    apiKey: "",
    visionModel: p.visionModel ?? "",
    thinking: p.thinking === true ? "on" : p.thinking === false ? "off" : "default",
  };
}

/** 校验：返回错误文案，null = 通过 */
export function validateDraft(d: ProfileDraft): string | null {
  if (!d.name.trim()) return "名称不能为空";
  if (!d.provider) return "请选择 Provider";
  if (!d.baseUrl.trim()) return "Base URL 不能为空";
  if (!/^https?:\/\//.test(d.baseUrl.trim())) return "Base URL 须以 http(s):// 开头";
  if (!d.model.trim()) return "模型名不能为空";
  return null;
}

/** 草稿 → 提交入参：apiKey 为空则不传（Rust 侧语义 = 保留已有 Key）；visionModel 总是提交（空串 = 清除） */
export function draftToInput(d: ProfileDraft): SaveAiProfileInput {
  return {
    id: d.id,
    name: d.name,
    provider: d.provider,
    baseUrl: d.baseUrl,
    model: d.model,
    apiKey: d.apiKey ? d.apiKey : undefined,
    visionModel: d.visionModel,
    thinking: d.thinking === "on" ? true : d.thinking === "off" ? false : null,
  };
}
