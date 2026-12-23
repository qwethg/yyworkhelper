-- Phase 5 · C 卡：阶段/类型词表落库 + 项目手动排序。
-- phases / action_types 两表同构（name 唯一，sort_order 步长 1000 同 tasks 口径）。
-- 存量归并（一次性，随 migration 完成）：
--   1. 阶段别名"初设"归并为"初步设计"（tasks.phase 与 projects.current_phase 一并回写）；
--   2. 词表按原写死词表（phase.rs PHASE_CHAIN / parser.rs ACTION_WORDS + 兜底"其他"）原顺序插入；
--   3. tasks/projects 里未匹配词表的存量值按名称序追加在后。

CREATE TABLE phases (
    id         INTEGER PRIMARY KEY,
    name       TEXT UNIQUE NOT NULL,
    sort_order REAL NOT NULL
);

CREATE TABLE action_types (
    id         INTEGER PRIMARY KEY,
    name       TEXT UNIQUE NOT NULL,
    sort_order REAL NOT NULL
);

ALTER TABLE projects ADD COLUMN sort_order REAL NOT NULL DEFAULT 0;

-- projects 初值：按原列表口径（created_date, name）赋步长 1000 初值
UPDATE projects SET sort_order = (
    SELECT r.rn * 1000.0
    FROM (
        SELECT id, ROW_NUMBER() OVER (ORDER BY created_date, name) AS rn
        FROM projects
    ) r
    WHERE r.id = projects.id
);

-- 阶段别名归并："初设"→"初步设计"（规范名回写 tasks 与 projects）
UPDATE tasks SET phase = '初步设计' WHERE phase = '初设';
UPDATE projects SET current_phase = '初步设计' WHERE current_phase = '初设';

-- 阶段词表：按原 PHASE_CHAIN 顺序（= 项目阶段推进链顺序）
INSERT INTO phases (name, sort_order) VALUES
    ('可研', 1000), ('初步设计', 2000), ('施工图', 3000), ('施工配合', 4000),
    ('验收', 5000), ('清概', 6000), ('归档', 7000);

-- 存量未匹配值（tasks.phase ∪ projects.current_phase，非空且不在词表）追加在后
INSERT INTO phases (name, sort_order)
SELECT v.name,
       (SELECT COALESCE(MAX(sort_order), 0) FROM phases)
           + ROW_NUMBER() OVER (ORDER BY v.name) * 1000.0
FROM (
    SELECT DISTINCT phase AS name FROM tasks WHERE phase <> ''
    UNION
    SELECT DISTINCT current_phase AS name FROM projects WHERE current_phase <> ''
) v
WHERE v.name NOT IN (SELECT name FROM phases);

-- 类型词表：按原 ACTION_WORDS 顺序，兜底"其他"殿后
INSERT INTO action_types (name, sort_order) VALUES
    ('素材', 1000), ('概算', 2000), ('互提', 3000), ('图纸', 4000),
    ('审查回复', 5000), ('联系单', 6000), ('变更', 7000), ('会议', 8000),
    ('出差', 9000), ('报销', 10000), ('甲供', 11000), ('其他', 12000);

-- 存量未匹配值追加在后
INSERT INTO action_types (name, sort_order)
SELECT v.name,
       (SELECT COALESCE(MAX(sort_order), 0) FROM action_types)
           + ROW_NUMBER() OVER (ORDER BY v.name) * 1000.0
FROM (
    SELECT DISTINCT action_type AS name FROM tasks WHERE action_type <> ''
) v
WHERE v.name NOT IN (SELECT name FROM action_types);
