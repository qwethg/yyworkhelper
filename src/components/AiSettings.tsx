import { useEffect, useState } from "react";
import { CheckCircle, Eye, EyeSlash, Plus, Sparkle, Trash, XCircle } from "@phosphor-icons/react";
import { api, type AiProfileMeta } from "../api";
import {
  PROVIDER_PRESETS,
  applyPreset,
  draftToInput,
  emptyDraft,
  presetFor,
  profileToDraft,
  validateDraft,
  type ProfileDraft,
} from "../lib/ai-helpers";
import {
  Badge,
  Button,
  Card,
  ConfirmPopover,
  ErrorBanner,
  FieldLabel,
  Input,
  NativeSelect,
  Switch,
} from "./ui/primitives";
import { showToast } from "./ui/toast-store";

/** AI 配置区块（多 Profile 管理 + 系统凭据管理器安全存 Key + 截图识别开关） */
export default function AiSettings() {
  const [profiles, setProfiles] = useState<AiProfileMeta[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<Record<string, "loading" | string>>({});
  const [shotEnabled, setShotEnabled] = useState(false);
  const [shotLoaded, setShotLoaded] = useState(false);

  const reload = async () => {
    try {
      setProfiles(await api.listAiProfiles());
      setLoaded(true);
    } catch (e) {
      setError(String(e));
      setLoaded(true);
    }
  };

  useEffect(() => {
    void reload();
    api
      .getScreenshotInputEnabled()
      .then((v) => {
        setShotEnabled(v);
        setShotLoaded(true);
      })
      .catch(() => setShotLoaded(true));
  }, []);

  const toggleShot = async (enabled: boolean) => {
    setShotEnabled(enabled);
    try {
      await api.setScreenshotInputEnabled(enabled);
      showToast(enabled ? "已开启截图识别" : "已关闭截图识别", "default");
    } catch (e) {
      setError(String(e));
      setShotEnabled(!enabled);
    }
  };

  const save = async () => {
    if (!draft) return;
    const err = validateDraft(draft);
    if (err) {
      setError(err);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.saveAiProfile(draftToInput(draft));
      setDraft(null);
      setShowKey(false);
      await reload();
      showToast("AI 配置已保存", "success");
    } catch (e) {
      setError(String(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    setError(null);
    try {
      await api.deleteAiProfile(id);
      await reload();
      showToast("已删除配置", "default");
    } catch (e) {
      setError(String(e));
    }
  };

  const setActive = async (id: string) => {
    setError(null);
    try {
      await api.setActiveAiProfile(id);
      await reload();
      showToast("已切换默认模型", "success");
    } catch (e) {
      setError(String(e));
    }
  };

  const test = async (id: string) => {
    setTesting((m) => ({ ...m, [id]: "loading" }));
    try {
      const reply = await api.testAiProfile(id);
      setTesting((m) => ({ ...m, [id]: `OK:${reply.slice(0, 50)}` }));
    } catch (e) {
      setTesting((m) => ({ ...m, [id]: `ERR:${String(e)}` }));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 截图识别开关卡 */}
      <Card className="p-4 flex items-center justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <Sparkle size={15} className="text-[var(--accent)]" />
            <span className="text-[14px] font-semibold text-[var(--text-primary)]">
              启用截图粘贴识别
            </span>
          </div>
          <p className="text-[12px] text-[var(--text-muted)]">
            开启后，在快速录入框按 Ctrl+V 粘贴截图即可由视觉模型提取任务（产生额外 token 费用）。
          </p>
        </div>
        <Switch
          checked={shotEnabled}
          disabled={!shotLoaded}
          onCheckedChange={(v) => void toggleShot(v)}
        />
      </Card>

      {/* 模型 Profile 列表 */}
      <Card className="p-5 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-[14.5px] font-semibold text-[var(--text-primary)]">
              AI 模型配置
            </h3>
            <p className="text-[12px] text-[var(--text-muted)]">
              API Key 保存于 Windows 凭据管理器，不明文落盘；未配置时仍可由规则引擎兜底。
            </p>
          </div>
          {loaded && !draft && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setError(null);
                setShowKey(false);
                setDraft(applyPreset(emptyDraft(), "kimi"));
              }}
            >
              <Plus size={13} weight="bold" />
              <span>新增配置</span>
            </Button>
          )}
        </div>

        {!loaded && (
          <p className="text-[12.5px] text-[var(--text-muted)] py-3">读取配置中…</p>
        )}

        {loaded && profiles.length === 0 && !draft && (
          <div className="rounded-[10px] border border-dashed border-[var(--border-hairline)] py-6 text-center text-[13px] text-[var(--text-muted)]">
            尚未配置任何 AI 模型，点击右上角「新增配置」开始。
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          {loaded &&
            profiles.map((p) => {
              const testRes = testing[p.id];
              return (
                <div
                  key={p.id}
                  className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-3 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                          {p.name}
                        </span>
                        {p.active && <Badge tone="done">默认</Badge>}
                        {!p.hasKey && <Badge tone="due">未存 Key</Badge>}
                      </div>
                      <span className="text-[11.5px] font-mono text-[var(--text-muted)] truncate">
                        {presetFor(p.provider)?.label ?? p.provider} · {p.model} · {p.baseUrl}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!p.active && (
                        <Button size="xs" variant="ghost" onClick={() => void setActive(p.id)}>
                          设为默认
                        </Button>
                      )}
                      <Button
                        size="xs"
                        variant="secondary"
                        loading={testRes === "loading"}
                        onClick={() => void test(p.id)}
                      >
                        测试连通
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => {
                          setError(null);
                          setShowKey(false);
                          setDraft(profileToDraft(p));
                        }}
                      >
                        编辑
                      </Button>
                      <ConfirmPopover
                        title={`删除配置「${p.name}」？`}
                        confirmLabel="删除"
                        onConfirm={() => remove(p.id)}
                      >
                        <Button size="xs" variant="ghost" aria-label="删除配置">
                          <Trash size={13} className="text-[var(--semantic-overdue)]" />
                        </Button>
                      </ConfirmPopover>
                    </div>
                  </div>
                  {testRes && testRes !== "loading" && (
                    <div
                      className={`flex items-center gap-1.5 rounded-[7px] px-2.5 py-1.5 text-[12px] ${
                        testRes.startsWith("OK:")
                          ? "bg-[var(--semantic-done-soft)] text-[var(--semantic-done)]"
                          : "bg-[var(--semantic-overdue-soft)] text-[var(--semantic-overdue)]"
                      }`}
                    >
                      {testRes.startsWith("OK:") ? (
                        <CheckCircle size={13} weight="fill" />
                      ) : (
                        <XCircle size={13} weight="fill" />
                      )}
                      <span className="truncate">
                        {testRes.startsWith("OK:")
                          ? `连通正常，模型回复：${testRes.slice(3)}`
                          : testRes.slice(4)}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
        </div>

        {/* 编辑 / 新建表单 */}
        {draft && (
          <div className="rounded-[10px] border border-[var(--accent)]/35 bg-[var(--bg-elevated)] p-4 flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <FieldLabel label="配置名称">
                <Input
                  placeholder="如：Kimi 主力"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })}
                />
              </FieldLabel>
              <FieldLabel label="服务商">
                <NativeSelect
                  value={draft.provider}
                  onChange={(e) => setDraft(applyPreset(draft, e.currentTarget.value))}
                >
                  {PROVIDER_PRESETS.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </NativeSelect>
              </FieldLabel>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <FieldLabel label="Base URL">
                <Input
                  value={draft.baseUrl}
                  onChange={(e) => setDraft({ ...draft, baseUrl: e.currentTarget.value })}
                  className="font-mono text-[12.5px]"
                />
              </FieldLabel>
              <FieldLabel label="主模型">
                <Input
                  value={draft.model}
                  onChange={(e) => setDraft({ ...draft, model: e.currentTarget.value })}
                  className="font-mono text-[12.5px]"
                />
              </FieldLabel>
            </div>
            <FieldLabel
              label={draft.id ? "API Key（留空 = 不改动已存 Key）" : "API Key"}
              hint={presetFor(draft.provider)?.keyHint}
            >
              <div className="relative">
                <Input
                  type={showKey ? "text" : "password"}
                  value={draft.apiKey}
                  onChange={(e) => setDraft({ ...draft, apiKey: e.currentTarget.value })}
                  className="pr-9 font-mono text-[12.5px]"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((s) => !s)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label="切换密钥可见性"
                >
                  {showKey ? <EyeSlash size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </FieldLabel>
            <div className="grid grid-cols-2 gap-3">
              <FieldLabel label="视觉模型（可选）" hint="截图识别专用，留空回退主模型">
                <Input
                  placeholder="moonshot-v1-32k-vision-preview"
                  value={draft.visionModel}
                  onChange={(e) => setDraft({ ...draft, visionModel: e.currentTarget.value })}
                  className="font-mono text-[12.5px]"
                />
              </FieldLabel>
              <FieldLabel label="思考模式（可选）" hint="部分模型（如 GLM-4.5）关闭可提速">
                <NativeSelect
                  value={draft.thinking}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      thinking: e.currentTarget.value as ProfileDraft["thinking"],
                    })
                  }
                >
                  <option value="default">默认（不传参数）</option>
                  <option value="on">开启</option>
                  <option value="off">关闭</option>
                </NativeSelect>
              </FieldLabel>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-divider)]">
              <Button variant="ghost" onClick={() => setDraft(null)}>
                取消
              </Button>
              <Button variant="primary" loading={saving} onClick={() => void save()}>
                保存配置
              </Button>
            </div>
          </div>
        )}

        {error && <ErrorBanner message={error} onClose={() => setError(null)} />}
      </Card>
    </div>
  );
}
