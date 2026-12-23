//! P2.5 卡 4：md 单向导出（v4 红线第 1 条：SQLite 唯一真源，md 只写不回读、不回库）。
//! 每次写操作（create/update/complete/delete task、create project）后整体重生成单文件。
//! 格式契约对齐《Obsidian工作记录格式规范_SKILL.md》（tasksPluginEmoji）：
//! 月份标题 `## YYYY.M`、日期行 `YYYY.M.D`（均不补零）、emoji 日期一律 `YYYY-MM-DD`、
//! 顺序 `描述/备注 ⏫ 📅 🛫 ➕ ✅`、联系人/备注 `---...---` 链、进行中 `- [/]`。

use sqlx::SqlitePool;
use tauri::{AppHandle, Emitter, State};

use crate::commands::{list_tasks_impl, Task, TaskFilter};
use crate::db;

/// settings 表键：导出目标文件完整路径（Obsidian vault 内）；未配置/空串 = 静默跳过
pub(crate) const EXPORT_PATH_KEY: &str = "export_path";

/// "2026-01-05" → ("2026", "1", "5")（月份/日均去前导零）
fn split_date(date: &str) -> (String, String, String) {
    let mut it = date.split('-');
    let y = it.next().unwrap_or("").to_string();
    let m = it.next().unwrap_or("").trim_start_matches('0').to_string();
    let m = if m.is_empty() { "0".to_string() } else { m };
    let d = it.next().unwrap_or("").trim_start_matches('0').to_string();
    let d = if d.is_empty() { "0".to_string() } else { d };
    (y, m, d)
}

/// 月份标题 `## 2026.7`
fn month_header(date: &str) -> String {
    let (y, m, _) = split_date(date);
    format!("{y}.{m}")
}

/// 日期行 `2026.7.20`（不补零）
fn date_line(date: &str) -> String {
    let (y, m, d) = split_date(date);
    format!("{y}.{m}.{d}")
}

/// 单条任务行：`- [ ] #标签 标题---备注--- ⏫ 📅 🛫 ➕ ✅`
fn task_line(t: &Task) -> String {
    let checkbox = match t.status.as_str() {
        "done" | "cancelled" => "- [x]",
        "in_progress" => "- [/]",
        _ => "- [ ]",
    };
    // 标签 = 项目名 + 阶段（与 4.1 剥离规则互逆，如 #滨海施工图）
    let tag = format!("#{}{}", t.project_name, t.phase);

    // `---` 备注链：联系人 → 阻塞标记 → 备注原文（换行压平，防破坏行结构）
    let mut remarks = String::new();
    for c in &t.contacts {
        remarks.push_str(&format!("---{c}---"));
    }
    if t.blocked && (t.status == "todo" || t.status == "in_progress") {
        if t.blocked_reason.is_empty() {
            remarks.push_str("---阻塞中---");
        } else {
            remarks.push_str(&format!("---阻塞中：{}---", t.blocked_reason));
        }
    }
    if !t.description.is_empty() {
        remarks.push_str(&format!("---{}---", t.description.replace('\n', " ")));
    }

    // emoji 尾：优先级 → 📅 → 🛫 → ➕ → ✅/❌
    let mut tail = String::new();
    match t.priority.as_str() {
        "high" => tail.push_str(" ⏫"),
        "low" => tail.push_str(" 🔽"),
        _ => {} // medium = 默认无标记（与用户既有习惯一致）
    }
    if let Some(due) = &t.due_date {
        tail.push_str(&format!(" 📅 {due}"));
    }
    if let Some(start) = &t.start_date {
        tail.push_str(&format!(" 🛫 {start}"));
    }
    tail.push_str(&format!(" ➕ {}", t.created_date));
    match t.status.as_str() {
        "done" => {
            if let Some(c) = &t.completed_date {
                tail.push_str(&format!(" ✅ {c}"));
            }
        }
        "cancelled" => {
            if let Some(c) = &t.completed_date {
                tail.push_str(&format!(" ❌ {c}"));
            }
        }
        _ => {}
    }

    format!("{checkbox} {tag} {}{remarks}{tail}", t.title)
}

/// 全量渲染：按 created_date 升序，月份标题 → 日期行 → 任务行。
pub async fn render_markdown(pool: &SqlitePool) -> Result<String, sqlx::Error> {
    let mut tasks = list_tasks_impl(pool, &TaskFilter::default()).await?;
    tasks.sort_by(|a, b| a.created_date.cmp(&b.created_date).then(a.title.cmp(&b.title)));

    let mut out =
        String::from("> 本文件由工作助手自动生成（Obsidian 只读副本，改动不会回库）。\n");
    let mut cur_month = String::new();
    let mut cur_date = String::new();
    for t in &tasks {
        let month = month_header(&t.created_date);
        if month != cur_month {
            out.push_str(&format!("\n## {month}\n"));
            cur_month = month;
            cur_date.clear();
        }
        if t.created_date != cur_date {
            out.push_str(&format!("{}\n", date_line(&t.created_date)));
            cur_date = t.created_date.clone();
        }
        out.push_str(&task_line(t));
        out.push('\n');
    }
    Ok(out)
}

/// 执行一次导出：Ok(Some(写入路径))；未配置/空路径 → Ok(None) 静默跳过。
/// 任务导出成功后，同目录追加生成「会议记录.md」（会议只读副本，格式见 meeting_md.rs）。
pub async fn export_now(pool: &SqlitePool) -> Result<Option<String>, String> {
    let path = db::get_setting(pool, EXPORT_PATH_KEY)
        .await
        .map_err(|e| e.to_string())?
        .unwrap_or_default()
        .trim()
        .to_string();
    if path.is_empty() {
        return Ok(None);
    }
    let md = render_markdown(pool).await.map_err(|e| e.to_string())?;
    if let Some(parent) = std::path::Path::new(&path).parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建导出目录失败：{e}"))?;
    }
    std::fs::write(&path, md).map_err(|e| format!("写入导出文件失败（{path}）：{e}"))?;

    // 会议记录：同目录独立文件（零新配置）
    let meetings = crate::meetings::list_meetings_impl(pool)
        .await
        .map_err(|e| e.to_string())?;
    let mmd = crate::meeting_md::render_meetings_markdown(&meetings);
    let mpath = std::path::Path::new(&path)
        .parent()
        .unwrap_or_else(|| std::path::Path::new(""))
        .join(crate::meeting_md::MEETINGS_EXPORT_FILE);
    std::fs::write(&mpath, mmd)
        .map_err(|e| format!("写入会议导出文件失败（{}）：{e}", mpath.display()))?;
    Ok(Some(path))
}

/// 写操作后触发：失败仅记日志 + 发 export:error 事件（前端记 store.error），不阻断任何操作。
pub async fn export_after_write(pool: &SqlitePool, app: &AppHandle) {
    if let Err(e) = export_now(pool).await {
        eprintln!("md 导出失败：{e}");
        let _ = app.emit("export:error", format!("md 导出失败：{e}"));
    }
}

// ── Tauri command ────────────────────────────────────────────

/// 读导出路径（未配置 → None）。
#[tauri::command]
pub async fn get_export_path(pool: State<'_, SqlitePool>) -> Result<Option<String>, String> {
    db::get_setting(pool.inner(), EXPORT_PATH_KEY)
        .await
        .map_err(|e| e.to_string())
}

/// 保存导出路径（空串 = 清除，导出静默暂停）；保存后立即重生成一次。
#[tauri::command]
pub async fn set_export_path(
    pool: State<'_, SqlitePool>,
    app: AppHandle,
    path: String,
) -> Result<(), String> {
    db::set_setting(pool.inner(), EXPORT_PATH_KEY, path.trim())
        .await
        .map_err(|e| e.to_string())?;
    export_after_write(pool.inner(), &app).await;
    Ok(())
}

// ── 测试 ────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::{create_task_impl, update_task_impl, CreateTaskInput, UpdateTaskInput};
    use crate::db::init_db;
    use uuid::Uuid;

    async fn test_pool(tag: &str) -> (SqlitePool, std::path::PathBuf) {
        let path = std::env::temp_dir().join(format!("workhelper-exp-{tag}-{}.db", Uuid::new_v4()));
        let pool = init_db(&path).await.expect("init_db 应成功");
        (pool, path)
    }

    async fn cleanup(pool: SqlitePool, path: std::path::PathBuf) {
        pool.close().await;
        let _ = std::fs::remove_file(path);
    }

    /// 生成格式 fixture 比对：四种状态 + 优先级/联系人/阻塞/备注/日期全覆盖。
    #[tokio::test]
    async fn render_matches_expected_format() {
        let (pool, path) = test_pool("fmt").await;
        // 清掉种子，换成固定日期的夹具
        sqlx::query("DELETE FROM tasks").execute(&pool).await.unwrap();
        sqlx::query("DELETE FROM projects").execute(&pool).await.unwrap();
        for (id, name, color) in [("p1", "滨海", "#1c7ed6"), ("p2", "个人项目", "#2f9e44")] {
            sqlx::query("INSERT INTO projects (id, name, type, status, color, current_phase, created_date)
                         VALUES (?, ?, 'work', 'active', ?, '', '2026-01-01')")
                .bind(id)
                .bind(name)
                .bind(color)
                .execute(&pool)
                .await
                .unwrap();
        }
        // (id, title, project, phase, status, priority, due, start, completed, created, desc, contacts, blocked, reason)
        sqlx::query("INSERT INTO tasks (id, title, project_id, phase, action_type, status, priority,
                         due_date, start_date, completed_date, created_date, description, contacts, ai_parsed)
                     VALUES ('t1', '整理资料', 'p1', '施工图', '素材', 'todo', 'high',
                             '2026-08-10', NULL, NULL, '2026-08-01', '', '[\"张工\"]', 1)")
            .execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO tasks (id, title, project_id, phase, action_type, status, priority,
                         due_date, start_date, completed_date, created_date, description, contacts, ai_parsed,
                         blocked, blocked_reason)
                     VALUES ('t2', '联系单发出', 'p1', '施工图', '联系单', 'in_progress', 'medium',
                             '2026-08-09', '2026-08-05', NULL, '2026-08-01', '', '[]', 1, 1, '等李工回复')")
            .execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO tasks (id, title, project_id, phase, action_type, status, priority,
                         due_date, start_date, completed_date, created_date, description, contacts, ai_parsed)
                     VALUES ('t3', '可研素材归档', 'p1', '可研', '素材', 'done', 'medium',
                             '2026-07-28', NULL, '2026-07-30', '2026-07-20', '', '[]', 1)")
            .execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO tasks (id, title, project_id, phase, action_type, status, priority,
                         due_date, start_date, completed_date, created_date, description, contacts, ai_parsed)
                     VALUES ('t4', '网上报销重新申请', 'p2', '', '报销', 'cancelled', 'low',
                             NULL, NULL, '2026-08-02', '2026-08-01', '财务打回', '[]', 1)")
            .execute(&pool).await.unwrap();

        let md = render_markdown(&pool).await.unwrap();
        let expected = "> 本文件由工作助手自动生成（Obsidian 只读副本，改动不会回库）。\n\
            \n\
            ## 2026.7\n\
            2026.7.20\n\
            - [x] #滨海可研 可研素材归档 📅 2026-07-28 ➕ 2026-07-20 ✅ 2026-07-30\n\
            \n\
            ## 2026.8\n\
            2026.8.1\n\
            - [ ] #滨海施工图 整理资料---张工--- ⏫ 📅 2026-08-10 ➕ 2026-08-01\n\
            - [x] #个人项目 网上报销重新申请---财务打回--- 🔽 ➕ 2026-08-01 ❌ 2026-08-02\n\
            - [/] #滨海施工图 联系单发出---阻塞中：等李工回复--- 📅 2026-08-09 🛫 2026-08-05 ➕ 2026-08-01\n";
        assert_eq!(md, expected);

        cleanup(pool, path).await;
    }

    /// 未配置导出路径 → 静默跳过（Ok(None)，不报错不写文件）。
    #[tokio::test]
    async fn export_skips_silently_when_unconfigured() {
        let (pool, path) = test_pool("skip").await;
        let written = export_now(&pool).await.unwrap();
        assert_eq!(written, None, "未配置路径应静默跳过");
        cleanup(pool, path).await;
    }

    /// 写操作后重生成：建任务 → 文件含新任务；改标题 → 文件反映最新值。
    #[tokio::test]
    async fn export_regenerates_after_writes() {
        let (pool, path) = test_pool("regen").await;
        let md_path = std::env::temp_dir().join(format!("workhelper-exp-{}.md", Uuid::new_v4()));
        db::set_setting(&pool, EXPORT_PATH_KEY, md_path.to_str().unwrap())
            .await
            .unwrap();

        let input = CreateTaskInput {
            title: "导出触发验证".to_string(),
            project_tag: "滨海施工图".to_string(),
            phase: None,
            project_type: None,
            action_type: None,
            status: None,
            priority: None,
            due_date: None,
            start_date: None,
            description: None,
            contacts: None,
            flow_template: None,
            ai_parsed: None,
        };
        let t = create_task_impl(&pool, input).await.unwrap();
        let written = export_now(&pool).await.unwrap();
        assert_eq!(written.as_deref(), md_path.to_str());
        let content = std::fs::read_to_string(&md_path).unwrap();
        assert!(content.contains("- [ ] #滨海施工图 导出触发验证"), "建任务后应重生成");

        update_task_impl(
            &pool,
            UpdateTaskInput {
                id: t.id.clone(),
                title: Some("导出触发验证-已改".to_string()),
                project_tag: None,
                phase: None,
                action_type: None,
                status: None,
                priority: None,
                due_date: None,
                start_date: None,
                description: None,
                contacts: None,
                file_names: None,
                ai_parsed: None,
                blocked: None,
                blocked_reason: None,
                sort_order: None,
                flow_template: None,
                flow_step: None,
            },
        )
        .await
        .unwrap();
        export_now(&pool).await.unwrap();
        let content = std::fs::read_to_string(&md_path).unwrap();
        assert!(content.contains("导出触发验证-已改"), "改标题后应重生成");
        assert!(!content.contains("- [ ] #滨海施工图 导出触发验证\n"), "旧内容应被整体覆盖");

        let _ = std::fs::remove_file(&md_path);
        cleanup(pool, path).await;
    }
}
