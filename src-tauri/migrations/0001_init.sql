-- 卡 2：初始 schema，字段严格按《需求分析v4》第三节（Phase 1 精简版）
-- 日期一律存 ISO 字符串（YYYY-MM-DD）；contacts 存 JSON 字符串数组；布尔存 INTEGER 0/1

CREATE TABLE projects (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,                                   -- 主项目名，如"滨海"（不含阶段后缀）
    type          TEXT NOT NULL CHECK (type IN ('work', 'personal', 'personal_errand')),
    status        TEXT NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active', 'paused', 'archived')),
    color         TEXT NOT NULL DEFAULT '',
    current_phase TEXT NOT NULL DEFAULT '',
    created_date  TEXT NOT NULL
);

CREATE TABLE tasks (
    id             TEXT PRIMARY KEY,
    title          TEXT NOT NULL,
    project_id     TEXT NOT NULL REFERENCES projects (id),
    phase          TEXT NOT NULL DEFAULT '',                       -- 阶段（词表见 v4 4.1，支持自定义）
    action_type    TEXT NOT NULL DEFAULT '',                       -- 动作类型（词表见 v4 4.2）
    status         TEXT NOT NULL DEFAULT 'todo'
                   CHECK (status IN ('todo', 'in_progress', 'done', 'cancelled')),
    priority       TEXT NOT NULL DEFAULT 'medium'
                   CHECK (priority IN ('high', 'medium', 'low')),
    due_date       TEXT,                                           -- date | null
    start_date     TEXT,                                           -- date | null
    completed_date TEXT,                                           -- date | null
    created_date   TEXT NOT NULL,
    description    TEXT NOT NULL DEFAULT '',                       -- 备注；导入失败行原文进这里
    contacts       TEXT NOT NULL DEFAULT '[]',                     -- JSON 字符串数组
    ai_parsed      INTEGER NOT NULL DEFAULT 0                      -- 0 = 待人工确认
);

CREATE INDEX idx_tasks_project_id ON tasks (project_id);
CREATE INDEX idx_tasks_due_date ON tasks (due_date);
CREATE INDEX idx_tasks_status ON tasks (status);
