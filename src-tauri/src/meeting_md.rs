//! 会议记录的 md 导出/导入（2026-08-10 需求：会议也要能在 Obsidian 里看、能从 md 导回）。
//! 导出为独立文件「会议记录.md」（任务导出文件同目录，零新配置）；
//! 格式与任务导出同风格（月份标题 `## YYYY.M`、日期行 `YYYY.M.D` 不补零），且可往返解析：
//!   会议行 `#会议 标题 [[双链]] #类型 #项目---参会人---`
//!   其后的非结构行 = 纪要（多行原样保留）
//! 导入宽松兼容历史 md 的 `#会议 [[...]]` 极简写法（无标题取双链去日期前缀；
//! 日期取上下文日期行，缺失时回退双链前导 YYYYMMDD；`*//...*` 尾巴收进纪要）。

use sqlx::SqlitePool;
use tauri::State;

use crate::meetings::{create_meeting_impl, list_meetings_impl, CreateMeetingInput, Meeting, MEETING_TYPES};

/// 导出文件名（任务导出文件同目录）
pub const MEETINGS_EXPORT_FILE: &str = "会议记录.md";

// ── 导出渲染（纯函数） ────────────────────────────────────────

/// "2026-01-05" → ("2026", "1", "5")（月份/日均去前导零；与 exporter 同规则）
fn split_date(date: &str) -> (String, String, String) {
    let mut it = date.split('-');
    let y = it.next().unwrap_or("").to_string();
    let m = it.next().unwrap_or("").trim_start_matches('0').to_string();
    let m = if m.is_empty() { "0".to_string() } else { m };
    let d = it.next().unwrap_or("").trim_start_matches('0').to_string();
    let d = if d.is_empty() { "0".to_string() } else { d };
    (y, m, d)
}

/// 会议行：`#会议 标题 [[双链]] #类型 #项目---参会人---`（类型"其他"/空项目/空双链省略）
fn meeting_line(m: &Meeting) -> String {
    let mut s = format!("#会议 {}", m.title);
    if !m.wiki_link.trim().is_empty() {
        s.push_str(&format!(" [[{}]]", m.wiki_link.trim()));
    }
    if m.r#type != "其他" {
        s.push_str(&format!(" #{}", m.r#type));
    }
    if let Some(p) = &m.project_name {
        s.push_str(&format!(" #{p}"));
    }
    for a in &m.attendees {
        s.push_str(&format!("---{a}---"));
    }
    s
}

/// 全量渲染：按日期升序，月份标题 → 日期行 → 会议行 + 纪要行。
pub fn render_meetings_markdown(meetings: &[Meeting]) -> String {
    let mut sorted: Vec<&Meeting> = meetings.iter().collect();
    sorted.sort_by(|a, b| a.date.cmp(&b.date).then(a.title.cmp(&b.title)));

    let mut out =
        String::from("> 本文件由工作助手自动生成（会议只读副本，改动不会回库；回库走设置页「导入会议 md」）。\n");
    let mut cur_month = String::new();
    let mut cur_date = String::new();
    for m in sorted {
        let (y, mo, d) = split_date(&m.date);
        let month = format!("{y}.{mo}");
        if month != cur_month {
            out.push_str(&format!("\n## {month}\n"));
            cur_month = month;
            cur_date.clear();
        }
        if m.date != cur_date {
            out.push_str(&format!("{y}.{mo}.{d}\n"));
            cur_date = m.date.clone();
        }
        out.push_str(&meeting_line(m));
        out.push('\n');
        if !m.notes.is_empty() {
            out.push_str(m.notes.trim_end());
            out.push('\n');
        }
    }
    out
}

// ── 导入解析（纯函数） ────────────────────────────────────────

/// 解析出来的一场会议（项目名保留原文，入库时按名匹配 projects）
#[derive(Debug, Clone, PartialEq)]
pub struct ParsedMeeting {
    pub title: String,
    pub date: String, // YYYY-MM-DD
    pub r#type: String,
    pub project_name: Option<String>,
    pub attendees: Vec<String>,
    pub notes: String,
    pub wiki_link: String,
}

/// 日期行 `2026.1.5`（不补零）→ Some("2026-01-05")；要求月日 1-2 位、范围合法
fn parse_date_line(line: &str) -> Option<String> {
    let mut it = line.split('.');
    let y: i32 = it.next()?.parse().ok()?;
    let m: u32 = it.next()?.parse().ok()?;
    let d: u32 = it.next()?.parse().ok()?;
    if it.next().is_some() || !(1..=12).contains(&m) || !(1..=31).contains(&d) || !(2000..=2100).contains(&y) {
        return None;
    }
    Some(format!("{y:04}-{m:02}-{d:02}"))
}

/// 双链前导日期兜底："20240513 工程设计二室 质量会" → Some("2024-05-13")
fn date_from_wiki_link(link: &str) -> Option<String> {
    let digits: String = link.chars().take(8).collect();
    if digits.len() != 8 || !digits.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    parse_date_line(&format!(
        "{}.{}.{}",
        &digits[0..4],
        digits[4..6].trim_start_matches('0'),
        digits[6..8].trim_start_matches('0')
    ))
}

/// 去掉行首的 checkbox 前缀（`- [ ]` `- [x]` `- [/]`）
fn strip_checkbox(line: &str) -> &str {
    let t = line.trim_start();
    for p in ["- [ ]", "- [x]", "- [X]", "- [/]"] {
        if let Some(rest) = t.strip_prefix(p) {
            return rest.trim_start();
        }
    }
    t
}

/// 提取全部 `---x---` 链，返回 (剩余文本, 链内容列表)
fn extract_remark_chains(text: &str) -> (String, Vec<String>) {
    let mut rest = String::new();
    let mut items = Vec::new();
    let mut s = text;
    loop {
        match s.find("---") {
            Some(i) => {
                let after = &s[i + 3..];
                match after.find("---") {
                    Some(j) => {
                        let item = after[..j].trim();
                        if !item.is_empty() {
                            items.push(item.to_string());
                        }
                        rest.push_str(&s[..i]);
                        s = &after[j + 3..];
                    }
                    None => {
                        rest.push_str(s);
                        break;
                    }
                }
            }
            None => {
                rest.push_str(s);
                break;
            }
        }
    }
    (rest, items)
}

/// 提取全部 `#tag`（中文/字母数字/下划线连排），返回 (剩余文本, tag 列表)
fn extract_tags(text: &str) -> (String, Vec<String>) {
    let mut rest = String::with_capacity(text.len());
    let mut tags = Vec::new();
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '#' {
            let mut tag = String::new();
            while let Some(&n) = chars.peek() {
                if n.is_alphanumeric() || n == '_' {
                    tag.push(n);
                    chars.next();
                } else {
                    break;
                }
            }
            if !tag.is_empty() {
                tags.push(tag);
                continue;
            }
        }
        rest.push(c);
    }
    (rest, tags)
}

/// 解析一行会议行（不含 #会议 则返回 None）。date_ctx 为当前上下文日期（YYYY-MM-DD）。
fn parse_meeting_line(line: &str, date_ctx: Option<&str>) -> Option<ParsedMeeting> {
    let body = strip_checkbox(line);
    if !body.contains("#会议") {
        return None;
    }

    // 双链（第一个 [[...]]）
    let (body, wiki_link) = match body.find("[[") {
        Some(i) => match body[i..].find("]]") {
            Some(j) => {
                let link = body[i + 2..i + j].trim().to_string();
                (format!("{}{}", &body[..i], &body[i + j + 2..]), link)
            }
            None => (body.to_string(), String::new()),
        },
        None => (body.to_string(), String::new()),
    };

    // `*//备注*` 尾巴（历史格式）→ 收进纪要
    let mut notes_parts: Vec<String> = Vec::new();
    let mut body = body;
    while let Some(i) = body.find("*//") {
        let after = &body[i + 3..];
        match after.find('*') {
            Some(j) => {
                let remark = after[..j].trim();
                if !remark.is_empty() {
                    notes_parts.push(remark.to_string());
                }
                body = format!("{}{}", &body[..i], &after[j + 1..]);
            }
            None => break,
        }
    }

    // ---参会人--- 链
    let (body, attendees) = extract_remark_chains(&body);

    // #tag：会议（标记，丢弃）/ 类型词表 / 其余候选项目名
    let (body, tags) = extract_tags(&body);
    let mut ty = "其他".to_string();
    let mut project_name: Option<String> = None;
    for t in tags {
        if t == "会议" {
            continue;
        }
        if MEETING_TYPES.contains(&t.as_str()) {
            ty = t;
        } else if project_name.is_none() {
            project_name = Some(t);
        }
    }

    // 剩余文本 = 标题（压缩空白）
    let title = body.split_whitespace().collect::<Vec<_>>().join(" ");
    let title = if title.is_empty() {
        // 无标题（历史极简写法）→ 双链去前导日期兜底
        let stripped = wiki_link
            .trim_start_matches(|c: char| c.is_ascii_digit())
            .trim_start()
            .to_string();
        if stripped.is_empty() {
            wiki_link.clone()
        } else {
            stripped
        }
    } else {
        title
    };

    // 日期：上下文日期行优先，回退双链前导 YYYYMMDD
    let date = date_ctx
        .map(|d| d.to_string())
        .or_else(|| date_from_wiki_link(&wiki_link))?;

    if title.is_empty() {
        return None;
    }
    Some(ParsedMeeting {
        title,
        date,
        r#type: ty,
        project_name,
        attendees,
        notes: notes_parts.join("\n"),
        wiki_link,
    })
}

/// 是否结构行（月份标题/日期行/会议行/任务行/生成的说明行）——纪要收集的终止条件
fn is_structural(line: &str) -> bool {
    let t = line.trim();
    t.starts_with('#')
        || t.starts_with("- [")
        || t.starts_with('>')
        || parse_date_line(t).is_some()
}

/// 解析整份 md：会议行 + 其后续非结构行（纪要）。无日期的会议行忽略。
pub fn parse_meetings_md(content: &str) -> Vec<ParsedMeeting> {
    let mut out: Vec<ParsedMeeting> = Vec::new();
    let mut date_ctx: Option<String> = None;
    let mut last_meeting: Option<usize> = None; // out 中最近一条会议的下标（纪要挂它）

    for raw in content.lines() {
        let line = raw.trim_end();
        let t = line.trim();
        if t.starts_with("## ") {
            last_meeting = None;
            continue;
        }
        if let Some(d) = parse_date_line(t) {
            date_ctx = Some(d);
            last_meeting = None;
            continue;
        }
        if let Some(m) = parse_meeting_line(t, date_ctx.as_deref()) {
            out.push(m);
            last_meeting = Some(out.len() - 1);
            continue;
        }
        // 纪要行：非空、非结构、紧跟会议行
        if !t.is_empty() && !is_structural(t) {
            if let Some(i) = last_meeting {
                if !out[i].notes.is_empty() {
                    out[i].notes.push('\n');
                }
                out[i].notes.push_str(t);
            }
        } else if t.starts_with("- [") || t.starts_with('#') {
            last_meeting = None; // 任务行/标题行切断纪要归属
        }
    }
    out
}

// ── 导入入库（去重幂等） ──────────────────────────────────────

#[derive(Debug, Clone, Copy, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeetingImportStats {
    /// 新增入库
    pub added: usize,
    /// 已存在跳过（wikiLink 非空按双链名；否则按 日期+标题）
    pub skipped: usize,
}

pub async fn import_meetings_md_impl(
    pool: &SqlitePool,
    content: &str,
) -> Result<MeetingImportStats, sqlx::Error> {
    let parsed = parse_meetings_md(content);
    let existing = list_meetings_impl(pool).await?;
    let mut links: std::collections::HashSet<String> = existing
        .iter()
        .map(|m| m.wiki_link.trim().to_string())
        .filter(|w| !w.is_empty())
        .collect();
    let mut date_titles: std::collections::HashSet<(String, String)> = existing
        .iter()
        .map(|m| (m.date.clone(), m.title.clone()))
        .collect();

    // 项目名 → id（导入时按名匹配；匹配不到则不带项目）
    let projects: Vec<(String, String)> =
        sqlx::query_as("SELECT id, name FROM projects").fetch_all(pool).await?;

    let mut stats = MeetingImportStats { added: 0, skipped: 0 };
    for m in parsed {
        let link = m.wiki_link.trim();
        let dup = if !link.is_empty() {
            links.contains(link)
        } else {
            date_titles.contains(&(m.date.clone(), m.title.clone()))
        };
        if dup {
            stats.skipped += 1;
            continue;
        }
        let project_id = m
            .project_name
            .as_deref()
            .and_then(|name| projects.iter().find(|(_, n)| n == name))
            .map(|(id, _)| id.clone());
        create_meeting_impl(
            pool,
            CreateMeetingInput {
                title: m.title.clone(),
                date: m.date.clone(),
                r#type: Some(m.r#type.clone()),
                project_id,
                attendees: Some(m.attendees.clone()),
                notes: Some(m.notes.clone()),
                wiki_link: if link.is_empty() {
                    None
                } else {
                    Some(link.to_string())
                },
            },
        )
        .await?;
        if !link.is_empty() {
            links.insert(link.to_string());
        }
        date_titles.insert((m.date, m.title));
        stats.added += 1;
    }
    Ok(stats)
}

// ── Tauri command ────────────────────────────────────────────

#[tauri::command]
pub async fn import_meetings_md(
    pool: State<'_, SqlitePool>,
    app: tauri::AppHandle,
    path: String,
) -> Result<MeetingImportStats, String> {
    let content = std::fs::read_to_string(&path).map_err(|e| format!("读取文件失败（{path}）：{e}"))?;
    let stats = import_meetings_md_impl(pool.inner(), &content)
        .await
        .map_err(|e| e.to_string())?;
    // 导入了新会议 → 刷新「会议记录.md」导出
    if stats.added > 0 {
        crate::exporter::export_after_write(pool.inner(), &app).await;
    }
    Ok(stats)
}

// ── 测试 ────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_db;
    use uuid::Uuid;

    fn meeting(title: &str, date: &str, wiki: &str) -> Meeting {
        Meeting {
            id: "m1".to_string(),
            title: title.to_string(),
            date: date.to_string(),
            r#type: "其他".to_string(),
            project_id: None,
            project_name: None,
            attendees: vec![],
            notes: String::new(),
            wiki_link: wiki.to_string(),
        }
    }

    #[test]
    fn render_groups_by_month_and_date() {
        let mut m1 = meeting("概算审查会", "2026-08-10", "20260810概算审查会");
        m1.r#type = "审查会".to_string();
        m1.project_name = Some("滨海".to_string());
        m1.attendees = vec!["张工".to_string(), "李工".to_string()];
        m1.notes = "接口里程待确认\n月底前提资".to_string();
        let m2 = meeting("周会", "2026-08-03", "");
        let md = render_meetings_markdown(&[m1, m2]);
        let expected = "> 本文件由工作助手自动生成（会议只读副本，改动不会回库；回库走设置页「导入会议 md」）。\n\
            \n## 2026.8\n\
            2026.8.3\n\
            #会议 周会\n\
            2026.8.10\n\
            #会议 概算审查会 [[20260810概算审查会]] #审查会 #滨海---张工------李工---\n\
            接口里程待确认\n\
            月底前提资\n";
        assert_eq!(md, expected);
    }

    #[test]
    fn parse_own_export_roundtrip() {
        let mut m1 = meeting("概算审查会", "2026-08-10", "20260810概算审查会");
        m1.r#type = "审查会".to_string();
        m1.project_name = Some("滨海".to_string());
        m1.attendees = vec!["张工".to_string()];
        m1.notes = "接口里程待确认".to_string();
        let m2 = meeting("周会", "2026-08-03", "");
        let md = render_meetings_markdown(&[m1, m2]);
        let parsed = parse_meetings_md(&md);
        assert_eq!(parsed.len(), 2);
        assert_eq!(
            parsed[0],
            ParsedMeeting {
                title: "周会".to_string(),
                date: "2026-08-03".to_string(),
                r#type: "其他".to_string(),
                project_name: None,
                attendees: vec![],
                notes: String::new(),
                wiki_link: String::new(),
            }
        );
        assert_eq!(
            parsed[1],
            ParsedMeeting {
                title: "概算审查会".to_string(),
                date: "2026-08-10".to_string(),
                r#type: "审查会".to_string(),
                project_name: Some("滨海".to_string()),
                attendees: vec!["张工".to_string()],
                notes: "接口里程待确认".to_string(),
                wiki_link: "20260810概算审查会".to_string(),
            }
        );
    }

    #[test]
    fn parse_historical_minimal_line() {
        // 历史格式：无标题、无日期行上下文 → 双链兜底标题与日期
        let parsed = parse_meetings_md("#会议 [[20240513 工程设计二室 质量会]]\n");
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].title, "工程设计二室 质量会");
        assert_eq!(parsed[0].date, "2024-05-13");
        assert_eq!(parsed[0].wiki_link, "20240513 工程设计二室 质量会");

        // 带备注尾巴 + 上下文日期 + checkbox 前缀
        let parsed2 = parse_meetings_md(
            "2025.2.24\n- [x] #会议 设计院经营会[[20250224经营会]]*//开了一天*\n- [ ] #滨海 普通任务\n",
        );
        assert_eq!(parsed2.len(), 1);
        assert_eq!(parsed2[0].title, "设计院经营会");
        assert_eq!(parsed2[0].date, "2025-02-24");
        assert_eq!(parsed2[0].notes, "开了一天");
    }

    #[test]
    fn parse_ignores_non_meeting_lines() {
        let md = "> 说明\n## 2026.1\n2026.1.5\n- [ ] #滨海施工图 画图纸 📅 2026-01-20\n[[独立双链行]]\n";
        assert_eq!(parse_meetings_md(md), vec![]);
    }

    #[tokio::test]
    async fn import_dedup_idempotent() {
        let path = std::env::temp_dir().join(format!("workhelper-mmd-{}.db", Uuid::new_v4()));
        let pool = init_db(&path).await.unwrap();
        let md = "## 2026.8\n2026.8.10\n#会议 概算审查会 [[20260810概算审查会]] #审查会 #滨海---张工---\n纪要一行\n";

        let s1 = import_meetings_md_impl(&pool, md).await.unwrap();
        assert_eq!((s1.added, s1.skipped), (1, 0));
        // 项目按名匹配上了种子项目「滨海」
        let list = list_meetings_impl(&pool).await.unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].project_name.as_deref(), Some("滨海"));
        assert_eq!(list[0].notes, "纪要一行");
        assert_eq!(list[0].attendees, vec!["张工".to_string()]);

        // 重复导入幂等：同双链名跳过
        let s2 = import_meetings_md_impl(&pool, md).await.unwrap();
        assert_eq!((s2.added, s2.skipped), (0, 1));

        // 无双链名的按 日期+标题 去重
        let md2 = "2026.8.3\n#会议 周会\n";
        let s3 = import_meetings_md_impl(&pool, md2).await.unwrap();
        assert_eq!((s3.added, s3.skipped), (1, 0));
        let s4 = import_meetings_md_impl(&pool, md2).await.unwrap();
        assert_eq!((s4.added, s4.skipped), (0, 1));

        pool.close().await;
        let _ = std::fs::remove_file(path);
    }
}
