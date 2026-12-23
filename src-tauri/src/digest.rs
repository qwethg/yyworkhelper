//! P3 卡 1：逾期/阻塞预警摘要。
//! 口径：逾期 = 未完成（status 非 done/cancelled）且 due_date < 今天（今天到期不算逾期）；
//! 阻塞 = blocked = 1 且未完成。返回计数 + 前 N 条标题（截断由 limit 控制）。
//! 提醒条（前端）与系统通知（lib.rs 启动时）共用这一份口径。

use serde::Serialize;
use sqlx::SqlitePool;
use tauri::State;

use crate::db;

/// 提醒条默认展示的标题条数。
const DEFAULT_LIMIT: i64 = 5;

/// 逾期/阻塞摘要（计数为全量，titles 为前 N 条）。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverdueDigest {
    pub overdue_count: i64,
    pub blocked_count: i64,
    /// 按截止日升序（最逾期的在前）
    pub overdue_titles: Vec<String>,
    /// 按创建日倒序（最新置阻的在前）
    pub blocked_titles: Vec<String>,
}

/// 纯逻辑（可单测）：today 显式传入（YYYY-MM-DD），便于边界用例。
pub async fn overdue_digest_impl(
    pool: &SqlitePool,
    today: &str,
    limit: i64,
) -> Result<OverdueDigest, sqlx::Error> {
    const ACTIVE: &str = "status NOT IN ('done', 'cancelled')";

    let (overdue_count,): (i64,) = sqlx::query_as(&format!(
        "SELECT COUNT(*) FROM tasks WHERE {ACTIVE} AND due_date IS NOT NULL AND due_date < ?"
    ))
    .bind(today)
    .fetch_one(pool)
    .await?;

    let overdue_rows: Vec<(String,)> = sqlx::query_as(&format!(
        "SELECT title FROM tasks WHERE {ACTIVE} AND due_date IS NOT NULL AND due_date < ?
         ORDER BY due_date, created_date DESC LIMIT ?"
    ))
    .bind(today)
    .bind(limit)
    .fetch_all(pool)
    .await?;

    let (blocked_count,): (i64,) =
        sqlx::query_as(&format!("SELECT COUNT(*) FROM tasks WHERE {ACTIVE} AND blocked = 1"))
            .fetch_one(pool)
            .await?;

    let blocked_rows: Vec<(String,)> = sqlx::query_as(&format!(
        "SELECT title FROM tasks WHERE {ACTIVE} AND blocked = 1
         ORDER BY created_date DESC LIMIT ?"
    ))
    .bind(limit)
    .fetch_all(pool)
    .await?;

    Ok(OverdueDigest {
        overdue_count,
        blocked_count,
        overdue_titles: overdue_rows.into_iter().map(|r| r.0).collect(),
        blocked_titles: blocked_rows.into_iter().map(|r| r.0).collect(),
    })
}

// ── Tauri command 薄封装 ─────────────────────────────────────

#[tauri::command]
pub async fn overdue_digest(
    pool: State<'_, SqlitePool>,
    limit: Option<i64>,
) -> Result<OverdueDigest, String> {
    overdue_digest_impl(
        pool.inner(),
        &db::d(db::today()),
        limit.unwrap_or(DEFAULT_LIMIT),
    )
    .await
    .map_err(|e| e.to_string())
}

// ── 测试 ────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_db;
    use uuid::Uuid;

    /// 临时库（含种子：3 项目 + 10 任务），UUID 命名避免并发冲突。
    async fn seeded_pool(tag: &str) -> (SqlitePool, std::path::PathBuf) {
        let path = std::env::temp_dir().join(format!("workhelper-digest-{tag}-{}.db", Uuid::new_v4()));
        let pool = init_db(&path).await.expect("init_db 应成功");
        (pool, path)
    }

    async fn cleanup(pool: SqlitePool, path: std::path::PathBuf) {
        pool.close().await;
        let _ = std::fs::remove_file(path);
    }

    /// 插一条任务（种子项目"滨海"必然存在）。
    async fn insert_task(pool: &SqlitePool, title: &str, status: &str, due: Option<&str>, blocked: bool) {
        let (pid,): (String,) = sqlx::query_as("SELECT id FROM projects WHERE name = '滨海'")
            .fetch_one(pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO tasks
                 (id, title, project_id, phase, action_type, status, priority,
                  due_date, start_date, completed_date, created_date,
                  description, contacts, ai_parsed, blocked, blocked_reason)
             VALUES (?, ?, ?, '', '其他', ?, 'medium', ?, NULL, NULL, '2026-08-01', '', '[]', 1, ?, '')",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(title)
        .bind(pid)
        .bind(status)
        .bind(due)
        .bind(blocked)
        .execute(pool)
        .await
        .unwrap();
    }

    /// 种子库基线：3 条逾期（todo×2 + in_progress×1）、0 条阻塞；
    /// 种子里"今天到期"的 2 条不算逾期，已完成的 1 条（due 早于今天）不算逾期。
    #[tokio::test]
    async fn digest_seed_baseline() {
        let (pool, path) = seeded_pool("baseline").await;
        let today = db::d(db::today());
        let d = overdue_digest_impl(&pool, &today, DEFAULT_LIMIT).await.unwrap();
        assert_eq!(d.overdue_count, 3, "种子应有 3 条逾期");
        assert_eq!(d.overdue_titles.len(), 3);
        assert_eq!(d.blocked_count, 0);
        assert!(d.blocked_titles.is_empty());
        // 最逾期的在前（due 最早 = 5 天前的"概算审查意见回复"）
        assert_eq!(d.overdue_titles[0], "概算审查意见回复");
        cleanup(pool, path).await;
    }

    /// 逾期边界：due = 今天不算逾期，due = 昨天算；done/cancelled 即使 due 已过也排除。
    #[tokio::test]
    async fn digest_overdue_boundary_and_exclusions() {
        let (pool, path) = seeded_pool("boundary").await;
        let t = db::today();
        let today = db::d(t);
        let yesterday = db::d(t - chrono::Duration::days(1));
        let base = overdue_digest_impl(&pool, &today, DEFAULT_LIMIT)
            .await
            .unwrap()
            .overdue_count;

        insert_task(&pool, "今日到期不算逾期", "todo", Some(&today), false).await;
        insert_task(&pool, "昨日到期算逾期", "todo", Some(&yesterday), false).await;
        insert_task(&pool, "已完成逾期不算", "done", Some(&yesterday), false).await;
        insert_task(&pool, "已取消逾期不算", "cancelled", Some(&yesterday), false).await;
        insert_task(&pool, "无截止日不算", "todo", None, false).await;

        let d = overdue_digest_impl(&pool, &today, DEFAULT_LIMIT).await.unwrap();
        assert_eq!(d.overdue_count, base + 1, "只有昨天到期的新增计入");
        assert!(d.overdue_titles.contains(&"昨日到期算逾期".to_string()));
        assert!(!d.overdue_titles.contains(&"今日到期不算逾期".to_string()));
        assert!(!d.overdue_titles.contains(&"已完成逾期不算".to_string()));
        assert!(!d.overdue_titles.contains(&"已取消逾期不算".to_string()));
        cleanup(pool, path).await;
    }

    /// 阻塞计数：blocked=1 计入；done/cancelled 的 blocked 残留不计入。
    #[tokio::test]
    async fn digest_blocked_count_and_exclusions() {
        let (pool, path) = seeded_pool("blocked").await;
        let today = db::d(db::today());

        insert_task(&pool, "正常阻塞", "todo", None, true).await;
        insert_task(&pool, "进行中阻塞", "in_progress", None, true).await;
        insert_task(&pool, "已完成残留阻塞不算", "done", None, true).await;
        insert_task(&pool, "已取消残留阻塞不算", "cancelled", None, true).await;
        insert_task(&pool, "未阻塞对照", "todo", None, false).await;

        let d = overdue_digest_impl(&pool, &today, DEFAULT_LIMIT).await.unwrap();
        assert_eq!(d.blocked_count, 2, "只有未完成的 blocked=1 计入");
        assert_eq!(d.blocked_titles.len(), 2);
        assert!(d.blocked_titles.contains(&"正常阻塞".to_string()));
        assert!(d.blocked_titles.contains(&"进行中阻塞".to_string()));
        cleanup(pool, path).await;
    }

    /// 前 N 条截断：count 为全量，titles 最多 limit 条。
    #[tokio::test]
    async fn digest_titles_truncated_to_limit() {
        let (pool, path) = seeded_pool("limit").await;
        let today = db::d(db::today());
        // 种子已有 3 条逾期，再插 2 条（due 更早，排在前面）
        insert_task(&pool, "更早逾期A", "todo", Some("2026-01-01"), false).await;
        insert_task(&pool, "更早逾期B", "todo", Some("2026-01-02"), false).await;

        let d = overdue_digest_impl(&pool, &today, 2).await.unwrap();
        assert_eq!(d.overdue_count, 5, "计数不受 limit 影响");
        assert_eq!(d.overdue_titles.len(), 2, "标题按 limit 截断");
        assert_eq!(d.overdue_titles[0], "更早逾期A", "截断后仍按截止日升序");
        assert_eq!(d.overdue_titles[1], "更早逾期B");
        cleanup(pool, path).await;
    }
}
