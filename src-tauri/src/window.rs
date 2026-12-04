use tauri::{Manager, WebviewUrl, WebviewWindowBuilder, Wry};

pub fn chrome<'a, M: Manager<Wry>>(
    builder: WebviewWindowBuilder<'a, Wry, M>,
) -> WebviewWindowBuilder<'a, Wry, M> {
    let builder = builder.decorations(cfg!(target_os = "macos")).shadow(true);
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        // Wry's overlay positions the visible controls 9 points above this y.
        .traffic_light_position(tauri::LogicalPosition::new(12.0, 21.0));
    builder
}

pub fn create_main(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    chrome(WebviewWindowBuilder::new(
        app,
        "main",
        WebviewUrl::default(),
    ))
    .initialization_script(format!(
        "window.moduDockHost = {{version: '{}', overlay: {}}};",
        app.package_info().version,
        cfg!(target_os = "macos")
    ))
    .title("ModuDock")
    .inner_size(1120.0, 760.0)
    .min_inner_size(560.0, 400.0)
    .center()
    .build()?;
    Ok(())
}
