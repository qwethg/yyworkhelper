//! SQLite 数据层（卡 2）。
//! 架构红线：SQLite 只许 Rust 层碰，前端一律走 Tauri command（卡 3 才暴露）。

use std::path::Path;

#[cfg(debug_assertions)]
use chrono::Duration;
use chrono::{Local, NaiveDate};
use sqlx::sqlite::{SqliteConnectOptions, SqlitePool, SqlitePoolOptions};
#[cfg(debug_assertions)]
use uuid::Uuid;

/// 建库（不存在则创建）→ 跑未执行的 migration → 空库时写种子数据。
/// 幂等：重复调用不会重复 migrate，也不会重复播种。
/// 播种仅 debug/测试构建生效（2026-08-12）：release 安装包面向同事分发，
/// 首次启动应是零数据的干净库，不带开发用的示例项目/任务。
pub async fn init_db(db_path: &Path) -> Result<SqlitePool, sqlx::Error> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent).map_err(sqlx::Error::Io)?;
    }

    let options = SqliteConnectOptions::new()
        .filename(db_path)
        .create_if_missing(true)
        .foreign_keys(true);

    let pool = SqlitePoolOptions::new()
        .max_connections(5)
        .connect_with(options)
        .await?;

    // 脱敏修改了 0001_init.sql 与 0010_trips.sql 的注释文案，
    // 启动前同步已有库中这两条迁移的 checksum，兼容既有本地数据库。
    let migrator = sqlx::migrate!("./migrations");
    for version in [1_i64, 10_i64] {
        if let Some(m) = migrator.iter().find(|item| item.version == version) {
            let _ = sqlx::query("UPDATE _sqlx_migrations SET checksum = ? WHERE version = ?")
                .bind(m.checksum.as_ref())
                .bind(version)
                .execute(&pool)
                .await;
        }
    }
    migrator.run(&pool).await?;

    #[cfg(debug_assertions)]
    seed_if_empty(&pool).await?;

    Ok(pool)
}

pub(crate) fn today() -> NaiveDate {
    Local::now().date_naive()
}

pub(crate) fn d(date: NaiveDate) -> String {
    date.format("%Y-%m-%d").to_string()
}

// ── settings 键值存取（卡 6 导入标记、卡 8 速报模板共用） ─────

pub(crate) async fn get_setting(
    pool: &SqlitePool,
    key: &str,
) -> Result<Option<String>, sqlx::Error> {
    sqlx::query_as("SELECT value FROM settings WHERE key = ?")
        .bind(key)
        .fetch_optional(pool)
        .await
        .map(|row: Option<(String,)>| row.map(|r| r.0))
}

pub(crate) async fn set_setting(
    pool: &SqlitePool,
    key: &str,
    value: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(key)
    .bind(value)
    .execute(pool)
    .await?;
    Ok(())
}

/// 仅在 projects 为空时写入种子（3 个项目 + 10 条任务）。
/// 空库播种（仅 debug/测试构建）：3 示例项目 + 10 示例任务。
/// 幂等：projects 非空即跳过。
#[cfg(debug_assertions)]
async fn seed_if_empty(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    let (count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM projects")
        .fetch_one(pool)
        .await?;
    if count > 0 {
        return Ok(());
    }

    let t = today();

    // ── 项目 ────────────────────────────────────────────────
    let p_zhanhai = Uuid::new_v4().to_string();
    let p_dali = Uuid::new_v4().to_string();
    let p_personal = Uuid::new_v4().to_string();

    // (id, name, type, status, color, current_phase, created_date, sort_order)
    // Phase 5 · C 卡：sort_order 步长 1000，与 migration 0009 存量初值口径一致
    let projects = [
        (&p_zhanhai, "滨海", "work", "active", "#1c7ed6", "施工图", "2026-01-05", 1000.0),
        (&p_dali, "西站枢纽", "work", "active", "#e8590c", "初步设计", "2026-02-10", 2000.0),
        (&p_personal, "个人项目", "personal", "active", "#2f9e44", "", "2026-03-01", 3000.0),
    ];
    for (id, name, ty, status, color, phase, created, sort_order) in projects {
        sqlx::query(
            "INSERT INTO projects (id, name, type, status, color, current_phase, created_date, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(id)
        .bind(name)
        .bind(ty)
        .bind(status)
        .bind(color)
        .bind(phase)
        .bind(created)
        .bind(sort_order)
        .execute(pool)
        .await?;
    }

    // ── 任务 ────────────────────────────────────────────────
    // (title, project, phase, action_type, status, priority,
    //  due, start, completed, created, description, contacts_json, ai_parsed)
    let tasks: Vec<(
        &str, &str, &str, &str, &str, &str,
        Option<String>, Option<String>, Option<String>, String,
        &str, &str, bool,
    )> = vec![
        // 逾期 3 条（due_date 早于今天且未完成）
        (
            "有线通信互提资料提站前站后", &p_zhanhai, "施工图", "互提",
            "todo", "high",
            Some(d(t - Duration::days(2))), None, None, d(t - Duration::days(6)),
            "站前站后专业都要，找张工确认口径", "[\"张工\"]", true,
        ),
        (
            "概算审查意见回复", &p_zhanhai, "施工图", "审查回复",
            "in_progress", "high",
            Some(d(t - Duration::days(5))), Some(d(t - Duration::days(8))), None,
            d(t - Duration::days(10)),
            "逐条回复审查意见，剩余 3 条", "[]", true,
        ),
        (
            "初设图纸出图（通信专业）", &p_dali, "初步设计", "图纸",
            "todo", "medium",
            Some(d(t - Duration::days(1))), None, None, d(t - Duration::days(7)),
            "", "[]", true,
        ),
        // 今日到期 2 条
        (
            "站前专业联系单发出", &p_zhanhai, "施工图", "联系单",
            "in_progress", "high",
            Some(d(t)), Some(d(t - Duration::days(2))), None, d(t - Duration::days(3)),
            "找李工确认接口里程", "[\"李工\"]", true,
        ),
        (
            "甲供材料清单核对", &p_dali, "初步设计", "甲供",
            "todo", "medium",
            Some(d(t)), None, None, d(t - Duration::days(4)),
            "", "[]", true,
        ),
        // 未来到期 / 进行中
        (
            "报销单整理提交", &p_personal, "", "报销",
            "todo", "low",
            Some(d(t + Duration::days(3))), None, None, d(t - Duration::days(1)),
            "3 月出差发票", "[]", true,
        ),
        (
            "变更单提交（信号机位置）", &p_zhanhai, "施工图", "变更",
            "todo", "medium",
            Some(d(t + Duration::days(7))), None, None, d(t),
            "", "[]", true,
        ),
        (
            "月度例会纪要整理", &p_dali, "初步设计", "会议",
            "in_progress", "high",
            Some(d(t + Duration::days(2))), Some(d(t - Duration::days(1))), None,
            d(t - Duration::days(1)),
            "", "[]", true,
        ),
        // 已完成（含 completed_date）
        (
            "可研素材归档整理", &p_zhanhai, "可研", "素材",
            "done", "medium",
            Some(d(t - Duration::days(4))), Some(d(t - Duration::days(9))),
            Some(d(t - Duration::days(3))), d(t - Duration::days(12)),
            "", "[]", true,
        ),
        // ai_parsed = false 的待确认任务
        (
            "整理一下那个什么资料", &p_personal, "", "其他",
            "todo", "medium",
            None, None, None, d(t),
            "导入原文：---整理一下那个什么资料---周五前---（无法解析，待人工确认）",
            "[]", false,
        ),
    ];

    for (
        i,
        (
            title, project_id, phase, action_type, status, priority,
            due, start, completed, created, description, contacts, ai_parsed,
        ),
    ) in tasks.into_iter().enumerate()
    {
        sqlx::query(
            "INSERT INTO tasks
                 (id, title, project_id, phase, action_type, status, priority,
                  due_date, start_date, completed_date, created_date,
                  description, contacts, ai_parsed, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(title)
        .bind(project_id)
        .bind(phase)
        .bind(action_type)
        .bind(status)
        .bind(priority)
        .bind(due)
        .bind(start)
        .bind(completed)
        .bind(created)
        .bind(description)
        .bind(contacts)
        .bind(ai_parsed)
        // Phase 5 · A 卡：种子按插入顺序赋步长 1000 的手动排序初值
        .bind((i as f64 + 1.0) * 1000.0)
        .execute(pool)
        .await?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 临时库文件路径（不依赖应用数据目录），用 UUID 避免并发冲突。
    fn temp_db_path(tag: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!("workhelper-test-{tag}-{}.db", Uuid::new_v4()))
    }

    async fn counts(pool: &SqlitePool) -> (i64, i64) {
        let (p,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM projects")
            .fetch_one(pool)
            .await
            .unwrap();
        let (t,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM tasks")
            .fetch_one(pool)
            .await
            .unwrap();
        (p, t)
    }

    #[tokio::test]
    async fn init_creates_tables_and_seeds() {
        let path = temp_db_path("init");
        let pool = init_db(&path).await.expect("init_db 应成功");

        assert_eq!(counts(&pool).await, (3, 10), "应为 3 项目 + 10 任务");

        // 抽查项目字段
        let (name, ty, color, phase): (String, String, String, String) = sqlx::query_as(
            "SELECT name, type, color, current_phase FROM projects WHERE name = '滨海'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!((name.as_str(), ty.as_str(), color.as_str(), phase.as_str()),
                   ("滨海", "work", "#1c7ed6", "施工图"));

        // 抽查：逾期任务存在（due_date < 今天且未完成）
        let (overdue,): (i64,) = sqlx::query_as(
            "SELECT COUNT(*) FROM tasks
             WHERE due_date < date('now', 'localtime') AND status NOT IN ('done', 'cancelled')",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(overdue, 3, "应有 3 条逾期任务");

        // 抽查：今日到期
        let (due_today,): (i64,) = sqlx::query_as(
            "SELECT COUNT(*) FROM tasks
             WHERE due_date = date('now', 'localtime') AND status NOT IN ('done', 'cancelled')",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(due_today, 2, "应有 2 条今日到期任务");

        // 抽查：已完成任务带 completed_date
        let (done_with_date,): (i64,) = sqlx::query_as(
            "SELECT COUNT(*) FROM tasks WHERE status = 'done' AND completed_date IS NOT NULL",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(done_with_date, 1);

        // 抽查：contacts 存 JSON 数组、ai_parsed=false 的待确认任务存在
        let (contacts,): (String,) =
            sqlx::query_as("SELECT contacts FROM tasks WHERE title = '有线通信互提资料提站前站后'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(contacts, "[\"张工\"]");
        let (pending,): (i64,) =
            sqlx::query_as("SELECT COUNT(*) FROM tasks WHERE ai_parsed = 0")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(pending, 1, "应有 1 条待确认任务");

        pool.close().await;
        let _ = std::fs::remove_file(&path);
    }

    #[tokio::test]
    async fn init_is_idempotent_on_second_run() {
        let path = temp_db_path("idem");
        let pool = init_db(&path).await.unwrap();
        pool.close().await;

        // 第二次初始化：migration 不重复执行、种子不重复写入
        let pool = init_db(&path).await.expect("重复 init 不应报错");
        assert_eq!(counts(&pool).await, (3, 10), "种子不应重复写入");

        let (migrations,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM _sqlx_migrations")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(migrations, 10, "migration 只应执行一次");

        pool.close().await;
        let _ = std::fs::remove_file(&path);
    }

    /// P2.5 卡 3：老库（仅 migration 1-3）升级到 0004 后，既有任务 blocked=0 / blocked_reason=''。
    #[tokio::test]
    async fn old_db_upgrades_with_blocked_defaults() {
        let path = temp_db_path("upgrade");

        // 先只跑前 3 个 migration，模拟 0004 之前的老库
        let options = SqliteConnectOptions::new()
            .filename(&path)
            .create_if_missing(true)
            .foreign_keys(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .unwrap();
        let full = sqlx::migrate!("./migrations");
        let old = sqlx::migrate::Migrator {
            migrations: std::borrow::Cow::Owned(full.migrations[..3].to_vec()),
            ignore_missing: false,
            locking: true,
            no_tx: false,
        };
        old.run(&pool).await.expect("老 schema 迁移应成功");

        // 老库里写入一条既有任务
        sqlx::query("INSERT INTO projects (id, name, type, status, color, current_phase, created_date)
                     VALUES ('p-old', '老项目', 'work', 'active', '#111111', '', '2026-01-01')")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO tasks
                         (id, title, project_id, phase, action_type, status, priority,
                          due_date, start_date, completed_date, created_date,
                          description, contacts, ai_parsed)
                     VALUES ('t-old', '老任务', 'p-old', '', '', 'todo', 'medium',
                             NULL, NULL, NULL, '2026-01-01', '', '[]', 1)")
            .execute(&pool)
            .await
            .unwrap();
        pool.close().await;

        // 走正常 init_db：只应补跑 0004，既有数据拿到默认值
        let pool = init_db(&path).await.expect("老库升级应成功");
        let (blocked, reason): (bool, String) =
            sqlx::query_as("SELECT blocked, blocked_reason FROM tasks WHERE id = 't-old'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert!(!blocked, "既有任务升级后 blocked 应为 0");
        assert_eq!(reason, "", "既有任务升级后 blocked_reason 应为空串");

        pool.close().await;
        let _ = std::fs::remove_file(&path);
    }

    /// P3 卡 5：老库（仅 migration 1-4）升级到 0005 后，既有任务 file_names='[]'。
    #[tokio::test]
    async fn old_db_upgrades_with_file_names_defaults() {
        let path = temp_db_path("upgrade-fn");

        // 先只跑前 4 个 migration，模拟 0005 之前的老库
        let options = SqliteConnectOptions::new()
            .filename(&path)
            .create_if_missing(true)
            .foreign_keys(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .unwrap();
        let full = sqlx::migrate!("./migrations");
        let old = sqlx::migrate::Migrator {
            migrations: std::borrow::Cow::Owned(full.migrations[..4].to_vec()),
            ignore_missing: false,
            locking: true,
            no_tx: false,
        };
        old.run(&pool).await.expect("老 schema 迁移应成功");

        // 老库里写入一条既有任务
        sqlx::query("INSERT INTO projects (id, name, type, status, color, current_phase, created_date)
                     VALUES ('p-old', '老项目', 'work', 'active', '#111111', '', '2026-01-01')")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO tasks
                         (id, title, project_id, phase, action_type, status, priority,
                          due_date, start_date, completed_date, created_date,
                          description, contacts, ai_parsed)
                     VALUES ('t-old', '老任务', 'p-old', '', '', 'todo', 'medium',
                             NULL, NULL, NULL, '2026-01-01', '', '[]', 1)")
            .execute(&pool)
            .await
            .unwrap();
        pool.close().await;

        // 走正常 init_db：只应补跑 0005，既有数据拿到默认值
        let pool = init_db(&path).await.expect("老库升级应成功");
        let (file_names,): (String,) =
            sqlx::query_as("SELECT file_names FROM tasks WHERE id = 't-old'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(file_names, "[]", "既有任务升级后 file_names 应为空数组");

        pool.close().await;
        let _ = std::fs::remove_file(&path);
    }

    /// P3 卡 6：老库（仅 migration 1-5）升级到 0006 后，既有任务 flow_template='' / flow_step=0。
    #[tokio::test]
    async fn old_db_upgrades_with_flow_defaults() {
        let path = temp_db_path("upgrade-flow");

        // 先只跑前 5 个 migration，模拟 0006 之前的老库
        let options = SqliteConnectOptions::new()
            .filename(&path)
            .create_if_missing(true)
            .foreign_keys(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .unwrap();
        let full = sqlx::migrate!("./migrations");
        let old = sqlx::migrate::Migrator {
            migrations: std::borrow::Cow::Owned(full.migrations[..5].to_vec()),
            ignore_missing: false,
            locking: true,
            no_tx: false,
        };
        old.run(&pool).await.expect("老 schema 迁移应成功");

        // 老库里写入一条既有任务
        sqlx::query("INSERT INTO projects (id, name, type, status, color, current_phase, created_date)
                     VALUES ('p-old', '老项目', 'work', 'active', '#111111', '', '2026-01-01')")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO tasks
                         (id, title, project_id, phase, action_type, status, priority,
                          due_date, start_date, completed_date, created_date,
                          description, contacts, ai_parsed)
                     VALUES ('t-old', '老任务', 'p-old', '', '', 'todo', 'medium',
                             NULL, NULL, NULL, '2026-01-01', '', '[]', 1)")
            .execute(&pool)
            .await
            .unwrap();
        pool.close().await;

        // 走正常 init_db：只应补跑 0006，既有数据拿到默认值
        let pool = init_db(&path).await.expect("老库升级应成功");
        let (flow_template, flow_step): (String, i32) =
            sqlx::query_as("SELECT flow_template, flow_step FROM tasks WHERE id = 't-old'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(flow_template, "", "既有任务升级后 flow_template 应为空串");
        assert_eq!(flow_step, 0, "既有任务升级后 flow_step 应为 0");

        pool.close().await;
        let _ = std::fs::remove_file(&path);
    }

    /// P3 卡 7：老库（仅 migration 1-6，无 meetings 表）升级到 0007 后建表成功且既有数据不受影响。
    #[tokio::test]
    async fn old_db_upgrades_with_meetings_table() {
        let path = temp_db_path("upgrade-meetings");

        // 先只跑前 6 个 migration，模拟 0007 之前的老库
        let options = SqliteConnectOptions::new()
            .filename(&path)
            .create_if_missing(true)
            .foreign_keys(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .unwrap();
        let full = sqlx::migrate!("./migrations");
        let old = sqlx::migrate::Migrator {
            migrations: std::borrow::Cow::Owned(full.migrations[..6].to_vec()),
            ignore_missing: false,
            locking: true,
            no_tx: false,
        };
        old.run(&pool).await.expect("老 schema 迁移应成功");

        // 老库里写入既有数据；此时不应有 meetings 表
        sqlx::query("INSERT INTO projects (id, name, type, status, color, current_phase, created_date)
                     VALUES ('p-old', '老项目', 'work', 'active', '#111111', '', '2026-01-01')")
            .execute(&pool)
            .await
            .unwrap();
        let no_meetings = sqlx::query("SELECT 1 FROM meetings LIMIT 1")
            .execute(&pool)
            .await;
        assert!(no_meetings.is_err(), "老库不应有 meetings 表");
        pool.close().await;

        // 走正常 init_db：只应补跑 0007，meetings 表建好且可写，既有数据不受影响
        let pool = init_db(&path).await.expect("老库升级应成功");
        sqlx::query("INSERT INTO meetings (id, title, date, type, project_id, attendees, notes, wiki_link)
                     VALUES ('m-old', '老库新会', '2026-08-10', '其他', 'p-old', '[]', '', '20260810老库新会')")
            .execute(&pool)
            .await
            .expect("升级后 meetings 表应可写");
        let (count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM meetings")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(count, 1);
        let (pname,): (String,) =
            sqlx::query_as("SELECT name FROM projects WHERE id = 'p-old'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(pname, "老项目", "既有数据不应受影响");

        pool.close().await;
        let _ = std::fs::remove_file(&path);
    }

    /// Phase 5 · A 卡：老库（仅 migration 1-7）升级到 0008 后，既有任务按旧 sortTasks 口径
    /// 拿到步长 1000 的 sort_order 初值：未完成在前（截止日升序、无截止日排后），
    /// 已完成/已取消沉底（完成日倒序），且序号接未完成区之后。
    #[tokio::test]
    async fn old_db_upgrades_with_sort_order_defaults() {
        let path = temp_db_path("upgrade-sort");

        // 先只跑前 7 个 migration，模拟 0008 之前的老库
        let options = SqliteConnectOptions::new()
            .filename(&path)
            .create_if_missing(true)
            .foreign_keys(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .unwrap();
        let full = sqlx::migrate!("./migrations");
        let old = sqlx::migrate::Migrator {
            migrations: std::borrow::Cow::Owned(full.migrations[..7].to_vec()),
            ignore_missing: false,
            locking: true,
            no_tx: false,
        };
        old.run(&pool).await.expect("老 schema 迁移应成功");

        // 老库里写入既有任务：2 条未完成（有/无截止日）+ 2 条已完成（完成日一新一旧）
        sqlx::query("INSERT INTO projects (id, name, type, status, color, current_phase, created_date)
                     VALUES ('p-old', '老项目', 'work', 'active', '#111111', '', '2026-01-01')")
            .execute(&pool)
            .await
            .unwrap();
        for (id, title, status, due, completed, created) in [
            ("t-nodue", "无截止日待办", "todo", None, None, "2026-01-02"),
            ("t-due", "有截止日待办", "todo", Some("2026-02-01"), None, "2026-01-01"),
            ("t-done-new", "新完成", "done", None, Some("2026-03-02"), "2026-01-03"),
            ("t-done-old", "旧完成", "done", None, Some("2026-03-01"), "2026-01-04"),
        ] {
            sqlx::query("INSERT INTO tasks
                             (id, title, project_id, phase, action_type, status, priority,
                              due_date, start_date, completed_date, created_date,
                              description, contacts, ai_parsed)
                         VALUES (?, ?, 'p-old', '', '', ?, 'medium', ?, NULL, ?, ?, '', '[]', 1)")
                .bind(id)
                .bind(title)
                .bind(status)
                .bind(due)
                .bind(completed)
                .bind(created)
                .execute(&pool)
                .await
                .unwrap();
        }
        pool.close().await;

        // 走正常 init_db：只应补跑 0008
        let pool = init_db(&path).await.expect("老库升级应成功");
        let rows: Vec<(String, f64)> = sqlx::query_as(
            "SELECT id, sort_order FROM tasks ORDER BY sort_order",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        let ids: Vec<&str> = rows.iter().map(|(id, _)| id.as_str()).collect();
        assert_eq!(
            ids,
            vec!["t-due", "t-nodue", "t-done-new", "t-done-old"],
            "初值顺序应同旧 sortTasks 口径（未完成在前，已完成按完成日倒序沉底）"
        );
        let orders: Vec<f64> = rows.iter().map(|(_, o)| *o).collect();
        assert_eq!(orders, vec![1000.0, 2000.0, 3000.0, 4000.0], "步长应为 1000");

        pool.close().await;
        let _ = std::fs::remove_file(&path);
    }

    /// Phase 5 · C 卡：老库（仅 migration 1-8）升级到 0009 后——
    /// 阶段别名"初设"归并为"初步设计"（tasks.phase 与 projects.current_phase 一并回写）；
    /// phases 按原 PHASE_CHAIN 顺序、action_types 按原 ACTION_WORDS + "其他"顺序插入（步长 1000）；
    /// 未匹配存量值（自定义阶段/类型）追加在后；projects.sort_order 按原列表口径赋初值。
    #[tokio::test]
    async fn old_db_upgrades_with_tag_tables() {
        let path = temp_db_path("upgrade-tags");

        // 先只跑前 8 个 migration，模拟 0009 之前的老库
        let options = SqliteConnectOptions::new()
            .filename(&path)
            .create_if_missing(true)
            .foreign_keys(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .unwrap();
        let full = sqlx::migrate!("./migrations");
        let old = sqlx::migrate::Migrator {
            migrations: std::borrow::Cow::Owned(full.migrations[..8].to_vec()),
            ignore_missing: false,
            locking: true,
            no_tx: false,
        };
        old.run(&pool).await.expect("老 schema 迁移应成功");

        // 老库写入：项目甲（current_phase=初设，别名）+ 项目乙（无阶段）；
        // 任务覆盖：别名"初设"、词表内"施工图"、自定义"上线运维"；类型：词表内"互提"、自定义"跑腿"
        sqlx::query("INSERT INTO projects (id, name, type, status, color, current_phase, created_date)
                     VALUES ('p-a', '项目甲', 'work', 'active', '#111111', '初设', '2026-01-02')")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO projects (id, name, type, status, color, current_phase, created_date)
                     VALUES ('p-b', '项目乙', 'work', 'active', '#222222', '', '2026-01-01')")
            .execute(&pool)
            .await
            .unwrap();
        for (id, phase, action) in [
            ("t-1", "初设", "互提"),
            ("t-2", "施工图", "跑腿"),
            ("t-3", "上线运维", "审查回复"),
        ] {
            sqlx::query("INSERT INTO tasks
                             (id, title, project_id, phase, action_type, status, priority,
                              due_date, start_date, completed_date, created_date,
                              description, contacts, ai_parsed)
                         VALUES (?, ?, 'p-a', ?, ?, 'todo', 'medium',
                                 NULL, NULL, NULL, '2026-01-01', '', '[]', 1)")
                .bind(id)
                .bind(format!("任务{id}"))
                .bind(phase)
                .bind(action)
                .execute(&pool)
                .await
                .unwrap();
        }
        pool.close().await;

        // 走正常 init_db：只应补跑 0009
        let pool = init_db(&path).await.expect("老库升级应成功");

        // 别名归并：tasks.phase 与 projects.current_phase 的"初设"都回写为"初步设计"
        let (alias_left,): (i64,) =
            sqlx::query_as("SELECT COUNT(*) FROM tasks WHERE phase = '初设'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(alias_left, 0, "tasks 里的别名应全部归并");
        let (p_a,): (String,) =
            sqlx::query_as("SELECT current_phase FROM projects WHERE id = 'p-a'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(p_a, "初步设计", "projects.current_phase 别名应归并");

        // phases 词表：原链 7 项在前（步长 1000），未匹配值"上线运维"追加在后
        let phases: Vec<(String, f64)> =
            sqlx::query_as("SELECT name, sort_order FROM phases ORDER BY sort_order")
                .fetch_all(&pool)
                .await
                .unwrap();
        let names: Vec<&str> = phases.iter().map(|(n, _)| n.as_str()).collect();
        assert_eq!(
            names,
            vec!["可研", "初步设计", "施工图", "施工配合", "验收", "清概", "归档", "上线运维"]
        );
        assert!(phases
            .windows(2)
            .all(|w| (w[1].1 - w[0].1 - 1000.0).abs() < 1e-9), "步长应为 1000");

        // action_types 词表：原 11 项 + "其他"，未匹配值"跑腿"追加在后
        let actions: Vec<(String,)> =
            sqlx::query_as("SELECT name FROM action_types ORDER BY sort_order")
                .fetch_all(&pool)
                .await
                .unwrap();
        let names: Vec<&str> = actions.iter().map(|(n,)| n.as_str()).collect();
        assert_eq!(
            names,
            vec![
                "素材", "概算", "互提", "图纸", "审查回复", "联系单", "变更", "会议", "出差",
                "报销", "甲供", "其他", "跑腿"
            ]
        );

        // projects.sort_order：按原列表口径（created_date, name）赋初值——乙(01-01) 在甲(01-02) 前
        let projs: Vec<(String, f64)> =
            sqlx::query_as("SELECT id, sort_order FROM projects ORDER BY sort_order")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(
            projs,
            vec![("p-b".to_string(), 1000.0), ("p-a".to_string(), 2000.0)]
        );

        // 存量任务 phase 未匹配值保留原文（"上线运维"不回写）
        let (t3,): (String,) = sqlx::query_as("SELECT phase FROM tasks WHERE id = 't-3'")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(t3, "上线运维");

        pool.close().await;
        let _ = std::fs::remove_file(&path);
    }

    #[tokio::test]
    async fn delete_db_and_rebuild_from_scratch() {
        let path = temp_db_path("rebuild");

        let pool = init_db(&path).await.unwrap();
        assert_eq!(counts(&pool).await, (3, 10));
        pool.close().await;

        // 删库后重启应完整重建。
        // Windows 上 pool.close() 返回时连接句柄可能尚未真正释放（os error 32），
        // 短暂重试删除即可稳定通过，不影响其他并发用例。
        let mut last_err = None;
        for _ in 0..20 {
            match std::fs::remove_file(&path) {
                Ok(()) => {
                    last_err = None;
                    break;
                }
                Err(e) => {
                    last_err = Some(e);
                    std::thread::sleep(std::time::Duration::from_millis(50));
                }
            }
        }
        if let Some(e) = last_err {
            panic!("删库应成功: {e}");
        }
        let pool = init_db(&path).await.expect("删库重建应成功");
        assert_eq!(counts(&pool).await, (3, 10), "删库后应完整重建");

        let (zh,): (String,) =
            sqlx::query_as("SELECT color FROM projects WHERE name = '西站枢纽'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(zh, "#e8590c");

        pool.close().await;
        let _ = std::fs::remove_file(&path);
    }
}
