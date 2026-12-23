//! P3 卡 7：会议记录（轻量版）的 Tauri command 层。
//! 结构同 commands.rs：`*_impl` 为可单测的纯逻辑（传 &SqlitePool），`#[tauri::command]` 仅薄封装。
//! 约定：wiki_link 存双链主题原文（不带 [[]]），前端展示/决议转任务时拼 [[]]；
//! 创建时留空自动取「YYYYMMDD + 标题」。
//! 会议写操作会影响「会议记录.md」导出（双链改名还级联改任务），故 create/update/delete 均挂 export_after_write。

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use tauri::State;
use uuid::Uuid;

/// 会议类型词表（v3 模块5）；与 migration 0007 的 CHECK 约束一致，前端 Select 同源。
pub const MEETING_TYPES: [&str; 5] = ["审查会", "对接会", "视频会", "经营会", "其他"];

// ── 模型 ────────────────────────────────────────────────────

/// meetings 行 + LEFT JOIN 出来的项目名。
#[derive(Debug, sqlx::FromRow)]
struct MeetingRow {
    id: String,
    title: String,
    date: String,
    r#type: String,
    project_id: Option<String>,
    attendees: String, // DB 里是 JSON 字符串（同 contacts）
    notes: String,
    wiki_link: String,
    project_name: Option<String>,
}

/// 返回给前端的会议（attendees 解析为数组，连带项目名）。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Meeting {
    pub id: String,
    pub title: String,
    pub date: String,
    #[serde(rename = "type")]
    pub r#type: String,
    pub project_id: Option<String>,
    pub project_name: Option<String>,
    pub attendees: Vec<String>,
    pub notes: String,
    /// 双链主题原文（不带 [[]]）；创建留空时自动取「YYYYMMDD + 标题」
    pub wiki_link: String,
}

impl MeetingRow {
    fn into_meeting(self) -> Meeting {
        Meeting {
            id: self.id,
            title: self.title,
            date: self.date,
            r#type: self.r#type,
            project_id: self.project_id,
            project_name: self.project_name,
            attendees: serde_json::from_str(&self.attendees).unwrap_or_default(),
            notes: self.notes,
            wiki_link: self.wiki_link,
        }
    }
}

// ── 入参 ────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateMeetingInput {
    pub title: String,
    pub date: String,
    pub r#type: Option<String>,
    /// 关联项目（可空 = 不关联）
    pub project_id: Option<String>,
    pub attendees: Option<Vec<String>>,
    pub notes: Option<String>,
    /// 双链主题原文（不带 [[]]）；留空自动取「YYYYMMDD + 标题」
    pub wiki_link: Option<String>,
}

/// 部分更新：None = 不改；project_id 用双层 Option 区分「不传」与「清除关联」（JSON null）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMeetingInput {
    pub id: String,
    pub title: Option<String>,
    pub date: Option<String>,
    pub r#type: Option<String>,
    #[serde(default, deserialize_with = "nullable")]
    pub project_id: Option<Option<String>>,
    pub attendees: Option<Vec<String>>,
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

const BASE_SELECT: &str = "SELECT m.*, p.name AS project_name
     FROM meetings m LEFT JOIN projects p ON p.id = m.project_id";

/// 类型校验：非法值报 Protocol 错误（DB 层另有 CHECK 兜底）。
fn check_type(ty: &str) -> Result<(), sqlx::Error> {
    if MEETING_TYPES.contains(&ty) {
        Ok(())
    } else {
        Err(sqlx::Error::Protocol(format!(
            "非法会议类型：{ty}（须为 {} 之一）",
            MEETING_TYPES.join("/")
        )))
    }
}

/// 双链主题默认值：YYYYMMDD + 标题（如 "20260810概算审查会"）。
fn default_wiki_link(date: &str, title: &str) -> String {
    format!("{}{}", date.replace('-', ""), title)
}

async fn get_meeting(pool: &SqlitePool, id: &str) -> Result<Meeting, sqlx::Error> {
    let row: MeetingRow = sqlx::query_as(&format!("{BASE_SELECT} WHERE m.id = ?"))
        .bind(id)
        .fetch_one(pool)
        .await?;
    Ok(row.into_meeting())
}

/// 按日期倒序（新会议在前），同日按标题升序（稳定可读）。
pub async fn list_meetings_impl(pool: &SqlitePool) -> Result<Vec<Meeting>, sqlx::Error> {
    let rows: Vec<MeetingRow> =
        sqlx::query_as(&format!("{BASE_SELECT} ORDER BY m.date DESC, m.title"))
            .fetch_all(pool)
            .await?;
    Ok(rows.into_iter().map(MeetingRow::into_meeting).collect())
}

pub async fn create_meeting_impl(
    pool: &SqlitePool,
    input: CreateMeetingInput,
) -> Result<Meeting, sqlx::Error> {
    let ty = input.r#type.unwrap_or_else(|| "其他".to_string());
    check_type(&ty)?;

    let id = Uuid::new_v4().to_string();
    let attendees = serde_json::to_string(&input.attendees.unwrap_or_default())
        .unwrap_or_else(|_| "[]".to_string());
    // wiki_link 留空 → 自动取「YYYYMMDD + 标题」
    let wiki_link = match input.wiki_link {
        Some(w) if !w.trim().is_empty() => w,
        _ => default_wiki_link(&input.date, &input.title),
    };
    sqlx::query(
        "INSERT INTO meetings (id, title, date, type, project_id, attendees, notes, wiki_link)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&input.title)
    .bind(&input.date)
    .bind(&ty)
    .bind(&input.project_id)
    .bind(&attendees)
    .bind(input.notes.as_deref().unwrap_or(""))
    .bind(&wiki_link)
    .execute(pool)
    .await?;
    get_meeting(pool, &id).await
}

pub async fn update_meeting_impl(
    pool: &SqlitePool,
    input: UpdateMeetingInput,
) -> Result<Meeting, sqlx::Error> {
    let cur = get_meeting(pool, &input.id).await?; // 不存在 → RowNotFound

    let title = input.title.unwrap_or(cur.title);
    let date = input.date.unwrap_or(cur.date);
    let ty = input.r#type.unwrap_or(cur.r#type);
    check_type(&ty)?;
    let project_id = input.project_id.unwrap_or(cur.project_id);
    let attendees = match input.attendees {
        Some(a) => serde_json::to_string(&a).unwrap_or_else(|_| "[]".to_string()),
        None => serde_json::to_string(&cur.attendees).unwrap_or_else(|_| "[]".to_string()),
    };
    let notes = input.notes.unwrap_or(cur.notes);
    let old_wiki_link = cur.wiki_link.clone(); // 级联改名用（下面 unwrap_or 会 move）
    let wiki_link = input.wiki_link.unwrap_or(cur.wiki_link);

    sqlx::query(
        "UPDATE meetings SET title = ?, date = ?, type = ?, project_id = ?,
             attendees = ?, notes = ?, wiki_link = ?
         WHERE id = ?",
    )
    .bind(&title)
    .bind(&date)
    .bind(&ty)
    .bind(&project_id)
    .bind(&attendees)
    .bind(&notes)
    .bind(&wiki_link)
    .bind(&input.id)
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

    get_meeting(pool, &input.id).await
}

pub async fn delete_meeting_impl(pool: &SqlitePool, id: &str) -> Result<(), sqlx::Error> {
    let result = sqlx::query("DELETE FROM meetings WHERE id = ?")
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
pub async fn list_meetings(pool: State<'_, SqlitePool>) -> Result<Vec<Meeting>, String> {
    list_meetings_impl(pool.inner())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn create_meeting(
    pool: State<'_, SqlitePool>,
    app: tauri::AppHandle,
    input: CreateMeetingInput,
) -> Result<Meeting, String> {
    let meeting = create_meeting_impl(pool.inner(), input)
        .await
        .map_err(|e| e.to_string())?;
    // 会议记录随任务导出同目录生成「会议记录.md」，写操作后需触发导出
    crate::exporter::export_after_write(pool.inner(), &app).await;
    Ok(meeting)
}

#[tauri::command]
pub async fn update_meeting(
    pool: State<'_, SqlitePool>,
    app: tauri::AppHandle,
    input: UpdateMeetingInput,
) -> Result<Meeting, String> {
    let meeting = update_meeting_impl(pool.inner(), input)
        .await
        .map_err(|e| e.to_string())?;
    // 双链改名会级联改写任务 title/description，需要触发 md 导出（与任务写操作同口径）
    crate::exporter::export_after_write(pool.inner(), &app).await;
    Ok(meeting)
}

#[tauri::command]
pub async fn delete_meeting(
    pool: State<'_, SqlitePool>,
    app: tauri::AppHandle,
    id: String,
) -> Result<(), String> {
    delete_meeting_impl(pool.inner(), &id)
        .await
        .map_err(|e| e.to_string())?;
    crate::exporter::export_after_write(pool.inner(), &app).await;
    Ok(())
}

// ── 测试 ────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_db;

    /// 临时库（含种子：3 项目 + 10 任务），UUID 命名避免并发冲突。
    async fn seeded_pool(tag: &str) -> (SqlitePool, std::path::PathBuf) {
        let path = std::env::temp_dir().join(format!("workhelper-meeting-{tag}-{}.db", Uuid::new_v4()));
        let pool = init_db(&path).await.expect("init_db 应成功");
        (pool, path)
    }

    async fn cleanup(pool: SqlitePool, path: std::path::PathBuf) {
        pool.close().await;
        let _ = std::fs::remove_file(path);
    }

    async fn seed_project_id(pool: &SqlitePool) -> String {
        let (id,): (String,) = sqlx::query_as("SELECT id FROM projects WHERE name = '滨海'")
            .fetch_one(pool)
            .await
            .unwrap();
        id
    }

    fn create_input(title: &str, date: &str) -> CreateMeetingInput {
        CreateMeetingInput {
            title: title.to_string(),
            date: date.to_string(),
            r#type: None,
            project_id: None,
            attendees: None,
            notes: None,
            wiki_link: None,
        }
    }

    fn empty_update(id: &str) -> UpdateMeetingInput {
        UpdateMeetingInput {
            id: id.to_string(),
            title: None,
            date: None,
            r#type: None,
            project_id: None,
            attendees: None,
            notes: None,
            wiki_link: None,
        }
    }

    /// 全链路：建（默认值/wiki 自动名）→ 查排序 → 改（含清关联/空 attendees 不改）→ 删 → 关池重开持久。
    #[tokio::test]
    async fn meetings_crud_full_chain() {
        let (pool, path) = seeded_pool("crud").await;
        let pid = seed_project_id(&pool).await;

        // 建：全默认值——type=其他、无项目、attendees=[]、wiki_link 自动「YYYYMMDD+标题」
        let m1 = create_meeting_impl(&pool, create_input("概算审查会", "2026-08-10"))
            .await
            .unwrap();
        assert_eq!(m1.r#type, "其他");
        assert_eq!(m1.project_id, None);
        assert_eq!(m1.project_name, None);
        assert_eq!(m1.attendees, Vec::<String>::new());
        assert_eq!(m1.notes, "");
        assert_eq!(m1.wiki_link, "20260810概算审查会");

        // 建：全字段 + 显式 wiki_link（不带 [[]]）
        let m2 = create_meeting_impl(
            &pool,
            CreateMeetingInput {
                title: "施工图对接会".to_string(),
                date: "2026-08-12".to_string(),
                r#type: Some("对接会".to_string()),
                project_id: Some(pid.clone()),
                attendees: Some(vec!["张工".to_string(), "李工".to_string()]),
                notes: Some("接口里程待确认".to_string()),
                wiki_link: Some("滨海施工图对接".to_string()),
            },
        )
        .await
        .unwrap();
        assert_eq!(m2.r#type, "对接会");
        assert_eq!(m2.project_id.as_deref(), Some(pid.as_str()));
        assert_eq!(m2.project_name.as_deref(), Some("滨海"));
        assert_eq!(m2.attendees, vec!["张工".to_string(), "李工".to_string()]);
        assert_eq!(m2.wiki_link, "滨海施工图对接");

        // 查：日期倒序（08-12 在前）
        let list = list_meetings_impl(&pool).await.unwrap();
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].id, m2.id);
        assert_eq!(list[1].id, m1.id);

        // 改：部分字段 + 清除项目关联（Some(None)）；attendees/notes 不传 = 不改
        let updated = update_meeting_impl(
            &pool,
            UpdateMeetingInput {
                r#type: Some("视频会".to_string()),
                project_id: Some(None),
                notes: Some("纪要补充".to_string()),
                ..empty_update(&m2.id)
            },
        )
        .await
        .unwrap();
        assert_eq!(updated.r#type, "视频会");
        assert_eq!(updated.project_id, None, "项目关联应被清除");
        assert_eq!(updated.attendees, vec!["张工".to_string(), "李工".to_string()], "attendees 不应被改");
        assert_eq!(updated.notes, "纪要补充");
        assert_eq!(updated.wiki_link, "滨海施工图对接", "wiki_link 不传不改、不自动重算");

        // 改：手改 wiki_link + 清空 attendees
        let updated2 = update_meeting_impl(
            &pool,
            UpdateMeetingInput {
                wiki_link: Some("新双链名".to_string()),
                attendees: Some(vec![]),
                ..empty_update(&m2.id)
            },
        )
        .await
        .unwrap();
        assert_eq!(updated2.wiki_link, "新双链名");
        assert_eq!(updated2.attendees, Vec::<String>::new());

        // 改不存在的 id → RowNotFound；非法类型 → Protocol 错误
        assert!(matches!(
            update_meeting_impl(&pool, empty_update("no-such-id")).await,
            Err(sqlx::Error::RowNotFound)
        ));
        let bad = update_meeting_impl(
            &pool,
            UpdateMeetingInput {
                r#type: Some("茶话会".to_string()),
                ..empty_update(&m1.id)
            },
        )
        .await;
        assert!(matches!(bad, Err(sqlx::Error::Protocol(_))));
        // 非法类型不应落库
        let still = get_meeting(&pool, &m1.id).await.unwrap();
        assert_eq!(still.r#type, "其他");

        // 持久化：关池重开，数据仍在
        let keep_id = m1.id.clone();
        let db_file = path.clone();
        pool.close().await;
        let pool2 = init_db(&db_file).await.unwrap();
        let reloaded = get_meeting(&pool2, &keep_id).await.unwrap();
        assert_eq!(reloaded.title, "概算审查会");
        assert_eq!(reloaded.wiki_link, "20260810概算审查会");

        // 删 + 重复删报 RowNotFound
        delete_meeting_impl(&pool2, &keep_id).await.unwrap();
        assert!(matches!(
            delete_meeting_impl(&pool2, &keep_id).await,
            Err(sqlx::Error::RowNotFound)
        ));

        cleanup(pool2, db_file).await;
    }

    /// 双链改名级联：任务 title/description 里的 [[旧名]] 改写为 [[新名]]；清空双链名不级联。
    #[tokio::test]
    async fn rename_wiki_link_cascades_to_tasks() {
        let (pool, path) = seeded_pool("cascade").await;
        let m = create_meeting_impl(
            &pool,
            CreateMeetingInput {
                wiki_link: Some("旧名".to_string()),
                ..create_input("对接会", "2026-08-10")
            },
        )
        .await
        .unwrap();

        // 取两个确定的任务 id，改出两条引用：description 一条（含非会议双链）、title 一条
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
        sqlx::query("UPDATE tasks SET title = '落实 [[旧名]] 决议' WHERE id = ?")
            .bind(&id2)
            .execute(&pool)
            .await
            .unwrap();

        let renamed = update_meeting_impl(
            &pool,
            UpdateMeetingInput {
                wiki_link: Some("新名".to_string()),
                ..empty_update(&m.id)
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
        assert_eq!(desc, "见 [[新名]] 与 [[别的主题]]", "旧名替换、非本会议双链不动");
        let (title,): (String,) =
            sqlx::query_as("SELECT title FROM tasks WHERE id = ?")
                .bind(&id2)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(title, "落实 [[新名]] 决议");

        // 清空双链名：不级联，任务里的 [[新名]] 保留
        let cleared = update_meeting_impl(
            &pool,
            UpdateMeetingInput {
                wiki_link: Some("".to_string()),
                ..empty_update(&m.id)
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

    /// 建会时非法类型 → Protocol 错误（CHECK 之前 Rust 侧先拦，错误信息中文友好）。
    #[tokio::test]
    async fn create_meeting_rejects_bad_type() {
        let (pool, path) = seeded_pool("badtype").await;
        let bad = create_meeting_impl(
            &pool,
            CreateMeetingInput {
                r#type: Some("闲聊会".to_string()),
                ..create_input("周会", "2026-08-10")
            },
        )
        .await;
        assert!(matches!(bad, Err(sqlx::Error::Protocol(_))));
        assert_eq!(list_meetings_impl(&pool).await.unwrap().len(), 0, "非法会议不应落库");
        cleanup(pool, path).await;
    }
}
