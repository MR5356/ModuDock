use crate::{
    catalog::{self, InstallSource, Release},
    package::{self, Manifest, Product},
    web_app::{self, WebApp},
};
use anyhow::{Context, Result, bail, ensure};
use semver::Version;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs::{self, File, OpenOptions},
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
};
use tauri::{
    AppHandle, Manager, WebviewWindow,
    ipc::{Channel, JavaScriptChannelId},
};
use tauri_plugin_dialog::DialogExt;

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Action {
    Read,
    Import,
    Launch { id: String },
    Uninstall { id: String },
    Install { id: String, version: String },
    SetFavorite { id: String, enabled: bool },
    RecentOrder { enabled: bool },
    SetSource { url: String },
    Refresh,
}

#[derive(Serialize, Deserialize)]
#[serde(untagged)]
enum LocalApp {
    Package {
        manifest: Manifest,
        slot: String,
        icon: Option<String>,
    },
    Web {
        product: Product,
        web: WebApp,
        icon: Option<String>,
    },
}

impl LocalApp {
    fn product(&self) -> &Product {
        match self {
            Self::Package { manifest, .. } => &manifest.product,
            Self::Web { product, .. } => product,
        }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Registry {
    schema_version: u32,
    apps: BTreeMap<String, LocalApp>,
    favorites: Vec<String>,
    recent: Vec<String>,
    show_recent: bool,
    source: String,
    releases: Vec<Release>,
}

impl Default for Registry {
    fn default() -> Self {
        Self {
            schema_version: 1,
            apps: BTreeMap::new(),
            favorites: Vec::new(),
            recent: Vec::new(),
            show_recent: true,
            source: String::new(),
            releases: Vec::new(),
        }
    }
}

#[derive(Serialize)]
#[serde(tag = "phase", rename_all = "camelCase")]
pub(crate) enum InstallProgress {
    Downloading { received: u64, total: Option<u64> },
    Installing,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppView {
    id: String,
    name: String,
    version: String,
    categories: Vec<String>,
    desc: String,
    icon: Option<String>,
    web: Option<WebApp>,
    in_source: bool,
    next: Option<String>,
    note: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    installed: BTreeMap<String, String>,
    apps: Vec<AppView>,
    favorites: Vec<String>,
    recent: Vec<String>,
    show_recent: bool,
    source: String,
    changed_id: Option<String>,
}

fn newer(candidate: &str, installed: &str) -> Result<bool> {
    Ok(Version::parse(candidate)?
        .cmp_precedence(&Version::parse(installed)?)
        .is_gt())
}

impl Registry {
    fn snapshot(&self, changed_id: Option<String>) -> Result<Snapshot> {
        let mut products: BTreeMap<&str, (&Product, Option<&Release>)> = self
            .apps
            .iter()
            .map(|(id, local)| (id.as_str(), (local.product(), None)))
            .collect();
        for release in &self.releases {
            products
                .entry(&release.product.id)
                .or_insert((&release.product, None))
                .1 = Some(release);
        }
        let mut apps = Vec::new();
        for (id, (product, release)) in products {
            let local = self.apps.get(id);
            let mut next = None;
            if let (Some(_), Some(r)) = (local, release) {
                if newer(&r.product.version, &product.version)? {
                    next = Some(r.product.version.clone());
                }
            }
            let (icon, web) = match local {
                Some(LocalApp::Package { icon, .. }) => (icon.clone(), None),
                Some(LocalApp::Web { web, icon, .. }) => (icon.clone(), Some(web.clone())),
                None => (None, release.and_then(|r| r.web.clone())),
            };
            apps.push(AppView {
                id: id.to_owned(),
                name: product.name.clone(),
                version: product.version.clone(),
                categories: product.categories.clone().unwrap_or_default(),
                desc: product.description.clone(),
                icon: icon.or_else(|| release.and_then(|r| r.icon.clone())),
                web,
                in_source: release.is_some(),
                next,
                note: release.map(|r| r.notes.clone()).unwrap_or_default(),
            });
        }
        Ok(Snapshot {
            installed: self
                .apps
                .iter()
                .map(|(id, l)| (id.clone(), l.product().version.clone()))
                .collect(),
            apps,
            favorites: self.favorites.clone(),
            recent: self.recent.clone(),
            show_recent: self.show_recent,
            source: self.source.clone(),
            changed_id,
        })
    }

    fn installed(&self, id: &str) -> Result<&LocalApp> {
        self.apps.get(id).context("该应用尚未安装")
    }

    fn set_releases(&mut self, releases: Vec<Release>) {
        for release in &releases {
            if let (Some(categories), Some(local)) = (
                &release.product.categories,
                self.apps.get_mut(&release.product.id),
            ) {
                let product = match local {
                    LocalApp::Package { manifest, .. } => &mut manifest.product,
                    LocalApp::Web { product, .. } => product,
                };
                product.categories = Some(categories.clone());
            }
        }
        self.releases = releases;
    }

    fn check_upgrade(&self, product: &Product) -> Result<()> {
        if let Some(local) = self.apps.get(&product.id) {
            ensure!(
                newer(&product.version, &local.product().version)?,
                "已经安装相同或更新的版本"
            );
        }
        Ok(())
    }

    fn save(&self, root: &Path) -> Result<()> {
        let mut tmp = tempfile::NamedTempFile::new_in(root)?;
        serde_json::to_writer(&mut tmp, self)?;
        tmp.flush()?;
        tmp.as_file().sync_all()?;
        tmp.persist(root.join("workspace.json"))
            .context("无法保存工作区")?;
        Ok(())
    }
}

fn slot_path(packages: &Path, slot: &str) -> Result<PathBuf> {
    ensure!(
        slot.strip_prefix("pkg-")
            .is_some_and(|s| !s.is_empty() && s.bytes().all(|c| c.is_ascii_alphanumeric())),
        "安装记录路径无效"
    );
    Ok(packages.join(slot))
}

// Only remove unreferenced generations created by this host. Locked files on Windows are retried later.
fn collect_packages(packages: &Path, registry: &Registry) {
    if let Ok(entries) = fs::read_dir(packages) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            if let Some(slot) = name.to_str() {
                if let Ok(path) = slot_path(packages, slot) {
                    if !registry.apps.values().any(
                        |app| matches!(app, LocalApp::Package { slot: used, .. } if used == slot),
                    ) {
                        let _ = fs::remove_dir_all(path);
                    }
                }
            }
        }
    }
}

fn install(
    host: &AppHandle,
    file: File,
    expected: Option<(&str, &str)>,
    registry: &mut Registry,
    packages: &Path,
    root: &Path,
) -> Result<String> {
    let stage = tempfile::Builder::new()
        .prefix("pkg-")
        .tempdir_in(packages)?;
    let mut manifest = package::unpack(file, stage.path())?;
    let app = &mut manifest.product;
    if let Some((id, version)) = expected {
        ensure!(
            app.id == id && app.version == version,
            "下载包的 ID 或版本与软件源记录不符"
        );
        if let Some(categories) = registry
            .releases
            .iter()
            .find(|r| r.product.id == id)
            .and_then(|r| r.product.categories.as_ref())
        {
            app.categories = Some(categories.clone());
        }
    }
    registry.check_upgrade(app)?;
    web_app::require_closed(host, &app.id)?;
    let id = app.id.clone();
    let icon = package::read_icon(stage.path(), &manifest)?.or_else(|| {
        registry
            .releases
            .iter()
            .find(|r| r.product.id == id)
            .and_then(|r| r.icon.clone())
    });
    let slot = stage
        .path()
        .file_name()
        .unwrap()
        .to_str()
        .unwrap()
        .to_owned();
    registry.apps.insert(
        id.clone(),
        LocalApp::Package {
            manifest,
            slot,
            icon,
        },
    );
    registry.save(root)?;
    let _ = stage.keep();
    Ok(id)
}

fn execute(
    app: AppHandle,
    action: Action,
    progress: Option<Channel<InstallProgress>>,
) -> Result<Snapshot> {
    let root = app.path().app_data_dir()?;
    let packages = root.join("packages");
    let picked = if matches!(action, Action::Import) {
        app.dialog()
            .file()
            .add_filter("ModuDock 应用包", &["zip"])
            .blocking_pick_file()
            .map(|file| file.into_path())
            .transpose()
            .context("无法读取所选文件")?
    } else {
        None
    };
    fs::create_dir_all(&packages)?;
    let lock = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(root.join("workspace.lock"))?;
    lock.lock().context("无法锁定工作区")?;
    let mut registry: Registry = match File::open(root.join("workspace.json")) {
        Ok(file) => serde_json::from_reader(file).context("工作区记录损坏，无法载入")?,
        Err(err) if err.kind() == ErrorKind::NotFound => Registry::default(),
        Err(err) => return Err(err.into()),
    };
    ensure!(registry.schema_version == 1, "无法读取此版本的工作区");
    let mut changed = None;
    match action {
        Action::Read => {}
        Action::Import => {
            if let Some(path) = picked {
                changed = Some(install(
                    &app,
                    File::open(path)?,
                    None,
                    &mut registry,
                    &packages,
                    &root,
                )?);
            }
        }
        Action::Install { id, version } => {
            let release = registry
                .releases
                .iter()
                .find(|r| r.product.id == id && r.product.version == version)
                .context("软件源中的应用版本已更改，请重新检查更新")?;
            let report = |event| {
                if let Some(channel) = &progress {
                    let _ = channel.send(event);
                }
            };
            match release
                .source_for(&package::target())?
                .context("当前平台没有可用版本")?
            {
                InstallSource::Web(web) => {
                    registry.check_upgrade(&release.product)?;
                    web_app::require_closed(&app, &id)?;
                    report(InstallProgress::Installing);
                    let local = LocalApp::Web {
                        product: release.product.clone(),
                        web: web.clone(),
                        icon: release.icon.clone(),
                    };
                    registry.apps.insert(id.clone(), local);
                    registry.save(&root)?;
                    changed = Some(id);
                }
                InstallSource::Package(artifact) => {
                    let file = catalog::download(artifact, &registry.source, |received, total| {
                        report(InstallProgress::Downloading { received, total });
                    })
                    .context("下载应用失败")?;
                    report(InstallProgress::Installing);
                    changed = Some(install(
                        &app,
                        file,
                        Some((&id, &version)),
                        &mut registry,
                        &packages,
                        &root,
                    )?);
                }
            }
        }
        Action::Launch { id } => {
            match registry.installed(&id)? {
                LocalApp::Package { manifest, slot, .. } => {
                    package::launch(&slot_path(&packages, slot)?, manifest)?
                }
                LocalApp::Web { product, web, .. } => web.open(&app, product)?,
            }
            registry.recent.retain(|old| old != &id);
            registry.recent.insert(0, id);
            registry.recent.truncate(12);
            registry.save(&root)?;
        }
        Action::Uninstall { id } => {
            registry.installed(&id)?;
            web_app::require_closed(&app, &id)?;
            registry.apps.remove(&id);
            registry.favorites.retain(|v| v != &id);
            registry.recent.retain(|v| v != &id);
            registry.save(&root)?;
        }
        Action::SetFavorite { id, enabled } => {
            registry.installed(&id)?;
            registry.favorites.retain(|v| v != &id);
            if enabled {
                registry.favorites.push(id);
            }
            registry.save(&root)?;
        }
        Action::RecentOrder { enabled } => {
            registry.show_recent = enabled;
            registry.save(&root)?;
        }
        Action::SetSource { url } => {
            let source = url.trim();
            let releases = if source.is_empty() {
                Vec::new()
            } else {
                catalog::refresh(source).context("无法载入软件源")?
            };
            registry.set_releases(releases);
            registry.source = source.to_owned();
            registry.save(&root)?;
        }
        Action::Refresh => {
            if registry.source.is_empty() {
                bail!("请先在设置中填写软件源地址");
            }
            let releases = catalog::refresh(&registry.source)
                .context("同步软件源失败，已保留上次同步的数据")?;
            registry.set_releases(releases);
            registry.save(&root)?;
        }
    }
    collect_packages(&packages, &registry);
    registry.snapshot(changed)
}

#[tauri::command]
pub async fn workspace_command(
    app: AppHandle,
    window: WebviewWindow,
    action: Action,
    progress: Option<JavaScriptChannelId>,
) -> Result<Snapshot, String> {
    if window.label() != "main" {
        return Err("此窗口无法管理工作区".into());
    }
    let progress = progress.map(|id| id.channel_on(window.as_ref().clone()));
    tauri::async_runtime::spawn_blocking(move || execute(app, action, progress))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("{e:#}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn catalog_categories_refresh_installed_metadata_without_reinstalling() {
        let mut registry: Registry = serde_json::from_value(json!({
            "schemaVersion":1, "favorites":[], "recent":[], "showRecent":true, "source":"", "releases":[],
            "apps":{"board":{"manifest":{"schemaVersion":1,"id":"board","name":"Board","version":"1.0.0",
                "category":"绘图工具","entry":"payload/board","target":"linux-x86_64"},"slot":"pkg-one"}}
        })).unwrap();
        assert_eq!(
            registry.snapshot(None).unwrap().apps[0].categories,
            ["绘图工具"]
        );
        let mut entry = json!({"id":"board","name":"Board","version":"1.0.0","artifacts":{},
            "categories":["  绘图工具","协作","协作"," "]});
        registry.set_releases(vec![serde_json::from_value(entry.clone()).unwrap()]);
        registry.set_releases(vec![]);
        assert_eq!(
            registry.snapshot(None).unwrap().apps[0].categories,
            ["绘图工具", "协作"]
        );
        entry["categories"] = json!([]);
        registry.set_releases(vec![serde_json::from_value(entry).unwrap()]);
        assert!(
            registry.snapshot(None).unwrap().apps[0]
                .categories
                .is_empty()
        );
    }

    #[test]
    fn installed_web_settings_survive_refresh_and_registry_reload() {
        let mut registry: Registry = serde_json::from_value(json!({
            "schemaVersion":1, "favorites":["web"], "recent":[], "showRecent":true, "source":"",
            "apps":{
                "native":{"manifest":{"schemaVersion":1,"id":"native","name":"Native","version":"1.0.0",
                    "entry":"payload/tool","target":"linux-x86_64"},"slot":"pkg-old","icon":null},
                "web":{"product":{"id":"web","name":"Site","version":"1.0.0"},
                    "web":{"url":"https://example.org/old","window":{"width":640,"resizable":false}}}
            },
            "releases":[{"id":"web","name":"Site","version":"1.1.0","web":{"url":"https://example.org/new"}}]
        })).unwrap();
        let dir = tempfile::tempdir().unwrap();
        registry.save(dir.path()).unwrap();
        registry = serde_json::from_reader(File::open(dir.path().join("workspace.json")).unwrap())
            .unwrap();
        let snapshot = registry.snapshot(None).unwrap();
        let web = snapshot.apps.iter().find(|a| a.id == "web").unwrap();
        assert_eq!(web.next.as_deref(), Some("1.1.0"));
        let installed = web.web.as_ref().unwrap();
        assert_eq!(installed.url, "https://example.org/old");
        assert_eq!(
            (
                installed.window.width,
                installed.window.height,
                installed.window.resizable
            ),
            (640, 720, false)
        );
        assert!(
            snapshot
                .apps
                .iter()
                .find(|a| a.id == "native")
                .unwrap()
                .web
                .is_none()
        );
        registry.releases.clear();
        assert!(matches!(
            registry.installed("web").unwrap(),
            LocalApp::Web { .. }
        ));
        assert!(
            registry
                .snapshot(None)
                .unwrap()
                .apps
                .iter()
                .all(|a| !a.in_source)
        );
    }
}
