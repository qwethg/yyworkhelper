import { describe, expect, it } from "vitest";
import {
  PROVIDER_PRESETS,
  applyPreset,
  draftToInput,
  emptyDraft,
  presetFor,
  profileToDraft,
  validateDraft,
  type ProfileDraft,
} from "./ai-helpers";
import type { AiProfileMeta } from "../api";

describe("ai-helpers", () => {
  it("预设覆盖 v4 拍板的 6 家 Provider", () => {
    expect(PROVIDER_PRESETS.map((p) => p.key)).toEqual([
      "kimi",
      "deepseek",
      "glm",
      "qwen",
      "gemini",
      "openai-compat",
    ]);
    // 全部 OpenAI 兼容端点（自定义除外）都以 /v1 或 /v4 等路径结尾、https 开头
    for (const p of PROVIDER_PRESETS.filter((p) => p.key !== "openai-compat")) {
      expect(p.baseUrl.startsWith("https://")).toBe(true);
      expect(p.model.length).toBeGreaterThan(0);
    }
  });

  it("applyPreset 自动带默认 Base URL 和模型；openai-compat 留空", () => {
    const d = applyPreset(emptyDraft(), "deepseek");
    expect(d.baseUrl).toBe("https://api.deepseek.com/v1");
    expect(d.model).toBe("deepseek-chat");
    const custom = applyPreset(emptyDraft(), "openai-compat");
    expect(custom.baseUrl).toBe("");
    expect(custom.model).toBe("");
    // 未知 provider 原样返回（只换 provider 字段）
    const unknown = applyPreset({ ...emptyDraft(), name: "x" }, "nope");
    expect(unknown.provider).toBe("nope");
    expect(unknown.name).toBe("x");
  });

  it("validateDraft 逐条校验", () => {
    const ok: ProfileDraft = {
      name: "Kimi",
      provider: "kimi",
      baseUrl: "https://api.moonshot.cn/v1",
      model: "moonshot-v1-8k",
      apiKey: "",
      visionModel: "",
      thinking: "default",
    };
    expect(validateDraft(ok)).toBeNull();
    expect(validateDraft({ ...ok, name: " " })).toContain("名称");
    expect(validateDraft({ ...ok, provider: "" })).toContain("Provider");
    expect(validateDraft({ ...ok, baseUrl: "" })).toContain("Base URL");
    expect(validateDraft({ ...ok, baseUrl: "api.x.com" })).toContain("http");
    expect(validateDraft({ ...ok, model: "" })).toContain("模型");
  });

  it("profileToDraft：apiKey 留空（编辑不改 Key）", () => {
    const meta: AiProfileMeta = {
      id: "1",
      name: "Kimi",
      provider: "kimi",
      baseUrl: "https://api.moonshot.cn/v1",
      model: "moonshot-v1-8k",
      visionModel: "moonshot-v1-32k-vision-preview",
      thinking: true,
      hasKey: true,
      active: true,
    };
    const d = profileToDraft(meta);
    expect(d.id).toBe("1");
    expect(d.apiKey).toBe("");
    expect(d.visionModel).toBe("moonshot-v1-32k-vision-preview");
    expect(d.thinking).toBe("on");
    expect(profileToDraft({ ...meta, thinking: false }).thinking).toBe("off");
    expect(profileToDraft({ ...meta, thinking: null }).thinking).toBe("default");
  });

  it("draftToInput：空 Key 不传（Rust 侧 = 保留已有 Key）", () => {
    const d = applyPreset(emptyDraft(), "kimi");
    d.name = "Kimi";
    expect(draftToInput(d).apiKey).toBeUndefined();
    expect(draftToInput({ ...d, apiKey: "sk-1" }).apiKey).toBe("sk-1");
    expect(presetFor("kimi")?.keyHint).toContain("moonshot");
    // 思考模式三态映射：default → null（不传参数）
    expect(draftToInput(d).thinking).toBeNull();
    expect(draftToInput({ ...d, thinking: "on" }).thinking).toBe(true);
    expect(draftToInput({ ...d, thinking: "off" }).thinking).toBe(false);
  });
});
