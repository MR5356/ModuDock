use tauri::{WebviewUrl, WebviewWindowBuilder};

pub fn create_main(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
        .initialization_script(format!(
            "window.moduDockHost = {{version: '{}', overlay: {}}};",
            app.package_info().version,
            cfg!(target_os = "macos")
        ))
        .title("ModuDock")
        .inner_size(1120.0, 760.0)
        .min_inner_size(560.0, 400.0)
        .center()
        .visible(false)
        .decorations(true);
    #[cfg(target_os = "macos")]
    let builder = {
        let edge_inset = 12.0;
        // Wry adjusts the titlebar height. In the overlay the visible buttons sit
        // 9 points above its requested y position on this macOS titlebar.
        let titlebar_offset = 9.0;
        builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true)
            .traffic_light_position(tauri::LogicalPosition::new(
                edge_inset,
                edge_inset + titlebar_offset,
            ))
    };
    let window = builder.build()?;
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    window.set_shadow(true)?;
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Graphics::Dwm::{
            DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE, DwmSetWindowAttribute,
        };
        let color = DWMWA_COLOR_NONE;
        // Windows 11 can suppress the outline while DWM still owns the caption buttons.
        unsafe {
            let _ = DwmSetWindowAttribute(
                window.hwnd()?,
                DWMWA_BORDER_COLOR,
                (&color as *const u32).cast(),
                std::mem::size_of_val(&color) as u32,
            );
        }
    }
    #[cfg(target_os = "linux")]
    {
        use gtk::prelude::*;
        let titlebar = gtk::HeaderBar::new();
        titlebar.set_has_subtitle(false);
        titlebar.set_show_close_button(true);
        titlebar.set_decoration_layout(Some(":minimize,maximize,close"));
        window.gtk_window()?.set_titlebar(Some(&titlebar));
        titlebar.show();
    }
    window.show()?;
    Ok(())
}
