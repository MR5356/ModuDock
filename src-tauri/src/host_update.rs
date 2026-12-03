use crate::workspace::InstallProgress;
use anyhow::{Context, Result, ensure};
use reqwest::Client;
use semver::Version;
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use tauri::{AppHandle, State, WebviewWindow, async_runtime::Mutex, ipc::Channel};
use tauri_plugin_updater::{Update, UpdaterExt};

const RELEASES: &str = "https://api.github.com/repos/MR5356/ModuDock/releases";

#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<Update>>);

#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    draft: bool,
    prerelease: bool,
    body: Option<String>,
    assets: Vec<Asset>,
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum CheckResult {
    Unpublished,
    Current {
        notes: Option<String>,
    },
    Available {
        version: String,
        notes: String,
        packaged: bool,
    },
}

fn stable_version(release: &Release) -> Option<Version> {
    if release.draft || release.prerelease {
        return None;
    }
    let tag = release
        .tag_name
        .strip_prefix("desktop/")
        .unwrap_or(&release.tag_name);
    let version = Version::parse(tag.strip_prefix('v')?).ok()?;
    version.pre.is_empty().then_some(version)
}

async fn latest_release() -> Result<Option<(Version, Release)>> {
    let client = Client::builder()
        .https_only(true)
        .timeout(Duration::from_secs(20))
        .user_agent("ModuDock-Updater")
        .build()?;
    let mut latest: Option<(Version, Release)> = None;
    for page in 1u32.. {
        let response = client
            .get(RELEASES)
            .query(&[("per_page", 100), ("page", page)])
            .send()
            .await?
            .error_for_status()?;
        let has_next = response
            .headers()
            .get("link")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.contains("rel=\"next\""));
        for release in response.json::<Vec<Release>>().await? {
            if let Some(version) = stable_version(&release) {
                if latest
                    .as_ref()
                    .is_none_or(|(old, _)| version.cmp_precedence(old).is_gt())
                {
                    latest = Some((version, release));
                }
            }
        }
        if !has_next {
            break;
        }
    }
    Ok(latest)
}

async fn check(app: AppHandle, pending: &PendingUpdate) -> Result<CheckResult> {
    let mut slot = pending.0.try_lock().context("主程序更新操作正在进行")?;
    let Some((version, release)) = latest_release().await.context("无法读取 GitHub Releases")?
    else {
        *slot = None;
        return Ok(CheckResult::Unpublished);
    };
    let order = version.cmp_precedence(&app.package_info().version);
    if !order.is_gt() {
        *slot = None;
        return Ok(CheckResult::Current {
            notes: release.body.filter(|_| order.is_eq()),
        });
    }
    let asset = release
        .assets
        .iter()
        .find(|a| a.name == "latest.json")
        .context("此 Release 缺少 latest.json 更新清单")?;
    let mut update = app
        .updater_builder()
        .endpoints(vec![asset.browser_download_url.parse()?])?
        .timeout(Duration::from_secs(20))
        .build()?
        .check()
        .await
        .context("无法读取适合本机的主程序更新包")?
        .context("Release 标签与更新清单的版本不一致")?;
    ensure!(
        update.version == version.to_string(),
        "Release 标签与更新清单的版本不一致"
    );
    ensure!(
        update.download_url.scheme() == "https",
        "更新包必须使用 HTTPS"
    );
    update.timeout = Some(Duration::from_secs(900));
    let result = CheckResult::Available {
        version: update.version.clone(),
        notes: release.body.unwrap_or_default(),
        packaged: !tauri::is_dev(),
    };
    *slot = Some(update);
    Ok(result)
}

#[tauri::command]
pub async fn check_host_update(
    app: AppHandle,
    window: WebviewWindow,
    pending: State<'_, PendingUpdate>,
) -> Result<CheckResult, String> {
    if window.label() != "main" {
        return Err("仅主窗口可检查更新".into());
    }
    check(app, &pending).await.map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub async fn install_host_update(
    app: AppHandle,
    window: WebviewWindow,
    pending: State<'_, PendingUpdate>,
    version: String,
    progress: Channel<InstallProgress>,
) -> Result<(), String> {
    if window.label() != "main" || tauri::is_dev() {
        return Err("请在安装版 ModuDock 中更新主程序".into());
    }
    let mut slot = pending.0.try_lock().map_err(|_| "主程序更新操作正在进行")?;
    let update = slot
        .as_ref()
        .filter(|u| u.version == version)
        .ok_or("请重新检查主程序更新")?
        .clone();
    let mut received = 0;
    let mut last_report = None::<Instant>;
    let bytes = update
        .download(
            |chunk, total| {
                received += chunk as u64;
                if Some(received) == total
                    || last_report.is_none_or(|t| t.elapsed() >= Duration::from_millis(100))
                {
                    let _ = progress.send(InstallProgress::Downloading { received, total });
                    last_report = Some(Instant::now());
                }
            },
            || {},
        )
        .await
        .map_err(|e| format!("下载或签名校验失败：{e}"))?;
    let _ = progress.send(InstallProgress::Installing);
    tauri::async_runtime::spawn_blocking(move || update.install(bytes))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("安装主程序更新失败：{e}"))?;
    *slot = None;
    app.request_restart();
    Ok(())
}
