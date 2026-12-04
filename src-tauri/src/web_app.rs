use anyhow::{Context, Result, ensure};
use reqwest::Url;
use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, LogicalPosition, LogicalSize, Manager, Webview, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
    webview::{NewWindowResponse, WebviewBuilder},
};

use crate::package::Product;

const TOOLBAR_HEIGHT: f64 = 56.0;

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct WebApp {
    pub url: String,
    #[serde(default)]
    pub window: WindowOptions,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
pub struct WindowOptions {
    pub width: u32,
    pub height: u32,
    pub resizable: bool,
}

impl Default for WindowOptions {
    fn default() -> Self {
        Self {
            width: 1024,
            height: 720,
            resizable: true,
        }
    }
}

fn allowed_url(url: &Url) -> bool {
    let host = url.host_str().unwrap_or("").trim_end_matches('.');
    url.scheme() == "https"
        && !host.is_empty()
        && host != "localhost"
        && !host.ends_with(".localhost")
        && url.username().is_empty()
        && url.password().is_none()
}

fn internal_url(url: &Url, dev_origin: Option<&str>) -> bool {
    (url.scheme() == "tauri" && url.host_str() == Some("localhost"))
        || (matches!(url.scheme(), "http" | "https") && url.host_str() == Some("tauri.localhost"))
        || dev_origin == Some(&url.origin().ascii_serialization())
}

fn shell_url(url: &Url, dev_origin: Option<&str>) -> bool {
    // AppKit/WebKit may load the packaged root as tauri://localhost with an empty path.
    internal_url(url, dev_origin) && matches!(url.path(), "" | "/" | "/index.html")
}

impl WebApp {
    pub fn entry_url(&self) -> Result<Url> {
        ensure!(
            (1..=8192).contains(&self.window.width) && (1..=8192).contains(&self.window.height),
            "Web 应用窗口宽高须为 1 至 8192 之间的整数"
        );
        let url = Url::parse(&self.url).context("Web 应用须提供完整的 HTTPS 网址")?;
        ensure!(
            self.url
                .get(..8)
                .is_some_and(|scheme| scheme.eq_ignore_ascii_case("https://"))
                && allowed_url(&url),
            "Web 应用入口须为不含账号密码的 HTTPS 站点，不能使用 localhost 保留域"
        );
        Ok(url)
    }

    pub fn open(&self, app: &AppHandle, product: &Product) -> Result<()> {
        let url = self.entry_url()?;
        let label = format!("web-{}", product.id);
        if let Some(window) = app.get_window(&label) {
            if window.is_minimized()? {
                window.unminimize()?;
            }
            window.show()?;
            window.set_focus()?;
            return Ok(());
        }

        let dev_origin = app
            .config()
            .build
            .dev_url
            .as_ref()
            .filter(|_| tauri::is_dev())
            .map(|url| url.origin().ascii_serialization());
        let loading = format!(
            "if (window === window.top) ({})({}, {}, {});",
            include_str!("web_loading.js"),
            serde_json::to_string(&product.name)?,
            serde_json::to_string(url.as_str())?,
            serde_json::to_string(&dev_origin)?
        );
        let shell_config = serde_json::json!({
            "name": product.name, "resizable": self.window.resizable,
            "mac": cfg!(target_os = "macos"), "toolbarHeight": TOOLBAR_HEIGHT,
        });
        let shell_origin = dev_origin.clone();
        let shell = crate::window::chrome(WebviewWindowBuilder::new(
            app,
            &label,
            WebviewUrl::default(),
        ))
        .initialization_script(format!("window.moduDockWebShell = {shell_config};"))
        .on_navigation(move |url| shell_url(url, shell_origin.as_deref()))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .title(&product.name)
        .inner_size(f64::from(self.window.width), f64::from(self.window.height))
        .resizable(self.window.resizable)
        .maximizable(self.window.resizable)
        .prevent_overflow()
        .center()
        .visible(false)
        .build()
        .context("无法创建 Web 应用窗口")?;
        let guest = WebviewBuilder::new(
            format!("site-{label}"),
            WebviewUrl::App("web-launch.html".into()),
        )
        .initialization_script(loading)
        .on_page_load(|site, _| {
            if let Some(toolbar) = site.get_webview(site.window().label()) {
                let _ = toolbar.eval("window.dispatchEvent(new Event('modudock-navigation'))");
            }
        })
        .on_navigation(move |url| {
            if internal_url(url, dev_origin.as_deref()) {
                return url.path() == "/web-launch.html";
            }
            allowed_url(url)
        })
        .on_new_window(|_, _| NewWindowResponse::Deny);
        if let Err(error) = attach_site(&shell, guest).and_then(|()| shell.show()) {
            let _ = shell.destroy();
            return Err(error.into());
        }
        Ok(())
    }
}

fn site_size(window: LogicalSize<f64>) -> LogicalSize<f64> {
    LogicalSize::new(window.width, (window.height - TOOLBAR_HEIGHT).max(1.0))
}

fn attach_site(shell: &WebviewWindow, guest: WebviewBuilder<tauri::Wry>) -> tauri::Result<()> {
    let window = shell.as_ref().window();
    let size = window
        .inner_size()?
        .to_logical::<f64>(window.scale_factor()?);
    let site = window.add_child(
        guest,
        LogicalPosition::new(0.0, TOOLBAR_HEIGHT),
        site_size(size),
    )?;
    arrange_site(shell, site)
}

#[cfg(target_os = "linux")]
fn arrange_site(shell: &WebviewWindow, _site: Webview) -> tauri::Result<()> {
    // Wry attaches both views to GTK's vertical box. Only the site should expand.
    shell.with_webview(|platform| {
        use gtk::prelude::*;
        let view = platform.inner();
        if let Some(parent) = view.parent().and_then(|p| p.downcast::<gtk::Box>().ok()) {
            view.set_vexpand(false);
            view.set_height_request(TOOLBAR_HEIGHT as i32);
            parent.set_child_packing(&view, false, false, 0, gtk::PackType::Start);
        }
    })
}

#[cfg(not(target_os = "linux"))]
fn arrange_site(shell: &WebviewWindow, site: Webview) -> tauri::Result<()> {
    let host = shell.as_ref().window();
    shell.on_window_event(move |event| {
        let (size, scale) = match event {
            tauri::WindowEvent::Resized(size) => {
                let Ok(scale) = host.scale_factor() else {
                    return;
                };
                (*size, scale)
            }
            tauri::WindowEvent::ScaleFactorChanged {
                scale_factor,
                new_inner_size,
                ..
            } => (*new_inner_size, *scale_factor),
            _ => return,
        };
        let _ = site.set_bounds(tauri::Rect {
            position: LogicalPosition::new(0.0, TOOLBAR_HEIGHT).into(),
            size: site_size(size.to_logical::<f64>(scale)).into(),
        });
    });
    Ok(())
}

pub fn require_closed(app: &AppHandle, id: &str) -> Result<()> {
    ensure!(
        app.get_window(&format!("web-{id}")).is_none(),
        "请先关闭此 Web 应用的窗口，再更新或卸载"
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn toolbar_accepts_the_packaged_root_on_every_engine() {
        for raw in [
            "tauri://localhost",
            "tauri://localhost/",
            "http://tauri.localhost/index.html",
        ] {
            assert!(shell_url(&Url::parse(raw).unwrap(), None));
        }
        for raw in ["https://example.org/", "tauri://localhost/web-launch.html"] {
            assert!(!shell_url(&Url::parse(raw).unwrap(), None));
        }
    }
}
