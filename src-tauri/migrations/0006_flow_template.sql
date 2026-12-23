-- P3 卡 6：流转模板（轻量字段）。flow_template 存内置模板名（''=未关联），
-- flow_step 为当前步序（1 起；未关联时无意义，恒为 0）。
-- 模板词表写死在 Rust 常量（flow.rs），不落库；既有数据默认未关联，老库升级零迁移成本。

ALTER TABLE tasks ADD COLUMN flow_template TEXT NOT NULL DEFAULT '';
ALTER TABLE tasks ADD COLUMN flow_step INTEGER NOT NULL DEFAULT 0;
