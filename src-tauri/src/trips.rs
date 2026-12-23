//! Phase 5 · D 卡：出差记录（轻量时间段记录）的 Tauri command 层。
//! 结构同 meetings.rs：`*_impl` 为可单测的纯逻辑（传 &SqlitePool），`#[tauri::command]` 仅薄封装。
//! 约定：wiki_link 存双链主题原文（不带 [[]]），前端展示时拼 [[]]；
//! 创建时留空自动取「YYYYMMDD出差+标题」。
//! v1 不挂 md 导出（出差 rename 级联只改任务文本，等任务侧下次写操作随 export_after_write 导出）。

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use tauri::State;

use crate::db;

// ── 模型 ────────────────────────────────────────────────────

/// 出差记录（id 为自增整数；end_date 可空 = 未结束）。
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Trip {
    pub id: i64,
    pub title: String,
    pub start_date: String,
    /// 结束日期；NULL = 未结束
    pub end_date: Option<String>,
    pub location: String,
    pub notes: String,
    /// 双链主题原文（不带 [[]]）；创建留空时自动取「YYYYMMDD出差+标题」
    pub wiki_link: String,
    pub created_date: String,
}

// ── 入参 ────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTripInput {
    pub title: String,
    pub start_date: String,
    /// 结束日期（可空 = 未结束）
    pub end_date: Option<String>,
    pub location: Option<String>,
    pub notes: Option<String>,
    /// 双链主题原文（不带 [[]]）；留空自动取「YYYYMMDD出差+标题」
    pub wiki_link: Option<String>,
}

/// 部分更新：None = 不改；end_date 用双层 Option 区分「不传」与「清除」（JSON null）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTripInput {
    pub id: i64,
    pub title: Option<String>,
    pub start_date: Option<String>,
    #[serde(default, deserialize_with = "nullable")]
    pub end_date: Option<Option<String>>,
    pub location: Option<String>,
    pub notes: Option<String>,
    /// 传 '' = 清空；不传 = 不改（不做自动重算，避免编辑标题冲掉手改的双链名）
    pub wiki_link: Option<String>,
}

fn nullable<'de, D, T>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    Ok(Some(Option::deserialize(deserializer)?))
}

// ── 纯逻辑（可单测） ─────────────────────────────────────────

/// 双链主题默认值：YYYYMMDD出差+标题（如 "20261020出差滨海现场"）。
fn default_wiki_link(start_date: &str, title: &str) -> String {
    format!("{}出差{}", start_date.replace('-', ""), title)
}

async fn get_trip(pool: &SqlitePool, id: i64) -> Result<Trip, sqlx::Error> {
    sqlx::query_as("SELECT * FROM trips WHERE id = ?")
        .bind(id)
        .fetch_one(pool)
        .await
}

/// 按开始日期倒序（新出差在前），同日按标题升序（稳定可读）；
/// 「进行中置顶」依赖当天日期，在前端列表层做（store 排序）。
pub async fn list_trips_impl(pool: &SqlitePool) -> Result<Vec<Trip>, sqlx::Error> {
    sqlx::query_as("SELECT * FROM trips ORDER BY start_date DESC, title")
        .fetch_all(pool)
        .await
}

pub async fn create_trip_impl(
    pool: &SqlitePool,
    input: CreateTripInput,
) -> Result<Trip, sqlx::Error> {
    // wiki_link 留空 → 自动取「YYYYMMDD出差+标题」
    let wiki_link = match input.wiki_link {
        Some(w) if !w.trim().is_empty() => w,
        _ => default_wiki_link(&input.start_date, &input.title),
    };
    // end_date 空串按 NULL 存（与可空语义一致）
    let end_date = input.end_date.filter(|d| !d.trim().is_empty());
    let created_date = db::d(db::today());
    let result = sqlx::query(
        "INSERT INTO trips (title, start_date, end_date, location, notes, wiki_link, created_date)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&input.title)
    .bind(&input.start_date)
    .bind(&end_date)
    .bind(input.location.as_deref().unwrap_or(""))
    .bind(input.notes.as_deref().unwrap_or(""))
    .bind(&wiki_link)
    .bind(&created_date)
    .execute(pool)
    .await?;
    get_trip(pool, result.last_insert_rowid()).await
}

pub async fn update_trip_impl(
    pool: &SqlitePool,
    input: UpdateTripInput,
) -> Result<Trip, sqlx::Error> {
    let cur = get_trip(pool, input.id).await?; // 不存在 → RowNotFound

    let title = input.title.unwrap_or(cur.title);
    let start_date = input.start_date.unwrap_or(cur.start_date);
    let end_date = input.end_date.unwrap_or(cur.end_date);
    let location = input.location.unwrap_or(cur.location);
    let notes = input.notes.unwrap_or(cur.notes);
    let old_wiki_link = cur.wiki_link.clone(); // 级联改名用（下面 unwrap_or 会 move）
    let wiki_link = input.wiki_link.unwrap_or(cur.wiki_link);

    sqlx::query(
        "UPDATE trips SET title = ?, start_date = ?, end_date = ?,
             location = ?, notes = ?, wiki_link = ?
         WHERE id = ?",
    )
    .bind(&title)
    .bind(&start_date)
    .bind(&end_date)
    .bind(&location)
    .bind(&notes)
    .bind(&wiki_link)
    .bind(input.id)
    .execute(pool)
    .await?;

    // 双链改名级联：任务 title/description 里的 [[旧名]] 全部改写为 [[新名]]，
    // 否则改名即断链。仅新旧均非空且不同才改；清空双链名不级联（无从替换）。
    let old_link = old_wiki_link.trim();
    let new_link = wiki_link.trim();
    if !old_link.is_empty() && !new_link.is_empty() && old_link != new_link {
        let old_token = format!("[[{old_link}]]");
        let new_token = format!("[[{new_link}]]");
        let like = format!("%{old_token}%");
        sqlx::query(
            "UPDATE tasks SET title = REPLACE(title, ?, ?), description = REPLACE(description, ?, ?)
             WHERE title LIKE ? OR description LIKE ?",
        )
        .bind(&old_token)
        .bind(&new_token)
        .bind(&old_token)
        .bind(&new_token)
        .bind(&like)
        .bind(&like)
        .execute(pool)
        .await?;
    }

    get_trip(pool, input.id).await
}

pub async fn delete_trip_impl(pool: &SqlitePool, id: i64) -> Result<(), sqlx::Error> {
    let result = sqlx::query("DELETE FROM trips WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(sqlx::Error::RowNotFound);
    }
    Ok(())
}

// ── Tauri command 薄封装 ─────────────────────────────────────

#[tauri::command]
pub async fn list_trips(pool: State<'_, SqlitePool>) -> Result<Vec<Trip>, String> {
    list_trips_impl(pool.inner()).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn create_trip(
    pool: State<'_, SqlitePool>,
    input: CreateTripInput,
) -> Result<Trip, String> {
    create_trip_impl(pool.inner(), input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn update_trip(
    pool: State<'_, SqlitePool>,
    input: UpdateTripInput,
) -> Result<Trip, String> {
    update_trip_impl(pool.inner(), input)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_trip(pool: State<'_, SqlitePool>, id: i64) -> Result<(), String> {
    delete_trip_impl(pool.inner(), id)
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
        let path = std::env::temp_dir().join(format!("workhelper-trip-{tag}-{}.db", Uuid::new_v4()));
        let pool = init_db(&path).await.expect("init_db 应成功");
        (pool, path)
    }

    async fn cleanup(pool: SqlitePool, path: std::path::PathBuf) {
        pool.close().await;
        let _ = std::fs::remove_file(path);
    }

    fn create_input(title: &str, start_date: &str) -> CreateTripInput {
        CreateTripInput {
            title: title.to_string(),
            start_date: start_date.to_string(),
            end_date: None,
            location: None,
            notes: None,
            wiki_link: None,
        }
    }

    fn empty_update(id: i64) -> UpdateTripInput {
        UpdateTripInput {
            id,
            title: None,
            start_date: None,
            end_date: None,
            location: None,
            notes: None,
            wiki_link: None,
        }
    }

    /// 全链路：建（默认值/wiki 自动名/end 空串归 NULL）→ 查排序 → 改（含清 end_date）→ 删 → 关池重开持久。
    #[tokio::test]
    async fn trips_crud_full_chain() {
        let (pool, path) = seeded_pool("crud").await;

        // 建：全默认值——end_date NULL、location/notes ''、wiki_link 自动「YYYYMMDD出差+标题」
        let t1 = create_trip_impl(&pool, create_input("滨海现场", "2026-10-20"))
            .await
            .unwrap();
        assert_eq!(t1.end_date, None);
        assert_eq!(t1.location, "");
        assert_eq!(t1.notes, "");
        assert_eq!(t1.wiki_link, "20261020出差滨海现场");
        assert!(!t1.created_date.is_empty(), "created_date 应由 Rust 侧落当天");

        // 建：全字段 + 显式 wiki_link（不带 [[]]）；end_date 空串按 NULL 存
        let t2 = create_trip_impl(
            &pool,
            CreateTripInput {
                title: "西城踏勘".to_string(),
                start_date: "2026-10-12".to_string(),
                end_date: Some("2026-10-15".to_string()),
                location: Some("西城".to_string()),
                notes: Some("站址踏勘 [[滨海接口]]".to_string()),
                wiki_link: Some("西城踏勘行".to_string()),
            },
        )
        .await
        .unwrap();
        assert_eq!(t2.end_date.as_deref(), Some("2026-10-15"));
        assert_eq!(t2.wiki_link, "西城踏勘行");
        let t3 = create_trip_impl(
            &pool,
            CreateTripInput {
                end_date: Some("   ".to_string()), // 纯空白按 NULL 存
                ..create_input("单日出差", "2026-10-12")
            },
        )
        .await
        .unwrap();
        assert_eq!(t3.end_date, None, "end_date 空串/纯空白应归 NULL");

        // 查：开始日期倒序（10-20 在前；同日的两条只校验集合，中文标题 BINARY 排序不做断言）
        let list = list_trips_impl(&pool).await.unwrap();
        assert_eq!(list.len(), 3);
        assert_eq!(list[0].id, t1.id);
        let mut rest: Vec<i64> = list[1..].iter().map(|t| t.id).collect();
        rest.sort_unstable();
        let mut expect = vec![t2.id, t3.id];
        expect.sort_unstable();
        assert_eq!(rest, expect);

        // 改：部分字段 + 清除 end_date（Some(None)）；notes 不传 = 不改
        let updated = update_trip_impl(
            &pool,
            UpdateTripInput {
                end_date: Some(None),
                location: Some("西城市区".to_string()),
                ..empty_update(t2.id)
            },
        )
        .await
        .unwrap();
        assert_eq!(updated.end_date, None, "end_date 应被清除");
        assert_eq!(updated.location, "西城市区");
        assert_eq!(updated.notes, "站址踏勘 [[滨海接口]]", "notes 不传不改");
        assert_eq!(updated.wiki_link, "西城踏勘行", "wiki_link 不传不改、不自动重算");

        // 改不存在的 id → RowNotFound
        assert!(matches!(
            update_trip_impl(&pool, empty_update(99999)).await,
            Err(sqlx::Error::RowNotFound)
        ));

        // 持久化：关池重开，数据仍在
        let keep_id = t1.id;
        let db_file = path.clone();
        pool.close().await;
        let pool2 = init_db(&db_file).await.unwrap();
        let reloaded = get_trip(&pool2, keep_id).await.unwrap();
        assert_eq!(reloaded.title, "滨海现场");
        assert_eq!(reloaded.wiki_link, "20261020出差滨海现场");

        // 删 + 重复删报 RowNotFound
        delete_trip_impl(&pool2, keep_id).await.unwrap();
        assert!(matches!(
            delete_trip_impl(&pool2, keep_id).await,
            Err(sqlx::Error::RowNotFound)
        ));

        cleanup(pool2, db_file).await;
    }

    /// 双链改名级联：任务 title/description 里的 [[旧名]] 改写为 [[新名]]；清空双链名不级联。
    #[tokio::test]
    async fn rename_wiki_link_cascades_to_tasks() {
        let (pool, path) = seeded_pool("cascade").await;
        let trip = create_trip_impl(
            &pool,
            CreateTripInput {
                wiki_link: Some("旧名".to_string()),
                ..create_input("现场出差", "2026-10-20")
            },
        )
        .await
        .unwrap();

        // 取两个确定的任务 id，改出两条引用：description 一条（含非出差双链）、title 一条
        let ids: Vec<(String,)> = sqlx::query_as("SELECT id FROM tasks ORDER BY id LIMIT 2")
            .fetch_all(&pool)
            .await
            .unwrap();
        let (id1, id2) = (ids[0].0.clone(), ids[1].0.clone());
        sqlx::query("UPDATE tasks SET description = '见 [[旧名]] 与 [[别的主题]]' WHERE id = ?")
            .bind(&id1)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("UPDATE tasks SET title = '跟进 [[旧名]] 问题' WHERE id = ?")
            .bind(&id2)
            .execute(&pool)
            .await
            .unwrap();

        let renamed = update_trip_impl(
            &pool,
            UpdateTripInput {
                wiki_link: Some("新名".to_string()),
                ..empty_update(trip.id)
            },
        )
        .await
        .unwrap();
        assert_eq!(renamed.wiki_link, "新名");

        let (desc,): (String,) =
            sqlx::query_as("SELECT description FROM tasks WHERE id = ?")
                .bind(&id1)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(desc, "见 [[新名]] 与 [[别的主题]]", "旧名替换、非本出差双链不动");
        let (title,): (String,) =
            sqlx::query_as("SELECT title FROM tasks WHERE id = ?")
                .bind(&id2)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(title, "跟进 [[新名]] 问题");

        // 清空双链名：不级联，任务里的 [[新名]] 保留
        let cleared = update_trip_impl(
            &pool,
            UpdateTripInput {
                wiki_link: Some("".to_string()),
                ..empty_update(trip.id)
            },
        )
        .await
        .unwrap();
        assert_eq!(cleared.wiki_link, "");
        let (desc2,): (String,) =
            sqlx::query_as("SELECT description FROM tasks WHERE id = ?")
                .bind(&id1)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(desc2, "见 [[新名]] 与 [[别的主题]]");

        cleanup(pool, path).await;
    }
}
