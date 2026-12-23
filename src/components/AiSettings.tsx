import { useEffect, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Group,
  Paper,
  PasswordInput,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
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

/**
 * 卡 9：设置页 AI 配置区块——多 Profile 管理 + Key 加密存储 + 连通性测试。
 * Key 只经 saveAiProfile 传一次进系统凭据管理器，前端列表永远拿不到 Key 明文。
 */
export default function AiSettings() {
  const [profiles, setProfiles] = useState<AiProfileMeta[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // null = 收起表单；否则为新建/编辑草稿
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [saving, setSaving] = useState(false);
  // 每个 Profile 的测试结果（进行中转圈 / 成功回复 / 失败原因）
  const [testing, setTesting] = useState<Record<string, "loading" | string>>({});
  // 截图输入（专项卡 1）：截图识别开关（settings 表，默认关——拍板点 7）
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
      .catch(() => setShotLoaded(true)); // 读取失败按默认关展示，不阻断设置页
  }, []);

  /** 截图识别开关：先乐观切换，写库失败回滚并提示 */
  const toggleShot = async (enabled: boolean) => {
    setShotEnabled(enabled);
    try {
      await api.setScreenshotInputEnabled(enabled);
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
      await reload();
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
    } catch (e) {
      setError(String(e));
    }
  };

  const setActive = async (id: string) => {
    setError(null);
    try {
      await api.setActiveAiProfile(id);
      await reload();
    } catch (e) {
      setError(String(e));
    }
  };

  const test = async (id: string) => {
    setTesting((m) => ({ ...m, [id]: "loading" }));
    try {
      const reply = await api.testAiProfile(id);
      setTesting((m) => ({ ...m, [id]: `✓ 连通正常，模型回复：${reply.slice(0, 50)}` }));
    } catch (e) {
      setTesting((m) => ({ ...m, [id]: `✗ ${String(e)}` }));
    }
  };

  const providerOptions = PROVIDER_PRESETS.map((p) => ({ value: p.key, label: p.label }));

  return (
    <Stack gap="xs">
      <Title order={5}>AI 配置（录入解析增强用）</Title>
      <Text c="dimmed" size="xs">
        API Key 保存在系统凭据管理器，不明文落盘；未配置时录入解析仍可用（规则引擎兜底），配置后更准。
      </Text>

      {/* 截图输入（专项卡 1）：独立开关，默认关——显式开启即知情图片 token 费用（拍板点 7） */}
      <Switch
        label="启用截图识别（今日页输入框粘贴截图 → AI 识别成任务）"
        description="建议配合下方视觉模型使用（如 moonshot-v1-32k-vision-preview）；图片识别产生额外 token 费用"
        checked={shotEnabled}
        disabled={!shotLoaded}
        onChange={(e) => void toggleShot(e.currentTarget.checked)}
      />

      {!loaded && <Text c="dimmed">读取 AI 配置…</Text>}

      {loaded &&
        profiles.map((p) => (
          <Paper key={p.id} withBorder p="xs">
            <Group justify="space-between" wrap="nowrap">
              <Stack gap={2}>
                <Group gap="xs">
                  <Text fw={600} size="sm">
                    {p.name}
                  </Text>
                  {p.active && (
                    <Badge size="sm" color="green" variant="light">
                      默认
                    </Badge>
                  )}
                  {!p.hasKey && (
                    <Badge size="sm" color="orange" variant="light">
                      未存 Key
                    </Badge>
                  )}
                </Group>
                <Text c="dimmed" size="xs">
                  {presetFor(p.provider)?.label ?? p.provider} · {p.model} · {p.baseUrl}
                </Text>
                {testing[p.id] && testing[p.id] !== "loading" && (
                  <Text size="xs" c={testing[p.id].startsWith("✓") ? "green" : "red"}>
                    {testing[p.id]}
                  </Text>
                )}
              </Stack>
              <Group gap="xs" wrap="nowrap">
                {!p.active && (
                  <Button size="compact-sm" variant="subtle" onClick={() => void setActive(p.id)}>
                    设为默认
                  </Button>
                )}
                <Button
                  size="compact-sm"
                  variant="light"
                  loading={testing[p.id] === "loading"}
                  onClick={() => void test(p.id)}
                >
                  测试
                </Button>
                <Button
                  size="compact-sm"
                  variant="light"
                  onClick={() => {
                    setError(null);
                    setDraft(profileToDraft(p));
                  }}
                >
                  编辑
                </Button>
                <Button size="compact-sm" color="red" variant="subtle" onClick={() => void remove(p.id)}>
                  删除
                </Button>
              </Group>
            </Group>
          </Paper>
        ))}

      {loaded && !draft && (
        <Group>
          <Button size="compact-sm" onClick={() => setDraft(applyPreset(emptyDraft(), "kimi"))}>
            新增 Profile
          </Button>
        </Group>
      )}

      {draft && (
        <Paper withBorder p="sm">
          <Stack gap="xs">
            <Group grow wrap="nowrap">
              <TextInput
                label="名称"
                placeholder="如：Kimi 主力"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })}
              />
              <Select
                label="Provider"
                data={providerOptions}
                value={draft.provider}
                onChange={(v) => v && setDraft(applyPreset(draft, v))}
                allowDeselect={false}
              />
            </Group>
            <Group grow wrap="nowrap">
              <TextInput
                label="Base URL"
                value={draft.baseUrl}
                onChange={(e) => setDraft({ ...draft, baseUrl: e.currentTarget.value })}
              />
              <TextInput
                label="模型"
                value={draft.model}
                onChange={(e) => setDraft({ ...draft, model: e.currentTarget.value })}
              />
            </Group>
            <PasswordInput
              label={draft.id ? "API Key（留空 = 不改动已存 Key）" : "API Key"}
              placeholder={presetFor(draft.provider)?.keyHint}
              value={draft.apiKey}
              onChange={(e) => setDraft({ ...draft, apiKey: e.currentTarget.value })}
            />
            {/* 截图输入（专项卡 1）：视觉模型，留空回退主模型（拍板点 4） */}
            <TextInput
              label="视觉模型（可选，截图识别专用）"
              placeholder="moonshot-v1-32k-vision-preview"
              description="留空则用上方主模型；图片识别产生额外 token 费用"
              value={draft.visionModel}
              onChange={(e) => setDraft({ ...draft, visionModel: e.currentTarget.value })}
            />
            {/* 思考模式：默认不传参数（服务商默认）；仅部分模型支持（GLM-4.5 系列等） */}
            <Select
              label="思考模式（可选）"
              description="默认 = 不传参数，用服务商默认；仅部分模型支持（如 GLM-4.5 系列），关闭可提速降本"
              data={[
                { value: "default", label: "默认（不传参数）" },
                { value: "on", label: "开启" },
                { value: "off", label: "关闭" },
              ]}
              value={draft.thinking}
              onChange={(v) =>
                v && setDraft({ ...draft, thinking: v as ProfileDraft["thinking"] })
              }
              allowDeselect={false}
            />
            <Group gap="xs">
              <Button size="compact-sm" onClick={() => void save()} loading={saving}>
                保存
              </Button>
              <Button size="compact-sm" variant="subtle" onClick={() => setDraft(null)}>
                取消
              </Button>
            </Group>
          </Stack>
        </Paper>
      )}

      {error && (
        <Alert color="red" withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
    </Stack>
  );
}
