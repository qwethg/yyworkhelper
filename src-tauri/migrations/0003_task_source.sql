-- 卡 7：任务来源标记。import = 2026.md 导入；manual = 应用内创建（默认）。
-- 用途：导入报告的成功/待确认数字按 source='import' 实时统计 tasks.ai_parsed，
-- 不受种子数据与后续手工新建任务污染。

ALTER TABLE tasks ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';
