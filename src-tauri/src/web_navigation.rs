use serde::{Deserialize, Serialize};
use tauri::{Manager, Webview, webview::PlatformWebview};

#[derive(Copy, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    State,
    Back,
    Forward,
    Reload,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct History {
    can_go_back: bool,
    can_go_forward: bool,
}

// Use the engine's session history, including same-document and cross-origin entries.
fn history(platform: PlatformWebview, action: Action) -> anyhow::Result<History> {
    #[cfg(target_os = "macos")]
    let (can_go_back, can_go_forward) = unsafe {
        // with_webview supplies a live WKWebView on the AppKit thread.
        let view = &*platform.inner().cast::<objc2_web_kit::WKWebView>();
        match action {
            Action::Back if view.canGoBack() => {
                view.goBack();
            }
            Action::Forward if view.canGoForward() => {
                view.goForward();
            }
            _ => {}
        }
        (view.canGoBack(), view.canGoForward())
    };
    #[cfg(target_os = "windows")]
    let (can_go_back, can_go_forward) = unsafe {
        let view = platform.controller().CoreWebView2()?;
        let mut back = Default::default();
        let mut forward = Default::default();
        view.CanGoBack(&mut back)?;
        view.CanGoForward(&mut forward)?;
        match action {
            Action::Back if back.as_bool() => view.GoBack()?,
            Action::Forward if forward.as_bool() => view.GoForward()?,
            _ => {}
        }
        (back.as_bool(), forward.as_bool())
    };
    #[cfg(target_os = "linux")]
    let (can_go_back, can_go_forward) = {
        use webkit2gtk::WebViewExt;
        let view = platform.inner();
        match action {
            Action::Back if view.can_go_back() => view.go_back(),
            Action::Forward if view.can_go_forward() => view.go_forward(),
            _ => {}
        }
        (view.can_go_back(), view.can_go_forward())
    };
    Ok(History {
        can_go_back,
        can_go_forward,
    })
}

#[tauri::command]
pub async fn web_navigation(webview: Webview, action: Action) -> Result<History, String> {
    let label = webview.label();
    if !label.starts_with("web-") || label != webview.window().label() {
        return Err("此窗口无法控制网页".into());
    }
    let guest = webview
        .get_webview(&format!("site-{label}"))
        .ok_or("网页正在打开")?;
    if matches!(action, Action::Reload) {
        guest.reload().map_err(|e| e.to_string())?;
    }
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    guest
        .with_webview(move |platform| {
            let _ = tx.try_send(history(platform, action).map_err(|e| e.to_string()));
        })
        .map_err(|e| e.to_string())?;
    rx.recv().await.ok_or("网页窗口已关闭")?
}
