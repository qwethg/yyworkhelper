-- Phase 5 · A 卡：看板/列表手动排序。sort_order 全局一份（REAL），步长 1000 便于分数插入。
-- 存量按旧 sortTasks 口径（src/lib/task-helpers.ts）赋初值：
-- 未完成在前（截止日升序、无截止日排后、同截止日创建日倒序）；
-- 已完成/已取消沉底（完成日倒序、无完成日排最后、同完成日创建日倒序），序号接未完成区之后。

ALTER TABLE tasks ADD COLUMN sort_order REAL NOT NULL DEFAULT 0;

UPDATE tasks SET sort_order = (
    SELECT r.rn * 1000.0
    FROM (
        SELECT id, ROW_NUMBER() OVER (
            ORDER BY due_date IS NULL, due_date, created_date DESC
        ) AS rn
        FROM tasks
        WHERE status NOT IN ('done', 'cancelled')
    ) r
    WHERE r.id = tasks.id
)
WHERE status NOT IN ('done', 'cancelled');

UPDATE tasks SET sort_order = (
    SELECT (r.rn + (SELECT COUNT(*) FROM tasks WHERE status NOT IN ('done', 'cancelled'))) * 1000.0
    FROM (
        SELECT id, ROW_NUMBER() OVER (
            ORDER BY COALESCE(completed_date, '') DESC, created_date DESC
        ) AS rn
        FROM tasks
        WHERE status IN ('done', 'cancelled')
    ) r
    WHERE r.id = tasks.id
)
WHERE status IN ('done', 'cancelled');
