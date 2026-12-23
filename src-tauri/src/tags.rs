//! Phase 5 · C 卡：阶段/类型/项目标签管理（词表 DB 驱动，migration 0009）。
//! 结构同 commands.rs / meetings.rs：`*_impl` 为可单测的纯逻辑（传 &SqlitePool），
//! `#[tauri::command]` 仅薄封装。
//! 语义：
//! - 阶段 = 有序链：phases 表 sort_order 即项目阶段推进链顺序（PhaseBar/推进校验同源）；
//! - 重命名级联更新 tasks 文本引用（phase/action_type）与 projects.current_phase；
//! - 删除语义 c：有引用必须带 transfer_to 级联转移，否则报 Protocol 错误并附引用数；
//! - 录入新值自动收进词表（ensure_*，与项目自动归并一致）。

use serde::Serialize;
use sqlx::SqlitePool;
use tauri::{AppHandle, State};

use crate::commands::Project;

/// 词表条目（phases / action_types 两表同构）。
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct TagItem {
    pub id: i64,
    pub name: String,
    pub sort_order: f64,
}

/// 词表名白名单（表名要拼进 SQL，只允许这两个常量，杜绝注入）。
#[derive(Clone, Copy)]
enum TagTable {
    Phase,
    ActionType,
}

impl TagTable {
    fn name(self) -> &'static str {
        match self {
            TagTable::Phase => "phases",
            TagTable::ActionType => "action_types",
        }
    }
}

// ── 纯逻辑（可单测） ─────────────────────────────────────────

async fn list_tags(pool: &SqlitePool, table: TagTable) -> Result<Vec<TagItem>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT id, name, sort_order FROM {} ORDER BY sort_order, id",
        table.name()
    ))
    .fetch_all(pool)
    .await
}

pub async fn list_phases_impl(pool: &SqlitePool) -> Result<Vec<TagItem>, sqlx::Error> {
    list_tags(pool, TagTable::Phase).await
}

pub async fn list_action_types_impl(pool: &SqlitePool) -> Result<Vec<TagItem>, sqlx::Error> {
    list_tags(pool, TagTable::ActionType).await
}

async fn tag_names(pool: &SqlitePool, table: TagTable) -> Result<Vec<String>, sqlx::Error> {
    Ok(list_tags(pool, table)
        .await?
        .into_iter()
        .map(|t| t.name)
        .collect())
}

/// 阶段词表名列表（sort_order 升序 = 阶段链顺序），供 strip_phase / 阶段链校验注入。
pub async fn phase_names(pool: &SqlitePool) -> Result<Vec<String>, sqlx::Error> {
    tag_names(pool, TagTable::Phase).await
}

/// 阶段剥离用词表：DB 词表 + 别名键（"初设"）。剥出别名由调用方 canonical_phase 归一。
pub async fn phase_names_with_aliases(pool: &SqlitePool) -> Result<Vec<String>, sqlx::Error> {
    let mut names = phase_names(pool).await?;
    names.extend(crate::phase::PHASE_ALIASES.iter().map(|(a, _)| a.to_string()));
    Ok(names)
}

/// 动作词表名列表，供 parser 动作词命中注入。
pub async fn action_type_names(pool: &SqlitePool) -> Result<Vec<String>, sqlx::Error> {
    tag_names(pool, TagTable::ActionType).await
}

/// 录入新值自动收进词表：已存在则不动，否则追加在末尾（max + 1000）。
async fn ensure_tag(pool: &SqlitePool, table: TagTable, name: &str) -> Result<(), sqlx::Error> {
    if name.is_empty() {
        return Ok(());
    }
    sqlx::query(&format!(
        "INSERT INTO {} (name, sort_order)
         SELECT ?, (SELECT COALESCE(MAX(sort_order), 0) + 1000.0 FROM {0})
         WHERE NOT EXISTS (SELECT 1 FROM {0} WHERE name = ?)",
        table.name()
    ))
    .bind(name)
    .bind(name)
    .execute(pool)
    .await?;
    Ok(())
}

/// 任务保存时调用：phase/action_type 非空新值自动收进词表。
pub async fn ensure_task_tags(
    pool: &SqlitePool,
    phase: &str,
    action_type: &str,
) -> Result<(), sqlx::Error> {
    ensure_tag(pool, TagTable::Phase, phase).await?;
    ensure_tag(pool, TagTable::ActionType, action_type).await
}

/// 新增词表条目；同名已存在时直接返回已有条目（幂等，同 create_project）。
async fn create_tag_impl(
    pool: &SqlitePool,
    table: TagTable,
    name: &str,
) -> Result<TagItem, sqlx::Error> {
    let name = name.trim();
    if name.is_empty() {
        return Err(sqlx::Error::Protocol("标签名不能为空".to_string()));
    }
    ensure_tag(pool, table, name).await?;
    sqlx::query_as(&format!(
        "SELECT id, name, sort_order FROM {} WHERE name = ?",
        table.name()
    ))
    .bind(name)
    .fetch_one(pool)
    .await
}

pub async fn create_phase_impl(pool: &SqlitePool, name: &str) -> Result<TagItem, sqlx::Error> {
    create_tag_impl(pool, TagTable::Phase, name).await
}

pub async fn create_action_type_impl(
    pool: &SqlitePool,
    name: &str,
) -> Result<TagItem, sqlx::Error> {
    create_tag_impl(pool, TagTable::ActionType, name).await
}

/// 重命名词表条目（含级联更新引用的通用部分；级联 SQL 由各维度自带）。
async fn rename_tag_row(
    pool: &SqlitePool,
    table: TagTable,
    id: i64,
    new_name: &str,
) -> Result<String, sqlx::Error> {
    let new_name = new_name.trim();
    if new_name.is_empty() {
        return Err(sqlx::Error::Protocol("标签名不能为空".to_string()));
    }
    let old: TagItem = sqlx::query_as(&format!(
        "SELECT id, name, sort_order FROM {} WHERE id = ?",
        table.name()
    ))
    .bind(id)
    .fetch_one(pool)
    .await?; // 不存在 → RowNotFound
    if old.name == new_name {
        return Ok(old.name); // 同名：无操作
    }
    // 目标名被其他条目占用 → 冲突（UNIQUE 兜底前给可读错误）
    let (dup,): (i64,) = sqlx::query_as(&format!(
        "SELECT COUNT(*) FROM {} WHERE name = ? AND id <> ?",
        table.name()
    ))
    .bind(new_name)
    .bind(id)
    .fetch_one(pool)
    .await?;
    if dup > 0 {
        return Err(sqlx::Error::Protocol(format!(
            "标签「{new_name}」已存在，不能重命名覆盖"
        )));
    }
    sqlx::query(&format!("UPDATE {} SET name = ? WHERE id = ?", table.name()))
        .bind(new_name)
        .bind(id)
        .execute(pool)
        .await?;
    Ok(old.name)
}

/// 重命名阶段：级联 tasks.phase 与 projects.current_phase。
pub async fn rename_phase_impl(
    pool: &SqlitePool,
    id: i64,
    new_name: &str,
) -> Result<(), sqlx::Error> {
    let new = new_name.trim().to_string();
    let old = rename_tag_row(pool, TagTable::Phase, id, &new).await?;
    if old != new {
        sqlx::query("UPDATE tasks SET phase = ? WHERE phase = ?")
            .bind(&new)
            .bind(&old)
            .execute(pool)
            .await?;
        sqlx::query("UPDATE projects SET current_phase = ? WHERE current_phase = ?")
            .bind(&new)
            .bind(&old)
            .execute(pool)
            .await?;
    }
    Ok(())
}

/// 重命名类型：级联 tasks.action_type。
pub async fn rename_action_type_impl(
    pool: &SqlitePool,
    id: i64,
    new_name: &str,
) -> Result<(), sqlx::Error> {
    let new = new_name.trim().to_string();
    let old = rename_tag_row(pool, TagTable::ActionType, id, &new).await?;
    if old != new {
        sqlx::query("UPDATE tasks SET action_type = ? WHERE action_type = ?")
            .bind(&new)
            .bind(&old)
            .execute(pool)
            .await?;
    }
    Ok(())
}

/// 删除词表条目的公共校验：取条目（不存在 → RowNotFound）；有引用时校验 transfer_to
/// （必须给、不能是自身、须在词表内）。返回 (旧名, 引用数, 规范的转移目标)。
async fn check_tag_delete(
    pool: &SqlitePool,
    table: TagTable,
    id: i64,
    transfer_to: Option<&str>,
    dim_label: &str,
    refs: i64,
) -> Result<(String, Option<String>), sqlx::Error> {
    let old: TagItem = sqlx::query_as(&format!(
        "SELECT id, name, sort_order FROM {} WHERE id = ?",
        table.name()
    ))
    .bind(id)
    .fetch_one(pool)
    .await?;
    if refs == 0 {
        return Ok((old.name, None));
    }
    let to = transfer_to.ok_or_else(|| {
        sqlx::Error::Protocol(format!(
            "{dim_label}「{}」有 {refs} 条引用，删除前必须指定转移目标",
            old.name
        ))
    })?;
    if to == old.name {
        return Err(sqlx::Error::Protocol("转移目标不能是被删除的标签".to_string()));
    }
    let (exists,): (i64,) = sqlx::query_as(&format!(
        "SELECT COUNT(*) FROM {} WHERE name = ?",
        table.name()
    ))
    .bind(to)
    .fetch_one(pool)
    .await?;
    if exists == 0 {
        return Err(sqlx::Error::Protocol(format!(
            "转移目标「{to}」不在{dim_label}词表内"
        )));
    }
    Ok((old.name, Some(to.to_string())))
}

async fn delete_tag_row(pool: &SqlitePool, table: TagTable, id: i64) -> Result<(), sqlx::Error> {
    sqlx::query(&format!("DELETE FROM {} WHERE id = ?", table.name()))
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

/// 删除阶段（语义 c）：引用 = tasks.phase + projects.current_phase；
/// 有引用必须带 transfer_to（另一阶段名），两处级联转移后删除；无引用可直接删。
pub async fn delete_phase_impl(
    pool: &SqlitePool,
    id: i64,
    transfer_to: Option<String>,
) -> Result<(), sqlx::Error> {
    let (t,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM tasks t JOIN phases p ON p.id = ? AND t.phase = p.name")
        .bind(id)
        .fetch_one(pool)
        .await?;
    let (p,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM projects pr JOIN phases p ON p.id = ? AND pr.current_phase = p.name")
        .bind(id)
        .fetch_one(pool)
        .await?;
    let (old, to) = check_tag_delete(pool, TagTable::Phase, id, transfer_to.as_deref(), "阶段", t + p).await?;
    if let Some(to) = to {
        sqlx::query("UPDATE tasks SET phase = ? WHERE phase = ?")
            .bind(&to)
            .bind(&old)
            .execute(pool)
            .await?;
        sqlx::query("UPDATE projects SET current_phase = ? WHERE current_phase = ?")
            .bind(&to)
            .bind(&old)
            .execute(pool)
            .await?;
    }
    delete_tag_row(pool, TagTable::Phase, id).await
}

/// 删除类型（语义 c）：引用 = tasks.action_type；有引用必须带 transfer_to 级联转移。
pub async fn delete_action_type_impl(
    pool: &SqlitePool,
    id: i64,
    transfer_to: Option<String>,
) -> Result<(), sqlx::Error> {
    let (t,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM tasks t JOIN action_types a ON a.id = ? AND t.action_type = a.name")
        .bind(id)
        .fetch_one(pool)
        .await?;
    let (old, to) = check_tag_delete(pool, TagTable::ActionType, id, transfer_to.as_deref(), "类型", t).await?;
    if let Some(to) = to {
        sqlx::query("UPDATE tasks SET action_type = ? WHERE action_type = ?")
            .bind(&to)
            .bind(&old)
            .execute(pool)
            .await?;
    }
    delete_tag_row(pool, TagTable::ActionType, id).await
}

/// 词表拖动排序：按传入 id 顺序整表重排（步长 1000；量小，不做分数插入）。
async fn reorder_tags_impl(
    pool: &SqlitePool,
    table: TagTable,
    ids: &[i64],
) -> Result<(), sqlx::Error> {
    for (i, id) in ids.iter().enumerate() {
        sqlx::query(&format!("UPDATE {} SET sort_order = ? WHERE id = ?", table.name()))
            .bind((i as f64 + 1.0) * 1000.0)
            .bind(id)
            .execute(pool)
            .await?;
    }
    Ok(())
}

pub async fn reorder_phases_impl(pool: &SqlitePool, ids: &[i64]) -> Result<(), sqlx::Error> {
    reorder_tags_impl(pool, TagTable::Phase, ids).await
}

pub async fn reorder_action_types_impl(
    pool: &SqlitePool,
    ids: &[i64],
) -> Result<(), sqlx::Error> {
    reorder_tags_impl(pool, TagTable::ActionType, ids).await
}

// ── 项目维度（projects 表，id 为 TEXT） ─────────────────────

/// 删除项目（语义 c）：引用 = tasks.project_id + meetings.project_id；
/// 有引用必须带 transfer_to（另一项目 id），级联转移后删除；无引用可直接删。
pub async fn delete_project_impl(
    pool: &SqlitePool,
    id: &str,
    transfer_to: Option<String>,
) -> Result<(), sqlx::Error> {
    let project: Project = sqlx::query_as("SELECT * FROM projects WHERE id = ?")
        .bind(id)
        .fetch_one(pool)
        .await?; // 不存在 → RowNotFound

    let (tasks,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM tasks WHERE project_id = ?")
        .bind(id)
        .fetch_one(pool)
        .await?;
    let (meetings,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM meetings WHERE project_id = ?")
            .bind(id)
            .fetch_one(pool)
            .await?;
    let refs = tasks + meetings;

    if refs > 0 {
        let to = transfer_to.ok_or_else(|| {
            sqlx::Error::Protocol(format!(
                "项目「{}」有 {refs} 条引用（任务 {tasks} / 会议 {meetings}），删除前必须指定转移目标",
                project.name
            ))
        })?;
        if to == id {
            return Err(sqlx::Error::Protocol("转移目标不能是被删除的项目".to_string()));
        }
        let (exists,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM projects WHERE id = ?")
            .bind(&to)
            .fetch_one(pool)
            .await?;
        if exists == 0 {
            return Err(sqlx::Error::RowNotFound);
        }
        sqlx::query("UPDATE tasks SET project_id = ? WHERE project_id = ?")
            .bind(&to)
            .bind(id)
            .execute(pool)
            .await?;
        sqlx::query("UPDATE meetings SET project_id = ? WHERE project_id = ?")
            .bind(&to)
            .bind(id)
            .execute(pool)
            .await?;
    }
    sqlx::query("DELETE FROM projects WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

/// 重命名项目：只改 name（tasks/meetings 走外键，无需级联文本）。
pub async fn rename_project_impl(
    pool: &SqlitePool,
    id: &str,
    new_name: &str,
) -> Result<Project, sqlx::Error> {
    let new_name = new_name.trim();
    if new_name.is_empty() {
        return Err(sqlx::Error::Protocol("项目名不能为空".to_string()));
    }
    let (dup,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM projects WHERE name = ? AND id <> ?")
            .bind(new_name)
            .bind(id)
            .fetch_one(pool)
            .await?;
    if dup > 0 {
        return Err(sqlx::Error::Protocol(format!(
            "项目「{new_name}」已存在，不能重命名覆盖"
        )));
    }
    let result = sqlx::query("UPDATE projects SET name = ? WHERE id = ?")
        .bind(new_name)
        .bind(id)
        .execute(pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(sqlx::Error::RowNotFound);
    }
    sqlx::query_as("SELECT * FROM projects WHERE id = ?")
        .bind(id)
        .fetch_one(pool)
        .await
}

/// 项目拖动排序：按传入 id 顺序整表重排（步长 1000）。
pub async fn reorder_projects_impl(pool: &SqlitePool, ids: &[String]) -> Result<(), sqlx::Error> {
    for (i, id) in ids.iter().enumerate() {
        sqlx::query("UPDATE projects SET sort_order = ? WHERE id = ?")
            .bind((i as f64 + 1.0) * 1000.0)
            .bind(id)
            .execute(pool)
            .await?;
    }
    Ok(())
}

// ── Tauri command 薄封装 ─────────────────────────────────────

#[tauri::command]
pub async fn list_phases(pool: State<'_, SqlitePool>) -> Result<Vec<TagItem>, String> {
    list_phases_impl(pool.inner())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_action_types(pool: State<'_, SqlitePool>) -> Result<Vec<TagItem>, String> {
    list_action_types_impl(pool.inner())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn create_phase(
    pool: State<'_, SqlitePool>,
    name: String,
) -> Result<TagItem, String> {
    create_phase_impl(pool.inner(), &name)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn create_action_type(
    pool: State<'_, SqlitePool>,
    name: String,
) -> Result<TagItem, String> {
    create_action_type_impl(pool.inner(), &name)
        .await
        .map_err(|e| e.to_string())
}

/// 重命名阶段（级联 tasks.phase / projects.current_phase，触发 md 导出同任务写操作口径）。
#[tauri::command]
pub async fn rename_phase(
    pool: State<'_, SqlitePool>,
    app: AppHandle,
    id: i64,
    new_name: String,
) -> Result<(), String> {
    rename_phase_impl(pool.inner(), id, &new_name)
        .await
        .map_err(|e| e.to_string())?;
    crate::exporter::export_after_write(pool.inner(), &app).await;
    Ok(())
}

/// 重命名类型（级联 tasks.action_type）。
#[tauri::command]
pub async fn rename_action_type(
    pool: State<'_, SqlitePool>,
    app: AppHandle,
    id: i64,
    new_name: String,
) -> Result<(), String> {
    rename_action_type_impl(pool.inner(), id, &new_name)
        .await
        .map_err(|e| e.to_string())?;
    crate::exporter::export_after_write(pool.inner(), &app).await;
    Ok(())
}

/// 删除阶段（语义 c：有引用必须带 transferTo 转移目标名）。
#[tauri::command]
pub async fn delete_phase(
    pool: State<'_, SqlitePool>,
    app: AppHandle,
    id: i64,
    transfer_to: Option<String>,
) -> Result<(), String> {
    delete_phase_impl(pool.inner(), id, transfer_to)
        .await
        .map_err(|e| e.to_string())?;
    crate::exporter::export_after_write(pool.inner(), &app).await;
    Ok(())
}

/// 删除类型（语义 c：有引用必须带 transferTo 转移目标名）。
#[tauri::command]
pub async fn delete_action_type(
    pool: State<'_, SqlitePool>,
    app: AppHandle,
    id: i64,
    transfer_to: Option<String>,
) -> Result<(), String> {
    delete_action_type_impl(pool.inner(), id, transfer_to)
        .await
        .map_err(|e| e.to_string())?;
    crate::exporter::export_after_write(pool.inner(), &app).await;
    Ok(())
}

/// 阶段拖动排序（= 项目阶段推进链顺序）。
#[tauri::command]
pub async fn reorder_phases(pool: State<'_, SqlitePool>, ids: Vec<i64>) -> Result<(), String> {
    reorder_phases_impl(pool.inner(), &ids)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn reorder_action_types(
    pool: State<'_, SqlitePool>,
    ids: Vec<i64>,
) -> Result<(), String> {
    reorder_action_types_impl(pool.inner(), &ids)
        .await
        .map_err(|e| e.to_string())
}

/// 删除项目（语义 c：有任务/会议引用必须带 transferTo 目标项目 id）。
#[tauri::command]
pub async fn delete_project(
    pool: State<'_, SqlitePool>,
    app: AppHandle,
    id: String,
    transfer_to: Option<String>,
) -> Result<(), String> {
    delete_project_impl(pool.inner(), &id, transfer_to)
        .await
        .map_err(|e| e.to_string())?;
    crate::exporter::export_after_write(pool.inner(), &app).await;
    Ok(())
}

/// 重命名项目（tasks/meetings 走外键，无文本级联；导出文件含项目名，需触发导出）。
#[tauri::command]
pub async fn rename_project(
    pool: State<'_, SqlitePool>,
    app: AppHandle,
    id: String,
    new_name: String,
) -> Result<Project, String> {
    let project = rename_project_impl(pool.inner(), &id, &new_name)
        .await
        .map_err(|e| e.to_string())?;
    crate::exporter::export_after_write(pool.inner(), &app).await;
    Ok(project)
}

#[tauri::command]
pub async fn reorder_projects(
    pool: State<'_, SqlitePool>,
    ids: Vec<String>,
) -> Result<(), String> {
    reorder_projects_impl(pool.inner(), &ids)
        .await
        .map_err(|e| e.to_string())
}

// ── 测试 ────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::{create_task_impl, CreateTaskInput};
    use crate::db::init_db;
    use uuid::Uuid;

    /// 临时库（migration 0009 已跑：phases 7 项、action_types 12 项），UUID 命名避免并发冲突。
    async fn fresh_pool(tag: &str) -> (SqlitePool, std::path::PathBuf) {
        let path =
            std::env::temp_dir().join(format!("workhelper-tags-{tag}-{}.db", Uuid::new_v4()));
        let pool = init_db(&path).await.expect("init_db 应成功");
        (pool, path)
    }

    async fn cleanup(pool: SqlitePool, path: std::path::PathBuf) {
        pool.close().await;
        let _ = std::fs::remove_file(path);
    }

    fn names(items: &[TagItem]) -> Vec<&str> {
        items.iter().map(|t| t.name.as_str()).collect()
    }

    fn task_input(title: &str, tag: &str) -> CreateTaskInput {
        CreateTaskInput {
            title: title.to_string(),
            project_tag: tag.to_string(),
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
        }
    }

    /// 词表初始内容：phases 按原 PHASE_CHAIN 顺序，action_types 按原 ACTION_WORDS + "其他"。
    #[tokio::test]
    async fn vocab_seeded_in_original_order() {
        let (pool, path) = fresh_pool("seed").await;
        let phases = list_phases_impl(&pool).await.unwrap();
        assert_eq!(
            names(&phases),
            vec!["可研", "初步设计", "施工图", "施工配合", "验收", "清概", "归档"]
        );
        assert!(phases.windows(2).all(|w| w[1].sort_order - w[0].sort_order == 1000.0));

        let actions = list_action_types_impl(&pool).await.unwrap();
        assert_eq!(
            names(&actions),
            vec![
                "素材", "概算", "互提", "图纸", "审查回复", "联系单", "变更", "会议", "出差",
                "报销", "甲供", "其他"
            ]
        );
        cleanup(pool, path).await;
    }

    /// 新增幂等 + 追加在末尾；空名报错。
    #[tokio::test]
    async fn create_tag_idempotent_appends_at_end() {
        let (pool, path) = fresh_pool("create").await;
        let created = create_phase_impl(&pool, "运维").await.unwrap();
        let again = create_phase_impl(&pool, "运维").await.unwrap();
        assert_eq!(created.id, again.id, "同名新增应幂等");
        let phases = list_phases_impl(&pool).await.unwrap();
        assert_eq!(phases.last().unwrap().name, "运维", "新值应追加在末尾");
        assert_eq!(phases.last().unwrap().sort_order, 8000.0);
        assert!(create_phase_impl(&pool, "  ").await.is_err(), "空名应报错");
        cleanup(pool, path).await;
    }

    /// 录入新值自动收进词表（ensure_task_tags）：建任务带新阶段/类型后词表出现。
    #[tokio::test]
    async fn ensure_task_tags_collects_new_values() {
        let (pool, path) = fresh_pool("ensure").await;
        ensure_task_tags(&pool, "运维", "跑腿").await.unwrap();
        ensure_task_tags(&pool, "运维", "跑腿").await.unwrap(); // 幂等
        ensure_task_tags(&pool, "", "").await.unwrap(); // 空值忽略
        let phases = list_phases_impl(&pool).await.unwrap();
        assert_eq!(phases.iter().filter(|p| p.name == "运维").count(), 1);
        let actions = list_action_types_impl(&pool).await.unwrap();
        assert_eq!(actions.iter().filter(|a| a.name == "跑腿").count(), 1);
        cleanup(pool, path).await;
    }

    /// 重命名阶段：级联 tasks.phase 与 projects.current_phase；同名无操作；冲突报错。
    #[tokio::test]
    async fn rename_phase_cascades() {
        let (pool, path) = fresh_pool("rename").await;
        // 造引用：一条 phase=施工图 的任务 + 一个 current_phase=施工图 的项目（种子"滨海"即是）
        let t = create_task_impl(&pool, task_input("复核图纸", "滨海施工图"))
            .await
            .unwrap();
        assert_eq!(t.phase, "施工图");
        let phases = list_phases_impl(&pool).await.unwrap();
        let sg = phases.iter().find(|p| p.name == "施工图").unwrap();

        rename_phase_impl(&pool, sg.id, "施工图设计").await.unwrap();
        let (tphase,): (String,) = sqlx::query_as("SELECT phase FROM tasks WHERE id = ?")
            .bind(&t.id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(tphase, "施工图设计", "tasks.phase 应级联改写");
        let (pphase,): (String,) =
            sqlx::query_as("SELECT current_phase FROM projects WHERE name = '滨海'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(pphase, "施工图设计", "projects.current_phase 应级联改写");

        // 同名无操作；改名为已存在值报错；不存在 id 报 RowNotFound
        let sg2 = list_phases_impl(&pool)
            .await
            .unwrap()
            .into_iter()
            .find(|p| p.name == "施工图设计")
            .unwrap();
        rename_phase_impl(&pool, sg2.id, "施工图设计").await.unwrap();
        assert!(rename_phase_impl(&pool, sg2.id, "验收").await.is_err());
        assert!(matches!(
            rename_phase_impl(&pool, 99999, "随便").await,
            Err(sqlx::Error::RowNotFound)
        ));
        cleanup(pool, path).await;
    }

    /// 重命名类型：级联 tasks.action_type。
    #[tokio::test]
    async fn rename_action_type_cascades() {
        let (pool, path) = fresh_pool("rename-at").await;
        let mut input = task_input("整理素材", "滨海施工图");
        input.action_type = Some("素材".to_string());
        let t = create_task_impl(&pool, input).await.unwrap();
        let actions = list_action_types_impl(&pool).await.unwrap();
        let sc = actions.iter().find(|a| a.name == "素材").unwrap();
        rename_action_type_impl(&pool, sc.id, "素材收集").await.unwrap();
        let (at,): (String,) = sqlx::query_as("SELECT action_type FROM tasks WHERE id = ?")
            .bind(&t.id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(at, "素材收集");
        cleanup(pool, path).await;
    }

    /// 删除语义 c：无引用直接删；有引用不带 transfer_to 报错（含引用数）；
    /// 带 transfer_to 级联转移后删除。
    #[tokio::test]
    async fn delete_phase_requires_transfer_when_referenced() {
        let (pool, path) = fresh_pool("del-phase").await;
        // 无引用：新增"运维"后直接删
        let yw = create_phase_impl(&pool, "运维").await.unwrap();
        delete_phase_impl(&pool, yw.id, None).await.unwrap();
        assert!(!list_phases_impl(&pool)
            .await
            .unwrap()
            .iter()
            .any(|p| p.name == "运维"));

        // 有引用：种子任务 phase=施工图（滨海多条）+ 种子项目 current_phase=施工图
        let phases = list_phases_impl(&pool).await.unwrap();
        let sg = phases.iter().find(|p| p.name == "施工图").unwrap();
        let err = delete_phase_impl(&pool, sg.id, None).await.unwrap_err();
        let msg = err.to_string();
        assert!(msg.contains("条引用"), "错误应附引用数：{msg}");

        // 转移目标非法：自身 / 不在词表
        assert!(delete_phase_impl(&pool, sg.id, Some("施工图".to_string()))
            .await
            .is_err());
        assert!(delete_phase_impl(&pool, sg.id, Some("不存在的".to_string()))
            .await
            .is_err());

        // 正常转移：施工图 → 施工配合
        delete_phase_impl(&pool, sg.id, Some("施工配合".to_string()))
            .await
            .unwrap();
        let (left,): (i64,) =
            sqlx::query_as("SELECT COUNT(*) FROM tasks WHERE phase = '施工图'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(left, 0, "引用应全部转移");
        let (moved,): (i64,) =
            sqlx::query_as("SELECT COUNT(*) FROM tasks WHERE phase = '施工配合'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert!(moved > 0);
        let (pphase,): (String,) =
            sqlx::query_as("SELECT current_phase FROM projects WHERE name = '滨海'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(pphase, "施工配合");
        assert!(!list_phases_impl(&pool)
            .await
            .unwrap()
            .iter()
            .any(|p| p.name == "施工图"));
        cleanup(pool, path).await;
    }

    /// 删除类型：有引用必须转移。
    #[tokio::test]
    async fn delete_action_type_requires_transfer() {
        let (pool, path) = fresh_pool("del-at").await;
        let actions = list_action_types_impl(&pool).await.unwrap();
        let ht = actions.iter().find(|a| a.name == "互提").unwrap(); // 种子有引用
        assert!(delete_action_type_impl(&pool, ht.id, None).await.is_err());
        delete_action_type_impl(&pool, ht.id, Some("其他".to_string()))
            .await
            .unwrap();
        let (left,): (i64,) =
            sqlx::query_as("SELECT COUNT(*) FROM tasks WHERE action_type = '互提'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(left, 0);
        cleanup(pool, path).await;
    }

    /// 拖动排序：整表按传入 id 顺序重排，步长 1000。
    #[tokio::test]
    async fn reorder_phases_reassigns_order() {
        let (pool, path) = fresh_pool("reorder").await;
        let phases = list_phases_impl(&pool).await.unwrap();
        let mut ids: Vec<i64> = phases.iter().map(|p| p.id).collect();
        ids.reverse();
        reorder_phases_impl(&pool, &ids).await.unwrap();
        let after = list_phases_impl(&pool).await.unwrap();
        assert_eq!(
            names(&after),
            vec!["归档", "清概", "验收", "施工配合", "施工图", "初步设计", "可研"]
        );
        assert!(after
            .windows(2)
            .all(|w| (w[1].sort_order - w[0].sort_order - 1000.0).abs() < 1e-9));
        cleanup(pool, path).await;
    }

    /// delete_project：无引用直接删；有任务引用必须转移（级联 tasks.project_id）。
    #[tokio::test]
    async fn delete_project_requires_transfer_when_referenced() {
        let (pool, path) = fresh_pool("del-proj").await;
        // 新建无引用项目 → 直接删
        let t = create_task_impl(&pool, task_input("占位", "临时项目")).await.unwrap();
        let projects = crate::commands::list_projects_impl(&pool).await.unwrap();
        let tmp = projects.iter().find(|p| p.name == "临时项目").unwrap().clone();
        crate::commands::delete_task_impl(&pool, &t.id).await.unwrap();
        delete_project_impl(&pool, &tmp.id, None).await.unwrap();
        assert!(!crate::commands::list_projects_impl(&pool)
            .await
            .unwrap()
            .iter()
            .any(|p| p.name == "临时项目"));

        // 有引用：种子"滨海"有多条任务
        let projects = crate::commands::list_projects_impl(&pool).await.unwrap();
        let zh = projects.iter().find(|p| p.name == "滨海").unwrap().clone();
        let dl = projects.iter().find(|p| p.name == "西站枢纽").unwrap().clone();
        let err = delete_project_impl(&pool, &zh.id, None).await.unwrap_err();
        assert!(err.to_string().contains("条引用"), "错误应附引用数：{err}");

        delete_project_impl(&pool, &zh.id, Some(dl.id.clone()))
            .await
            .unwrap();
        let (left,): (i64,) =
            sqlx::query_as("SELECT COUNT(*) FROM tasks WHERE project_id = ?")
                .bind(&zh.id)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(left, 0, "任务应全部转移到西站枢纽");
        let (moved,): (i64,) =
            sqlx::query_as("SELECT COUNT(*) FROM tasks WHERE project_id = ?")
                .bind(&dl.id)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert!(moved > 0);
        cleanup(pool, path).await;
    }

    /// rename_project：改名生效；与已有项目重名报错；不存在报 RowNotFound。
    #[tokio::test]
    async fn rename_project_round_trip() {
        let (pool, path) = fresh_pool("rename-proj").await;
        let projects = crate::commands::list_projects_impl(&pool).await.unwrap();
        let zh = projects.iter().find(|p| p.name == "滨海").unwrap().clone();
        let renamed = rename_project_impl(&pool, &zh.id, "滨海线").await.unwrap();
        assert_eq!(renamed.name, "滨海线");
        assert_eq!(renamed.id, zh.id, "id 不变，tasks 外键无需级联");
        assert!(rename_project_impl(&pool, &zh.id, "西站枢纽").await.is_err());
        assert!(matches!(
            rename_project_impl(&pool, "no-such-id", "任意").await,
            Err(sqlx::Error::RowNotFound)
        ));
        cleanup(pool, path).await;
    }

    /// reorder_projects：整表按传入 id 顺序重排。
    #[tokio::test]
    async fn reorder_projects_reassigns_order() {
        let (pool, path) = fresh_pool("reorder-proj").await;
        let projects = crate::commands::list_projects_impl(&pool).await.unwrap();
        let mut ids: Vec<String> = projects.iter().map(|p| p.id.clone()).collect();
        ids.reverse();
        reorder_projects_impl(&pool, &ids).await.unwrap();
        let after = crate::commands::list_projects_impl(&pool).await.unwrap();
        let after_ids: Vec<&str> = after.iter().map(|p| p.id.as_str()).collect();
        let want: Vec<&str> = ids.iter().map(|s| s.as_str()).collect();
        assert_eq!(after_ids, want);
        cleanup(pool, path).await;
    }
}
