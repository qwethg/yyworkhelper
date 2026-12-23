-- P3 卡 7：会议记录（轻量版）。
-- 日期存 ISO 字符串（YYYY-MM-DD）；attendees 存 JSON 字符串数组（同 contacts/file_names）；
-- wiki_link 存双链主题原文（不带 [[]]，展示时拼，如 "20260810概算审查会"）；
-- project_id 可空（会议可不关联项目）。不做录音转写；attendees 不关联 Person 表。

CREATE TABLE meetings (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL,
    date       TEXT NOT NULL,                                  -- 会议日期（YYYY-MM-DD）
    type       TEXT NOT NULL DEFAULT '其他'
               CHECK (type IN ('审查会', '对接会', '视频会', '经营会', '其他')),
    project_id TEXT REFERENCES projects (id),                  -- 可空：不关联项目
    attendees  TEXT NOT NULL DEFAULT '[]',                     -- JSON 字符串数组
    notes      TEXT NOT NULL DEFAULT '',                       -- 纪要（纯文本手动录入）
    wiki_link  TEXT NOT NULL DEFAULT ''                        -- 双链主题原文（不带 [[]]）
);

CREATE INDEX idx_meetings_date ON meetings (date);
