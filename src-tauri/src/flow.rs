//! P3 卡 6：流转模板（内置 4 模板，v3 规律3 原文写死）。
//! 词表与前端 src/lib/flow-helpers.ts FLOW_TEMPLATES 逐字一致，
//! 一致性由本文件 tests 与 src/lib/flow-helpers.test.ts 双边核对背书（仿卡 8 brief 方式）。
//! 不做自定义模板编辑器；模板不落库，tasks 表只存模板名与当前步序。

/// 内置流转模板：模板名 → 步骤数组（顺序即流转顺序，第 1 步起）。
pub const FLOW_TEMPLATES: [(&str, &[&str]); 4] = [
    ("可研", &["素材", "概算", "互提", "文件编制", "审查", "修改", "上会"]),
    ("初步设计", &["素材", "概算", "互提", "文件编制", "院审", "修改", "送审"]),
    (
        "变更设计",
        &[
            "研究工程量",
            "写素材",
            "做概算",
            "编制文件",
            "送审",
            "按意见修改",
            "发正式",
            "等回复",
        ],
    ),
    (
        "施工图",
        &["互提资料", "画图", "审查", "按意见修改", "盖章", "发送", "现场配合"],
    ),
];

/// 查模板步骤；模板名不在内置 4 模板内 → None。
pub fn template_steps(name: &str) -> Option<&'static [&'static str]> {
    FLOW_TEMPLATES
        .iter()
        .find(|(n, _)| *n == name)
        .map(|(_, steps)| *steps)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 词表内容断言：与 src/lib/flow-helpers.test.ts 的词表断言逐字一致，
    /// 任一侧改动模板名/步骤/顺序都会有一边变红。
    #[test]
    fn templates_match_frontend_fixture() {
        let names: Vec<&str> = FLOW_TEMPLATES.iter().map(|(n, _)| *n).collect();
        assert_eq!(names, vec!["可研", "初步设计", "变更设计", "施工图"]);
        assert_eq!(
            template_steps("可研").unwrap(),
            &["素材", "概算", "互提", "文件编制", "审查", "修改", "上会"]
        );
        assert_eq!(
            template_steps("初步设计").unwrap(),
            &["素材", "概算", "互提", "文件编制", "院审", "修改", "送审"]
        );
        assert_eq!(
            template_steps("变更设计").unwrap(),
            &[
                "研究工程量",
                "写素材",
                "做概算",
                "编制文件",
                "送审",
                "按意见修改",
                "发正式",
                "等回复",
            ]
        );
        assert_eq!(
            template_steps("施工图").unwrap(),
            &["互提资料", "画图", "审查", "按意见修改", "盖章", "发送", "现场配合"]
        );
        // 步数：可研/初步设计/施工图 7 步，变更设计 8 步
        for (name, len) in [("可研", 7), ("初步设计", 7), ("变更设计", 8), ("施工图", 7)] {
            assert_eq!(template_steps(name).unwrap().len(), len);
        }
        // 未知模板 → None
        assert!(template_steps("乱写的").is_none());
        assert!(template_steps("").is_none());
    }
}
