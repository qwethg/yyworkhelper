//! v4 4.1：阶段标签尾部剥离（导入与录入共用，卡 5 规则引擎复用）。
//! Phase 5 · C 卡：词表改 DB 驱动（phases 表，见 tags.rs / migration 0009），
//! 本模块只留纯函数，词表由 commands 层从 DB 加载后注入（保持纯逻辑可测）。

/// 阶段别名 → 规范名（与 migration 0009 存量归并同口径：存量"初设"已回写为"初步设计"）。
/// 剥离词表 = DB 词表 + 别名键；剥出别名时调用方用 canonical_phase 归一为规范名，
/// 避免别名再次流回 tasks.phase / 词表。
pub const PHASE_ALIASES: [(&str, &str); 1] = [("初设", "初步设计")];

/// 别名归一：别名 → 规范名；非别名原样返回。
pub fn canonical_phase(word: &str) -> String {
    PHASE_ALIASES
        .iter()
        .find(|(a, _)| *a == word)
        .map(|(_, c)| c.to_string())
        .unwrap_or_else(|| word.to_string())
}

/// 从标签尾部剥离阶段词。`words` 为调用方注入的阶段词表（DB 词表 + 别名键）。
/// - `#滨海施工图` → ("滨海", Some("施工图"))
/// - `#滨海` / `#报销` → (原名, None)，阶段由调用方取项目 current_phase
/// - 标签整词就是阶段词（如"施工图"）→ 不剥离，避免项目名为空
/// 匹配时按词长降序取最长命中，避免短词抢先（如"初步设计"与"初设"并存）。
pub fn strip_phase(tag: &str, words: &[String]) -> (String, Option<String>) {
    let mut best: Option<&str> = None;
    for word in words {
        if tag.len() > word.len()
            && tag.ends_with(word.as_str())
            && best.map_or(true, |b| word.len() > b.len())
        {
            best = Some(word);
        }
    }
    match best {
        Some(word) => (tag[..tag.len() - word.len()].to_string(), Some(word.to_string())),
        None => (tag.to_string(), None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 测试词表：原内置 PHASE_WORDS（含别名"初设"）。
    fn words() -> Vec<String> {
        ["可研", "初步设计", "初设", "施工图", "施工配合", "验收", "清概", "归档"]
            .iter()
            .map(|s| s.to_string())
            .collect()
    }

    fn stripped(tag: &str) -> (String, Option<String>) {
        strip_phase(tag, &words())
    }

    #[test]
    fn strips_trailing_phase_word() {
        assert_eq!(stripped("滨海施工图"), ("滨海".into(), Some("施工图".into())));
        assert_eq!(stripped("南昆初步设计"), ("南昆".into(), Some("初步设计".into())));
        assert_eq!(stripped("西站枢纽施工配合"), ("西站枢纽".into(), Some("施工配合".into())));
        assert_eq!(stripped("某线清概"), ("某线".into(), Some("清概".into())));
        assert_eq!(stripped("滨海初设"), ("滨海".into(), Some("初设".into())));
        assert_eq!(stripped("滨海归档"), ("滨海".into(), Some("归档".into())));
        assert_eq!(stripped("滨海验收"), ("滨海".into(), Some("验收".into())));
        assert_eq!(stripped("滨海可研"), ("滨海".into(), Some("可研".into())));
    }

    #[test]
    fn no_phase_word_keeps_whole_tag() {
        // 无阶段词：项目名即标签名，阶段沿用项目 current_phase（由调用方处理）
        assert_eq!(stripped("滨海"), ("滨海".into(), None));
        assert_eq!(stripped("报销"), ("报销".into(), None));
    }

    #[test]
    fn whole_phase_word_is_not_stripped() {
        // 标签本身就是阶段词时不剥离，否则项目名为空
        assert_eq!(stripped("施工图"), ("施工图".into(), None));
        assert_eq!(stripped("验收"), ("验收".into(), None));
    }

    #[test]
    fn longest_suffix_wins() {
        // "初步设计" 以 "设计" 结尾但词表无"设计"；这里验证同尾词取最长
        // "XX初步设计" 若误匹配 "初设" 会剩 "XX初步"，必须命中最长词
        let (name, phase) = strip_phase("长昆初步设计", &words());
        assert_eq!(name, "长昆");
        assert_eq!(phase.as_deref(), Some("初步设计"));
    }

    #[test]
    fn custom_words_from_db_are_used() {
        // 词表由调用方注入：自定义词（如"运维"）同样参与剥离
        let mut w = words();
        w.push("运维".to_string());
        assert_eq!(
            strip_phase("滨海运维", &w),
            ("滨海".into(), Some("运维".into()))
        );
        // 空词表 → 任何标签都不剥离
        assert_eq!(strip_phase("滨海施工图", &[]), ("滨海施工图".into(), None));
    }

    #[test]
    fn alias_canonicalizes_to_chain_name() {
        // "初设"是别名：能剥离（调用方会把别名键注入词表），归一为"初步设计"
        let (name, phase) = strip_phase("滨海初设", &words());
        assert_eq!(name, "滨海");
        assert_eq!(canonical_phase(&phase.unwrap()), "初步设计");
        // 非别名原样
        assert_eq!(canonical_phase("施工图"), "施工图");
        assert_eq!(canonical_phase("运维"), "运维");
    }
}
