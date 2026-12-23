-- Phase 5 · D 卡：出差记录（轻量时间段记录）。
-- 日期存 ISO 字符串（YYYY-MM-DD）；end_date 可空（未结束/只记单日）；
-- wiki_link 存双链主题原文（不带 [[]]，展示时拼，如 "20261020出差滨海现场"），创建留空自动取名；
-- v1 不挂 md 导出（会议的 export_after_write 链路不动）。

CREATE TABLE trips (
    id           INTEGER PRIMARY KEY,
    title        TEXT NOT NULL,
    start_date   TEXT NOT NULL,                            -- 开始日期（YYYY-MM-DD）
    end_date     TEXT,                                     -- 结束日期；NULL = 未结束
    location     TEXT NOT NULL DEFAULT '',                 -- 地点（可空语义存空串）
    notes        TEXT NOT NULL DEFAULT '',                 -- 备注（纯文本手动录入）
    wiki_link    TEXT NOT NULL DEFAULT '',                 -- 双链主题原文（不带 [[]]）
    created_date TEXT NOT NULL                             -- 创建日期（YYYY-MM-DD）
);

CREATE INDEX idx_trips_start_date ON trips (start_date);
