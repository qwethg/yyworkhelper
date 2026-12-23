mod commands;
mod db;
mod digest;
mod exporter;
mod flow;
mod importer;
mod meeting_md;
mod meetings;
mod parser;
mod phase;
mod tags;
mod trips;
mod brief;
mod ai;

use sqlx::SqlitePool;
use tauri::Manager;
use tauri_plugin_notification::NotificationExt;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            // 库文件放应用数据目录，启动时自动建库 + 跑未执行的 migration + 空库播种
            let db_path = app.path().app_data_dir()?.join("workhelper.db");
            let pool = tauri::async_runtime::block_on(db::init_db(&db_path))
                .map_err(|e| format!("数据库初始化失败（{}）: {e}", db_path.display()))?;

            app.manage(pool);

            // P3 卡 1：启动时查一次逾期/阻塞摘要，有则发一条 Windows 系统通知。
            // 不做定时轮询/后台常驻；通知失败静默（不阻断启动）。
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let pool = handle.state::<SqlitePool>();
                let today = db::d(db::today());
                if let Ok(d) = digest::overdue_digest_impl(pool.inner(), &today, 5).await {
                    if d.overdue_count > 0 || d.blocked_count > 0 {
                        let _ = handle
                            .notification()
                            .builder()
                            .title("工作助手")
                            .body(format!(
                                "逾期 {} 条，阻塞 {} 条",
                                d.overdue_count, d.blocked_count
                            ))
                            .show();
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_tasks,
            commands::create_task,
            commands::update_task,
            commands::complete_task,
            commands::delete_task,
            commands::renumber_sort_orders,
            commands::get_list_sort_mode,
            commands::set_list_sort_mode,
            commands::list_projects,
            commands::create_project,
            commands::update_project_phase,
            commands::parse_task_input,
            tags::list_phases,
            tags::create_phase,
            tags::rename_phase,
            tags::delete_phase,
            tags::reorder_phases,
            tags::list_action_types,
            tags::create_action_type,
            tags::rename_action_type,
            tags::delete_action_type,
            tags::reorder_action_types,
            tags::delete_project,
            tags::rename_project,
            tags::reorder_projects,
            meetings::list_meetings,
            meetings::create_meeting,
            meetings::update_meeting,
            meetings::delete_meeting,
            trips::list_trips,
            trips::create_trip,
            trips::update_trip,
            trips::delete_trip,
            meeting_md::import_meetings_md,
            digest::overdue_digest,
            importer::import_md_file,
            importer::import_status,
            importer::import_report,
            brief::get_brief_template,
            brief::save_brief_template,
            brief::render_today_brief,
            brief::copy_text,
            ai::list_ai_profiles,
            ai::save_ai_profile,
            ai::delete_ai_profile,
            ai::set_active_ai_profile,
            ai::test_ai_profile,
            ai::ai_chat,
            ai::ai_parse_tasks,
            ai::ai_parse_image,
            ai::get_screenshot_input_enabled,
            ai::set_screenshot_input_enabled,
            exporter::get_export_path,
            exporter::set_export_path,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
