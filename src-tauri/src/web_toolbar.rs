// The site owns the whole window. Only the small, local child views receive host permissions.
use tauri::{
    LogicalPosition, LogicalSize, Webview, WebviewUrl, WebviewWindow, Wry,
    webview::{NewWindowResponse, WebviewBuilder},
};

type Point = LogicalPosition<f64>;
type Size = LogicalSize<f64>;
const NAV_WIDTH: f64 = 140.0;
const FRAME_WIDTH: f64 = 136.0;
const HEIGHT: f64 = 40.0;
const GAP: f64 = 12.0;

pub fn is_navigation_bar(view: &Webview) -> bool {
    let window = view.window();
    window.label().starts_with("web-") && view.label() == format!("nav-{}", window.label())
}

fn size_of(view: &Webview) -> tauri::Result<Size> {
    let window = view.window();
    Ok(window.inner_size()?.to_logical(window.scale_factor()?))
}

fn layout(size: Size, point: Point, frame: bool, next_corner: bool) -> (Point, Size) {
    let width = size.width.min(if frame { FRAME_WIDTH } else { NAV_WIDTH });
    let height = size.height.min(HEIGHT);
    let right = (size.width - width - GAP).max(0.0);
    let left = GAP.min(right);
    let bottom = (size.height - height - GAP).max(0.0);
    let top = GAP.min(bottom);
    let mut x = point.x.clamp(left, right);
    let mut y = point.y.clamp(top, bottom);
    if frame {
        return (Point::new(right, top), Size::new(width, height));
    }
    if next_corner {
        let west = x <= (left + right) / 2.0;
        let north = y <= (top + bottom) / 2.0;
        x = if north { right } else { left };
        y = if west { top } else { bottom };
    }
    // Keep the traffic lights or the frameless window buttons reachable.
    let overlaps_window_controls = if cfg!(target_os = "macos") {
        x < 84.0
    } else {
        x + width > size.width - FRAME_WIDTH - 2.0 * GAP
    };
    if overlaps_window_controls {
        y = y.max((HEIGHT + 2.0 * GAP).min(bottom));
    }
    (Point::new(x, y), Size::new(width, height))
}

#[cfg(not(target_os = "linux"))]
fn place(view: &Webview, frame: bool, delta: Point, next_corner: bool) -> tauri::Result<()> {
    let pos = view
        .bounds()?
        .position
        .to_logical::<f64>(view.window().scale_factor()?);
    let (point, size) = layout(
        size_of(view)?,
        Point::new(pos.x + delta.x, pos.y + delta.y),
        frame,
        next_corner,
    );
    view.set_bounds(tauri::Rect {
        position: point.into(),
        size: size.into(),
    })
}

#[cfg(target_os = "linux")]
fn place(view: &Webview, frame: bool, delta: Point, next_corner: bool) -> tauri::Result<()> {
    use gtk::prelude::*;
    let size = size_of(view)?;
    view.with_webview(move |platform| {
        let widget = platform.inner();
        let point = Point::new(
            f64::from(widget.margin_start()) + delta.x,
            f64::from(widget.margin_top()) + delta.y,
        );
        let (point, extent) = layout(size, point, frame, next_corner);
        widget.set_margin_start(point.x.round() as i32);
        widget.set_margin_top(point.y.round() as i32);
        widget.set_size_request(extent.width as i32, extent.height as i32);
    })
}

#[tauri::command]
pub async fn move_web_toolbar(
    webview: Webview,
    dx: f64,
    dy: f64,
    next_corner: bool,
) -> Result<(), String> {
    if !is_navigation_bar(&webview) || !dx.is_finite() || !dy.is_finite() {
        return Err("此窗口无法移动网页导航栏".into());
    }
    // Read and move in the same UI-thread turn, including when the window is resizing.
    let window = webview.window();
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    window
        .run_on_main_thread(move || {
            let _ = tx.try_send(
                place(&webview, false, Point::new(dx, dy), next_corner).map_err(|e| e.to_string()),
            );
        })
        .map_err(|e| e.to_string())?;
    rx.recv().await.ok_or("网页窗口已关闭")?
}

// Wry normally packs GTK webviews in a vertical box. GtkOverlay allocates the site
// the entire content area and hit-tests only the actual bounds of the controls.
#[cfg(target_os = "linux")]
fn attach_gtk_overlay(view: &Webview, point: Point, extent: Size) -> tauri::Result<()> {
    use gtk::prelude::*;
    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    view.with_webview(move |platform| {
        let widget = platform.inner();
        let attach = || -> Option<()> {
            let parent = widget.parent()?.downcast::<gtk::Box>().ok()?;
            let children = parent.children();
            let overlay = match children
                .iter()
                .find_map(|w| w.clone().downcast::<gtk::Overlay>().ok())
            {
                Some(overlay) => overlay,
                None => {
                    let site = children
                        .into_iter()
                        .filter_map(|w| w.downcast::<webkit2gtk::WebView>().ok())
                        .find(|w| w != &widget)?;
                    let overlay = gtk::Overlay::new();
                    parent.remove(&site);
                    overlay.add(&site);
                    parent.pack_start(&overlay, true, true, 0);
                    overlay.show_all();
                    overlay
                }
            };
            parent.remove(&widget);
            widget.set_halign(gtk::Align::Start);
            widget.set_valign(gtk::Align::Start);
            widget.set_margin_start(point.x as i32);
            widget.set_margin_top(point.y as i32);
            widget.set_size_request(extent.width as i32, extent.height as i32);
            overlay.add_overlay(&widget);
            widget.show();
            Some(())
        };
        let _ = tx.send(attach());
    })?;
    rx.recv()
        .map_err(|_| tauri::Error::FailedToReceiveMessage)?
        .ok_or_else(|| std::io::Error::other("无法将导航栏附加到 Web 应用窗口").into())
}

pub fn attach(
    site: &WebviewWindow,
    dev_origin: Option<String>,
    resizable: bool,
) -> tauri::Result<()> {
    let window = site.as_ref().window();
    let add = |frame: bool| -> tauri::Result<Webview<Wry>> {
        let kind = if frame { "frame" } else { "nav" };
        let config = serde_json::json!({ "kind": kind, "resizable": resizable });
        let origin = dev_origin.clone();
        let builder =
            WebviewBuilder::new(format!("{kind}-{}", site.label()), WebviewUrl::default())
                .initialization_script(format!("window.moduDockWebShell = {config};"))
                .on_navigation(move |url| crate::web_app::shell_url(url, origin.as_deref()))
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .transparent(true)
                .focused(false);
        let (point, extent) = layout(
            size_of(site.as_ref())?,
            Point::new(GAP, f64::MAX),
            frame,
            false,
        );
        let view = window.add_child(builder, point, extent)?;
        #[cfg(target_os = "linux")]
        attach_gtk_overlay(&view, point, extent)?;
        Ok(view)
    };
    let nav = add(false)?;
    let frame = if cfg!(target_os = "macos") {
        None
    } else {
        Some(add(true)?)
    };
    site.on_window_event(move |event| {
        if matches!(
            event,
            tauri::WindowEvent::Resized(_) | tauri::WindowEvent::ScaleFactorChanged { .. }
        ) {
            let zero = Point::new(0.0, 0.0);
            let _ = place(&nav, false, zero, false);
            if let Some(frame) = &frame {
                let _ = place(frame, true, zero, false);
                let _ = frame.eval("window.dispatchEvent(new Event('resize'))");
            }
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn toolbar_stays_in_the_viewport_after_drag_or_resize() {
        for size in [Size::new(1024.0, 720.0), Size::new(96.0, 32.0)] {
            for point in [Point::new(-900.0, -800.0), Point::new(1800.0, 1200.0)] {
                let (pos, extent) = layout(size, point, false, false);
                assert!(pos.x >= 0.0 && pos.x + extent.width <= size.width);
                assert!(pos.y >= 0.0 && pos.y + extent.height <= size.height);
            }
        }
    }

    #[test]
    fn tapping_handle_visits_four_corners_and_returns() {
        let size = Size::new(850.0, 620.0);
        let (start, _) = layout(size, Point::new(GAP, size.height), false, false);
        let mut corners = vec![start];
        for _ in 0..3 {
            let (next, _) = layout(size, *corners.last().unwrap(), false, true);
            assert!(!corners.contains(&next));
            corners.push(next);
        }
        assert_eq!(layout(size, corners[3], false, true).0, start);
    }
}
