//! 卡 9：AI Provider 配置（多 Profile + Key 加密存储 + 统一调用 command）。
//! 存储拆分：settings 表只存 Profile 元数据（provider/baseUrl/model），
//! API Key 存操作系统凭据管理器（Windows Credential Manager，经 keyring crate），
//! 任何持久化落盘处都不出现明文 Key（验收红线）。
//! 所有 Provider 统一走 OpenAI 兼容 `POST {baseUrl}/chat/completions`；
//! 前端不直连 AI API（架构红线：外部调用也只走 Rust command 层）。

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use tauri::State;
use uuid::Uuid;

use crate::db;
use crate::parser::ParsedTask;
use chrono::NaiveDate;

/// settings 键：Profile 元数据 JSON 数组 / 当前激活 Profile id。
const PROFILES_KEY: &str = "ai_profiles";
const ACTIVE_KEY: &str = "ai_active_profile";
/// 凭据管理器中的服务名（account = profile id）。
const KEYRING_SERVICE: &str = "workhelper";
/// AI 调用超时（秒），避免设置页测试按钮无限转圈。
const HTTP_TIMEOUT_SECS: u64 = 30;

/// Profile 持久化元数据（不含 Key）。
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AiProfile {
    pub id: String,
    pub name: String,
    pub provider: String,
    #[serde(rename = "baseUrl")]
    pub base_url: String,
    pub model: String,
    /// 截图输入（专项卡 1）：视觉模型，None/空白 → 回退主 model（拍板点 4）。
    /// serde default 兼容老数据（无此字段的 JSON 反序列化为 None）。
    #[serde(default)]
    pub vision_model: Option<String>,
    /// 思考模式：None = 不传 thinking 参数（服务商默认）；Some(true/false) = 显式开/关。
    /// serde default 兼容老数据。
    #[serde(default)]
    pub thinking: Option<bool>,
}

/// 前端可见的 Profile 视图（永远不含 Key；hasKey 只表示凭据管理器里有没有）。
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProfileMeta {
    pub id: String,
    pub name: String,
    pub provider: String,
    pub base_url: String,
    pub model: String,
    pub vision_model: Option<String>,
    pub thinking: Option<bool>,
    pub has_key: bool,
    pub active: bool,
}

/// 保存入参：id 为空 = 新建；apiKey 不传 = 保留已有 Key（编辑场景），传空串 = 清除。
/// visionModel 同语义：不传 = 保留已有值，传空串/空白 = 清除。
/// thinking：None = 不传 thinking 参数（服务商默认），前端表单总是带当前值提交。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveProfileInput {
    pub id: Option<String>,
    pub name: String,
    pub provider: String,
    pub base_url: String,
    pub model: String,
    pub api_key: Option<String>,
    pub vision_model: Option<String>,
    #[serde(default)]
    pub thinking: Option<bool>,
}

// ── Key 存储抽象（生产 = 系统凭据管理器；测试 = 内存，便于单测且断言不落盘） ──

pub trait KeyStore: Send + Sync {
    fn set(&self, profile_id: &str, key: &str) -> Result<(), String>;
    fn get(&self, profile_id: &str) -> Result<Option<String>, String>;
    fn delete(&self, profile_id: &str) -> Result<(), String>;
}

/// 生产实现：Windows Credential Manager（keyring crate 跨平台封装）。
pub struct KeyringStore;

impl KeyStore for KeyringStore {
    fn set(&self, profile_id: &str, key: &str) -> Result<(), String> {
        keyring::Entry::new(KEYRING_SERVICE, profile_id)
            .and_then(|e| e.set_password(key))
            .map_err(|e| format!("凭据管理器写入失败: {e}"))
    }

    fn get(&self, profile_id: &str) -> Result<Option<String>, String> {
        let entry =
            keyring::Entry::new(KEYRING_SERVICE, profile_id).map_err(|e| e.to_string())?;
        match entry.get_password() {
            Ok(k) => Ok(Some(k)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(format!("凭据管理器读取失败: {e}")),
        }
    }

    fn delete(&self, profile_id: &str) -> Result<(), String> {
        let entry =
            keyring::Entry::new(KEYRING_SERVICE, profile_id).map_err(|e| e.to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!("凭据管理器删除失败: {e}")),
        }
    }
}

// ── 元数据读写（settings 表） ─────────────────────────────

async fn load_profiles(pool: &SqlitePool) -> Result<Vec<AiProfile>, sqlx::Error> {
    let raw = db::get_setting(pool, PROFILES_KEY).await?;
    match raw {
        None => Ok(Vec::new()),
        Some(s) => Ok(serde_json::from_str(&s).unwrap_or_default()),
    }
}

async fn persist_profiles(pool: &SqlitePool, profiles: &[AiProfile]) -> Result<(), sqlx::Error> {
    let json = serde_json::to_string(profiles).expect("AiProfile 序列化不应失败");
    db::set_setting(pool, PROFILES_KEY, &json).await
}

async fn load_active_id(pool: &SqlitePool) -> Result<Option<String>, sqlx::Error> {
    db::get_setting(pool, ACTIVE_KEY).await
}

fn to_meta(p: &AiProfile, has_key: bool, active_id: Option<&str>) -> AiProfileMeta {
    AiProfileMeta {
        id: p.id.clone(),
        name: p.name.clone(),
        provider: p.provider.clone(),
        base_url: p.base_url.clone(),
        model: p.model.clone(),
        vision_model: p.vision_model.clone(),
        thinking: p.thinking,
        has_key,
        active: active_id == Some(p.id.as_str()),
    }
}

// ── impl（逻辑层，command 为薄封装） ──────────────────────

pub async fn list_ai_profiles_impl(
    pool: &SqlitePool,
    keys: &dyn KeyStore,
) -> Result<Vec<AiProfileMeta>, String> {
    let profiles = load_profiles(pool).await.map_err(|e| e.to_string())?;
    let active = load_active_id(pool).await.map_err(|e| e.to_string())?;
    Ok(profiles
        .iter()
        .map(|p| {
            let has_key = keys.get(&p.id).ok().flatten().is_some();
            to_meta(p, has_key, active.as_deref())
        })
        .collect())
}

pub async fn save_ai_profile_impl(
    pool: &SqlitePool,
    keys: &dyn KeyStore,
    input: SaveProfileInput,
) -> Result<AiProfileMeta, String> {
    if input.name.trim().is_empty() {
        return Err("Profile 名称不能为空".into());
    }
    if input.base_url.trim().is_empty() {
        return Err("Base URL 不能为空".into());
    }
    if input.model.trim().is_empty() {
        return Err("模型名不能为空".into());
    }

    let mut profiles = load_profiles(pool).await.map_err(|e| e.to_string())?;
    let id = input.id.clone().unwrap_or_else(|| Uuid::new_v4().to_string());
    // visionModel：None = 沿用已有值；Some(空白) = 清除；Some(值) = 设置（去首尾空白）
    let inherited = profiles
        .iter()
        .find(|p| p.id == id)
        .and_then(|p| p.vision_model.clone());
    let vision_model = match input.vision_model.as_deref() {
        None => inherited,
        Some(s) => {
            let t = s.trim();
            if t.is_empty() {
                None
            } else {
                Some(t.to_string())
            }
        }
    };
    let profile = AiProfile {
        id: id.clone(),
        name: input.name.trim().to_string(),
        provider: input.provider,
        base_url: input.base_url.trim().trim_end_matches('/').to_string(),
        model: input.model.trim().to_string(),
        vision_model,
        thinking: input.thinking,
    };
    match profiles.iter_mut().find(|p| p.id == id) {
        Some(existing) => *existing = profile.clone(),
        None => profiles.push(profile.clone()),
    }
    persist_profiles(pool, &profiles).await.map_err(|e| e.to_string())?;

    // Key 处理：None = 不动；Some(空串) = 清除；Some(值) = 覆盖
    match input.api_key.as_deref() {
        None => {}
        Some("") => keys.delete(&id)?,
        Some(k) => keys.set(&id, k)?,
    }

    // 首个 Profile 自动设为激活
    let active = load_active_id(pool).await.map_err(|e| e.to_string())?;
    if active.is_none() {
        db::set_setting(pool, ACTIVE_KEY, &id)
            .await
            .map_err(|e| e.to_string())?;
    }
    let active = load_active_id(pool).await.map_err(|e| e.to_string())?;
    let has_key = keys.get(&id).ok().flatten().is_some();
    Ok(to_meta(&profile, has_key, active.as_deref()))
}

pub async fn delete_ai_profile_impl(
    pool: &SqlitePool,
    keys: &dyn KeyStore,
    id: &str,
) -> Result<(), String> {
    let mut profiles = load_profiles(pool).await.map_err(|e| e.to_string())?;
    profiles.retain(|p| p.id != id);
    persist_profiles(pool, &profiles).await.map_err(|e| e.to_string())?;
    keys.delete(id)?;
    // 删掉的若是激活 Profile，激活位清空（不自动指给别人，让用户显式选）
    if load_active_id(pool).await.map_err(|e| e.to_string())?.as_deref() == Some(id) {
        db::set_setting(pool, ACTIVE_KEY, "")
            .await
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub async fn set_active_ai_profile_impl(
    pool: &SqlitePool,
    id: Option<String>,
) -> Result<(), String> {
    if let Some(ref pid) = id {
        let profiles = load_profiles(pool).await.map_err(|e| e.to_string())?;
        if !profiles.iter().any(|p| &p.id == pid) {
            return Err(format!("Profile 不存在: {pid}"));
        }
    }
    db::set_setting(pool, ACTIVE_KEY, id.as_deref().unwrap_or(""))
        .await
        .map_err(|e| e.to_string())
}

// ── AI 调用（OpenAI 兼容） ────────────────────────────────

/// 拼接 chat completions 端点（base_url 已在保存时去掉尾斜杠，这里仍防御一次）。
fn chat_url(base_url: &str) -> String {
    format!("{}/chat/completions", base_url.trim_end_matches('/'))
}

/// 从 OpenAI 兼容响应中取 choices[0].message.content。
fn extract_content(body: &serde_json::Value) -> Result<String, String> {
    body["choices"][0]["message"]["content"]
        .as_str()
        .map(|s| s.to_string())
        .ok_or_else(|| format!("响应缺少 choices[0].message.content: {body}"))
}

/// 从错误响应体中提取 error.message（提取不到则给截断原文）。
fn extract_error(body: &str) -> String {
    serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|v| v["error"]["message"].as_str().map(|s| s.to_string()))
        .unwrap_or_else(|| body.chars().take(300).collect())
}

/// 真实 HTTP 调用：POST chat/completions，返回 choices[0].message.content 文本。
async fn send_chat(base_url: &str, api_key: &str, body: serde_json::Value) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(HTTP_TIMEOUT_SECS))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .post(chat_url(base_url))
        .bearer_auth(api_key)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("请求失败: {e}"))?;
    let status = resp.status();
    let text = resp.text().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(format!("HTTP {}: {}", status.as_u16(), extract_error(&text)));
    }
    let json: serde_json::Value =
        serde_json::from_str(&text).map_err(|e| format!("响应不是 JSON: {e}"))?;
    extract_content(&json)
}

/// 文本单轮调用。
/// max_tokens 为 None 则不传该字段（用服务商默认值）——GLM-4V-Flash 等模型
/// 上限仅 1024，硬编码大值会被 HTTP 400 拒绝；thinking 同理，None 不传。
async fn chat_once(
    profile: &AiProfile,
    api_key: &str,
    prompt: &str,
    max_tokens: Option<u32>,
) -> Result<String, String> {
    let mut body = serde_json::json!({
        "model": profile.model,
        "messages": [{"role": "user", "content": prompt}],
    });
    if let Some(mt) = max_tokens {
        body["max_tokens"] = mt.into();
    }
    apply_thinking(&mut body, profile.thinking);
    send_chat(&profile.base_url, api_key, body).await
}

/// 思考模式参数（GLM 4.5 系列等）：显式开/关才写入请求体，None 维持服务商默认。
fn apply_thinking(body: &mut serde_json::Value, thinking: Option<bool>) {
    if let Some(t) = thinking {
        body["thinking"] =
            serde_json::json!({"type": if t { "enabled" } else { "disabled" }});
    }
}

/// 截图输入：视觉模型选择（纯函数，可单测）——visionModel 非空白则用之，否则回退主 model。
fn vision_model_for(profile: &AiProfile) -> &str {
    profile
        .vision_model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&profile.model)
}

/// 构造多模态请求体（纯函数，可单测）：user content 为 [text, image_url] 数组。
/// max_tokens / thinking 为 None 均不写入（用服务商默认值）。
fn build_vision_body(
    model: &str,
    prompt: &str,
    image_data_url: &str,
    max_tokens: Option<u32>,
    thinking: Option<bool>,
) -> serde_json::Value {
    let mut body = serde_json::json!({
        "model": model,
        "messages": [{
            "role": "user",
            "content": [
                {"type": "text", "text": prompt},
                {"type": "image_url", "image_url": {"url": image_data_url}},
            ],
        }],
    });
    if let Some(mt) = max_tokens {
        body["max_tokens"] = mt.into();
    }
    apply_thinking(&mut body, thinking);
    body
}

/// 多模态调用：文本 prompt + 图片 data URL（base64），走视觉模型。
async fn chat_once_vision(
    profile: &AiProfile,
    api_key: &str,
    prompt: &str,
    image_data_url: &str,
    max_tokens: Option<u32>,
) -> Result<String, String> {
    let body = build_vision_body(
        vision_model_for(profile),
        prompt,
        image_data_url,
        max_tokens,
        profile.thinking,
    );
    send_chat(&profile.base_url, api_key, body).await
}

/// 取 Profile + Key 的公共前置（激活或指定 id）。
async fn resolve_profile_and_key(
    pool: &SqlitePool,
    keys: &dyn KeyStore,
    id: Option<&str>,
) -> Result<(AiProfile, String), String> {
    let profiles = load_profiles(pool).await.map_err(|e| e.to_string())?;
    let active = load_active_id(pool).await.map_err(|e| e.to_string())?;
    let wanted = id.map(|s| s.to_string()).or(active).filter(|s| !s.is_empty());
    let pid = wanted.ok_or("尚未配置并激活 AI Profile（设置页 → AI 配置）")?;
    let profile = profiles
        .into_iter()
        .find(|p| p.id == pid)
        .ok_or_else(|| format!("激活的 Profile 不存在: {pid}"))?;
    let key = keys
        .get(&profile.id)?
        .filter(|k| !k.is_empty())
        .ok_or_else(|| format!("Profile「{}」未保存 API Key", profile.name))?;
    Ok((profile, key))
}

/// 连通性测试：指定 Profile 发一条最小请求，返回模型回复片段。
pub async fn test_ai_profile_impl(
    pool: &SqlitePool,
    keys: &dyn KeyStore,
    id: &str,
) -> Result<String, String> {
    let (profile, key) = resolve_profile_and_key(pool, keys, Some(id)).await?;
    chat_once(&profile, &key, "回复 ok 即可", Some(10)).await
}

/// 卡 10 预备：统一 AI 调用入口（当前激活 Profile）。
pub async fn ai_chat_impl(
    pool: &SqlitePool,
    keys: &dyn KeyStore,
    prompt: &str,
) -> Result<String, String> {
    let (profile, key) = resolve_profile_and_key(pool, keys, None).await?;
    chat_once(&profile, &key, prompt, None).await
}

// ── 卡 10（P2.5 卡 5）：AI 录入增强 ─────────────────────────
// AI 输出与规则引擎同一 ParsedTask 中间格式（v4 4.3 第二层），
// 确认弹窗一套 UI 两处复用；AI 不可用由前端降级规则引擎。

/// 构造录入解析提示词（纯函数，可单测）。
fn build_ai_parse_prompt(text: &str, known_projects: &[String], today: NaiveDate) -> String {
    format!(
        "你是任务录入解析器。今天日期 {}（星期信息自行换算）。\n\
         已知项目名列表：{}。\n\
         阶段词表：可研/初步设计/初设/施工图/施工配合/验收/清概/归档。\n\
         动作类型词表：素材/概算/互提/图纸/审查回复/联系单/变更/会议/出差/报销/甲供/其他。\n\
         把用户输入逐条拆解为任务（每行一条；编号列表也要逐条拆开；一条一句话）。\n\
         每条输出一个 JSON 对象，字段：\n\
         - projectTag：项目名，只从已知项目列表原样选取；识别不出 → null；\n\
           文本明确提到不在列表里的新项目 → 原样输出该片段\n\
         - phase：阶段词之一或 null\n\
         - actionType：词表之一，拿不准 → \"其他\"\n\
         - title：任务标题（剔除项目/日期/优先级片段后的核心内容，保持通顺可读）\n\
         - dueDate：\"YYYY-MM-DD\" 或 null（明天/后天/周五/M月D日 等相对今天换算）\n\
         - priority：\"high\"/\"medium\"/\"low\"（默认 medium；加急/尽快/高优先级 → high）\n\
         - contacts：涉及的人名数组（没有 → []）\n\
         只输出 JSON 数组，不要输出任何其他文字。没有可解析的任务时输出 []。\n\
         \n用户输入：\n{text}",
        today.format("%Y-%m-%d"),
        if known_projects.is_empty() {
            "（暂无已知项目）".to_string()
        } else {
            known_projects.join("、")
        },
    )
}

/// 解析 AI 响应为 ParsedTask 列表（纯函数，可单测）：
/// 容忍 ```json 代码围栏；逐字段兜底（缺字段给默认、非法日期/优先级丢弃）；
/// 空标题条目跳过；projectTag 不在已知项目列表 → needsConfirm = true。
fn parse_ai_response(resp: &str, known_projects: &[String]) -> Result<Vec<ParsedTask>, String> {
    // 去代码围栏 + 截取首个 [ 到最后一个 ]
    let stripped = resp
        .trim()
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();
    let start = stripped.find('[').ok_or("响应中找不到 JSON 数组")?;
    let end = stripped.rfind(']').ok_or("响应中找不到 JSON 数组")?;
    let arr: Vec<serde_json::Value> = serde_json::from_str(&stripped[start..=end])
        .map_err(|e| format!("AI 响应不是合法 JSON 数组: {e}"))?;

    let mut out = Vec::new();
    for item in arr {
        let title = item["title"].as_str().unwrap_or("").trim().to_string();
        if title.is_empty() {
            continue; // 脏条目跳过
        }
        let project_tag = item["projectTag"]
            .as_str()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty() && s != "null");
        let phase = item["phase"]
            .as_str()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty() && s != "null");
        let action_type = item["actionType"]
            .as_str()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "其他".to_string());
        // 非法/缺失日期一律丢弃（宁缺勿滥，日期错了比没有更糟）
        let due_date = item["dueDate"]
            .as_str()
            .and_then(|s| NaiveDate::parse_from_str(s.trim(), "%Y-%m-%d").ok())
            .map(|d| d.format("%Y-%m-%d").to_string());
        let priority = match item["priority"].as_str().unwrap_or("") {
            "high" => "high",
            "low" => "low",
            _ => "medium",
        };
        let contacts = item["contacts"]
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(|c| c.as_str().map(|s| s.trim().to_string()))
                    .filter(|s| !s.is_empty())
                    .collect()
            })
            .unwrap_or_default();
        let unknown_project = project_tag
            .as_ref()
            .is_some_and(|t| !known_projects.iter().any(|k| k == t));
        let needs_confirm = item["needsConfirm"].as_bool().unwrap_or(false) || unknown_project;

        out.push(ParsedTask {
            project_tag,
            phase,
            action_type,
            title,
            due_date,
            priority: priority.to_string(),
            contacts,
            needs_confirm,
            trip: None, // v1：AI 路径不产出出差草稿（仅规则引擎），确认弹窗按 None 不显示出差区块
        });
    }
    Ok(out)
}

/// AI 录入解析：当前激活 Profile 拆解文本（可多行）为 ParsedTask 列表。
/// 任何失败（未配置/网络/脏响应）都返回 Err，由前端降级规则引擎，不阻断录入。
pub async fn ai_parse_tasks_impl(
    pool: &SqlitePool,
    keys: &dyn KeyStore,
    text: &str,
) -> Result<Vec<ParsedTask>, String> {
    let known: Vec<String> = crate::commands::list_projects_impl(pool)
        .await
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|p| p.name)
        .collect();
    let today = db::today();
    let prompt = build_ai_parse_prompt(text, &known, today);
    let (profile, key) = resolve_profile_and_key(pool, keys, None).await?;
    // 不传 max_tokens：部分模型（GLM-4V-Flash 等）上限小，硬编码大值会被 400 拒绝
    let resp = chat_once(&profile, &key, &prompt, None).await?;
    let mut tasks = parse_ai_response(&resp, &known)?;
    attach_trip_drafts(&mut tasks, text, today);
    Ok(tasks)
}

/// 出差草稿兜底（纯函数，可单测）：AI 不返回 trip 字段，
/// 对命中出差（actionType=出差 或标题含"出差"）且尚无草稿的任务，
/// 在原文行中找匹配行（去空白后标题与行互包含；单行输入直接用该行），
/// 用规则侧提取器（parser::extract_trip_draft）生成草稿；行无日期依据则不配。
fn attach_trip_drafts(tasks: &mut [ParsedTask], text: &str, today: NaiveDate) {
    let lines: Vec<&str> = text
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();
    for t in tasks.iter_mut() {
        if t.trip.is_some() || !(t.action_type == "出差" || t.title.contains("出差")) {
            continue;
        }
        let title_flat: String = t.title.split_whitespace().collect();
        let line = lines
            .iter()
            .find(|l| {
                let flat: String = l.split_whitespace().collect();
                !title_flat.is_empty()
                    && (flat.contains(&title_flat) || title_flat.contains(&flat))
            })
            // 单行输入兜底：AI 改写标题导致匹配不上时，唯一行即对应行
            .or(if lines.len() == 1 { lines.first() } else { None });
        if let Some(l) = line {
            t.trip = crate::parser::extract_trip_draft(l, today);
        }
    }
}

/// 构造截图识别提示词（纯函数，可单测）。与文本版同词表同输出格式；
/// 差异：任务来源为粘贴的截图，且按拍板点 6——截图内容一律视为需要用户办理的事项提取。
fn build_ai_image_parse_prompt(known_projects: &[String], today: NaiveDate) -> String {
    format!(
        "你是任务录入解析器。今天日期 {}（星期信息自行换算）。\n\
         已知项目名列表：{}。\n\
         阶段词表：可研/初步设计/初设/施工图/施工配合/验收/清概/归档。\n\
         动作类型词表：素材/概算/互提/图纸/审查回复/联系单/变更/会议/出差/报销/甲供/其他。\n\
         附图是用户粘贴的截图（聊天记录、工作安排等）。\n\
         把截图中需要用户办理的事项逐条提取为任务（一条一句话）；\n\
         截图内容一律视为用户要办的事，全部提取，不要遗漏。\n\
         每条输出一个 JSON 对象，字段：\n\
         - projectTag：项目名，只从已知项目列表原样选取；识别不出 → null；\n\
           截图明确提到不在列表里的新项目 → 原样输出该片段\n\
         - phase：阶段词之一或 null\n\
         - actionType：词表之一，拿不准 → \"其他\"\n\
         - title：任务标题（剔除项目/日期/优先级片段后的核心内容，保持通顺可读）\n\
         - dueDate：\"YYYY-MM-DD\" 或 null（明天/后天/周五/M月D日 等相对今天换算）\n\
         - priority：\"high\"/\"medium\"/\"low\"（默认 medium；加急/尽快/高优先级 → high）\n\
         - contacts：涉及的人名数组（没有 → []）\n\
         只输出 JSON 数组，不要输出任何其他文字。截图中没有可办理的事项时输出 []。",
        today.format("%Y-%m-%d"),
        if known_projects.is_empty() {
            "（暂无已知项目）".to_string()
        } else {
            known_projects.join("、")
        },
    )
}

/// 截图输入：识别截图图片（data URL）为 ParsedTask 列表，复用 parse_ai_response 清洗。
/// 失败返回 Err（未配置/网络/模型不支持图片），前端提示，不降级规则引擎（图片无规则可降）。
pub async fn ai_parse_image_impl(
    pool: &SqlitePool,
    keys: &dyn KeyStore,
    image_data_url: &str,
) -> Result<Vec<ParsedTask>, String> {
    let known: Vec<String> = crate::commands::list_projects_impl(pool)
        .await
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|p| p.name)
        .collect();
    let prompt = build_ai_image_parse_prompt(&known, db::today());
    let (profile, key) = resolve_profile_and_key(pool, keys, None).await?;
    // 不传 max_tokens：同文本版，避免触发模型侧上限校验
    let resp = chat_once_vision(&profile, &key, &prompt, image_data_url, None).await?;
    parse_ai_response(&resp, &known)
}

// ── 截图输入开关（settings 表；默认关——拍板点 7：显式开启即知情图片 token 费用） ──

const SCREENSHOT_ENABLED_KEY: &str = "screenshot_input_enabled";

/// 读开关（纯逻辑可单测）：无记录视为关，仅 "1" 视为开。
pub async fn screenshot_input_enabled_impl(pool: &SqlitePool) -> Result<bool, sqlx::Error> {
    Ok(db::get_setting(pool, SCREENSHOT_ENABLED_KEY)
        .await?
        .map_or(false, |v| v == "1"))
}

/// 写开关（纯逻辑可单测）。
pub async fn set_screenshot_input_enabled_impl(
    pool: &SqlitePool,
    enabled: bool,
) -> Result<(), sqlx::Error> {
    db::set_setting(pool, SCREENSHOT_ENABLED_KEY, if enabled { "1" } else { "0" }).await
}

// ── Tauri command 薄封装 ──────────────────────────────────

#[tauri::command]
pub async fn list_ai_profiles(pool: State<'_, SqlitePool>) -> Result<Vec<AiProfileMeta>, String> {
    list_ai_profiles_impl(pool.inner(), &KeyringStore).await
}

#[tauri::command]
pub async fn save_ai_profile(
    pool: State<'_, SqlitePool>,
    input: SaveProfileInput,
) -> Result<AiProfileMeta, String> {
    save_ai_profile_impl(pool.inner(), &KeyringStore, input).await
}

#[tauri::command]
pub async fn delete_ai_profile(pool: State<'_, SqlitePool>, id: String) -> Result<(), String> {
    delete_ai_profile_impl(pool.inner(), &KeyringStore, &id).await
}

#[tauri::command]
pub async fn set_active_ai_profile(
    pool: State<'_, SqlitePool>,
    id: Option<String>,
) -> Result<(), String> {
    set_active_ai_profile_impl(pool.inner(), id).await
}

#[tauri::command]
pub async fn test_ai_profile(pool: State<'_, SqlitePool>, id: String) -> Result<String, String> {
    test_ai_profile_impl(pool.inner(), &KeyringStore, &id).await
}

#[tauri::command]
pub async fn ai_chat(pool: State<'_, SqlitePool>, prompt: String) -> Result<String, String> {
    ai_chat_impl(pool.inner(), &KeyringStore, &prompt).await
}

/// 卡 10（P2.5 卡 5）：AI 录入解析（多行拆解）；失败返回 Err，前端降级规则引擎。
#[tauri::command]
pub async fn ai_parse_tasks(
    pool: State<'_, SqlitePool>,
    text: String,
) -> Result<Vec<ParsedTask>, String> {
    ai_parse_tasks_impl(pool.inner(), &KeyringStore, &text).await
}

/// 截图输入（专项卡 1）：识别截图图片（data URL）为 ParsedTask 列表；失败返回 Err，前端提示。
#[tauri::command]
pub async fn ai_parse_image(
    pool: State<'_, SqlitePool>,
    image_data_url: String,
) -> Result<Vec<ParsedTask>, String> {
    ai_parse_image_impl(pool.inner(), &KeyringStore, &image_data_url).await
}

/// 截图输入（专项卡 1）：读截图识别开关（settings 表，无记录视为关）。
#[tauri::command]
pub async fn get_screenshot_input_enabled(pool: State<'_, SqlitePool>) -> Result<bool, String> {
    screenshot_input_enabled_impl(pool.inner())
        .await
        .map_err(|e| e.to_string())
}

/// 截图输入（专项卡 1）：写截图识别开关。
#[tauri::command]
pub async fn set_screenshot_input_enabled(
    pool: State<'_, SqlitePool>,
    enabled: bool,
) -> Result<(), String> {
    set_screenshot_input_enabled_impl(pool.inner(), enabled)
        .await
        .map_err(|e| e.to_string())
}

// ── 测试 ──────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_db;
    use std::collections::HashMap;
    use std::sync::Mutex;

    /// 内存 KeyStore：测试 Profile 逻辑与"Key 不落库"断言，不碰系统凭据管理器。
    struct MemKeys {
        map: Mutex<HashMap<String, String>>,
    }
    impl MemKeys {
        fn new() -> Self {
            Self {
                map: Mutex::new(HashMap::new()),
            }
        }
    }
    impl KeyStore for MemKeys {
        fn set(&self, id: &str, key: &str) -> Result<(), String> {
            self.map.lock().unwrap().insert(id.to_string(), key.to_string());
            Ok(())
        }
        fn get(&self, id: &str) -> Result<Option<String>, String> {
            Ok(self.map.lock().unwrap().get(id).cloned())
        }
        fn delete(&self, id: &str) -> Result<(), String> {
            self.map.lock().unwrap().remove(id);
            Ok(())
        }
    }

    async fn pool(tag: &str) -> (SqlitePool, std::path::PathBuf) {
        let path = std::env::temp_dir().join(format!("workhelper-ai-{tag}-{}.db", Uuid::new_v4()));
        let p = init_db(&path).await.expect("init_db 应成功");
        (p, path)
    }

    async fn cleanup(p: SqlitePool, path: std::path::PathBuf) {
        p.close().await;
        let _ = std::fs::remove_file(path);
    }

    fn input(name: &str, key: Option<&str>) -> SaveProfileInput {
        SaveProfileInput {
            id: None,
            name: name.into(),
            provider: "kimi".into(),
            base_url: "https://api.moonshot.cn/v1/".into(), // 故意带尾斜杠，验证保存时剥掉
            model: "moonshot-v1-8k".into(),
            api_key: key.map(|s| s.to_string()),
            vision_model: None,
            thinking: None,
        }
    }

    #[tokio::test]
    async fn profile_crud_and_active() {
        let (p, path) = pool("crud").await;
        let keys = MemKeys::new();

        // 新建两个 Profile，第一个自动激活
        let a = save_ai_profile_impl(&p, &keys, input("Kimi 主力", Some("sk-aaa")))
            .await
            .unwrap();
        let b = save_ai_profile_impl(&p, &keys, input("Kimi 备用", None))
            .await
            .unwrap();
        assert!(a.active);
        assert!(!b.active);
        assert!(a.has_key);
        assert!(!b.has_key);
        assert_eq!(a.base_url, "https://api.moonshot.cn/v1"); // 尾斜杠已剥

        // 编辑 B 改名 + 补 Key（不传 id 场景外的更新路径）
        let upd = SaveProfileInput {
            id: Some(b.id.clone()),
            name: "Kimi 备用2".into(),
            provider: "kimi".into(),
            base_url: "https://api.moonshot.cn/v1".into(),
            model: "kimi-latest".into(),
            api_key: Some("sk-bbb".into()),
            vision_model: None,
            thinking: None,
        };
        let b2 = save_ai_profile_impl(&p, &keys, upd).await.unwrap();
        assert_eq!(b2.name, "Kimi 备用2");
        assert!(b2.has_key);

        // 切换激活 → 列表反映
        set_active_ai_profile_impl(&p, Some(b.id.clone())).await.unwrap();
        let metas = list_ai_profiles_impl(&p, &keys).await.unwrap();
        assert_eq!(metas.len(), 2);
        assert!(metas.iter().find(|m| m.id == b.id).unwrap().active);

        // 传 None 清激活
        set_active_ai_profile_impl(&p, None).await.unwrap();
        let metas = list_ai_profiles_impl(&p, &keys).await.unwrap();
        assert!(metas.iter().all(|m| !m.active));

        // 删除激活外的 Profile：Key 一并清
        delete_ai_profile_impl(&p, &keys, &b.id).await.unwrap();
        let metas = list_ai_profiles_impl(&p, &keys).await.unwrap();
        assert_eq!(metas.len(), 1);
        assert!(keys.get(&b.id).unwrap().is_none());

        cleanup(p, path).await;
    }

    #[tokio::test]
    async fn key_never_persisted_in_db() {
        let (p, path) = pool("noleak").await;
        let keys = MemKeys::new();
        let secret = "sk-super-secret-should-not-appear";
        save_ai_profile_impl(&p, &keys, input("Kimi", Some(secret)))
            .await
            .unwrap();

        // settings 表全文不含 Key 明文（验收：配置文件中不可明文读取）
        let raw = db::get_setting(&p, PROFILES_KEY).await.unwrap().unwrap();
        assert!(!raw.contains(secret));
        assert!(raw.contains("moonshot-v1-8k")); // 元数据正常在库里
        // Key 只在 KeyStore 里
        assert_eq!(keys.get(&list_ai_profiles_impl(&p, &keys).await.unwrap()[0].id).unwrap().as_deref(), Some(secret));

        cleanup(p, path).await;
    }

    #[tokio::test]
    async fn persistence_across_reopen() {
        let (p, path) = pool("reopen").await;
        let keys = MemKeys::new();
        save_ai_profile_impl(&p, &keys, input("Kimi", Some("sk-x"))).await.unwrap();
        p.close().await;

        let p2 = init_db(&path).await.unwrap();
        let metas = list_ai_profiles_impl(&p2, &keys).await.unwrap();
        assert_eq!(metas.len(), 1);
        assert!(metas[0].active); // 激活位同样持久
        p2.close().await;
        let _ = std::fs::remove_file(path);
    }

    #[tokio::test]
    async fn resolve_errors_when_unconfigured() {
        let (p, path) = pool("resolve").await;
        let keys = MemKeys::new();
        // 无 Profile：报"尚未配置"
        let err = resolve_profile_and_key(&p, &keys, None).await.unwrap_err();
        assert!(err.contains("尚未配置"));
        // 有 Profile 无 Key：报"未保存 API Key"
        let a = save_ai_profile_impl(&p, &keys, input("Kimi", None)).await.unwrap();
        let err = resolve_profile_and_key(&p, &keys, Some(&a.id)).await.unwrap_err();
        assert!(err.contains("未保存 API Key"));
        cleanup(p, path).await;
    }

    #[test]
    fn url_and_response_parsing() {
        assert_eq!(
            chat_url("https://api.moonshot.cn/v1/"),
            "https://api.moonshot.cn/v1/chat/completions"
        );
        let ok = serde_json::json!({"choices": [{"message": {"role": "assistant", "content": "ok"}}]});
        assert_eq!(extract_content(&ok).unwrap(), "ok");
        assert!(extract_content(&serde_json::json!({"choices": []})).is_err());
        assert_eq!(
            extract_error(r#"{"error":{"message":"Invalid Authentication"}}"#),
            "Invalid Authentication"
        );
        assert_eq!(extract_error("not json at all"), "not json at all");
    }

    /// 端到端真实调用（默认不跑）：KIMI_TEST_KEY=sk-... cargo test network_kimi -- --ignored
    #[tokio::test]
    #[ignore]
    async fn network_kimi_roundtrip() {
        let key = std::env::var("KIMI_TEST_KEY").expect("需设置 KIMI_TEST_KEY");
        let profile = AiProfile {
            id: "t".into(),
            name: "t".into(),
            provider: "kimi".into(),
            base_url: "https://api.moonshot.cn/v1".into(),
            model: "moonshot-v1-8k".into(),
            vision_model: None,
            thinking: None,
        };
        let reply = chat_once(&profile, &key, "回复 ok 即可", Some(10))
            .await
            .unwrap();
        assert!(!reply.trim().is_empty());
    }

    // ── 卡 10（P2.5 卡 5）：AI 录入增强 ─────────────────────

    fn known() -> Vec<String> {
        vec!["滨海".to_string(), "西站枢纽".to_string(), "个人项目".to_string()]
    }

    #[test]
    fn ai_parse_prompt_carries_context() {
        let p = build_ai_parse_prompt(
            "滨海施工图 整理资料 明天截止",
            &known(),
            NaiveDate::from_ymd_opt(2026, 8, 9).unwrap(),
        );
        assert!(p.contains("2026-08-09"), "应含今天日期");
        assert!(p.contains("滨海、西站枢纽、个人项目"), "应含已知项目列表");
        assert!(p.contains("滨海施工图 整理资料 明天截止"), "应含用户输入原文");
        assert!(p.contains("JSON"), "应要求 JSON 输出");
    }

    #[test]
    fn ai_response_clean_json_array() {
        let resp = r#"[
            {"projectTag": "滨海", "phase": "施工图", "actionType": "互提",
             "title": "有线通信互提资料", "dueDate": "2026-08-10", "priority": "high",
             "contacts": ["张工"], "needsConfirm": false},
            {"projectTag": null, "phase": null, "actionType": "其他",
             "title": "买牛奶", "dueDate": null, "priority": "medium", "contacts": []}
        ]"#;
        let tasks = parse_ai_response(resp, &known()).unwrap();
        assert_eq!(tasks.len(), 2);
        assert_eq!(tasks[0].project_tag.as_deref(), Some("滨海"));
        assert_eq!(tasks[0].phase.as_deref(), Some("施工图"));
        assert_eq!(tasks[0].priority, "high");
        assert_eq!(tasks[0].contacts, vec!["张工".to_string()]);
        assert!(!tasks[0].needs_confirm);
        assert_eq!(tasks[1].project_tag, None);
        assert_eq!(tasks[1].due_date, None);
    }

    #[test]
    fn ai_response_tolerates_code_fence_and_prose() {
        let resp = "好的，拆解结果如下：\n```json\n[{\"title\": \"整理资料\", \"projectTag\": \"滨海\"}]\n```\n以上。";
        let tasks = parse_ai_response(resp, &known()).unwrap();
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].title, "整理资料");
        assert_eq!(tasks[0].action_type, "其他", "缺字段兜底");
        assert_eq!(tasks[0].priority, "medium");
    }

    #[test]
    fn ai_response_sanitizes_dirty_fields() {
        let resp = r#"[
            {"title": "  ", "projectTag": "滨海"},
            {"title": "脏日期任务", "projectTag": "滨海", "dueDate": "下周三", "priority": "urgent"},
            {"title": "新项目任务", "projectTag": "新线", "dueDate": "2026-13-40"}
        ]"#;
        let tasks = parse_ai_response(resp, &known()).unwrap();
        assert_eq!(tasks.len(), 2, "空标题条目应跳过");
        assert_eq!(tasks[0].due_date, None, "非法日期丢弃");
        assert_eq!(tasks[0].priority, "medium", "非法优先级回 medium");
        assert_eq!(tasks[1].due_date, None, "越界日期丢弃");
        assert!(tasks[1].needs_confirm, "未知项目应置 needsConfirm");
    }

    #[test]
    fn ai_response_bad_json_is_err() {
        assert!(parse_ai_response("完全没有数组", &known()).is_err());
        assert!(parse_ai_response("[{bad json}]", &known()).is_err());
        // 空数组合法（前端视为无结果，走降级）
        assert_eq!(parse_ai_response("[]", &known()).unwrap().len(), 0);
    }

    // ── 出差草稿兜底（AI 路径） ─────────────────────────────

    fn bare_task(title: &str, action_type: &str) -> ParsedTask {
        ParsedTask {
            project_tag: None,
            phase: None,
            action_type: action_type.to_string(),
            title: title.to_string(),
            due_date: None,
            priority: "medium".to_string(),
            contacts: vec![],
            needs_confirm: false,
            trip: None,
        }
    }

    #[test]
    fn attach_trip_drafts_pairs_dated_trip_lines() {
        // 用户实测场景走 AI 路径：AI 返回无 trip，原文行含区间 + 出差 → 兜底生成草稿
        let mut tasks = vec![
            bare_task("北环2026项目西北出差", "出差"),
            bare_task("滨海互提资料", "互提"),
        ];
        let text = "10.9-10.12 北环2026项目 西北出差\n滨海 互提资料 明天截止";
        attach_trip_drafts(&mut tasks, text, NaiveDate::from_ymd_opt(2026, 8, 5).unwrap());
        let t = tasks[0].trip.as_ref().expect("出差任务应配上草稿");
        assert_eq!(t.start_date, "2026-10-09");
        assert_eq!(t.end_date.as_deref(), Some("2026-10-12"));
        assert_eq!(t.location.as_deref(), Some("西北"));
        assert!(tasks[1].trip.is_none(), "非出差任务不配草稿");
    }

    #[test]
    fn attach_trip_drafts_skips_undated_and_non_trip() {
        // 无日期依据的"出差"行不产生草稿（extract_trip_draft 返回 None，配对顺延）
        let mut tasks = vec![
            bare_task("出差事宜待定", "出差"),
            bare_task("出差踏勘", "出差"),
            bare_task("买牛奶", "其他"),
        ];
        let text = "出差事宜待定\n10.9-10.12 出差踏勘\n买牛奶";
        attach_trip_drafts(&mut tasks, text, NaiveDate::from_ymd_opt(2026, 8, 5).unwrap());
        assert!(tasks[0].trip.is_none(), "无日期行无草稿，不配");
        assert_eq!(
            tasks[1].trip.as_ref().map(|t| t.start_date.as_str()),
            Some("2026-10-09"),
            "唯一带日期的出差行配给下一个出差任务"
        );
        assert!(tasks[2].trip.is_none());
        // 文本完全不含出差 → 全部不动
        let mut t2 = vec![bare_task("买牛奶", "其他")];
        attach_trip_drafts(&mut t2, "买牛奶", NaiveDate::from_ymd_opt(2026, 8, 5).unwrap());
        assert!(t2[0].trip.is_none());
    }

    /// 卡 10 真实 Key 端到端（默认不跑）：cargo test network_kimi_parse -- --ignored
    /// 直接用本机真实配置：应用数据库里的激活 Profile + 系统凭据管理器里的 Key
    /// （可用 WORKHELPER_DB 覆盖库路径）。粘贴多行文本 → 拆出多条 ParsedTask。
    #[tokio::test]
    #[ignore]
    async fn network_kimi_parse_multiline() {
        let db_path = std::env::var("WORKHELPER_DB").unwrap_or_else(|_| {
            format!(
                "{}\\com.workhelper.app\\workhelper.db",
                std::env::var("APPDATA").expect("需 APPDATA 或 WORKHELPER_DB")
            )
        });
        let options = sqlx::sqlite::SqliteConnectOptions::new()
            .filename(&db_path)
            .read_only(true);
        let p = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .expect("真实库应能打开（先运行过一次应用）");

        let text = "今天开会要求：\n\
                    1. 滨海施工图 有线通信互提资料提站前站后 找张工确认 明天截止 高优先级\n\
                    2. 西站枢纽 月度例会纪要整理\n\
                    3. 买牛奶";
        let tasks = ai_parse_tasks_impl(&p, &KeyringStore, text)
            .await
            .expect("真实配置 AI 解析应成功");
        assert!(tasks.len() >= 3, "应至少拆出 3 条，实际：{tasks:?}");
        let zh = tasks
            .iter()
            .find(|t| t.project_tag.as_deref() == Some("滨海"))
            .expect("应识别滨海项目");
        assert_eq!(zh.priority, "high");
        assert!(zh.due_date.is_some(), "明天应换算出截止日");
        assert!(zh.contacts.iter().any(|c| c.contains("张工")));
        assert!(
            tasks.iter().any(|t| t.project_tag.as_deref() == Some("西站枢纽")),
            "应识别西站枢纽项目"
        );

        p.close().await;
    }

    // ── 截图输入（专项卡 1）────────────────────────────────

    /// 多模态请求体：content 为 [text, image_url] 数组；max_tokens/thinking 不传则不出现。
    #[test]
    fn vision_body_structure() {
        let body = build_vision_body(
            "moonshot-v1-32k-vision-preview",
            "提示词原文",
            "data:image/png;base64,AAAA",
            Some(4096),
            Some(false),
        );
        assert_eq!(body["model"], "moonshot-v1-32k-vision-preview");
        assert_eq!(body["max_tokens"], 4096);
        assert_eq!(body["thinking"]["type"], "disabled");
        assert_eq!(body["messages"][0]["role"], "user");
        let content = &body["messages"][0]["content"];
        assert_eq!(content[0]["type"], "text");
        assert_eq!(content[0]["text"], "提示词原文");
        assert_eq!(content[1]["type"], "image_url");
        assert_eq!(content[1]["image_url"]["url"], "data:image/png;base64,AAAA");

        // None → 字段整体缺席（服务商默认值生效）
        let bare = build_vision_body("m", "p", "u", None, None);
        assert!(bare.get("max_tokens").is_none());
        assert!(bare.get("thinking").is_none());
        let on = build_vision_body("m", "p", "u", None, Some(true));
        assert_eq!(on["thinking"]["type"], "enabled");
    }

    /// visionModel 回退：未设置/空白 → 主 model；设置（含首尾空白）→ trim 后的视觉模型。
    #[test]
    fn vision_model_fallback() {
        let mut p = AiProfile {
            id: "t".into(),
            name: "t".into(),
            provider: "kimi".into(),
            base_url: "https://api.moonshot.cn/v1".into(),
            model: "moonshot-v1-8k".into(),
            vision_model: None,
            thinking: None,
        };
        assert_eq!(vision_model_for(&p), "moonshot-v1-8k", "None 回退主 model");
        p.vision_model = Some("   ".into());
        assert_eq!(vision_model_for(&p), "moonshot-v1-8k", "空白回退主 model");
        p.vision_model = Some(" moonshot-v1-32k-vision-preview ".into());
        assert_eq!(
            vision_model_for(&p),
            "moonshot-v1-32k-vision-preview",
            "设置则用之（去首尾空白）"
        );
    }

    /// 老 Profile JSON 无 visionModel/thinking 字段：反序列化为 None（serde default 兼容）。
    #[test]
    fn old_profile_json_without_vision_model_compatible() {
        let raw = r#"[{"id":"a","name":"n","provider":"kimi","baseUrl":"https://x","model":"m"}]"#;
        let profiles: Vec<AiProfile> = serde_json::from_str(raw).expect("老 JSON 应能反序列化");
        assert_eq!(profiles[0].vision_model, None);
        assert_eq!(profiles[0].thinking, None);
    }

    /// visionModel 保存/保留/清除全链路：新建带值 → 编辑不传保留 → 传空串清除。
    #[tokio::test]
    async fn vision_model_save_keep_clear() {
        let (p, path) = pool("vision").await;
        let keys = MemKeys::new();

        let mut new_input = input("Kimi", Some("sk-v"));
        new_input.vision_model = Some("moonshot-v1-32k-vision-preview".into());
        let a = save_ai_profile_impl(&p, &keys, new_input).await.unwrap();
        assert_eq!(a.vision_model.as_deref(), Some("moonshot-v1-32k-vision-preview"));

        // 编辑不传 visionModel → 保留
        let keep = SaveProfileInput {
            id: Some(a.id.clone()),
            name: "Kimi".into(),
            provider: "kimi".into(),
            base_url: "https://api.moonshot.cn/v1".into(),
            model: "moonshot-v1-8k".into(),
            api_key: None,
            vision_model: None,
            thinking: Some(true),
        };
        let a2 = save_ai_profile_impl(&p, &keys, keep).await.unwrap();
        assert_eq!(
            a2.vision_model.as_deref(),
            Some("moonshot-v1-32k-vision-preview"),
            "不传应保留已有值"
        );
        assert_eq!(a2.thinking, Some(true), "thinking 直接存储");

        // 传空串 → 清除
        let clear = SaveProfileInput {
            vision_model: Some("".into()),
            thinking: None,
            ..SaveProfileInput {
                id: Some(a.id.clone()),
                name: "Kimi".into(),
                provider: "kimi".into(),
                base_url: "https://api.moonshot.cn/v1".into(),
                model: "moonshot-v1-8k".into(),
                api_key: None,
                vision_model: None,
                thinking: None,
            }
        };
        let a3 = save_ai_profile_impl(&p, &keys, clear).await.unwrap();
        assert_eq!(a3.vision_model, None, "传空串应清除");
        assert_eq!(a3.thinking, None, "thinking 可改回默认（不传参数）");

        cleanup(p, path).await;
    }

    /// 截图开关：无记录默认关；写开后读回；关池重开仍保持。
    #[tokio::test]
    async fn screenshot_switch_defaults_off_and_persists() {
        let (p, path) = pool("shot-switch").await;
        assert!(
            !screenshot_input_enabled_impl(&p).await.unwrap(),
            "无记录应默认关"
        );
        set_screenshot_input_enabled_impl(&p, true).await.unwrap();
        assert!(screenshot_input_enabled_impl(&p).await.unwrap());
        p.close().await;

        let p2 = init_db(&path).await.unwrap();
        assert!(
            screenshot_input_enabled_impl(&p2).await.unwrap(),
            "关池重开后仍为开"
        );
        p2.close().await;
        let _ = std::fs::remove_file(path);
    }

    /// 截图 prompt：含截图来源说明、提取口径、已知项目列表、JSON 输出要求。
    #[test]
    fn image_parse_prompt_carries_context() {
        let p = build_ai_image_parse_prompt(&known(), NaiveDate::from_ymd_opt(2026, 8, 10).unwrap());
        assert!(p.contains("2026-08-10"), "应含今天日期");
        assert!(p.contains("滨海、西站枢纽、个人项目"), "应含已知项目列表");
        assert!(p.contains("截图"), "应说明任务来源为截图");
        assert!(p.contains("一律视为用户要办的事"), "应含拍板点 6 提取口径");
        assert!(p.contains("JSON"), "应要求 JSON 输出");
    }
}
