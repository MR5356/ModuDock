#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod catalog;
mod host_update;
mod package;
mod web_app;
mod web_navigation;
mod web_toolbar;
mod window;
mod workspace;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(host_update::PendingUpdate::default())
        .invoke_handler(tauri::generate_handler![
            workspace::workspace_command,
            web_navigation::web_navigation,
            web_toolbar::move_web_toolbar,
            host_update::check_host_update,
            host_update::install_host_update,
        ])
        .setup(window::create_main)
        .run(tauri::generate_context!())
        .expect("无法启动 ModuDock");
}
