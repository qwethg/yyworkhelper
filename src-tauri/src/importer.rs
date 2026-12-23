//! 卡 6：2026.md 一次性导入器（v4 4.5，一次性快照迁移）。
//! 纯函数 `parse_md_import` 可单测：`today` 由调用方注入，与系统时间解耦。
//! 解析规则以《Obsidian工作记录格式规范_SKILL.md》的 tasksPluginEmoji 契约为准。
//!
//! 统计口径：成功 N = ai_parsed=true 任务数；待确认 M = ai_parsed=false 任务数；
//! 忽略 K = 自由文本/通知段落行 + 独立双链行 + 空任务行（月份/日期/标题行是结构，不计入）。

use chrono::NaiveDate;
use serde::Serialize;
use sqlx::SqlitePool;
use tauri::State;
use uuid::Uuid;

use crate::commands::resolve_project;
use crate::db;
use crate::phase::strip_phase;

/// 无标签任务的兜底项目（v4：进"收集箱"，ai_parsed=false）。
pub const INBOX_PROJECT: &str = "收集箱";

/// 个人标签（《项目标签完整目录.md》）：自动新建这些项目时 type=personal。
const PERSONAL_TAGS: [&str; 10] = [
    "个人项目", "个人", "报销", "出差", "会议", "idea", "视频软件", "个人事务", "科研", "学习",
];

/// 导入出来的一条任务（落库前的中间结构，字段与 tasks 表对齐）。
#[derive(Debug, Clone, PartialEq)]
pub struct ImportedTask {
    pub title: String,
    /// 首个 `#标签` 原文（如"滨海初设"）；无标签 → 父任务标签（子任务）或"收集箱"
    pub project_tag: String,
    pub status: String,
    pub priority: String,
    pub due_date: Option<NaiveDate>,
    pub start_date: Option<NaiveDate>,
    pub completed_date: Option<NaiveDate>,
    pub created_date: NaiveDate,
    pub description: String,
    pub contacts: Vec<String>,
    pub ai_parsed: bool,
}

/// 解析结果：任务列表 + 忽略行数。
#[derive(Debug, Clone)]
pub struct ImportParse {
    pub tasks: Vec<ImportedTask>,
    pub ignored: usize,
}

impl ImportParse {
    pub fn success(&self) -> usize {
        self.tasks.iter().filter(|t| t.ai_parsed).count()
    }
    pub fn needs_confirm(&self) -> usize {
        self.tasks.iter().filter(|t| !t.ai_parsed).count()
    }
}

// ── 解析 ────────────────────────────────────────────────────

/// 解析 2026.md 全文。`today` 仅用于 created_date 的最终兜底（无 ➕ 且无日期行时）。
pub fn parse_md_import(content: &str, today: NaiveDate) -> ImportParse {
    let mut tasks: Vec<ImportedTask> = Vec::new();
    let mut ignored = 0usize;
    let mut current_date: Option<NaiveDate> = None;
    // 各级缩进最近的父任务（标题, 项目标签），子任务拍平与项目继承用
    let mut parents: Vec<(String, String)> = Vec::new();

    for raw_line in content.lines() {
        let line = raw_line.trim_end();
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }

        // 1. 标题行：## 2026.6（月份）/ ### 2026.6.26（日期变体）/ 其他（如 ## 待做、想做）
        //    判定：`#` 串后必须跟空白——`#西站枢纽 …` 这类标签开头的行是自由文本，不是标题
        let hash_run = trimmed.chars().take_while(|c| *c == '#').count();
        let after_hashes = &trimmed[hash_run..];
        if hash_run > 0 && (after_hashes.is_empty() || after_hashes.starts_with(char::is_whitespace)) {
            let inner = after_hashes.trim();
            // 月份/其他标题：日期上下文重置（月份不足以定位具体日期）
            current_date = parse_date_line(inner);
            continue;
        }

        // 2. 裸文本日期行（含区间变体容错：取首个日期；解析不了则保持最近有效日期）
        if looks_like_date_line(trimmed) {
            if let Some(date) = parse_date_line(trimmed) {
                current_date = Some(date);
            }
            continue;
        }

        // 3. 任务行（Tab 缩进 = 子任务）
        let indent = line.chars().take_while(|c| *c == '\t').count();
        let body = &line[indent..];
        if let Some((status, text)) = parse_checkbox(body) {
            if text.trim().is_empty() {
                ignored += 1; // 空任务行
                continue;
            }
            let parent = if indent > 0 {
                parents.get(indent - 1).cloned()
            } else {
                None
            };
            let mut task = parse_task_line(
                text,
                status,
                current_date,
                today,
                parent.as_ref().map(|(_, tag)| tag.as_str()),
            );
            // 拍平：父标题前缀进 title（"父任务 / 子任务"）
            if let Some((parent_title, _)) = &parent {
                task.title = format!("{parent_title} / {}", task.title);
            }
            if indent == 0 {
                parents.clear();
            } else {
                parents.truncate(indent);
            }
            parents.push((task.title.clone(), task.project_tag.clone()));
            tasks.push(task);
            continue;
        }

        // 4. 其余非空行：独立双链行 / 自由文本 / 通知段落 → 忽略
        ignored += 1;
    }

    ImportParse { tasks, ignored }
}

/// 看着像日期行：`\d{4}\.` 开头的裸文本（容错：解析失败也不当自由文本计忽略）。
fn looks_like_date_line(trimmed: &str) -> bool {
    let b = trimmed.as_bytes();
    b.len() > 4 && b[..4].iter().all(|c| c.is_ascii_digit()) && b[4] == b'.'
}

/// 日期行解析：`YYYY.M.D`（不补零）+ 可选区间后缀（`-23` / `-3.5-3.9-` 等，只取首个日期）。
/// 后缀只许由数字、`.`、`-` 和空白组成，否则整行不算日期行。
fn parse_date_line(s: &str) -> Option<NaiveDate> {
    let s = s.trim();
    let bytes = s.as_bytes();
    let mut i = 0;
    let read_num = |i: &mut usize| -> Option<u32> {
        let start = *i;
        while *i < bytes.len() && bytes[*i].is_ascii_digit() {
            *i += 1;
        }
        if *i == start {
            return None;
        }
        s[start..*i].parse().ok()
    };
    let year = read_num(&mut i)?;
    if !(1900..=2100).contains(&year) || bytes.get(i) != Some(&b'.') {
        return None;
    }
    i += 1;
    let month = read_num(&mut i)?;
    if bytes.get(i) != Some(&b'.') {
        return None;
    }
    i += 1;
    let day = read_num(&mut i)?;
    // 区间后缀容错：剩余部分只允许 数字/./-/空白
    if !s[i..]
        .chars()
        .all(|c| c.is_ascii_digit() || c == '.' || c == '-' || c.is_whitespace())
    {
        return None;
    }
    NaiveDate::from_ymd_opt(year as i32, month, day)
}

/// `- [ ]` / `- [x]` / `- [/]` → (status, 剩余文本)。
fn parse_checkbox(body: &str) -> Option<(&'static str, &str)> {
    let rest = body.strip_prefix("- [")?;
    let status = match rest.chars().next()? {
        ' ' => "todo",
        'x' | 'X' => "done",
        '/' => "in_progress",
        _ => return None,
    };
    let rest = rest[1..].strip_prefix(']')?;
    Some((status, rest.trim_start()))
}

/// 解析单条任务行文本（已去掉 checkbox 标记）。
/// `line_date` = 所在日期行的日期；`parent_tag` = 父任务项目标签（子任务无标签时继承）。
fn parse_task_line(
    text: &str,
    status: &str,
    line_date: Option<NaiveDate>,
    today: NaiveDate,
    parent_tag: Option<&str>,
) -> ImportedTask {
    // 1. emoji 抽取：📅✅🛫➕ 日期 + 优先级 🔺⏫🔼🔽⏬（无有效日期的 emoji 直接丢弃）
    let mut due = None;
    let mut completed = None;
    let mut start = None;
    let mut created = None;
    let mut priority = "medium";
    let mut cleaned = String::with_capacity(text.len());
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        match c {
            '📅' | '✅' | '🛫' | '➕' => {
                if let Some((date, next)) = read_emoji_date(&chars, i + 1) {
                    match c {
                        '📅' => due = Some(date),
                        '✅' => completed = Some(date),
                        '🛫' => start = Some(date),
                        _ => created = Some(date),
                    }
                    i = next;
                } else {
                    i += 1; // 脏数据：emoji 后无合法日期 → 丢弃 emoji
                }
            }
            '🔺' | '⏫' => {
                priority = "high";
                i += 1;
            }
            '🔼' => {
                priority = "medium";
                i += 1;
            }
            '🔽' | '⏬' => {
                priority = "low";
                i += 1;
            }
            _ => {
                cleaned.push(c);
                i += 1;
            }
        }
    }

    // 2. `---` 链（3 个及以上 `-` 为分隔）：头部 = 标题区，其余段 = 联系人/状态备注
    let (head, remarks) = split_remarks(&cleaned);

    // 3. 标签：头部中的 `#xxx` 段；第一个映射项目，其余进 description 前缀
    let mut tags: Vec<String> = Vec::new();
    let mut title_parts: Vec<&str> = Vec::new();
    for seg in head.split_whitespace() {
        if seg.starts_with('#') && seg.len() > 1 {
            tags.push(seg.trim_start_matches('#').to_string());
        } else {
            title_parts.push(seg);
        }
    }
    let title = title_parts.join(" ");

    // 4. 项目标签：首标签 → 子任务继承父标签 → 收集箱（待确认）
    let mut ai_parsed = true;
    let project_tag = match (tags.first(), parent_tag) {
        (Some(tag), _) => tag.clone(),
        (None, Some(ptag)) => ptag.to_string(),
        (None, None) => {
            ai_parsed = false;
            INBOX_PROJECT.to_string()
        }
    };

    // 5. 联系人/状态段：像人名的进 contacts，其余状态文本进 description；
    //    有备注段但一个人名都提取不出 → 待确认，description 保留备注原文（含 ---）
    let extra_tags = tags.len().saturating_sub(1);
    let mut desc_parts: Vec<String> = tags.iter().skip(1).map(|t| format!("#{t}")).collect();
    let mut contacts: Vec<String> = Vec::new();
    if let Some(remarks) = remarks {
        let mut has_segment = false;
        for seg in split_dash_runs(remarks) {
            let seg = seg.trim();
            if seg.is_empty() {
                continue;
            }
            has_segment = true;
            match person_like(seg) {
                Some(name) => contacts.push(name),
                None => desc_parts.push(seg.to_string()),
            }
        }
        if has_segment && contacts.is_empty() {
            ai_parsed = false;
            // 原文完整保留：丢弃逐段拼接，改为整段备注原文（含 --- 分隔符）
            desc_parts.truncate(extra_tags);
            desc_parts.push(remarks.trim().to_string());
        }
    }

    ImportedTask {
        title,
        project_tag,
        status: status.to_string(),
        priority: priority.to_string(),
        due_date: due,
        start_date: start,
        completed_date: completed,
        created_date: created.or(line_date).unwrap_or(today),
        description: desc_parts.join(" "),
        contacts,
        ai_parsed,
    }
}

/// emoji 后读取 `YYYY-MM-DD`（必须 `-` 分隔，格式规范红线）；返回 (日期, 下一个字符下标)。
fn read_emoji_date(chars: &[char], mut i: usize) -> Option<(NaiveDate, usize)> {
    while i < chars.len() && chars[i].is_whitespace() {
        i += 1;
    }
    let mut digits = [0u32; 3];
    for (idx, d) in digits.iter_mut().enumerate() {
        let mut n = 0u32;
        let mut cnt = 0;
        while i < chars.len() && chars[i].is_ascii_digit() {
            n = n * 10 + chars[i].to_digit(10)?;
            i += 1;
            cnt += 1;
        }
        if cnt == 0 {
            return None;
        }
        *d = n;
        if idx < 2 {
            if i >= chars.len() || chars[i] != '-' {
                return None;
            }
            i += 1;
        }
    }
    let date = NaiveDate::from_ymd_opt(digits[0] as i32, digits[1], digits[2])?;
    Some((date, i))
}

/// 以首个 3+ 个 `-` 的横线串切分：返回 (头部, 备注区含前导横线)。
fn split_remarks(text: &str) -> (&str, Option<&str>) {
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'-' {
            let start = i;
            while i < bytes.len() && bytes[i] == b'-' {
                i += 1;
            }
            if i - start >= 3 {
                return (&text[..start], Some(&text[start..]));
            }
        } else {
            i += 1;
        }
    }
    (text, None)
}

/// 按 3+ 横线串切段（备注区内部）。
fn split_dash_runs(remarks: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    let bytes = remarks.as_bytes();
    let mut i = 0;
    let mut start = 0;
    while i < bytes.len() {
        if bytes[i] == b'-' {
            let run_start = i;
            while i < bytes.len() && bytes[i] == b'-' {
                i += 1;
            }
            if i - run_start >= 3 {
                parts.push(&remarks[start..run_start]);
                start = i;
            }
        } else {
            i += 1;
        }
    }
    parts.push(&remarks[start..]);
    parts
}

/// 人名判定（样本语料校准）：剥 找/跟/@ 前缀与 确认 后缀后，
/// 2-3 个纯汉字且不含状态动词字 → 联系人。
fn person_like(seg: &str) -> Option<String> {
    let mut s = seg;
    for pre in ["找", "跟", "@"] {
        if let Some(r) = s.strip_prefix(pre) {
            s = r;
            break;
        }
    }
    if let Some(r) = s.strip_suffix("确认") {
        if !r.is_empty() {
            s = r;
        }
    }
    let chars: Vec<char> = s.chars().collect();
    if chars.len() < 2 || chars.len() > 3 {
        return None;
    }
    if !chars.iter().all(|c| ('\u{4e00}'..='\u{9fff}').contains(c)) {
        return None;
    }
    // 样本状态段里出现过的非人名用字（发/已/待/需/完/了/后 等）
    const BAD: [char; 12] = ['发', '已', '待', '需', '完', '了', '后', '放', '报', '填', '索', '用'];
    if chars.iter().any(|c| BAD.contains(c)) {
        return None;
    }
    Some(s.to_string())
}

// ── 落库 ────────────────────────────────────────────────────

/// 导入统计（设置页/卡 7 报告页共用；already_imported=true 时其余为 0）。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportStats {
    pub success: usize,
    pub needs_confirm: usize,
    pub ignored: usize,
    pub already_imported: bool,
}

const SETTING_KEY: &str = "import_2026_done";

use db::{get_setting, set_setting};

/// 一次性导入（幂等）：已导入过且非 force → 直接返回 already_imported，不写库。
pub async fn import_md_file_impl(
    pool: &SqlitePool,
    path: &str,
    force: bool,
) -> Result<ImportStats, String> {
    if !force
        && get_setting(pool, SETTING_KEY)
            .await
            .map_err(|e| e.to_string())?
            .is_some()
    {
        return Ok(ImportStats {
            success: 0,
            needs_confirm: 0,
            ignored: 0,
            already_imported: true,
        });
    }

    let content =
        std::fs::read_to_string(path).map_err(|e| format!("读取文件失败（{path}）: {e}"))?;
    let parsed = parse_md_import(&content, db::today());

    for task in &parsed.tasks {
        insert_imported_task(pool, task).await?;
    }

    let stats = ImportStats {
        success: parsed.success(),
        needs_confirm: parsed.needs_confirm(),
        ignored: parsed.ignored,
        already_imported: false,
    };
    set_setting(
        pool,
        SETTING_KEY,
        &serde_json::json!({
            "success": stats.success,
            "needsConfirm": stats.needs_confirm,
            "ignored": stats.ignored,
        })
        .to_string(),
    )
    .await
    .map_err(|e| e.to_string())?;
    Ok(stats)
}

/// 读取导入状态（设置页展示用）：未导入 → None。
pub async fn import_status_impl(pool: &SqlitePool) -> Result<Option<ImportStats>, sqlx::Error> {
    let Some(raw) = get_setting(pool, SETTING_KEY).await? else {
        return Ok(None);
    };
    let v: serde_json::Value = serde_json::from_str(&raw).unwrap_or_default();
    Ok(Some(ImportStats {
        success: v["success"].as_u64().unwrap_or(0) as usize,
        needs_confirm: v["needsConfirm"].as_u64().unwrap_or(0) as usize,
        ignored: v["ignored"].as_u64().unwrap_or(0) as usize,
        already_imported: true,
    }))
}

/// 卡 7：导入报告（统计口径）。
/// 成功/待确认 = tasks 表 source='import' 行按 ai_parsed 实时统计（确认/忽略后数字即时变化）；
/// 忽略数 = 导入时写入 settings 的快照（忽略行不落库，无实时来源）。未导入 → None。
pub async fn import_report_impl(pool: &SqlitePool) -> Result<Option<ImportStats>, sqlx::Error> {
    let Some(raw) = get_setting(pool, SETTING_KEY).await? else {
        return Ok(None);
    };
    let v: serde_json::Value = serde_json::from_str(&raw).unwrap_or_default();
    let (success,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM tasks WHERE source = 'import' AND ai_parsed = 1")
            .fetch_one(pool)
            .await?;
    let (pending,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM tasks WHERE source = 'import' AND ai_parsed = 0")
            .fetch_one(pool)
            .await?;
    Ok(Some(ImportStats {
        success: success as usize,
        needs_confirm: pending as usize,
        ignored: v["ignored"].as_u64().unwrap_or(0) as usize,
        already_imported: true,
    }))
}

async fn insert_imported_task(pool: &SqlitePool, task: &ImportedTask) -> Result<(), String> {
    // Phase 5 · C 卡：阶段词表从 DB 加载（含别名键，用于个人标签判定）
    let words = crate::tags::phase_names_with_aliases(pool)
        .await
        .map_err(|e| e.to_string())?;
    let (name, _) = strip_phase(&task.project_tag, &words);
    let ptype = if name == INBOX_PROJECT || PERSONAL_TAGS.contains(&name.as_str()) {
        "personal"
    } else {
        "work"
    };
    let (project, phase) = resolve_project(pool, &task.project_tag, ptype)
        .await
        .map_err(|e| e.to_string())?;
    let contacts = serde_json::to_string(&task.contacts).unwrap_or_else(|_| "[]".to_string());
    // Phase 5 · A 卡：与 create_task_impl 同口径——sort_order = 当前最小值 - 1000，
    // 逐条递减（每条插入后 MIN 下探），保持导入顺序且整体压在既有任务之上
    let (min_order,): (Option<f64>,) = sqlx::query_as("SELECT MIN(sort_order) FROM tasks")
        .fetch_one(pool)
        .await
        .map_err(|e| e.to_string())?;
    let sort_order = min_order.map(|m| m - 1000.0).unwrap_or(0.0);
    sqlx::query(
        "INSERT INTO tasks
             (id, title, project_id, phase, action_type, status, priority,
              due_date, start_date, completed_date, created_date,
              description, contacts, ai_parsed, source, sort_order)
         VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'import', ?)",
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&task.title)
    .bind(&project.id)
    .bind(&phase)
    .bind(&task.status)
    .bind(&task.priority)
    .bind(task.due_date.map(db::d))
    .bind(task.start_date.map(db::d))
    .bind(task.completed_date.map(db::d))
    .bind(db::d(task.created_date))
    .bind(&task.description)
    .bind(&contacts)
    .bind(task.ai_parsed)
    .bind(sort_order)
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;
    Ok(())
}

// ── Tauri command 薄封装 ─────────────────────────────────────

#[tauri::command]
pub async fn import_md_file(
    pool: State<'_, SqlitePool>,
    path: String,
    force: Option<bool>,
) -> Result<ImportStats, String> {
    import_md_file_impl(pool.inner(), &path, force.unwrap_or(false)).await
}

#[tauri::command]
pub async fn import_status(pool: State<'_, SqlitePool>) -> Result<Option<ImportStats>, String> {
    import_status_impl(pool.inner()).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn import_report(pool: State<'_, SqlitePool>) -> Result<Option<ImportStats>, String> {
    import_report_impl(pool.inner()).await.map_err(|e| e.to_string())
}


// ── 测试 ────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_db;

    /// 固定基准日（created_date 兜底断言用）。
    fn today() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 8, 6).unwrap()
    }

    fn ymd(y: i32, m: u32, d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(y, m, d).unwrap()
    }

    fn parse(content: &str) -> ImportParse {
        parse_md_import(content, today())
    }

    // ── 构造片段：状态 / emoji / 优先级 ─────────────────────

    #[test]
    fn status_checkbox_mapping() {
        let p = parse("2026.1.7\n- [ ] 待办任务\n- [x] 已完成任务 ✅ 2026-01-08\n- [/] 进行中任务\n");
        assert_eq!(p.tasks.len(), 3);
        assert_eq!(p.tasks[0].status, "todo");
        assert_eq!(p.tasks[1].status, "done");
        assert_eq!(p.tasks[2].status, "in_progress");
        // `- [ ]` 无 ✅：completed_date 留空，不编日期
        assert_eq!(p.tasks[0].completed_date, None);
        assert_eq!(p.tasks[1].completed_date, Some(ymd(2026, 1, 8)));
    }

    #[test]
    fn emoji_dates_and_priority_mapping() {
        let p = parse(
            "2026.1.7\n\
             - [ ] #滨海 高优 🔺 📅 2026-01-10\n\
             - [ ] #滨海 高优2 ⏫ 📅 2026-01-11\n\
             - [ ] #滨海 中优 🔼\n\
             - [ ] #滨海 低优 🔽\n\
             - [ ] #滨海 最低 ⏬\n\
             - [ ] #滨海 全日期 🛫 2026-01-05 ➕ 2026-01-06 📅 2026-01-09 ✅ 2026-01-08\n",
        );
        assert_eq!(p.tasks[0].priority, "high");
        assert_eq!(p.tasks[1].priority, "high");
        assert_eq!(p.tasks[2].priority, "medium");
        assert_eq!(p.tasks[3].priority, "low");
        assert_eq!(p.tasks[4].priority, "low");
        assert_eq!(p.tasks[0].due_date, Some(ymd(2026, 1, 10)));
        let t = &p.tasks[5];
        assert_eq!(t.start_date, Some(ymd(2026, 1, 5)));
        assert_eq!(t.created_date, ymd(2026, 1, 6));
        assert_eq!(t.due_date, Some(ymd(2026, 1, 9)));
        assert_eq!(t.completed_date, Some(ymd(2026, 1, 8)));
        assert_eq!(t.title, "全日期", "emoji 应全部从 title 剔除");
    }

    #[test]
    fn stray_emoji_without_date_is_dropped() {
        // 样本 L108：📅 后紧跟标签，无日期 → 丢弃 emoji，其余正常解析
        let p = parse("2026.6.22\n- [x] 📅 #江北站 甲供技术规格书 ✅ 2026-06-23\n");
        let t = &p.tasks[0];
        assert_eq!(t.due_date, None);
        assert_eq!(t.completed_date, Some(ymd(2026, 6, 23)));
        assert_eq!(t.project_tag, "江北站");
        assert_eq!(t.title, "甲供技术规格书");
        assert!(t.ai_parsed);
    }

    // ── 日期行容错 ───────────────────────────────────────────

    #[test]
    fn date_line_range_variants_take_first_date() {
        let p = parse(
            "2026.1.22-23\n- [ ] 任务一\n\
             2026.3.4-3.5-3.9-\n- [ ] 任务二\n\
             ### 2026.6.26\n- [ ] 任务三\n",
        );
        assert_eq!(p.tasks[0].created_date, ymd(2026, 1, 22), "区间取首个日期");
        assert_eq!(p.tasks[1].created_date, ymd(2026, 3, 4), "链式区间取首个日期");
        assert_eq!(p.tasks[2].created_date, ymd(2026, 6, 26), "### 日期标题变体");
    }

    #[test]
    fn broken_date_line_keeps_last_valid_date() {
        // 解析不了的日期行：忽略结构，任务按最近有效日期处理
        let p = parse("2026.1.7\n- [ ] 任务一\n2026.13.99\n- [ ] 任务二\n");
        assert_eq!(p.tasks.len(), 2);
        assert_eq!(p.tasks[1].created_date, ymd(2026, 1, 7), "非法日期行不覆盖上下文");
        assert_eq!(p.ignored, 0, "非法日期行是结构容错，不计忽略");
    }

    // ── 忽略规则 ─────────────────────────────────────────────

    #[test]
    fn empty_task_and_free_text_and_wikilink_lines_ignored() {
        let p = parse(
            "2026.1.7\n\
             - [ ] 正常任务\n\
             - [ ] \n\
             [[20260104 某会议记录]]\n\
             #出差 [[20260123南局刘科对接]]\n\
             这是一段自由通知文本\n",
        );
        assert_eq!(p.tasks.len(), 1);
        assert_eq!(p.ignored, 4, "空任务行 + 独立双链 + #标签自由文本 + 通知段落");
    }

    // ── 标签 / 子任务 / 收集箱 ───────────────────────────────

    #[test]
    fn multi_tag_first_maps_project_rest_to_description() {
        let p = parse("2026.1.7\n- [x] #个人项目 #diy卡丁车 画图研究 ✅ 2026-01-12\n");
        let t = &p.tasks[0];
        assert_eq!(t.project_tag, "个人项目");
        assert_eq!(t.description, "#diy卡丁车", "其余标签进 description 前缀");
        assert_eq!(t.title, "画图研究");
    }

    #[test]
    fn no_tag_goes_to_inbox_unconfirmed() {
        let p = parse("2026.1.26-30\n- [x] 开展东段工程设计工作内容回复任务 ✅ 2026-01-30\n");
        let t = &p.tasks[0];
        assert_eq!(t.project_tag, INBOX_PROJECT);
        assert!(!t.ai_parsed);
        assert_eq!(t.created_date, ymd(2026, 1, 26), "无 ➕ 时用日期行日期");
    }

    #[test]
    fn subtask_flattens_with_parent_prefix_and_inherits_project() {
        let p = parse(
            "2026.6.23-26\n\
             - [x] #北线咨询 变更咨询+会议 ✅ 2026-06-23\n\
             \t- [x] 防雷接地 ✅ 2026-06-23\n\
             \t- [x] 防雷 ✅ 2026-06-23\n",
        );
        assert_eq!(p.tasks.len(), 3);
        let sub = &p.tasks[1];
        assert_eq!(sub.title, "变更咨询+会议 / 防雷接地");
        assert_eq!(sub.project_tag, "北线咨询", "子任务继承父项目");
        assert!(sub.ai_parsed, "继承项目的子任务不进收集箱");
        assert_eq!(p.tasks[2].title, "变更咨询+会议 / 防雷");
    }

    // ── 联系人 / 状态备注 ────────────────────────────────────

    #[test]
    fn contact_segments_extract_persons_rest_to_description() {
        let p = parse("2026.1.7\n- [x] #南昆 摄像机调位置联系单---陈总---发项目部--- ✅ 2026-06-25\n");
        let t = &p.tasks[0];
        assert_eq!(t.contacts, vec!["陈总".to_string()]);
        assert_eq!(t.description, "发项目部", "流转状态文本进 description");
        assert_eq!(t.title, "摄像机调位置联系单");
        assert!(t.ai_parsed);
    }

    #[test]
    fn contact_with_find_prefix_is_stripped() {
        let p = parse("2026.6.22\n- [x] #南昆 联系单----刘洋那里还没回复----找林琳---- ✅ 2026-06-29\n");
        let t = &p.tasks[0];
        assert_eq!(t.contacts, vec!["林琳".to_string()], "找XX 前缀剥离");
        assert_eq!(t.description, "刘洋那里还没回复");
        assert!(t.ai_parsed);
    }

    #[test]
    fn unextractable_remarks_keep_verbatim_and_flag_unconfirmed() {
        let p = parse(
            "2026.3.4\n- [ ] #西站枢纽 房建变更素材概算 📅 2026-03-04 ---发陈明询问ing---周杰提供数量ing---\n",
        );
        let t = &p.tasks[0];
        assert!(!t.ai_parsed, "一个人名都提取不出 → 待确认");
        assert_eq!(
            t.description, "---发陈明询问ing---周杰提供数量ing---",
            "备注原文完整保留（含 ---）"
        );
        assert_eq!(t.title, "房建变更素材概算");
        assert_eq!(t.due_date, Some(ymd(2026, 3, 4)));
    }

    // ── created_date 兜底链 ──────────────────────────────────

    #[test]
    fn created_date_fallback_chain() {
        let p = parse(
            "2026.7.6\n\
             - [ ] #滨海 带创建日 ➕ 2026-07-02\n\
             - [ ] #滨海 不带创建日\n\
             ## 待做、想做\n\
             - [ ] #滨海 无日期上下文\n",
        );
        assert_eq!(p.tasks[0].created_date, ymd(2026, 7, 2), "➕ 优先");
        assert_eq!(p.tasks[1].created_date, ymd(2026, 7, 6), "否则用日期行");
        assert_eq!(p.tasks[2].created_date, today(), "都没有则用导入当天");
    }

    // ── 真实样本：总量 + 20 条抽查 ───────────────────────────

    const SAMPLE: &str = include_str!("fixtures/sample_2026.md");

    fn sample() -> ImportParse {
        parse_md_import(SAMPLE, today())
    }

    fn find<'a>(p: &'a ImportParse, title: &str) -> &'a ImportedTask {
        p.tasks
            .iter()
            .find(|t| t.title == title)
            .unwrap_or_else(|| panic!("样本中应存在任务: {title}"))
    }

    /// 总量断言：合成测试样本（22 条任务行 / 3 行忽略）。
    #[test]
    fn real_sample_totals() {
        let p = sample();
        assert_eq!(p.tasks.len(), 22, "任务总数");
        assert_eq!(p.success(), 15, "成功（ai_parsed=true）");
        assert_eq!(p.needs_confirm(), 7, "待确认（ai_parsed=false）");
        assert_eq!(p.ignored, 3, "忽略行数");
    }

    /// 抽查 20 条：覆盖 状态/emoji/优先级/区间日期/多标签/子任务/联系人/收集箱/脏数据。
    /// 期望值均与样本原文逐条人工核对（注释标注样本行号）。
    #[test]
    fn real_sample_spot_check_20() {
        let p = sample();

        // 1. L4：阶段词标签 + 行内双链保留 + created 取日期行
        let t = find(&p, "工作安排会 102 [[20260104滨海工作安排会]]");
        assert_eq!(t.project_tag, "滨海初设");
        assert_eq!(t.status, "done");
        assert_eq!(t.completed_date, Some(ymd(2026, 1, 5)));
        assert_eq!(t.created_date, ymd(2026, 1, 4));
        assert!(t.ai_parsed);

        // 2. L5：未闭合 ----已发 → 待确认 + 原文进 description
        let t = find(&p, "技术联系单发项目部");
        assert_eq!(t.project_tag, "西站枢纽");
        assert!(!t.ai_parsed);
        assert_eq!(t.description, "----已发");

        // 3. L12：#报销，前一行 #滨海 自由文本不污染日期上下文
        let t = find(&p, "网上打回来的重新申请");
        assert_eq!(t.project_tag, "报销");
        assert_eq!(t.created_date, ymd(2026, 1, 6));
        assert_eq!(t.completed_date, Some(ymd(2026, 1, 7)));

        // 4. L15：⏫ 高优 + 📅 + ✅ 完整组合
        let t = find(&p, "可研核备核建投资");
        assert_eq!(t.priority, "high");
        assert_eq!(t.due_date, Some(ymd(2026, 1, 7)));
        assert_eq!(t.completed_date, Some(ymd(2026, 1, 12)));

        // 5. L16：联系人提取 + 状态文本进 description
        let t = find(&p, "摄像机调位置联系单");
        assert_eq!(t.contacts, vec!["陈总".to_string()]);
        assert_eq!(t.description, "发项目部");
        assert!(t.ai_parsed);

        // 6. L18：多标签 → 首标签项目 + 其余进 description
        let t = find(&p, "可以画图了，研究木块之间如何拼接，建立项目文件夹存放一路走来的东西。");
        assert_eq!(t.project_tag, "个人项目");
        assert_eq!(t.description, "#桌面工具");

        // 7. L25：人名 + 前后状态文本混排
        let t = find(&p, "电力电缆槽灯台冲突，缩小一点通信电缆槽尺寸（400* 300）待确认");
        assert_eq!(t.contacts, vec!["郑伟".to_string()]);
        assert_eq!(t.description, "已确认");

        // 8. L33：文号段不误判为人名，孙强进 contacts
        let t = find(&p, "技术联系单");
        assert_eq!(t.contacts, vec!["孙强".to_string()]);
        assert_eq!(t.description, "西站技联〔2026〕-02号");

        // 9. L40：无标签 → 收集箱 + 待确认；区间日期行 2026.1.26-30 取首日
        let t = find(&p, "开展东段干线工程初步设计及施工图设计工作内容回复任务");
        assert_eq!(t.project_tag, INBOX_PROJECT);
        assert!(!t.ai_parsed);
        assert_eq!(t.created_date, ymd(2026, 1, 26));

        // 10. L60：链式区间 2026.3.4-3.5-3.9- 下的任务 + 多余空白容错
        let t = find(&p, "IP地址规划");
        assert_eq!(t.status, "todo");
        assert_eq!(t.due_date, Some(ymd(2026, 3, 9)));
        assert_eq!(t.created_date, ymd(2026, 3, 4));

        // 11. L61：ing 状态段提取不了人名 → 待确认 + 原文
        let t = find(&p, "房建变更素材概算");
        assert!(!t.ai_parsed);
        assert_eq!(t.description, "---发陈明询问ing---周杰提供数量ing---");
        assert_eq!(t.due_date, Some(ymd(2026, 3, 4)));

        // 12. L70：备注在 📅 之后，人名嵌在状态里 → 待确认
        let t = find(&p, "西工区 变更图？");
        assert!(!t.ai_parsed);
        assert_eq!(t.description, "---综合布线完成发赵泽---");
        assert_eq!(t.completed_date, Some(ymd(2026, 3, 4)));

        // 13. L77：无标签口语任务 → 收集箱
        let t = find(&p, "开会 南昆？ 东站检修基地（觉得是误伤，和我没关系）");
        assert_eq!(t.project_tag, INBOX_PROJECT);
        assert!(!t.ai_parsed);

        // 14. L103：月份标题后直接跟任务（无日期行）→ created 兜底为导入当天
        let t = find(&p, "沿海动环 可研重新");
        assert_eq!(t.project_tag, INBOX_PROJECT);
        assert_eq!(t.created_date, today());

        // 15. L107：找XX 前缀联系人，长状态段进 description
        let t = find(&p, "南昆联系单（视频）");
        assert_eq!(t.contacts, vec!["林琳".to_string()]);
        assert_eq!(t.description, "刘洋那里还没回复");
        assert!(t.ai_parsed);

        // 16. L116+L117：📅 在标签前 + 子任务拍平继承项目
        let t = find(&p, "变更咨询+会议");
        assert_eq!(t.due_date, Some(ymd(2026, 6, 23)));
        let sub = find(&p, "变更咨询+会议 / 防雷接地");
        assert_eq!(sub.project_tag, "北线咨询");
        assert_eq!(sub.completed_date, Some(ymd(2026, 6, 23)));
        assert!(p.tasks.iter().any(|t| t.title == "变更咨询+会议 / 传输系统"));

        // 17. L130：多段备注（人名 + 两个状态段）
        let t = find(&p, "合署办公办公室确认摄像头/终端，出联系单");
        assert_eq!(t.contacts, vec!["何斌".to_string()]);
        assert_eq!(t.description, "发周杰了，追一下 已发咨询");

        // 18. L154：多标签 + 提取不了人名 → 待确认，标签与原文都保留
        let t = find(&p, "西段货运设施优化变更 素材+概算");
        assert_eq!(t.project_tag, "云瑞");
        assert!(!t.ai_parsed);
        assert_eq!(t.description, "#安瑞 ---弄完了还没提交---");

        // 19. L182：🛫 开始日期 + ✅/➕ 乱序组合
        let t = find(&p, "画初步设计文件和图纸（既有和新方案）");
        assert_eq!(t.start_date, Some(ymd(2026, 7, 13)));
        assert_eq!(t.completed_date, Some(ymd(2026, 7, 12)));
        assert_eq!(t.created_date, ymd(2026, 7, 10));

        // 20. L195：➕ 日期后紧贴 -备注-（单横线不是备注分隔符，留在 title）
        let t = find(&p, "临时手续签字盖章 -已打印未签字-");
        assert_eq!(t.project_tag, "个人事务");
        assert_eq!(t.created_date, ymd(2026, 7, 20));
        assert!(t.ai_parsed);
    }

    // ── 落库 + 幂等（真实样本全量导入） ──────────────────────

    async fn seeded_pool(tag: &str) -> (SqlitePool, std::path::PathBuf) {
        let path =
            std::env::temp_dir().join(format!("workhelper-import-{tag}-{}.db", Uuid::new_v4()));
        let pool = init_db(&path).await.expect("init_db 应成功");
        (pool, path)
    }

    async fn cleanup(pool: SqlitePool, path: std::path::PathBuf) {
        pool.close().await;
        let _ = std::fs::remove_file(path);
    }

    fn sample_path() -> String {
        concat!(env!("CARGO_MANIFEST_DIR"), "/src/fixtures/sample_2026.md").to_string()
    }

    async fn task_count(pool: &SqlitePool) -> i64 {
        let (n,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM tasks")
            .fetch_one(pool)
            .await
            .unwrap();
        n
    }

    /// 全量导入合成样本：落库条数/待确认数与解析一致，项目按规则归并。
    #[tokio::test]
    async fn import_real_sample_into_db() {
        let (pool, path) = seeded_pool("full").await;
        let stats = import_md_file_impl(&pool, &sample_path(), false).await.unwrap();
        assert_eq!(stats.success, 15);
        assert_eq!(stats.needs_confirm, 7);
        assert_eq!(stats.ignored, 3);
        assert!(!stats.already_imported);

        assert_eq!(task_count(&pool).await, 10 + 22, "种子 10 + 导入 22");
        let (pending,): (i64,) =
            sqlx::query_as("SELECT COUNT(*) FROM tasks WHERE ai_parsed = 0")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(pending, 1 + 7, "种子 1 + 导入待确认 7");

        // 项目归并抽查：滨海初设/滨海施工图 → 滨海（种子项目），不重复建
        let (zh,): (i64,) =
            sqlx::query_as("SELECT COUNT(*) FROM projects WHERE name = '滨海'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(zh, 1);
        let (zh_tasks,): (i64,) = sqlx::query_as(
            "SELECT COUNT(*) FROM tasks t JOIN projects p ON p.id = t.project_id
             WHERE p.name = '滨海' AND t.phase IN ('初步设计', '施工图')",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(
            zh_tasks, 8,
            "初步设计 1（#滨海初设，别名归一为初步设计）\
             + 施工图 7（#滨海沿用 current_phase 2 条 + #滨海施工图 1 条 + 种子 4 条）"
        );

        // 收集箱存在且为 personal
        let (inbox,): (String,) =
            sqlx::query_as("SELECT type FROM projects WHERE name = '收集箱'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(inbox, "personal");

        // 导入状态已记录
        let status = import_status_impl(&pool).await.unwrap().unwrap();
        assert!(status.already_imported);
        assert_eq!(status.success, 15);
        assert_eq!(status.needs_confirm, 7);
        assert_eq!(status.ignored, 3);

        cleanup(pool, path).await;
    }
    /// Phase 5 · A 卡：导入任务 sort_order = 当前最小值 - 1000 逐条递减，
    /// 保持导入顺序且整体压在既有（种子 1000..=10000）任务之上。
    #[tokio::test]
    async fn import_assigns_descending_sort_order() {
        let (pool, path) = seeded_pool("sortorder").await;

        let md_path = std::env::temp_dir()
            .join(format!("workhelper-import-md-{}.md", Uuid::new_v4()));
        std::fs::write(
            &md_path,
            "2026.1.7\n- [ ] #滨海 导入一\n- [ ] #滨海 导入二\n- [ ] #滨海 导入三\n",
        )
        .unwrap();
        let stats = import_md_file_impl(&pool, md_path.to_str().unwrap(), false)
            .await
            .unwrap();
        assert_eq!(stats.success, 3);
        let _ = std::fs::remove_file(&md_path);

        let rows: Vec<(String, f64)> = sqlx::query_as(
            "SELECT title, sort_order FROM tasks WHERE source = 'import' ORDER BY sort_order DESC",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(
            rows.iter().map(|(t, _)| t.as_str()).collect::<Vec<_>>(),
            vec!["导入一", "导入二", "导入三"],
            "导入顺序应保持（先导入的靠上）"
        );
        assert_eq!(
            rows.iter().map(|(_, o)| *o).collect::<Vec<_>>(),
            vec![0.0, -1000.0, -2000.0],
            "种子最小值 1000 → 导入依次 0, -1000, -2000"
        );
        let (seed_min,): (f64,) =
            sqlx::query_as("SELECT MIN(sort_order) FROM tasks WHERE source != 'import'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(seed_min, 1000.0, "既有任务序号不应被动");

        cleanup(pool, path).await;
    }

    /// 幂等：二次导入直接返回"已导入过"，不重复写库；force 仅供测试重导。
    #[tokio::test]
    async fn import_is_idempotent() {

        let (pool, path) = seeded_pool("idem").await;
        let first = import_md_file_impl(&pool, &sample_path(), false).await.unwrap();
        assert!(!first.already_imported);
        let count_after_first = task_count(&pool).await;

        let second = import_md_file_impl(&pool, &sample_path(), false).await.unwrap();
        assert!(second.already_imported, "二次导入应直接返回已导入");
        assert_eq!(second.success, 0);
        assert_eq!(task_count(&pool).await, count_after_first, "不重复写库");

        let forced = import_md_file_impl(&pool, &sample_path(), true).await.unwrap();
        assert!(!forced.already_imported);
        assert_eq!(forced.success, 15);
        assert_eq!(task_count(&pool).await, count_after_first + 22, "force 才重导");

        cleanup(pool, path).await;
    }

    /// 卡 7：导入报告统计口径——成功/待确认实时统计 tasks 表（source='import' 按 ai_parsed），
    /// 与卡 6 导入结果一致；确认/忽略后数字即时变化且持久；忽略数取自导入快照。
    #[tokio::test]
    async fn import_report_live_stats() {
        let (pool, path) = seeded_pool("report").await;

        // 未导入 → None
        assert!(import_report_impl(&pool).await.unwrap().is_none());

        import_md_file_impl(&pool, &sample_path(), false).await.unwrap();
        let report = import_report_impl(&pool).await.unwrap().unwrap();
        assert_eq!(report.success, 15, "与卡 6 实际导入结果一致");
        assert_eq!(report.needs_confirm, 7);
        assert_eq!(report.ignored, 3);
        assert!(report.already_imported);
        // 实时口径不被种子任务（9 true / 1 false，source=manual）污染
        assert_eq!(report.success + report.needs_confirm, 22, "只统计导入任务");

        // 处理一条待确认（确认或忽略都是 ai_parsed → true）：成功 +1、待确认 -1
        let (pending_id,): (String,) = sqlx::query_as(
            "SELECT id FROM tasks WHERE source = 'import' AND ai_parsed = 0 LIMIT 1",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        sqlx::query("UPDATE tasks SET ai_parsed = 1 WHERE id = ?")
            .bind(&pending_id)
            .execute(&pool)
            .await
            .unwrap();
        let report = import_report_impl(&pool).await.unwrap().unwrap();
        assert_eq!(report.success, 16);
        assert_eq!(report.needs_confirm, 6);
        assert_eq!(report.ignored, 3, "忽略数固定为导入时快照");

        // 持久：关池重开后报告不变
        let db_file = path.clone();
        pool.close().await;
        let pool2 = init_db(&db_file).await.unwrap();
        let report = import_report_impl(&pool2).await.unwrap().unwrap();
        assert_eq!(report.success, 16);
        assert_eq!(report.needs_confirm, 6);

        cleanup(pool2, db_file).await;
    }
}


