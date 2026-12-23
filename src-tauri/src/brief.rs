//! 卡 8：今日速报（出站文本桥）。
//! 渲染为 Rust 侧纯函数，分组口径与前端 src/lib/today-groups.ts 完全一致：
//! 逾期(due < today) > 今日到期(due = today) > 高优先级 > 进行中，优先级靠前者先得；
//! 已完成仅 completedDate = 今天的计入（速报默认只取条数）；取消/普通待办不进速报。
//! 一致性由 tests::brief_fixture_matches_today_view 与
//! src/lib/brief-consistency.test.ts 用同一批 fixture 双边核对背书。

use sqlx::SqlitePool;
use tauri::State;

use crate::commands::{list_tasks_impl, Task, TaskFilter};
use crate::db;

/// settings 键：速报模板（未保存过时用默认模板）。
const TEMPLATE_KEY: &str = "brief_template";

/// 默认速报模板（占位符见 render_brief）。
pub const DEFAULT_TEMPLATE: &str = "【工作速报 {{date}}】\n🔴 逾期：\n{{overdue}}\n📅 今日到期：\n{{dueToday}}\n📝 进行中：\n{{inProgress}}\n✅ 今日完成 {{doneCount}} 项";

/// 逾期天数：due 到 today 的自然日差（均为 YYYY-MM-DD；未逾期返回 <= 0）。
fn overdue_days(due: &str, today: &str) -> i64 {
    let parse = |s: &str| chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d").ok();
    match (parse(due), parse(today)) {
        (Some(d), Some(t)) => (t - d).num_days(),
        _ => 0,
    }
}

/// 五个分组（与 today-groups.ts 的 TodayGroupKey 一一对应）。
#[derive(Default)]
struct BriefGroups<'a> {
    overdue: Vec<&'a Task>,
    due_today: Vec<&'a Task>,
    high_priority: Vec<&'a Task>,
    in_progress: Vec<&'a Task>,
    done_today: Vec<&'a Task>,
}

/// 组内排序，与 src/lib/task-helpers.ts sortTasks 同口径：
/// 未完成组——截止日升序（无截止日排后），同截止日按创建日倒序；
/// 已完成组——完成日倒序，同完成日按创建日倒序。
fn sort_active(tasks: &mut [&Task]) {
    tasks.sort_by(|a, b| match (&a.due_date, &b.due_date) {
        (None, None) => b.created_date.cmp(&a.created_date),
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (Some(_), None) => std::cmp::Ordering::Less,
        (Some(x), Some(y)) => x.cmp(y).then_with(|| b.created_date.cmp(&a.created_date)),
    });
}

fn sort_done(tasks: &mut [&Task]) {
    tasks.sort_by(|a, b| {
        let ca = a.completed_date.as_deref().unwrap_or("");
        let cb = b.completed_date.as_deref().unwrap_or("");
        cb.cmp(ca).then_with(|| b.created_date.cmp(&a.created_date))
    });
}

/// 今日分组（与 groupTodayTasks 同口径，空分组保留为空 Vec，由渲染层输出"无"）。
fn group_tasks<'a>(tasks: &'a [Task], today: &str) -> BriefGroups<'a> {
    let mut g = BriefGroups::default();
    for t in tasks {
        if t.status == "done" {
            if t.completed_date.as_deref() == Some(today) {
                g.done_today.push(t);
            }
            continue;
        }
        if t.status == "cancelled" {
            continue;
        }
        if t.due_date.as_deref().is_some_and(|d| d < today) {
            g.overdue.push(t);
        } else if t.due_date.as_deref() == Some(today) {
            g.due_today.push(t);
        } else if t.priority == "high" {
            g.high_priority.push(t);
        } else if t.status == "in_progress" {
            g.in_progress.push(t);
        }
    }
    sort_active(&mut g.overdue);
    sort_active(&mut g.due_today);
    sort_active(&mut g.high_priority);
    sort_active(&mut g.in_progress);
    sort_done(&mut g.done_today);
    g
}

/// 单组渲染为多行列表：`- 【项目名】标题`；逾期组追加`（逾期 N 天）`；空组 → "无"。
fn render_lines(tasks: &[&Task], today: &str, annotate_overdue: bool) -> String {
    if tasks.is_empty() {
        return "无".to_string();
    }
    tasks
        .iter()
        .map(|t| {
            let mut line = format!("- 【{}】{}", t.project_name, t.title);
            if annotate_overdue {
                if let Some(due) = &t.due_date {
                    line.push_str(&format!("（逾期 {} 天）", overdue_days(due, today)));
                }
            }
            line
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// 模板渲染（纯函数）。占位符：
/// `{{date}}` 今日日期；`{{overdue}}`/`{{dueToday}}`/`{{highPriority}}`/`{{inProgress}}`/`{{doneToday}}`
/// 各分组多行列表（空组 → "无"）；`{{doneCount}}` 今日完成条数。未知占位符原样保留。
pub fn render_brief(tasks: &[Task], today: &str, template: &str) -> String {
    let g = group_tasks(tasks, today);
    template
        .replace("{{date}}", today)
        .replace("{{overdue}}", &render_lines(&g.overdue, today, true))
        .replace("{{dueToday}}", &render_lines(&g.due_today, today, false))
        .replace(
            "{{highPriority}}",
            &render_lines(&g.high_priority, today, false),
        )
        .replace("{{inProgress}}", &render_lines(&g.in_progress, today, false))
        .replace("{{doneToday}}", &render_lines(&g.done_today, today, false))
        .replace("{{doneCount}}", &g.done_today.len().to_string())
}

// ── 纯逻辑（可单测，走库） ─────────────────────────────────────

/// 读模板：未保存过 → 默认模板。
pub async fn get_brief_template_impl(pool: &SqlitePool) -> Result<String, sqlx::Error> {
    Ok(db::get_setting(pool, TEMPLATE_KEY)
        .await?
        .unwrap_or_else(|| DEFAULT_TEMPLATE.to_string()))
}

pub async fn save_brief_template_impl(pool: &SqlitePool, template: &str) -> Result<(), sqlx::Error> {
    db::set_setting(pool, TEMPLATE_KEY, template).await
}

/// 生成今日速报：全量任务 + 本地今天 + settings 里的模板 → 纯文本。
pub async fn render_today_brief_impl(pool: &SqlitePool) -> Result<String, sqlx::Error> {
    let tasks = list_tasks_impl(pool, &TaskFilter::default()).await?;
    let template = get_brief_template_impl(pool).await?;
    Ok(render_brief(&tasks, &db::d(db::today()), &template))
}

// ── Tauri command 薄封装 ─────────────────────────────────────

#[tauri::command]
pub async fn get_brief_template(pool: State<'_, SqlitePool>) -> Result<String, String> {
    get_brief_template_impl(pool.inner())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn save_brief_template(
    pool: State<'_, SqlitePool>,
    template: String,
) -> Result<(), String> {
    save_brief_template_impl(pool.inner(), &template)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn render_today_brief(pool: State<'_, SqlitePool>) -> Result<String, String> {
    render_today_brief_impl(pool.inner())
        .await
        .map_err(|e| e.to_string())
}

/// 复制文本到系统剪贴板（Rust 侧 arboard，不依赖 webview 权限）。
#[tauri::command]
pub fn copy_text(text: String) -> Result<(), String> {
    let mut cb = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    cb.set_text(text).map_err(|e| e.to_string())
}

// ── 测试 ────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_db;
    use uuid::Uuid;

    /// 造任务：只填测试关心的字段，其余默认（与 brief-consistency.test.ts 的 makeTask 同款）。
    fn task(
        title: &str,
        status: &str,
        priority: &str,
        due: Option<&str>,
        completed: Option<&str>,
        created: &str,
    ) -> Task {
        Task {
            id: title.to_string(),
            title: title.to_string(),
            project_id: "p1".to_string(),
            project_name: "滨海".to_string(),
            project_color: "#1c7ed6".to_string(),
            phase: String::new(),
            action_type: "其他".to_string(),
            status: status.to_string(),
            priority: priority.to_string(),
            due_date: due.map(str::to_string),
            start_date: None,
            completed_date: completed.map(str::to_string),
            created_date: created.to_string(),
            description: String::new(),
            contacts: vec![],
            file_names: vec![],
            flow_template: String::new(),
            flow_step: 0,
            ai_parsed: true,
            blocked: false,
            blocked_reason: String::new(),
            sort_order: 0.0,
        }
    }

    const TODAY: &str = "2026-08-07";

    /// 共享 fixture：与 src/lib/brief-consistency.test.ts 完全同一批任务。
    /// 覆盖：分组优先级抢占（逾期的 high 只进逾期、今日到期压高优/进行中、
    /// 高压进行中）、排除项（昨日完成/取消/普通待办/未来到期）、组内排序。
    fn fixture() -> Vec<Task> {
        vec![
            task("逾期高优", "todo", "high", Some("2026-08-05"), None, "2026-08-01"),
            task("逾期普通", "in_progress", "medium", Some("2026-08-01"), None, "2026-08-01"),
            task("今日高优进行中", "in_progress", "high", Some(TODAY), None, "2026-08-03"),
            task("今日普通", "todo", "medium", Some(TODAY), None, "2026-08-01"),
            task("高优进行中", "in_progress", "high", None, None, "2026-08-02"),
            task("高优待办", "todo", "high", None, None, "2026-08-01"),
            task("进行中", "in_progress", "medium", None, None, "2026-08-01"),
            task("今日完成", "done", "medium", Some("2026-08-01"), Some(TODAY), "2026-08-01"),
            task("昨日完成", "done", "medium", None, Some("2026-08-06"), "2026-08-01"),
            task("取消今日", "cancelled", "medium", Some(TODAY), None, "2026-08-01"),
            task("普通待办", "todo", "medium", None, None, "2026-08-01"),
            task("未来到期", "todo", "medium", Some("2026-08-10"), None, "2026-08-01"),
        ]
    }

    fn titles<'a>(tasks: &[&'a Task]) -> Vec<&'a str> {
        tasks.iter().map(|t| t.title.as_str()).collect()
    }

    /// 分组归属与排序（与 today-groups.ts 双边核对的一侧）。
    #[test]
    fn brief_fixture_matches_today_view() {
        let tasks = fixture();
        let g = group_tasks(&tasks, TODAY);
        // 逾期优先于高优先级；组内截止日升序
        assert_eq!(titles(&g.overdue), ["逾期普通", "逾期高优"]);
        // 今日到期优先于高优/进行中；同截止按创建日倒序
        assert_eq!(titles(&g.due_today), ["今日高优进行中", "今日普通"]);
        // 高优先级优先于进行中；无截止按创建日倒序
        assert_eq!(titles(&g.high_priority), ["高优进行中", "高优待办"]);
        assert_eq!(titles(&g.in_progress), ["进行中"]);
        // 已完成只留今天完成的（due 逾期也不回未完成组）
        assert_eq!(titles(&g.done_today), ["今日完成"]);
    }

    /// 默认模板渲染：占位符替换、逾期天数、doneCount、空组"无"。
    #[test]
    fn render_default_template() {
        let out = render_brief(&fixture(), TODAY, DEFAULT_TEMPLATE);
        let expected = "【工作速报 2026-08-07】\n🔴 逾期：\n- 【滨海】逾期普通（逾期 6 天）\n- 【滨海】逾期高优（逾期 2 天）\n📅 今日到期：\n- 【滨海】今日高优进行中\n- 【滨海】今日普通\n📝 进行中：\n- 【滨海】进行中\n✅ 今日完成 1 项";
        assert_eq!(out, expected);
    }

    /// 空分组渲染为"无"；全部为空时 doneCount = 0。
    #[test]
    fn empty_groups_render_wu() {
        let out = render_brief(&[], TODAY, DEFAULT_TEMPLATE);
        assert_eq!(
            out,
            "【工作速报 2026-08-07】\n🔴 逾期：\n无\n📅 今日到期：\n无\n📝 进行中：\n无\n✅ 今日完成 0 项"
        );
    }

    /// 自定义模板：{{highPriority}}/{{doneToday}} 占位符生效，未知占位符原样保留。
    #[test]
    fn custom_template_placeholders() {
        let tpl = "{{date}}\n高优：\n{{highPriority}}\n完成：\n{{doneToday}}（{{doneCount}}）\n{{unknown}}";
        let out = render_brief(&fixture(), TODAY, tpl);
        let expected = "2026-08-07\n高优：\n- 【滨海】高优进行中\n- 【滨海】高优待办\n完成：\n- 【滨海】今日完成（1）\n{{unknown}}";
        assert_eq!(out, expected);
    }

    /// 逾期天数跨月/跨年不退化（对齐 today-groups.ts overdueDays）。
    #[test]
    fn overdue_days_calc() {
        assert_eq!(overdue_days("2026-08-05", TODAY), 2);
        assert_eq!(overdue_days("2026-08-07", TODAY), 0);
        assert_eq!(overdue_days("2026-07-31", TODAY), 7);
        assert_eq!(overdue_days("2025-12-31", "2026-01-01"), 1);
    }

    /// 临时库（含种子数据），UUID 命名避免并发冲突。
    async fn seeded_pool(tag: &str) -> (SqlitePool, std::path::PathBuf) {
        let path =
            std::env::temp_dir().join(format!("workhelper-brief-{tag}-{}.db", Uuid::new_v4()));
        let pool = init_db(&path).await.expect("init_db 应成功");
        (pool, path)
    }

    async fn cleanup(pool: SqlitePool, path: std::path::PathBuf) {
        pool.close().await;
        let _ = std::fs::remove_file(path);
    }

    /// 模板存取：未保存 → 默认模板；保存后重读生效；关池重开仍生效（持久）。
    #[tokio::test]
    async fn template_save_and_reload() {
        let (pool, path) = seeded_pool("tpl").await;

        // 未保存 → 默认模板
        assert_eq!(get_brief_template_impl(&pool).await.unwrap(), DEFAULT_TEMPLATE);

        // 保存自定义模板 → 重读生效
        let custom = "速报 {{date}}：逾期 {{overdue}}；完成 {{doneCount}} 项";
        save_brief_template_impl(&pool, custom).await.unwrap();
        assert_eq!(get_brief_template_impl(&pool).await.unwrap(), custom);

        // 生成速报走保存后的模板（种子有 3 条逾期）
        let brief = render_today_brief_impl(&pool).await.unwrap();
        assert!(brief.starts_with(&format!("速报 {}", db::d(db::today()))));
        assert!(brief.contains("【滨海】有线通信互提资料提站前站后（逾期 2 天）"));
        assert!(brief.contains("完成 0 项"), "种子无今日完成任务：{brief}");

        // 关池重开 → 模板仍在
        let db_file = path.clone();
        pool.close().await;
        let pool2 = init_db(&db_file).await.unwrap();
        assert_eq!(get_brief_template_impl(&pool2).await.unwrap(), custom);

        cleanup(pool2, db_file).await;
    }

    /// 默认模板渲染种子数据：分组条数与今日视图口径一致（3 逾期/2 今日到期/1 高优/0 进行中/0 完成）。
    #[tokio::test]
    async fn render_seed_with_default_template() {
        let (pool, path) = seeded_pool("seed").await;
        let brief = render_today_brief_impl(&pool).await.unwrap();
        let today = db::d(db::today());
        assert!(brief.starts_with(&format!("【工作速报 {today}】")));
        // 种子 3 条逾期均带逾期天数标注（2/5/1 天）
        assert!(brief.contains("（逾期 2 天）"));
        assert!(brief.contains("（逾期 5 天）"));
        assert!(brief.contains("（逾期 1 天）"));
        // 今日到期 2 条
        assert!(brief.contains("- 【滨海】站前专业联系单发出"));
        assert!(brief.contains("- 【西站枢纽】甲供材料清单核对"));
        // 高优组在默认模板外，但进行中组只有非高优 in_progress → 种子无 → "无"
        assert!(brief.contains("📝 进行中：\n无"));
        assert!(brief.contains("✅ 今日完成 0 项"));
        cleanup(pool, path).await;
    }
}
