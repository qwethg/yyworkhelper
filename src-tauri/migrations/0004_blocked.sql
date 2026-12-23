-- P2.5 卡 3：阻塞标记。blocked = 1 表示任务被阻塞（等回复/等确认），原因可留空。
-- 既有数据默认 blocked = 0、blocked_reason = ''，老库升级零迁移成本。

ALTER TABLE tasks ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN blocked_reason TEXT NOT NULL DEFAULT '';
