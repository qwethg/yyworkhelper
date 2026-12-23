//! 卡 3：任务与项目的 Tauri command 层。
//! 架构红线：SQLite 只许 Rust 层碰；前端一律经这里的 command 读写数据。
//! 结构：`*_impl` 为可单测的纯逻辑（传 &SqlitePool），`#[tauri::command]` 仅做薄封装。

use serde::{Deserialize, Serialize};
use sqlx::{QueryBuilder, Sqlite, SqlitePool};
use tauri::{AppHandle, State};
use uuid::Uuid;

use crate::db;
use crate::parser::{parse_quick_input, ParsedTask};
use crate::phase::strip_phase;

// ── 模型 ────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub r#type: String,
    pub status: String,
    pub color: String,
    pub current_phase: String,
    pub created_date: String,
    /// Phase 5 · C 卡：手动排序序号（标签管理拖动排序，步长 1000）
    pub sort_order: f64,
}

/// tasks 行 + JOIN 出来的项目名/颜色。
#[derive(Debug, sqlx::FromRow)]
struct TaskRow {
    id: String,
    title: String,
    project_id: String,
    phase: String,
    action_type: String,
    status: String,
    priority: String,
    due_date: Option<String>,
    start_date: Option<String>,
    completed_date: Option<String>,
    created_date: String,
    description: String,
    contacts: String, // DB 里是 JSON 字符串
    file_names: String, // DB 里是 JSON 字符串（P3 卡 5，与 contacts 同构）
    /// P3 卡 6：流转模板名（''=未关联；词表在 flow.rs，不落库）
    flow_template: String,
    /// P3 卡 6：当前步序（1 起；未关联时无意义，恒为 0）
    flow_step: i32,
    ai_parsed: bool,
    blocked: bool,
    blocked_reason: String,
    /// Phase 5 · A 卡：手动排序序号（全局一份，步长 1000 分数插入）
    sort_order: f64,
    project_name: String,
    project_color: String,
}

/// 返回给前端的任务（contacts 解析为数组，连带项目名/颜色）。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub title: String,
    pub project_id: String,
    pub project_name: String,
    pub project_color: String,
    pub phase: String,
    pub action_type: String,
    pub status: String,
    pub priority: String,
    pub due_date: Option<String>,
    pub start_date: Option<String>,
    pub completed_date: Option<String>,
    pub created_date: String,
    pub description: String,
    pub contacts: Vec<String>,
    /// P3 卡 5：关联文件名（轻量字段，仅存文件名不存路径）
    pub file_names: Vec<String>,
    /// P3 卡 6：流转模板名（''=未关联；内置 4 模板见 flow.rs）
    pub flow_template: String,
    /// P3 卡 6：当前步序（1 起；未关联时无意义，恒为 0）
    pub flow_step: i32,
    pub ai_parsed: bool,
    /// P2.5 卡 3：阻塞标记（看板"阻塞中"列）
    pub blocked: bool,
    pub blocked_reason: String,
    /// Phase 5 · A 卡：手动排序序号（看板列内/列表共用，升序）
    pub sort_order: f64,
}

impl TaskRow {
    fn into_task(self) -> Task {
        Task {
            id: self.id,
            title: self.title,
            project_id: self.project_id,
            project_name: self.project_name,
            project_color: self.project_color,
            phase: self.phase,
            action_type: self.action_type,
            status: self.status,
            priority: self.priority,
            due_date: self.due_date,
            start_date: self.start_date,
            completed_date: self.completed_date,
            created_date: self.created_date,
            description: self.description,
            contacts: serde_json::from_str(&self.contacts).unwrap_or_default(),
            file_names: serde_json::from_str(&self.file_names).unwrap_or_default(),
            flow_template: self.flow_template,
            flow_step: self.flow_step,
            ai_parsed: self.ai_parsed,
            blocked: self.blocked,
            blocked_reason: self.blocked_reason,
            sort_order: self.sort_order,
        }
    }
}

// ── 入参 ────────────────────────────────────────────────────

/// list_tasks 过滤条件，全部可选；缺省 = 全部任务。
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TaskFilter {
    pub statuses: Option<Vec<String>>,
    pub due_from: Option<String>,
    pub due_to: Option<String>,
    pub project_id: Option<String>,
    pub ai_parsed: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTaskInput {
    pub title: String,
    /// 标签文本（如"滨海施工图"），按 v4 4.1 剥离归并/新建项目。
    pub project_tag: String,
    /// 显式指定阶段时覆盖剥离/沿用结果。
    pub phase: Option<String>,
    /// 新建项目时的类型（归并到已有项目时忽略），默认 work。
    pub project_type: Option<String>,
    pub action_type: Option<String>,
    pub status: Option<String>,
    pub priority: Option<String>,
    pub due_date: Option<String>,
    pub start_date: Option<String>,
    pub description: Option<String>,
    pub contacts: Option<Vec<String>>,
    /// P3 卡 6：关联流转模板（内置 4 模板名）；关联即 flow_step 从 1 起
    pub flow_template: Option<String>,
    pub ai_parsed: Option<bool>,
}

/// 部分更新：None = 不改；due_date/start_date 用双层 Option 区分
/// 「不传」（None）与「清空」（Some(None)，即 JSON null）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTaskInput {
    pub id: String,
    pub title: Option<String>,
    /// 卡 7：编辑待确认任务时可改项目（按 v4 4.1 剥离归并/新建）。
    pub project_tag: Option<String>,
    pub phase: Option<String>,
    pub action_type: Option<String>,
    pub status: Option<String>,
    pub priority: Option<String>,
    #[serde(default, deserialize_with = "nullable")]
    pub due_date: Option<Option<String>>,
    #[serde(default, deserialize_with = "nullable")]
    pub start_date: Option<Option<String>>,
    pub description: Option<String>,
    pub contacts: Option<Vec<String>>,
    /// P3 卡 5：关联文件名；不传 = 不改
    pub file_names: Option<Vec<String>>,
    pub ai_parsed: Option<bool>,
    /// P3 卡 6：流转模板；传 '' = 解除关联（flow_step 归 0）；不传 = 不改
    pub flow_template: Option<String>,
    /// P3 卡 6：推进步序（须在该模板 1..=步骤数 内）；不传 = 不改
    pub flow_step: Option<i32>,
    /// P2.5 卡 3：置阻/解阻；置阻时 blocked_reason 可一并传（可空串）
    pub blocked: Option<bool>,
    pub blocked_reason: Option<String>,
    /// Phase 5 · A 卡：手动排序序号（拖拽落点）；不传 = 不改
    pub sort_order: Option<f64>,
}

fn nullable<'de, D, T>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    Ok(Some(Option::deserialize(deserializer)?))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProjectInput {
    pub name: String,
    pub r#type: Option<String>,
    pub color: Option<String>,
    pub current_phase: Option<String>,
}

// ── 纯逻辑（可单测） ─────────────────────────────────────────

const BASE_SELECT: &str = "SELECT t.*, p.name AS project_name, p.color AS project_color
     FROM tasks t JOIN projects p ON p.id = t.project_id";

/// 自动新建项目的默认颜色（设置页可改色，卡 9）。
const AUTO_PROJECT_COLOR: &str = "#868e96";

/// v4 4.1：标签文本 → 项目归并。
/// 尾部剥离阶段词（Phase 5 · C 卡：词表从 DB phases 表加载）；项目已存在则归并
/// （未剥出阶段时沿用项目 current_phase），不存在则按 new_project_type 新建。
/// 新项目追加在排序末尾（sort_order = max + 1000）。返回 (项目, 任务应采用阶段)。
pub async fn resolve_project(
    pool: &SqlitePool,
    tag: &str,
    new_project_type: &str,
) -> Result<(Project, String), sqlx::Error> {
    let words = crate::tags::phase_names_with_aliases(pool).await?;
    let (name, phase) = strip_phase(tag, &words);
    // 别名归一（"初设"→"初步设计"，与 migration 0009 存量归并同口径）
    let phase = phase.map(|p| crate::phase::canonical_phase(&p));
    let existing: Option<Project> = sqlx::query_as("SELECT * FROM projects WHERE name = ?")
        .bind(&name)
        .fetch_optional(pool)
        .await?;
    if let Some(project) = existing {
        let phase = phase.unwrap_or_else(|| project.current_phase.clone());
        return Ok((project, phase));
    }

    let (max_order,): (Option<f64>,) =
        sqlx::query_as("SELECT MAX(sort_order) FROM projects")
            .fetch_one(pool)
            .await?;
    let project = Project {
        id: Uuid::new_v4().to_string(),
        name,
        r#type: new_project_type.to_string(),
        status: "active".to_string(),
        color: AUTO_PROJECT_COLOR.to_string(),
        current_phase: phase.clone().unwrap_or_default(),
        created_date: db::d(db::today()),
        sort_order: max_order.map(|m| m + 1000.0).unwrap_or(1000.0),
    };
    sqlx::query(
        "INSERT INTO projects (id, name, type, status, color, current_phase, created_date, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&project.id)
    .bind(&project.name)
    .bind(&project.r#type)
    .bind(&project.status)
    .bind(&project.color)
    .bind(&project.current_phase)
    .bind(&project.created_date)
    .bind(project.sort_order)
    .execute(pool)
    .await?;
    // 剥出的新阶段词收进词表（与项目自动归并一致）
    if let Some(p) = &phase {
        crate::tags::ensure_task_tags(pool, p, "").await?;
    }
    let phase = phase.unwrap_or_default();
    Ok((project, phase))
}

async fn get_task(pool: &SqlitePool, id: &str) -> Result<Task, sqlx::Error> {
    let row: TaskRow = sqlx::query_as(&format!("{BASE_SELECT} WHERE t.id = ?"))
        .bind(id)
        .fetch_one(pool)
        .await?;
    Ok(row.into_task())
}

pub async fn list_tasks_impl(
    pool: &SqlitePool,
    filter: &TaskFilter,
) -> Result<Vec<Task>, sqlx::Error> {
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(BASE_SELECT);
    qb.push(" WHERE 1 = 1");
    if let Some(statuses) = &filter.statuses {
        if !statuses.is_empty() {
            qb.push(" AND t.status IN (");
            let mut sep = qb.separated(", ");
            for s in statuses {
                sep.push_bind(s);
            }
            qb.push(")");
        }
    }
    if let Some(from) = &filter.due_from {
        qb.push(" AND t.due_date >= ").push_bind(from);
    }
    if let Some(to) = &filter.due_to {
        qb.push(" AND t.due_date <= ").push_bind(to);
    }
    if let Some(project_id) = &filter.project_id {
        qb.push(" AND t.project_id = ").push_bind(project_id);
    }
    if let Some(ai_parsed) = filter.ai_parsed {
        qb.push(" AND t.ai_parsed = ").push_bind(ai_parsed);
    }
    // 无截止日排后，其余按截止日升序；同截止日按创建日倒序
    qb.push(" ORDER BY t.due_date IS NULL, t.due_date, t.created_date DESC");
    let rows: Vec<TaskRow> = qb.build_query_as().fetch_all(pool).await?;
    Ok(rows.into_iter().map(TaskRow::into_task).collect())
}

pub async fn create_task_impl(
    pool: &SqlitePool,
    input: CreateTaskInput,
) -> Result<Task, sqlx::Error> {
    let (project, phase) = resolve_project(
        pool,
        &input.project_tag,
        input.project_type.as_deref().unwrap_or("work"),
    )
    .await?;
    let phase = input.phase.unwrap_or(phase);

    let id = Uuid::new_v4().to_string();
    let contacts = serde_json::to_string(&input.contacts.unwrap_or_default())
        .unwrap_or_else(|_| "[]".to_string());
    // P3 卡 6：关联流转模板即 flow_step 从 1 起；模板名须在内置 4 模板内
    let flow_template = input.flow_template.unwrap_or_default();
    let flow_step = if flow_template.is_empty() {
        0
    } else {
        if crate::flow::template_steps(&flow_template).is_none() {
            return Err(sqlx::Error::Protocol(format!(
                "非法流转模板：{flow_template}（须为内置 4 模板之一）"
            )));
        }
        1
    };
    // Phase 5 · A 卡：新任务进列表/看板顶部（sort_order = 全表最小值 - 1000，空表给 0）
    let (min_order,): (Option<f64>,) = sqlx::query_as("SELECT MIN(sort_order) FROM tasks")
        .fetch_one(pool)
        .await?;
    let sort_order = min_order.map(|m| m - 1000.0).unwrap_or(0.0);
    // Phase 5 · C 卡：阶段/类型新值自动收进词表（与项目自动归并一致）
    crate::tags::ensure_task_tags(
        pool,
        &phase,
        input.action_type.as_deref().unwrap_or("其他"),
    )
    .await?;
    sqlx::query(
        "INSERT INTO tasks
             (id, title, project_id, phase, action_type, status, priority,
              due_date, start_date, completed_date, created_date,
              description, contacts, ai_parsed, flow_template, flow_step, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&input.title)
    .bind(&project.id)
    .bind(&phase)
    .bind(input.action_type.as_deref().unwrap_or("其他"))
    .bind(input.status.as_deref().unwrap_or("todo"))
    .bind(input.priority.as_deref().unwrap_or("medium"))
    .bind(&input.due_date)
    .bind(&input.start_date)
    .bind(db::d(db::today()))
    .bind(input.description.as_deref().unwrap_or(""))
    .bind(&contacts)
    .bind(input.ai_parsed.unwrap_or(true))
    .bind(&flow_template)
    .bind(flow_step)
    .bind(sort_order)
    .execute(pool)
    .await?;
    get_task(pool, &id).await
}

pub async fn update_task_impl(
    pool: &SqlitePool,
    input: UpdateTaskInput,
) -> Result<Task, sqlx::Error> {
    let cur = get_task(pool, &input.id).await?; // 不存在 → RowNotFound

    // 改项目：重新走 4.1 剥离归并/新建；phase 显式传入优先，否则用剥离/沿用结果
    let (project_id, resolved_phase) = match &input.project_tag {
        Some(tag) => {
            let (project, phase) = resolve_project(pool, tag, "work").await?;
            (project.id, Some(phase))
        }
        None => (cur.project_id.clone(), None),
    };

    let title = input.title.unwrap_or(cur.title);
    let phase = input.phase.or(resolved_phase).unwrap_or(cur.phase);
    let action_type = input.action_type.unwrap_or(cur.action_type);
    let status = input.status.unwrap_or(cur.status);
    let priority = input.priority.unwrap_or(cur.priority);
    let due_date = input.due_date.unwrap_or(cur.due_date);
    let start_date = input.start_date.unwrap_or(cur.start_date);
    let description = input.description.unwrap_or(cur.description);
    let contacts = match input.contacts {
        Some(c) => serde_json::to_string(&c).unwrap_or_else(|_| "[]".to_string()),
        None => serde_json::to_string(&cur.contacts).unwrap_or_else(|_| "[]".to_string()),
    };
    let file_names = match input.file_names {
        Some(f) => serde_json::to_string(&f).unwrap_or_else(|_| "[]".to_string()),
        None => serde_json::to_string(&cur.file_names).unwrap_or_else(|_| "[]".to_string()),
    };
    let ai_parsed = input.ai_parsed.unwrap_or(cur.ai_parsed);
    // P3 卡 6：流转模板与步序的归一/校验——
    // 未关联（''）时步序恒为 0；关联时步序须在 1..=步骤数 内（关联未传步序默认从 1 起）；
    // 模板名不在内置 4 模板内报 Protocol 错误（前端禁用末步推进，此处兜底）。
    let flow_template = input.flow_template.unwrap_or(cur.flow_template);
    let mut flow_step = input.flow_step.unwrap_or(cur.flow_step);
    if flow_template.is_empty() {
        flow_step = 0;
    } else {
        let steps = crate::flow::template_steps(&flow_template).ok_or_else(|| {
            sqlx::Error::Protocol(format!(
                "非法流转模板：{flow_template}（须为内置 4 模板之一）"
            ))
        })?;
        if flow_step == 0 {
            flow_step = 1;
        }
        if flow_step < 1 || flow_step as usize > steps.len() {
            return Err(sqlx::Error::Protocol(format!(
                "flow_step 超出范围：{flow_step}（模板「{flow_template}」共 {} 步）",
                steps.len()
            )));
        }
    }
    let blocked = input.blocked.unwrap_or(cur.blocked);
    let blocked_reason = input.blocked_reason.unwrap_or(cur.blocked_reason);
    let sort_order = input.sort_order.unwrap_or(cur.sort_order);
    // Phase 5 · C 卡：阶段/类型新值自动收进词表（与项目自动归并一致）
    crate::tags::ensure_task_tags(pool, &phase, &action_type).await?;
    // 取消完成（2026-08-12）：status 回退非 done 时清空 completed_date，避免速报/统计残留
    let completed_date: Option<String> = if status == "done" {
        cur.completed_date.clone()
    } else {
        None
    };

    sqlx::query(
        "UPDATE tasks SET title = ?, project_id = ?, phase = ?, action_type = ?, status = ?, priority = ?,
             due_date = ?, start_date = ?, description = ?, contacts = ?, file_names = ?, ai_parsed = ?,
             flow_template = ?, flow_step = ?, blocked = ?, blocked_reason = ?, completed_date = ?, sort_order = ?
         WHERE id = ?",
    )
    .bind(&title)
    .bind(&project_id)
    .bind(&phase)
    .bind(&action_type)
    .bind(&status)
    .bind(&priority)
    .bind(&due_date)
    .bind(&start_date)
    .bind(&description)
    .bind(&contacts)
    .bind(&file_names)
    .bind(ai_parsed)
    .bind(&flow_template)
    .bind(flow_step)
    .bind(blocked)
    .bind(&blocked_reason)
    .bind(&completed_date)
    .bind(sort_order)
    .bind(&input.id)
    .execute(pool)
    .await?;
    get_task(pool, &input.id).await
}

pub async fn complete_task_impl(pool: &SqlitePool, id: &str) -> Result<Task, sqlx::Error> {
    let result = sqlx::query("UPDATE tasks SET status = 'done', completed_date = ? WHERE id = ?")
        .bind(db::d(db::today()))
        .bind(id)
        .execute(pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(sqlx::Error::RowNotFound);
    }
    get_task(pool, id).await
}

pub async fn delete_task_impl(pool: &SqlitePool, id: &str) -> Result<(), sqlx::Error> {
    let result = sqlx::query("DELETE FROM tasks WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(sqlx::Error::RowNotFound);
    }
    Ok(())
}

/// Phase 5 · A 卡：sort_order 分数插入间隙耗尽时的兜底——
/// 全表按现顺序（sort_order 升序，同值按创建日倒序）以 1000 步长重编号。
pub async fn renumber_sort_orders_impl(pool: &SqlitePool) -> Result<(), sqlx::Error> {
    let ids: Vec<(String,)> =
        sqlx::query_as("SELECT id FROM tasks ORDER BY sort_order, created_date DESC")
            .fetch_all(pool)
            .await?;
    for (i, (id,)) in ids.iter().enumerate() {
        sqlx::query("UPDATE tasks SET sort_order = ? WHERE id = ?")
            .bind((i as f64 + 1.0) * 1000.0)
            .bind(id)
            .execute(pool)
            .await?;
    }
    Ok(())
}

pub async fn list_projects_impl(pool: &SqlitePool) -> Result<Vec<Project>, sqlx::Error> {
    // Phase 5 · C 卡：sort_order 主导（标签管理拖动排序），created_date/name 兜底同迁移初值口径
    sqlx::query_as("SELECT * FROM projects ORDER BY sort_order, created_date, name")
        .fetch_all(pool)
        .await
}

// ── Phase 5 · B 卡：列表排序方式（settings 键值表持久化） ─────

const LIST_SORT_MODE_KEY: &str = "list_sort_mode";
const LIST_SORT_MODES: [&str; 3] = ["manual", "dueDate", "priority"];

/// 读列表排序方式：无记录或非法值一律回退 "manual"（默认手动）。
pub async fn list_sort_mode_impl(pool: &SqlitePool) -> Result<String, sqlx::Error> {
    let v = db::get_setting(pool, LIST_SORT_MODE_KEY).await?;
    Ok(match v.as_deref() {
        Some(m) if LIST_SORT_MODES.contains(&m) => m.to_string(),
        _ => "manual".to_string(),
    })
}

/// 写列表排序方式；非法值报 Protocol 错误。
pub async fn set_list_sort_mode_impl(pool: &SqlitePool, mode: &str) -> Result<(), sqlx::Error> {
    if !LIST_SORT_MODES.contains(&mode) {
        return Err(sqlx::Error::Protocol(format!(
            "非法列表排序方式：{mode}（须为 manual/dueDate/priority）"
        )));
    }
    db::set_setting(pool, LIST_SORT_MODE_KEY, mode).await
}

/// P3 卡 4：项目阶段推进。仅更新 current_phase，其余字段不动；
/// Phase 5 · C 卡：phase 必须在 DB 阶段词表（phases 表，即阶段链）内，否则报 Protocol 错误；
/// 项目不存在报 RowNotFound。
pub async fn update_project_phase_impl(
    pool: &SqlitePool,
    project_id: &str,
    phase: &str,
) -> Result<Project, sqlx::Error> {
    let chain = crate::tags::phase_names(pool).await?;
    if !chain.iter().any(|p| p == phase) {
        return Err(sqlx::Error::Protocol(format!(
            "非法阶段：{phase}（须在阶段词表内）"
        )));
    }
    let result = sqlx::query("UPDATE projects SET current_phase = ? WHERE id = ?")
        .bind(phase)
        .bind(project_id)
        .execute(pool)
        .await?;
    if result.rows_affected() == 0 {
        return Err(sqlx::Error::RowNotFound);
    }
    sqlx::query_as("SELECT * FROM projects WHERE id = ?")
        .bind(project_id)
        .fetch_one(pool)
        .await
}

/// 卡 5：快速录入解析（规则引擎）。取已知项目名 + DB 词表（阶段/动作）后调 parser 纯函数（v4 4.3 第一层）。
pub async fn parse_task_input_impl(
    pool: &SqlitePool,
    text: &str,
) -> Result<ParsedTask, sqlx::Error> {
    let known: Vec<String> = list_projects_impl(pool)
        .await?
        .into_iter()
        .map(|p| p.name)
        .collect();
    let phase_words = crate::tags::phase_names_with_aliases(pool).await?;
    let action_words = crate::tags::action_type_names(pool).await?;
    Ok(parse_quick_input(
        text,
        &known,
        &phase_words,
        &action_words,
        db::today(),
    ))
}

/// 显式建项目；同名已存在时直接返回已有项目（幂等，避免重复"滨海"）。
pub async fn create_project_impl(
    pool: &SqlitePool,
    input: CreateProjectInput,
) -> Result<Project, sqlx::Error> {
    let existing: Option<Project> = sqlx::query_as("SELECT * FROM projects WHERE name = ?")
        .bind(&input.name)
        .fetch_optional(pool)
        .await?;
    if let Some(project) = existing {
        return Ok(project);
    }

    let (max_order,): (Option<f64>,) =
        sqlx::query_as("SELECT MAX(sort_order) FROM projects")
            .fetch_one(pool)
            .await?;
    let project = Project {
        id: Uuid::new_v4().to_string(),
        name: input.name,
        r#type: input.r#type.unwrap_or_else(|| "work".to_string()),
        status: "active".to_string(),
        color: input.color.unwrap_or_else(|| AUTO_PROJECT_COLOR.to_string()),
        current_phase: input.current_phase.unwrap_or_default(),
        created_date: db::d(db::today()),
        // Phase 5 · C 卡：新项目追加在排序末尾
        sort_order: max_order.map(|m| m + 1000.0).unwrap_or(1000.0),
    };
    sqlx::query(
        "INSERT INTO projects (id, name, type, status, color, current_phase, created_date, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&project.id)
    .bind(&project.name)
    .bind(&project.r#type)
    .bind(&project.status)
    .bind(&project.color)
    .bind(&project.current_phase)
    .bind(&project.created_date)
    .bind(project.sort_order)
    .execute(pool)
    .await?;
    // 显式指定的阶段收进词表
    if !project.current_phase.is_empty() {
        crate::tags::ensure_task_tags(pool, &project.current_phase, "").await?;
    }
    Ok(project)
}

// ── Tauri command 薄封装 ─────────────────────────────────────

#[tauri::command]
pub async fn list_tasks(
    pool: State<'_, SqlitePool>,
    filter: Option<TaskFilter>,
) -> Result<Vec<Task>, String> {
    list_tasks_impl(pool.inner(), &filter.unwrap_or_default())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn create_task(
    pool: State<'_, SqlitePool>,
    app: AppHandle,
    input: CreateTaskInput,
) -> Result<Task, String> {
    let task = create_task_impl(pool.inner(), input)
        .await
        .map_err(|e| e.to_string())?;
    crate::exporter::export_after_write(pool.inner(), &app).await;
    Ok(task)
}

#[tauri::command]
pub async fn update_task(
    pool: State<'_, SqlitePool>,
    app: AppHandle,
    input: UpdateTaskInput,
) -> Result<Task, String> {
    let task = update_task_impl(pool.inner(), input)
        .await
        .map_err(|e| e.to_string())?;
    crate::exporter::export_after_write(pool.inner(), &app).await;
    Ok(task)
}

#[tauri::command]
pub async fn complete_task(
    pool: State<'_, SqlitePool>,
    app: AppHandle,
    id: String,
) -> Result<Task, String> {
    let task = complete_task_impl(pool.inner(), &id)
        .await
        .map_err(|e| e.to_string())?;
    crate::exporter::export_after_write(pool.inner(), &app).await;
    Ok(task)
}

#[tauri::command]
pub async fn delete_task(
    pool: State<'_, SqlitePool>,
    app: AppHandle,
    id: String,
) -> Result<(), String> {
    delete_task_impl(pool.inner(), &id)
        .await
        .map_err(|e| e.to_string())?;
    crate::exporter::export_after_write(pool.inner(), &app).await;
    Ok(())
}

#[tauri::command]
pub async fn renumber_sort_orders(
    pool: State<'_, SqlitePool>,
    app: AppHandle,
) -> Result<(), String> {
    renumber_sort_orders_impl(pool.inner())
        .await
        .map_err(|e| e.to_string())?;
    crate::exporter::export_after_write(pool.inner(), &app).await;
    Ok(())
}

/// Phase 5 · B 卡：读列表排序方式（无记录 = "manual"）。
#[tauri::command]
pub async fn get_list_sort_mode(pool: State<'_, SqlitePool>) -> Result<String, String> {
    list_sort_mode_impl(pool.inner())
        .await
        .map_err(|e| e.to_string())
}

/// Phase 5 · B 卡：写列表排序方式。
#[tauri::command]
pub async fn set_list_sort_mode(
    pool: State<'_, SqlitePool>,
    mode: String,
) -> Result<(), String> {
    set_list_sort_mode_impl(pool.inner(), &mode)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_projects(pool: State<'_, SqlitePool>) -> Result<Vec<Project>, String> {
    list_projects_impl(pool.inner())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn parse_task_input(
    pool: State<'_, SqlitePool>,
    text: String,
) -> Result<ParsedTask, String> {
    parse_task_input_impl(pool.inner(), &text)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn create_project(
    pool: State<'_, SqlitePool>,
    app: AppHandle,
    input: CreateProjectInput,
) -> Result<Project, String> {
    let project = create_project_impl(pool.inner(), input)
        .await
        .map_err(|e| e.to_string())?;
    crate::exporter::export_after_write(pool.inner(), &app).await;
    Ok(project)
}

#[tauri::command]
pub async fn update_project_phase(
    pool: State<'_, SqlitePool>,
    app: AppHandle,
    project_id: String,
    phase: String,
) -> Result<Project, String> {
    let project = update_project_phase_impl(pool.inner(), &project_id, &phase)
        .await
        .map_err(|e| e.to_string())?;
    crate::exporter::export_after_write(pool.inner(), &app).await;
    Ok(project)
}

// ── 测试 ────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::init_db;

    /// 临时库（含种子：3 项目 + 10 任务），UUID 命名避免并发冲突。
    async fn seeded_pool(tag: &str) -> (SqlitePool, std::path::PathBuf) {
        let path = std::env::temp_dir().join(format!("workhelper-cmd-{tag}-{}.db", Uuid::new_v4()));
        let pool = init_db(&path).await.expect("init_db 应成功");
        (pool, path)
    }

    async fn cleanup(pool: SqlitePool, path: std::path::PathBuf) {
        pool.close().await;
        let _ = std::fs::remove_file(path);
    }

    fn create_input(title: &str, tag: &str) -> CreateTaskInput {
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

    /// 全链路：建项目 → 建任务 → 改 → 完成 → 删 → 查过滤。
    #[tokio::test]
    async fn crud_full_chain() {
        let (pool, path) = seeded_pool("crud").await;

        // 建项目（显式）
        let p = create_project_impl(
            &pool,
            CreateProjectInput {
                name: "南昆".to_string(),
                r#type: Some("work".to_string()),
                color: Some("#ae3ec9".to_string()),
                current_phase: Some("初步设计".to_string()),
            },
        )
        .await
        .unwrap();
        assert_eq!(p.name, "南昆");
        assert_eq!(p.color, "#ae3ec9");
        // 同名再建 → 幂等返回已有
        let again = create_project_impl(
            &pool,
            CreateProjectInput {
                name: "南昆".to_string(),
                r#type: None,
                color: None,
                current_phase: None,
            },
        )
        .await
        .unwrap();
        assert_eq!(again.id, p.id, "同名建项目应幂等");

        // 建任务：归并到种子项目"滨海"（标签带阶段词）
        let t1 = create_task_impl(&pool, create_input("通信图纸复核", "滨海施工图"))
            .await
            .unwrap();
        assert_eq!(t1.project_name, "滨海");
        assert_eq!(t1.phase, "施工图");
        assert_eq!(t1.status, "todo");
        assert_eq!(t1.priority, "medium");
        assert!(t1.ai_parsed);
        assert_eq!(t1.project_color, "#1c7ed6", "应连带种子项目颜色");

        // 建任务：无阶段词标签 → 新建项目，阶段取新项目 current_phase（空）
        let t2 = create_task_impl(&pool, create_input("差旅报销", "报销"))
            .await
            .unwrap();
        assert_eq!(t2.project_name, "报销");
        assert_eq!(t2.phase, "");
        // 同一标签再建 → 归并，不再新建项目
        let t3 = create_task_impl(&pool, create_input("住宿费报销", "报销"))
            .await
            .unwrap();
        assert_eq!(t3.project_id, t2.project_id, "同标签应归并");
        let projects = list_projects_impl(&pool).await.unwrap();
        assert_eq!(
            projects.iter().filter(|x| x.name == "报销").count(),
            1,
            "不应重复建项目"
        );

        // 建任务：无阶段词标签 + 已有项目 → 沿用项目 current_phase
        let t4 = create_task_impl(&pool, create_input("南昆互提", "南昆"))
            .await
            .unwrap();
        assert_eq!(t4.project_id, p.id);
        assert_eq!(t4.phase, "初步设计", "应沿用项目 current_phase");

        // 显式 phase 覆盖剥离结果
        let mut with_phase = create_input("阶段覆盖验证", "滨海施工图");
        with_phase.phase = Some("验收".to_string());
        let t5 = create_task_impl(&pool, with_phase).await.unwrap();
        assert_eq!(t5.phase, "验收");

        // 改：部分字段 + 清空 due_date（Some(None) 语义）
        let t6 = create_task_impl(
            &pool,
            CreateTaskInput {
                due_date: Some("2026-09-01".to_string()),
                contacts: Some(vec!["张工".to_string()]),
                ..create_input("原始标题", "滨海施工图")
            },
        )
        .await
        .unwrap();
        let updated = update_task_impl(
            &pool,
            UpdateTaskInput {
                id: t6.id.clone(),
                title: Some("新标题".to_string()),
                project_tag: None,
                phase: None,
                action_type: Some("图纸".to_string()),
                status: Some("in_progress".to_string()),
                priority: Some("high".to_string()),
                due_date: Some(None), // 清空截止日
                start_date: None,     // 不改
                description: Some("备注更新".to_string()),
                contacts: None,       // 不改
                file_names: None,     // 不改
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
        assert_eq!(updated.title, "新标题");
        assert_eq!(updated.status, "in_progress");
        assert_eq!(updated.priority, "high");
        assert_eq!(updated.due_date, None, "due_date 应被清空");
        assert_eq!(updated.contacts, vec!["张工".to_string()], "contacts 不应被改");
        assert!(!updated.blocked, "新任务默认不阻塞");

        // 完成：置 done + completed_date = 今天
        let done = complete_task_impl(&pool, &t1.id).await.unwrap();
        assert_eq!(done.status, "done");
        assert_eq!(done.completed_date.as_deref(), Some(db::d(db::today()).as_str()));
        // 完成不存在的 id → RowNotFound
        let missing = complete_task_impl(&pool, "no-such-id").await;
        assert!(matches!(missing, Err(sqlx::Error::RowNotFound)));

        // 删
        delete_task_impl(&pool, &t2.id).await.unwrap();
        assert!(matches!(
            delete_task_impl(&pool, &t2.id).await,
            Err(sqlx::Error::RowNotFound)
        ), "重复删除应报 RowNotFound");

        // 查过滤：status 多值
        let filtered = list_tasks_impl(
            &pool,
            &TaskFilter {
                statuses: Some(vec!["todo".to_string(), "in_progress".to_string()]),
                ..Default::default()
            },
        )
        .await
        .unwrap();
        assert!(filtered.iter().all(|t| t.status == "todo" || t.status == "in_progress"));
        assert!(filtered.iter().any(|t| t.id == t3.id));
        assert!(!filtered.iter().any(|t| t.id == t1.id), "已完成任务不应在多值过滤中");

        // 查过滤：project_id
        let by_project = list_tasks_impl(
            &pool,
            &TaskFilter {
                project_id: Some(p.id.clone()),
                ..Default::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(by_project.len(), 1);
        assert_eq!(by_project[0].id, t4.id);

        // 查过滤：ai_parsed = false（种子含 1 条待确认）
        let pending = list_tasks_impl(
            &pool,
            &TaskFilter {
                ai_parsed: Some(false),
                ..Default::default()
            },
        )
        .await
        .unwrap();
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].title, "整理一下那个什么资料");

        // 查过滤：dueDate 范围（种子里 today-2 与 today 均在范围内）
        let today = db::d(db::today());
        let ranged = list_tasks_impl(
            &pool,
            &TaskFilter {
                due_from: Some(today.clone()),
                due_to: Some(today.clone()),
                ..Default::default()
            },
        )
        .await
        .unwrap();
        assert!(ranged.iter().all(|t| t.due_date.as_deref() == Some(today.as_str())));
        assert_eq!(ranged.len(), 2, "种子有 2 条今日到期");

        // 持久化：关池重开，数据仍在
        let keep_id = t3.id.clone();
        let db_file = path.clone();
        pool.close().await;
        let pool2 = init_db(&db_file).await.unwrap();
        let reloaded = get_task(&pool2, &keep_id).await.unwrap();
        assert_eq!(reloaded.title, "住宿费报销");
        assert_eq!(reloaded.project_name, "报销");

        cleanup(pool2, db_file).await;
    }

    /// 新建项目类型透传：project_type=personal 生效。
    #[tokio::test]
    async fn auto_project_respects_type_hint() {
        let (pool, path) = seeded_pool("ptype").await;
        let mut input = create_input("家里修水管", "家务");
        input.project_type = Some("personal".to_string());
        let t = create_task_impl(&pool, input).await.unwrap();
        let projects = list_projects_impl(&pool).await.unwrap();
        let hw = projects.iter().find(|x| x.id == t.project_id).unwrap();
        assert_eq!(hw.r#type, "personal");
        cleanup(pool, path).await;
    }

    /// 卡 5：parse_task_input 走库拿已知项目后调规则引擎。
    #[tokio::test]
    async fn parse_task_input_uses_known_projects() {
        let (pool, path) = seeded_pool("parse").await;

        // 已知项目"滨海"（种子含）+ 阶段词：命中且不需确认
        let p = parse_task_input_impl(
            &pool,
            "滨海施工图 有线通信互提资料 找张工确认 明天截止 高优先级",
        )
        .await
        .unwrap();
        assert_eq!(p.project_tag.as_deref(), Some("滨海"));
        assert_eq!(p.phase.as_deref(), Some("施工图"));
        assert_eq!(p.action_type, "互提");
        assert_eq!(p.contacts, vec!["张工".to_string()]);
        assert_eq!(p.priority, "high");
        assert!(!p.needs_confirm);
        // due_date = 明天（以真实今天为基准，断言格式合法且 >= 今天）
        let due = p.due_date.expect("明天应解析出截止日");
        assert!(due > db::d(db::today()));

        // 未知项目（不在种子里）：原样保留 + needs_confirm
        let p2 = parse_task_input_impl(&pool, "新线施工图 提资料").await.unwrap();
        assert_eq!(p2.project_tag.as_deref(), Some("新线施工图"));
        assert!(p2.needs_confirm);

        cleanup(pool, path).await;
    }

    /// 取消完成（2026-08-12 防点错）：status 从 done 回退时清空 completed_date，
    /// 避免速报/统计里残留"已完成"；取消任务回退同理。
    #[tokio::test]
    async fn uncomplete_task_clears_completed_date() {
        let (pool, path) = seeded_pool("uncomplete").await;
        let t = create_task_impl(&pool, create_input("测取消完成", "滨海")).await.unwrap();

        let done = complete_task_impl(&pool, &t.id).await.unwrap();
        assert_eq!(done.status, "done");
        assert!(done.completed_date.is_some());

        let reverted = update_task_impl(
            &pool,
            UpdateTaskInput {
                id: t.id.clone(),
                title: None,
                project_tag: None,
                phase: None,
                action_type: None,
                status: Some("todo".to_string()),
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
        assert_eq!(reverted.status, "todo");
        assert_eq!(reverted.completed_date, None, "回退完成态应清空 completed_date");

        cleanup(pool, path).await;
    }

    /// 卡 7：待确认处理——编辑补全后确认（含改项目）/ 忽略，ai_parsed 翻转且持久。
    #[tokio::test]
    async fn confirm_or_ignore_pending_task() {
        let (pool, path) = seeded_pool("pending").await;

        // 造一条待确认任务（进收集箱，原文留 description）
        let mut input = create_input("房建变更素材概算", "收集箱");
        input.description = Some("---发陈明询问ing---周杰提供数量ing---".to_string());
        input.ai_parsed = Some(false);
        let pending = create_task_impl(&pool, input).await.unwrap();
        assert!(!pending.ai_parsed);

        // 编辑补全后确认：改项目（标签带阶段词）+ 补字段 + ai_parsed 置 true
        let confirmed = update_task_impl(
            &pool,
            UpdateTaskInput {
                id: pending.id.clone(),
                title: None,
                project_tag: Some("西站枢纽施工图".to_string()),
                phase: None, // 不传 → 用剥离出的"施工图"
                action_type: Some("概算".to_string()),
                status: None,
                priority: Some("high".to_string()),
                due_date: Some(Some("2026-08-10".to_string())),
                start_date: None,
                description: None, // 不改，原文保留
                contacts: Some(vec!["陈明".to_string(), "周杰".to_string()]),
                file_names: None,
                ai_parsed: Some(true),
                blocked: None,
                blocked_reason: None,
                sort_order: None,
                flow_template: None,
                flow_step: None,
            },
        )
        .await
        .unwrap();
        assert!(confirmed.ai_parsed);
        assert_eq!(confirmed.project_name, "西站枢纽", "应归并到种子项目");
        assert_eq!(confirmed.phase, "施工图", "应取标签剥离出的阶段");
        assert_eq!(confirmed.priority, "high");
        assert_eq!(confirmed.due_date.as_deref(), Some("2026-08-10"));
        assert_eq!(
            confirmed.description, "---发陈明询问ing---周杰提供数量ing---",
            "原文应保留在 description"
        );
        assert_eq!(confirmed.contacts, vec!["陈明".to_string(), "周杰".to_string()]);

        // 忽略：仅 ai_parsed 置 true，其余原样
        let mut input2 = create_input("整理一下那个什么资料", "收集箱");
        input2.description = Some("导入原文：---整理一下那个什么资料---周五前---".to_string());
        input2.ai_parsed = Some(false);
        let pending2 = create_task_impl(&pool, input2).await.unwrap();
        let ignored = update_task_impl(
            &pool,
            UpdateTaskInput {
                id: pending2.id.clone(),
                title: None,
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
                ai_parsed: Some(true),
                blocked: None,
                blocked_reason: None,
                sort_order: None,
                flow_template: None,
                flow_step: None,
            },
        )
        .await
        .unwrap();
        assert!(ignored.ai_parsed);
        assert_eq!(ignored.title, "整理一下那个什么资料");
        assert_eq!(ignored.project_name, "收集箱", "忽略不改项目");
        assert_eq!(
            ignored.description, "导入原文：---整理一下那个什么资料---周五前---",
            "忽略后原文保留"
        );

        // 持久化：关池重开，翻转结果仍在
        let db_file = path.clone();
        let id1 = confirmed.id.clone();
        let id2 = ignored.id.clone();
        pool.close().await;
        let pool2 = init_db(&db_file).await.unwrap();
        assert!(get_task(&pool2, &id1).await.unwrap().ai_parsed);
        assert!(get_task(&pool2, &id2).await.unwrap().ai_parsed);

        cleanup(pool2, db_file).await;
    }

    /// P2.5 卡 3：置阻（带原因）/ 改原因 / 解阻，且关池重开后持久。
    #[tokio::test]
    async fn block_and_unblock_task() {
        let (pool, path) = seeded_pool("blocked").await;
        let t = create_task_impl(&pool, create_input("等甲方确认口径", "滨海施工图"))
            .await
            .unwrap();
        assert!(!t.blocked, "新任务默认 blocked = false");
        assert_eq!(t.blocked_reason, "");

        // 置阻 + 原因
        let blocked = update_task_impl(
            &pool,
            UpdateTaskInput {
                id: t.id.clone(),
                title: None,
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
                blocked: Some(true),
                blocked_reason: Some("等张工回复".to_string()),
                sort_order: None,
                flow_template: None,
                flow_step: None,
            },
        )
        .await
        .unwrap();
        assert!(blocked.blocked);
        assert_eq!(blocked.blocked_reason, "等张工回复");
        assert_eq!(blocked.status, "todo", "置阻不改状态");

        // 只改原因（blocked 不传 = 保持）
        let reason_only = update_task_impl(
            &pool,
            UpdateTaskInput {
                id: t.id.clone(),
                title: None,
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
                blocked_reason: Some("改等李工".to_string()),
                sort_order: None,
                flow_template: None,
                flow_step: None,
            },
        )
        .await
        .unwrap();
        assert!(reason_only.blocked, "不传 blocked 应保持置阻");
        assert_eq!(reason_only.blocked_reason, "改等李工");

        // 解阻 + 清原因
        let unblocked = update_task_impl(
            &pool,
            UpdateTaskInput {
                id: t.id.clone(),
                title: None,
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
                blocked: Some(false),
                blocked_reason: Some(String::new()),
                sort_order: None,
                flow_template: None,
                flow_step: None,
            },
        )
        .await
        .unwrap();
        assert!(!unblocked.blocked);
        assert_eq!(unblocked.blocked_reason, "");

        // 持久化：置阻后关池重开仍在
        let id = t.id.clone();
        let db_file = path.clone();
        update_task_impl(
            &pool,
            UpdateTaskInput {
                id: id.clone(),
                title: None,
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
                blocked: Some(true),
                blocked_reason: Some("持久化验证".to_string()),
                sort_order: None,
                flow_template: None,
                flow_step: None,
            },
        )
        .await
        .unwrap();
        pool.close().await;
        let pool2 = init_db(&db_file).await.unwrap();
        let reloaded = get_task(&pool2, &id).await.unwrap();
        assert!(reloaded.blocked);
        assert_eq!(reloaded.blocked_reason, "持久化验证");
        // 既有种子任务默认不阻塞
        let all = list_tasks_impl(&pool2, &TaskFilter::default()).await.unwrap();
        assert_eq!(all.iter().filter(|x| x.blocked).count(), 1);

        cleanup(pool2, db_file).await;
    }

    /// P3 卡 4：阶段推进——写库成功且关池重开读回；非法 phase 与不存在项目报错。
    #[tokio::test]
    async fn update_project_phase_advances_and_persists() {
        let (pool, path) = seeded_pool("phase").await;
        let zhanhai = list_projects_impl(&pool)
            .await
            .unwrap()
            .into_iter()
            .find(|p| p.name == "滨海")
            .expect("种子含滨海");
        assert_eq!(zhanhai.current_phase, "施工图");

        // 推进：施工图 → 施工配合；返回更新后的项目，其余字段不动
        let updated = update_project_phase_impl(&pool, &zhanhai.id, "施工配合")
            .await
            .unwrap();
        assert_eq!(updated.id, zhanhai.id);
        assert_eq!(updated.current_phase, "施工配合");
        assert_eq!(updated.name, "滨海");
        assert_eq!(updated.color, "#1c7ed6", "仅更新 current_phase");

        // 非法 phase：链外词（含别名"初设"）报错，库内不变
        let bad = update_project_phase_impl(&pool, &zhanhai.id, "初设").await;
        assert!(bad.is_err(), "别名'初设'不在阶段链，应报错");
        let bad2 = update_project_phase_impl(&pool, &zhanhai.id, "乱写的").await;
        assert!(bad2.is_err());
        // 不存在的项目 → RowNotFound
        let missing = update_project_phase_impl(&pool, "no-such-id", "验收").await;
        assert!(matches!(missing, Err(sqlx::Error::RowNotFound)));

        // 持久化：关池重开读回
        let db_file = path.clone();
        let keep_id = zhanhai.id.clone();
        pool.close().await;
        let pool2 = init_db(&db_file).await.unwrap();
        let reloaded = list_projects_impl(&pool2)
            .await
            .unwrap()
            .into_iter()
            .find(|p| p.id == keep_id)
            .unwrap();
        assert_eq!(reloaded.current_phase, "施工配合", "重开后推进结果应仍在");

        cleanup(pool2, db_file).await;
    }

    /// P3 卡 5：file_names——新建默认空、更新写入/不传保持/传空清空，关池重开持久。
    #[tokio::test]
    async fn file_names_round_trip() {
        let (pool, path) = seeded_pool("filenames").await;
        let t = create_task_impl(&pool, create_input("整理互提资料", "滨海施工图"))
            .await
            .unwrap();
        assert_eq!(t.file_names, Vec::<String>::new(), "新建默认空数组");

        // 写入多个文件名
        let updated = update_task_impl(
            &pool,
            UpdateTaskInput {
                id: t.id.clone(),
                title: None,
                project_tag: None,
                phase: None,
                action_type: None,
                status: None,
                priority: None,
                due_date: None,
                start_date: None,
                description: None,
                contacts: None,
                file_names: Some(vec![
                    "互提资料单-通信.xlsx".to_string(),
                    "站后接口图.dwg".to_string(),
                ]),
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
        assert_eq!(
            updated.file_names,
            vec!["互提资料单-通信.xlsx".to_string(), "站后接口图.dwg".to_string()]
        );

        // 不传 = 不改
        let kept = update_task_impl(
            &pool,
            UpdateTaskInput {
                id: t.id.clone(),
                title: Some("改标题不动文件名".to_string()),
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
        assert_eq!(kept.file_names.len(), 2, "不传 file_names 应保持");

        // 持久化：关池重开仍在
        let id = t.id.clone();
        let db_file = path.clone();
        pool.close().await;
        let pool2 = init_db(&db_file).await.unwrap();
        let reloaded = get_task(&pool2, &id).await.unwrap();
        assert_eq!(
            reloaded.file_names,
            vec!["互提资料单-通信.xlsx".to_string(), "站后接口图.dwg".to_string()]
        );

        // 传空数组 = 清空
        let cleared = update_task_impl(
            &pool2,
            UpdateTaskInput {
                id: id.clone(),
                title: None,
                project_tag: None,
                phase: None,
                action_type: None,
                status: None,
                priority: None,
                due_date: None,
                start_date: None,
                description: None,
                contacts: None,
                file_names: Some(vec![]),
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
        assert_eq!(cleared.file_names, Vec::<String>::new());

        cleanup(pool2, db_file).await;
    }

    /// P3 卡 6：flow_template/flow_step——新建默认未关联；关联即从第 1 步起；
    /// 推进边界（末步再推进报错）、非法模板名报错、解除关联步序归 0；关池重开持久。
    #[tokio::test]
    async fn flow_template_round_trip() {
        let (pool, path) = seeded_pool("flow").await;
        let t = create_task_impl(&pool, create_input("初设文件编制", "滨海初步设计"))
            .await
            .unwrap();
        assert_eq!(t.flow_template, "", "新建默认未关联");
        assert_eq!(t.flow_step, 0);

        // 关联模板（不传步序 → 从第 1 步起）
        let linked = update_task_impl(
            &pool,
            UpdateTaskInput {
                id: t.id.clone(),
                title: None,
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
                flow_template: Some("初步设计".to_string()),
                flow_step: None,
            },
        )
        .await
        .unwrap();
        assert_eq!(linked.flow_template, "初步设计");
        assert_eq!(linked.flow_step, 1, "关联后应从第 1 步起");

        // 推进：1 → 2 → … → 7（初步设计共 7 步，末步合法）
        let mut cur = linked;
        for next in 2..=7 {
            cur = update_task_impl(
                &pool,
                UpdateTaskInput {
                    id: t.id.clone(),
                    title: None,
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
                    flow_step: Some(next),
                },
            )
            .await
            .unwrap();
        }
        assert_eq!(cur.flow_step, 7, "应推进到末步");

        // 推进边界：末步再推进（8 > 7）报错；flow_step=0 且不关联新模板也报错
        let over = update_task_impl(
            &pool,
            UpdateTaskInput {
                id: t.id.clone(),
                title: None,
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
                flow_step: Some(8),
            },
        )
        .await;
        assert!(over.is_err(), "末步再推进应报错");
        // 库内不变
        assert_eq!(get_task(&pool, &t.id).await.unwrap().flow_step, 7);

        // 非法模板名报错
        let bad = update_task_impl(
            &pool,
            UpdateTaskInput {
                id: t.id.clone(),
                title: None,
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
                flow_template: Some("自定义模板".to_string()),
                flow_step: None,
            },
        )
        .await;
        assert!(bad.is_err(), "非法模板名应报错");

        // 持久化：关池重开读回
        let id = t.id.clone();
        let db_file = path.clone();
        pool.close().await;
        let pool2 = init_db(&db_file).await.unwrap();
        let reloaded = get_task(&pool2, &id).await.unwrap();
        assert_eq!(reloaded.flow_template, "初步设计");
        assert_eq!(reloaded.flow_step, 7, "重开后步序应仍在");

        // 解除关联：flow_template 传 '' → 步序归 0
        let unlinked = update_task_impl(
            &pool2,
            UpdateTaskInput {
                id: id.clone(),
                title: None,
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
                flow_template: Some(String::new()),
                flow_step: None,
            },
        )
        .await
        .unwrap();
        assert_eq!(unlinked.flow_template, "");
        assert_eq!(unlinked.flow_step, 0, "解除关联后步序应归 0");

        cleanup(pool2, db_file).await;
    }

    /// Phase 5 · B 卡：列表排序方式——默认 manual；写入持久（关池重开读回）；
    /// 非法写入报错；库内非法值读回 manual。
    #[tokio::test]
    async fn list_sort_mode_setting_round_trip() {
        let (pool, path) = seeded_pool("sortmode").await;
        assert_eq!(
            list_sort_mode_impl(&pool).await.unwrap(),
            "manual",
            "无记录应默认手动"
        );

        set_list_sort_mode_impl(&pool, "priority").await.unwrap();
        assert_eq!(list_sort_mode_impl(&pool).await.unwrap(), "priority");

        let bad = set_list_sort_mode_impl(&pool, "乱写的").await;
        assert!(bad.is_err(), "非法值应报错");

        // 库内被写入非法值时读回默认
        db::set_setting(&pool, LIST_SORT_MODE_KEY, "bogus")
            .await
            .unwrap();
        assert_eq!(list_sort_mode_impl(&pool).await.unwrap(), "manual");

        // 持久化：关池重开读回
        set_list_sort_mode_impl(&pool, "dueDate").await.unwrap();
        pool.close().await;
        let pool2 = init_db(&path).await.unwrap();
        assert_eq!(list_sort_mode_impl(&pool2).await.unwrap(), "dueDate");
        cleanup(pool2, path).await;
    }

    /// Phase 5 · A 卡：新任务 sort_order = 全表最小值 - 1000（进列表/看板顶部）；
    /// update_task 传 sort_order 生效、不传不改；间隙耗尽时 renumber 按 1000 步长重编号且保序。
    #[tokio::test]
    async fn sort_order_create_update_renumber() {
        let (pool, path) = seeded_pool("sortorder").await;

        // 种子 10 条任务 sort_order = 1000..10000，新建应取 0（1000 - 1000）
        let t1 = create_task_impl(&pool, create_input("排序验证1", "滨海")).await.unwrap();
        assert_eq!(t1.sort_order, 0.0, "新任务应取全表最小值 - 1000");
        let t2 = create_task_impl(&pool, create_input("排序验证2", "滨海")).await.unwrap();
        assert_eq!(t2.sort_order, -1000.0, "再次新建应继续下探");

        // update_task 传 sort_order 生效
        let moved = update_task_impl(
            &pool,
            UpdateTaskInput {
                id: t1.id.clone(),
                title: None,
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
                sort_order: Some(1500.0),
                flow_template: None,
                flow_step: None,
            },
        )
        .await
        .unwrap();
        assert_eq!(moved.sort_order, 1500.0);
        // 不传 = 不改
        let untouched = update_task_impl(
            &pool,
            UpdateTaskInput {
                id: t1.id.clone(),
                title: None,
                project_tag: None,
                phase: None,
                action_type: None,
                status: None,
                priority: None,
                due_date: None,
                start_date: None,
                description: Some("只改备注".to_string()),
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
        assert_eq!(untouched.sort_order, 1500.0, "不传 sort_order 应保持原值");

        // renumber：打乱成极小间隙后重编号，顺序保持、步长回到 1000
        sqlx::query("UPDATE tasks SET sort_order = 1000.0001 WHERE id = ?")
            .bind(&t2.id)
            .execute(&pool)
            .await
            .unwrap();
        let before: Vec<(String,)> =
            sqlx::query_as("SELECT id FROM tasks ORDER BY sort_order, created_date DESC")
                .fetch_all(&pool)
                .await
                .unwrap();
        renumber_sort_orders_impl(&pool).await.unwrap();
        let after: Vec<(String, f64)> =
            sqlx::query_as("SELECT id, sort_order FROM tasks ORDER BY sort_order")
                .fetch_all(&pool)
                .await
                .unwrap();
        let before_ids: Vec<&str> = before.iter().map(|r| r.0.as_str()).collect();
        let after_ids: Vec<&str> = after.iter().map(|r| r.0.as_str()).collect();
        assert_eq!(before_ids, after_ids, "重编号不应改变相对顺序");
        assert!(after
            .windows(2)
            .all(|w| (w[1].1 - w[0].1 - 1000.0).abs() < 1e-9), "重编号后步长应为 1000");

        cleanup(pool, path).await;
    }
}
