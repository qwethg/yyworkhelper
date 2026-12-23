-- P3 卡 5：文件名关联（轻量字段）。file_names 存 JSON 字符串数组（与 contacts 同构），
-- 仅存文件名不存路径；不做 Everything 集成/存在性检查。
-- 既有数据默认 '[]'，老库升级零迁移成本。

ALTER TABLE tasks ADD COLUMN file_names TEXT NOT NULL DEFAULT '[]';
