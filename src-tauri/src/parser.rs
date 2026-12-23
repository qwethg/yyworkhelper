//! 卡 5：快速录入规则引擎（v4 4.3 第一层，无 AI 依赖，录入与卡 6 导入复用）。
//! 纯函数可单测：`today` 由调用方注入，日期词解析与系统时间解耦。
//!
//! `ParsedTask` 是录入解析的**中间格式**：未来 AI 增强（v4 4.3 第二层，卡 10）
//! 输出与本结构完全一致，确认弹窗一套 UI 两处复用，AI 结果直接替换规则引擎结果。

use chrono::{Datelike, Duration, NaiveDate};
use serde::{Deserialize, Serialize};

use crate::phase::strip_phase;

/// 出差草稿（快速录入识别到出差时随 ParsedTask 带出；确认弹窗可编辑/取消勾选）。
/// start_date 必填（无日期则不生成草稿）；end_date / location 提不出留 None。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TripDraft {
    /// 出差标题（任务标题剔除"出差"与地点句式；空 → 项目名，再无 → "出差"）
    pub title: String,
    /// 绝对开始日 YYYY-MM-DD
    pub start_date: String,
    /// 绝对结束日 YYYY-MM-DD；None = 单日/未结束
    pub end_date: Option<String>,
    /// 地点（"去XX出差"等句式提取；提不出 → None）
    pub location: Option<String>,
}

/// 录入解析中间格式（字段与 Task 对齐；未来 AI 输出同一结构，见模块注释）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedTask {
    /// 已知项目 → 项目名；未知项目 → 原样保留的片段（+ needs_confirm）；未识别 → None
    pub project_tag: Option<String>,
    /// 阶段（"项目名+阶段词"剥离而来）；None → 建任务时沿用项目 current_phase
    pub phase: Option<String>,
    /// 动作类型，词表未命中 → "其他"
    pub action_type: String,
    /// 剔除已识别片段后的剩余文本（保持可读，宁可保留原文）
    pub title: String,
    /// 绝对截止日 YYYY-MM-DD
    pub due_date: Option<String>,
    /// high / medium / low（默认 medium）
    pub priority: String,
    pub contacts: Vec<String>,
    /// 拿不准（未知项目）时置 true，确认弹窗高亮项目字段
    pub needs_confirm: bool,
    /// 出差草稿：文本含"出差"且解析出日期时生成；serde default 兼容无此字段的旧数据
    #[serde(default)]
    pub trip: Option<TripDraft>,
}

/// 规则引擎入口：一句话 → ParsedTask。
/// 按空白切段，逐段识别：优先级 > 日期 > 联系人 > 项目，其余段原样留在 title。
/// Phase 5 · C 卡：阶段词表（phase_words）与动作词表（action_words）改由调用方
/// 从 DB 词表注入（原写死常量，见 migration 0009）。
pub fn parse_quick_input(
    text: &str,
    known_projects: &[String],
    phase_words: &[String],
    action_words: &[String],
    today: NaiveDate,
) -> ParsedTask {
    let mut project_tag: Option<String> = None;
    let mut phase: Option<String> = None;
    let mut needs_confirm = false;
    let mut due_date: Option<NaiveDate> = None;
    // 出差日期区间（"10.9-10.12" / "9号到12号" 等整段区间表达；不作为截止日）
    let mut date_range: Option<(NaiveDate, NaiveDate)> = None;
    let mut priority = "medium";
    let mut contacts: Vec<String> = Vec::new();
    let mut title_parts: Vec<&str> = Vec::new();

    for seg in text.split_whitespace() {
        // 1. 优先级词（整段命中才算，避免误伤"加急处理"这类标题文本）
        if let Some(p) = parse_priority(seg) {
            priority = p;
            continue;
        }
        // 1.5 日期区间（先于单日识别：区间段不做截止日，留给出差草稿）
        if let Some((s, e)) = parse_date_range(seg, today) {
            date_range = Some((s, e));
            continue;
        }
        // 2. 日期词（"截止/前"等修饰词只影响语义不影响日期值，识别到即可）
        if let Some(d) = parse_date(seg, today) {
            due_date = Some(d);
            continue;
        }
        // 3. 联系人：找XX / 跟XX / @XX / XX确认（前后缀可叠加，如"找张工确认"）
        if let Some(c) = parse_contact(seg) {
            contacts.push(c);
            continue;
        }
        // 4. 项目：v4 4.1 阶段词剥离后匹配已知项目（只认第一个项目段）
        if project_tag.is_none() {
            let (name, ph) = strip_phase(seg, phase_words);
            // 别名归一（"初设"→"初步设计"）
            let ph = ph.map(|p| crate::phase::canonical_phase(&p));
            if !name.is_empty() && known_projects.iter().any(|p| p == &name) {
                project_tag = Some(name);
                phase = ph;
                continue;
            }
            if ph.is_some() && !name.is_empty() {
                // 带阶段词但不是已知项目 → 未知项目：原样保留 + 待确认
                project_tag = Some(seg.to_string());
                phase = ph;
                needs_confirm = true;
                continue;
            }
        }
        // 5. 未识别段原样进 title
        title_parts.push(seg);
    }

    let title = title_parts.join(" ");
    let action_type = match_action(&title, action_words);
    let due_date = due_date.map(|d| d.format("%Y-%m-%d").to_string());
    // 出差草稿：原文含"出差"（动作词命中或连写区间段内）且有日期依据（区间优先，否则单日）时生成
    let trip = if action_type == "出差" || text.contains("出差") {
        let range = date_range.map(|(s, e)| (s, Some(e)));
        let single = due_date
            .as_deref()
            .and_then(|d| NaiveDate::parse_from_str(d, "%Y-%m-%d").ok())
            .map(|d| (d, None));
        range.or(single).map(|(s, e)| TripDraft {
            title: trip_title(&title, project_tag.as_deref()),
            start_date: s.format("%Y-%m-%d").to_string(),
            end_date: e.map(|d| d.format("%Y-%m-%d").to_string()),
            location: extract_location(&title),
        })
    } else {
        None
    };
    ParsedTask {
        project_tag,
        phase,
        action_type,
        title,
        due_date,
        priority: priority.to_string(),
        contacts,
        needs_confirm,
        trip,
    }
}

/// 出差草稿标题：任务标题剔除"出差"与地点句式（去XX/到XX）；空 → 项目名 → "出差"。
fn trip_title(title: &str, project_tag: Option<&str>) -> String {
    let mut t = title.replace("出差", "");
    for pre in ["去", "到"] {
        if let Some(pos) = t.find(pre) {
            t = t[..pos].trim_end().to_string() + t[pos + pre.len()..].trim_start();
        }
    }
    let t = t.trim().to_string();
    if !t.is_empty() {
        t
    } else if let Some(p) = project_tag {
        p.to_string()
    } else {
        "出差".to_string()
    }
}

/// 地点句式：去XX出差 / 到XX出差（出差前）；出差去XX / 出差到XX（出差后）；
/// 兜底：同段紧贴"出差"的前缀作地点（"西北出差" → 西北；空格分隔后"出差"开头段不算）。
fn extract_location(title: &str) -> Option<String> {
    if let Some(pos) = title.find("出差") {
        let before = &title[..pos];
        for pre in ["去", "到"] {
            if let Some(p) = before.rfind(pre) {
                let loc = before[p + pre.len()..].trim();
                if !loc.is_empty() {
                    return Some(loc.to_string());
                }
            }
        }
        let after = &title[pos + "出差".len()..];
        for pre in ["去", "到"] {
            if let Some(rest) = after.trim_start().strip_prefix(pre) {
                let loc = rest.trim();
                if !loc.is_empty() {
                    return Some(loc.to_string());
                }
            }
        }
        // 兜底：出差不在段首（前面无空格）时，取同段前缀（"西北出差" → "西北"）
        if !before.is_empty() && !before.ends_with(char::is_whitespace) {
            if let Some(seg) = before.split_whitespace().last() {
                if !seg.is_empty() {
                    return Some(seg.to_string());
                }
            }
        }
    }
    None
}

/// 优先级词（v4 4.3）：整段精确命中。
fn parse_priority(seg: &str) -> Option<&'static str> {
    match seg {
        "高优先级" | "加急" | "急" | "⏫" => Some("high"),
        "低优先级" | "🔽" => Some("low"),
        _ => None,
    }
}

/// 联系人句式：剥前缀（找/跟/@）与后缀（确认），有剩余即联系人。
fn parse_contact(seg: &str) -> Option<String> {
    let mut rest = seg;
    let mut stripped = false;
    for pre in ["找", "跟", "@"] {
        if let Some(r) = rest.strip_prefix(pre) {
            rest = r;
            stripped = true;
            break;
        }
    }
    if let Some(r) = rest.strip_suffix("确认") {
        if !r.is_empty() {
            rest = r;
            stripped = true;
        }
    }
    if stripped && !rest.is_empty() {
        Some(rest.to_string())
    } else {
        None
    }
}

/// 动作类型：title 里最早出现的关键词命中，同位置取最长词；未命中 → "其他"。
/// `words` 为调用方注入的动作词表（DB 词表，含兜底"其他"——命中与否结果一致）。
fn match_action(title: &str, words: &[String]) -> String {
    let mut best: Option<(usize, &str)> = None;
    for w in words {
        if let Some(pos) = title.find(w.as_str()) {
            let better = match best {
                None => true,
                Some((bpos, bw)) => pos < bpos || (pos == bpos && w.len() > bw.len()),
            };
            if better {
                best = Some((pos, w));
            }
        }
    }
    best.map(|(_, w)| w).unwrap_or("其他").to_string()
}

/// 日期词：今天/明天/后天/周X/星期X/下周X/M月D日/M月D号/M.D，尾部修饰词先剥离。
fn parse_date(seg: &str, today: NaiveDate) -> Option<NaiveDate> {
    let mut s = seg;
    for suf in ["截止", "之前", "前"] {
        if let Some(r) = s.strip_suffix(suf) {
            s = r;
            break;
        }
    }
    match s {
        "今天" => return Some(today),
        "明天" => return Some(today + Duration::days(1)),
        "后天" => return Some(today + Duration::days(2)),
        _ => {}
    }

    let weekday = |w: &str| -> Option<u32> {
        match w {
            "一" => Some(1),
            "二" => Some(2),
            "三" => Some(3),
            "四" => Some(4),
            "五" => Some(5),
            "六" => Some(6),
            "日" | "天" => Some(7),
            _ => None,
        }
    };
    let cur = today.weekday().num_days_from_monday(); // 周一 = 0

    // 下周X / 下星期X：下一周（周一起算）的第 X 天
    for pre in ["下星期", "下周"] {
        if let Some(r) = s.strip_prefix(pre) {
            let n = weekday(r)?;
            return Some(today + Duration::days(((7 - cur) + (n - 1)) as i64));
        }
    }
    // 周X / 星期X：本周内即将到来的那天（当天即今天，已过则取下周）
    for pre in ["星期", "周"] {
        if let Some(r) = s.strip_prefix(pre) {
            let n = weekday(r)?;
            let diff = (n - 1 + 7 - cur) % 7;
            return Some(today + Duration::days(diff as i64));
        }
    }

    // M月D日 / M月D号
    if let Some((m, d)) = parse_cn_md(s) {
        return resolve_year(m, d, today);
    }
    // M.D
    if let Some((m, d)) = parse_dot_md(s) {
        return resolve_year(m, d, today);
    }
    None
}

fn parse_cn_md(s: &str) -> Option<(u32, u32)> {
    let (m, rest) = s.split_once('月')?;
    let d = rest.strip_suffix('日').or_else(|| rest.strip_suffix('号'))?;
    let m: u32 = m.parse().ok()?;
    let d: u32 = d.parse().ok()?;
    Some((m, d))
}

fn parse_dot_md(s: &str) -> Option<(u32, u32)> {
    let (m, d) = s.split_once('.')?;
    if m.is_empty() || d.is_empty() || !m.bytes().all(|b| b.is_ascii_digit()) || !d.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    Some((m.parse().ok()?, d.parse().ok()?))
}

/// 区间端点：(显式月, 日)。支持 M.D / M月D日/号（带月）与 D日/D号/纯数字（仅日）。
fn parse_range_endpoint(s: &str) -> Option<(Option<u32>, u32)> {
    if let Some((m, d)) = parse_dot_md(s) {
        return Some((Some(m), d));
    }
    if let Some((m, d)) = parse_cn_md(s) {
        return Some((Some(m), d));
    }
    let d = s.strip_suffix('日').or_else(|| s.strip_suffix('号')).unwrap_or(s);
    if !d.is_empty() && d.bytes().all(|b| b.is_ascii_digit()) {
        return Some((None, d.parse().ok()?));
    }
    None
}

/// 月可溢出的日期构造（month=13 → 次年 1 月；month=0 → 上年 12 月）；非法日 → None。
fn ymd_rollover(year: i32, month: i32, day: u32) -> Option<NaiveDate> {
    let total = year * 12 + (month - 1);
    NaiveDate::from_ymd_opt(total.div_euclid(12), (total.rem_euclid(12) + 1) as u32, day)
}

/// 日期区间整段识别："10.9-10.12" / "10.9~12" / "9号到12号" / "9-12号出差" 等。
/// 缺省月随另一端；两端都缺月时锚定本月（已过则下月），起日大于止日则起日退一个月。
fn parse_date_range(seg: &str, today: NaiveDate) -> Option<(NaiveDate, NaiveDate)> {
    // 连写场景剥离"出差"（"9-12号出差" / "出差9-12号"），动作识别由原文兜底
    let seg = seg.strip_suffix("出差").unwrap_or(seg);
    let seg = seg.strip_prefix("出差").unwrap_or(seg);
    for sep in ["到", "至", "~", "-", "—"] {
        let Some((a, b)) = seg.split_once(sep) else { continue };
        if a.is_empty() || b.is_empty() {
            continue;
        }
        let (ma, da) = parse_range_endpoint(a)?;
        let (mb, db) = parse_range_endpoint(b)?;
        return match (ma, mb) {
            (Some(m1), Some(m2)) => {
                let start = resolve_year(m1, da, today)?;
                let end = resolve_year(m2, db, today)?;
                Some((start, end))
            }
            (Some(m), None) => {
                let start = resolve_year(m, da, today)?;
                let mut end = resolve_year(m, db, today)?;
                if end < start {
                    end = ymd_rollover(start.year(), start.month() as i32 + 1, db)?;
                }
                Some((start, end))
            }
            (None, Some(m)) => {
                let end = resolve_year(m, db, today)?;
                let mut start = resolve_year(m, da, today)?;
                if start > end {
                    start = ymd_rollover(end.year(), end.month() as i32 - 1, da)?;
                }
                Some((start, end))
            }
            (None, None) => {
                let mut end = NaiveDate::from_ymd_opt(today.year(), today.month(), db)?;
                if end < today {
                    end = ymd_rollover(today.year(), today.month() as i32 + 1, db)?;
                }
                let mut start = NaiveDate::from_ymd_opt(end.year(), end.month(), da)?;
                if start > end {
                    start = ymd_rollover(end.year(), end.month() as i32 - 1, da)?;
                }
                Some((start, end))
            }
        };
    }
    None
}

/// 月日 → 绝对日期：今年已过的取明年；非法日期（如 2 月 30 日）不识别。
fn resolve_year(month: u32, day: u32, today: NaiveDate) -> Option<NaiveDate> {
    let this_year = NaiveDate::from_ymd_opt(today.year(), month, day)?;
    if this_year >= today {
        Some(this_year)
    } else {
        NaiveDate::from_ymd_opt(today.year() + 1, month, day)
    }
}

/// 从一行原文独立提取出差草稿（AI 路径兜底用：AI 不返回 trip 字段，
/// 对含"出差"的原文行复用规则侧的区间/单日日期与地点句式提取）。
/// 与 parse_quick_input 的出差草稿口径一致：无"出差"或无日期依据 → None。
pub fn extract_trip_draft(text: &str, today: NaiveDate) -> Option<TripDraft> {
    if !text.contains("出差") {
        return None;
    }
    let mut range: Option<(NaiveDate, NaiveDate)> = None;
    let mut single: Option<NaiveDate> = None;
    let mut title_parts: Vec<&str> = Vec::new();
    for seg in text.split_whitespace() {
        if let Some(r) = parse_date_range(seg, today) {
            range = Some(r);
            continue;
        }
        if let Some(d) = parse_date(seg, today) {
            single = Some(d);
            continue;
        }
        title_parts.push(seg);
    }
    let (s, e) = match (range, single) {
        (Some((s, e)), _) => (s, Some(e)),
        (None, Some(d)) => (d, None),
        (None, None) => return None,
    };
    let title = title_parts.join(" ");
    Some(TripDraft {
        title: trip_title(&title, None),
        start_date: s.format("%Y-%m-%d").to_string(),
        end_date: e.map(|d| d.format("%Y-%m-%d").to_string()),
        location: extract_location(&title),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 固定基准日：2026-08-05 是周三（已核实）。
    fn today() -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, 8, 5).unwrap()
    }

    fn known() -> Vec<String> {
        vec!["滨海".to_string(), "西站枢纽".to_string(), "个人项目".to_string()]
    }

    /// 测试词表：原内置 PHASE_WORDS / ACTION_WORDS（Phase 5 · C 卡后由 DB 注入）。
    fn phase_words() -> Vec<String> {
        ["可研", "初步设计", "初设", "施工图", "施工配合", "验收", "清概", "归档"]
            .iter()
            .map(|s| s.to_string())
            .collect()
    }

    fn action_words() -> Vec<String> {
        ["素材", "概算", "互提", "图纸", "审查回复", "联系单", "变更", "会议", "出差", "报销", "甲供"]
            .iter()
            .map(|s| s.to_string())
            .collect()
    }

    fn parse(text: &str) -> ParsedTask {
        parse_quick_input(text, &known(), &phase_words(), &action_words(), today())
    }

    // ── 基准用例（卡 5 验收）：逐字段断言 ─────────────────────

    #[test]
    fn benchmark_case_all_fields() {
        let p = parse("滨海施工图 有线通信互提资料 提站前站后 找张工确认 明天截止 高优先级");
        assert_eq!(p.project_tag.as_deref(), Some("滨海"));
        assert_eq!(p.phase.as_deref(), Some("施工图"));
        assert_eq!(p.action_type, "互提");
        assert_eq!(p.contacts, vec!["张工".to_string()]);
        assert_eq!(p.due_date.as_deref(), Some("2026-08-06"), "明天 = 基准日 +1");
        assert_eq!(p.priority, "high");
        assert!(!p.needs_confirm);
        // 已识别段全部剔除，剩余标题保持可读
        assert_eq!(p.title, "有线通信互提资料 提站前站后");
    }

    // ── 日期词全家族 ─────────────────────────────────────────

    fn due_of(seg: &str) -> Option<String> {
        parse(seg).due_date
    }

    #[test]
    fn date_relative_words() {
        assert_eq!(due_of("今天").as_deref(), Some("2026-08-05"));
        assert_eq!(due_of("明天").as_deref(), Some("2026-08-06"));
        assert_eq!(due_of("后天").as_deref(), Some("2026-08-07"));
    }

    #[test]
    fn date_weekday_words() {
        // 基准日周三：周五 = 本周五 08-07；周一已过 → 下周一 08-10；周三即今天
        assert_eq!(due_of("周五").as_deref(), Some("2026-08-07"));
        assert_eq!(due_of("星期一").as_deref(), Some("2026-08-10"));
        assert_eq!(due_of("周三").as_deref(), Some("2026-08-05"));
        assert_eq!(due_of("周日").as_deref(), Some("2026-08-09"));
        // 下周三 = 08-12；下周一 = 08-10
        assert_eq!(due_of("下周三").as_deref(), Some("2026-08-12"));
        assert_eq!(due_of("下星期一").as_deref(), Some("2026-08-10"));
    }

    #[test]
    fn date_md_words() {
        assert_eq!(due_of("8月10日").as_deref(), Some("2026-08-10"));
        assert_eq!(due_of("8.10").as_deref(), Some("2026-08-10"));
        assert_eq!(due_of("12月3号").as_deref(), Some("2026-12-03"));
        // 今年已过 → 取明年
        assert_eq!(due_of("1月1日").as_deref(), Some("2027-01-01"));
        assert_eq!(due_of("8.1").as_deref(), Some("2027-08-01"));
        // 非法日期不识别（留在 title）
        assert_eq!(due_of("2月30日"), None);
    }

    #[test]
    fn date_modifiers_do_not_change_value() {
        // "截止/前/之前"只影响语义不影响日期值
        assert_eq!(due_of("明天截止").as_deref(), Some("2026-08-06"));
        assert_eq!(due_of("周五前").as_deref(), Some("2026-08-07"));
        assert_eq!(due_of("8月10日之前").as_deref(), Some("2026-08-10"));
    }

    // ── 优先级词 ─────────────────────────────────────────────

    fn priority_of(seg: &str) -> String {
        parse(seg).priority
    }

    #[test]
    fn priority_words() {
        assert_eq!(priority_of("高优先级"), "high");
        assert_eq!(priority_of("加急"), "high");
        assert_eq!(priority_of("急"), "high");
        assert_eq!(priority_of("⏫"), "high");
        assert_eq!(priority_of("低优先级"), "low");
        assert_eq!(priority_of("🔽"), "low");
        assert_eq!(priority_of("普通任务"), "medium", "默认 medium");
        // 非整段命中不算优先级，留在 title
        let p = parse("加急处理一下");
        assert_eq!(p.priority, "medium");
        assert_eq!(p.title, "加急处理一下");
    }

    // ── 联系人句式 ───────────────────────────────────────────

    #[test]
    fn contact_patterns() {
        assert_eq!(parse("找张工").contacts, vec!["张工".to_string()]);
        assert_eq!(parse("跟李工").contacts, vec!["李工".to_string()]);
        assert_eq!(parse("张工确认").contacts, vec!["张工".to_string()]);
        assert_eq!(parse("@王工").contacts, vec!["王工".to_string()]);
        // 前后缀叠加
        assert_eq!(parse("找张工确认").contacts, vec!["张工".to_string()]);
        // 多联系人
        assert_eq!(
            parse("找张工 跟李工 对口径").contacts,
            vec!["张工".to_string(), "李工".to_string()]
        );
        // 裸词不误判
        assert!(parse("确认").contacts.is_empty());
        assert!(parse("找").contacts.is_empty());
    }

    // ── 动作类型词表 ─────────────────────────────────────────

    #[test]
    fn action_words_hit_and_miss() {
        assert_eq!(parse("整理可研素材").action_type, "素材");
        assert_eq!(parse("有线通信互提资料").action_type, "互提");
        assert_eq!(parse("回复概算审查意见").action_type, "概算", "取最早出现的关键词");
        assert_eq!(parse("提交联系单").action_type, "联系单");
        assert_eq!(parse("甲供材料清单").action_type, "甲供");
        assert_eq!(parse("随便写点什么").action_type, "其他", "未命中 → 其他");
        // 动作词只命中不剔除，原文保留在 title
        assert_eq!(parse("有线通信互提资料").title, "有线通信互提资料");
    }

    #[test]
    fn action_words_injected_from_db() {
        // Phase 5 · C 卡：词表由调用方注入——自定义动作词（如"跑腿"）同样命中
        let mut words = action_words();
        words.push("跑腿".to_string());
        let p = parse_quick_input("帮忙跑腿取快递", &known(), &phase_words(), &words, today());
        assert_eq!(p.action_type, "跑腿");
        // 空词表 → 一律"其他"
        let p2 = parse_quick_input("整理可研素材", &known(), &phase_words(), &[], today());
        assert_eq!(p2.action_type, "其他");
    }

    // ── 项目识别 ─────────────────────────────────────────────

    #[test]
    fn known_project_with_and_without_phase() {
        let p = parse("滨海施工图 复核图纸");
        assert_eq!(p.project_tag.as_deref(), Some("滨海"));
        assert_eq!(p.phase.as_deref(), Some("施工图"));
        assert!(!p.needs_confirm);

        // 无阶段词的已知项目：阶段留空，建任务时沿用项目 current_phase
        let p2 = parse("滨海 复核图纸");
        assert_eq!(p2.project_tag.as_deref(), Some("滨海"));
        assert_eq!(p2.phase, None);
        assert!(!p2.needs_confirm);
    }

    #[test]
    fn unknown_project_needs_confirm() {
        let p = parse("新线施工图 提资料");
        assert_eq!(p.project_tag.as_deref(), Some("新线施工图"), "未知项目原样保留");
        assert_eq!(p.phase.as_deref(), Some("施工图"));
        assert!(p.needs_confirm);

        // 完全没识别出项目：projectTag 为空，由前端兜底收集箱
        let p2 = parse("随便记一笔");
        assert_eq!(p2.project_tag, None);
        assert!(!p2.needs_confirm);
        assert_eq!(p2.title, "随便记一笔");
    }

    // ── title 剔除合理性 ─────────────────────────────────────

    #[test]
    fn title_keeps_unrecognized_text_readable() {
        // 无空格连写时整体视为一段，不切稀碎
        let p = parse("滨海施工图 站前站后互提口径复核");
        assert_eq!(p.title, "站前站后互提口径复核");
        assert_eq!(p.action_type, "互提");
    }

    // ── 出差草稿（区间日期 + 地点提取） ───────────────────────

    #[test]
    fn trip_draft_dot_range() {
        // 基准日 2026-08-05："10.9-10.12" 区间 → 草稿起止；区间段不进任务标题/截止日
        let p = parse("滨海 10.9-10.12 出差踏勘");
        assert_eq!(p.action_type, "出差");
        assert_eq!(p.title, "出差踏勘");
        assert_eq!(p.due_date, None);
        let t = p.trip.expect("应生成出差草稿");
        assert_eq!(t.start_date, "2026-10-09");
        assert_eq!(t.end_date.as_deref(), Some("2026-10-12"));
        assert_eq!(t.title, "踏勘");
        assert_eq!(t.location, None);
    }

    #[test]
    fn trip_draft_cn_range_variants() {
        // "9号到12号"：缺月锚定本月（8 月，未过）
        let t = parse("9号到12号 去西城出差").trip.expect("应生成草稿");
        assert_eq!(t.start_date, "2026-08-09");
        assert_eq!(t.end_date.as_deref(), Some("2026-08-12"));
        assert_eq!(t.location.as_deref(), Some("西城"), "去XX出差 提取地点");

        // "9-12号出差"：纯数字起端 + 号字止端
        let t2 = parse("9-12号出差").trip.expect("应生成草稿");
        assert_eq!(t2.start_date, "2026-08-09");
        assert_eq!(t2.end_date.as_deref(), Some("2026-08-12"));
        assert_eq!(t2.title, "出差", "无标题无项目 → 兜底");

        // "出差到广州"：出差后地点句式
        let t3 = parse("10.9-10.12 出差到广州").trip.expect("应生成草稿");
        assert_eq!(t3.location.as_deref(), Some("广州"));
    }

    #[test]
    fn trip_draft_month_rollover() {
        // 基准 2026-08-05："9.28-3" 止端缺月随起端 9 月，止日 < 起日 → 止端滚到 10 月
        let t = parse("9.28-3 出差").trip.expect("应生成草稿");
        assert_eq!(t.start_date, "2026-09-28");
        assert_eq!(t.end_date.as_deref(), Some("2026-10-03"));
    }

    #[test]
    fn trip_draft_user_report_case() {
        // 实测回归："10.9-10.12 北环2026项目 西北出差"——项目段含数字、地点无介词（同段紧贴出差）
        let p = parse("10.9-10.12 北环2026项目 西北出差");
        assert_eq!(p.action_type, "出差");
        let t = p.trip.expect("应生成出差草稿");
        assert_eq!(t.start_date, "2026-10-09");
        assert_eq!(t.end_date.as_deref(), Some("2026-10-12"));
        assert_eq!(t.location.as_deref(), Some("西北"), "同段紧贴出差的前缀作地点");
        assert_eq!(t.title, "北环2026项目 西北");
    }

    #[test]
    fn trip_draft_single_date_and_absence() {
        // 单日："明天出差" → 用单日做起始，无结束日（任务截止日保留原值）
        let p = parse("明天 去滨海出差");
        assert_eq!(p.due_date.as_deref(), Some("2026-08-06"));
        let t = p.trip.expect("应生成草稿");
        assert_eq!(t.start_date, "2026-08-06");
        assert_eq!(t.end_date, None);
        assert_eq!(t.location.as_deref(), Some("滨海"));
        assert_eq!(t.title, "滨海", "标题剔地点后为空 → 回落项目名");

        // 无日期 → 不生成草稿
        assert!(parse("出差事宜待定").trip.is_none());
        // 非出差文本即使带区间也不生成草稿（区间段仍不进标题）
        let p2 = parse("10.9-10.12 整理资料");
        assert!(p2.trip.is_none());
        assert_eq!(p2.title, "整理资料");
    }
}
