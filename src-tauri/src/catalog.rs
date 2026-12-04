use crate::package::{MAX_ARCHIVE, Product, check_identity, target};
use crate::web_app::WebApp;
use anyhow::{Context, Result, ensure};
use reqwest::{
    Url,
    blocking::{Client, Response},
    redirect::Policy,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashSet},
    io::{self, Read, Seek, Write},
    time::{Duration, Instant},
};

#[derive(Deserialize, Serialize, Clone)]
pub struct Artifact {
    pub url: String,
    pub sha256: String,
}

#[derive(Deserialize, Serialize, Clone)]
pub struct Release {
    #[serde(flatten)]
    pub product: Product,
    #[serde(default)]
    pub notes: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artifacts: Option<BTreeMap<String, Artifact>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub web: Option<WebApp>,
}

pub enum InstallSource<'a> {
    Package(&'a Artifact),
    Web(&'a WebApp),
}

impl Release {
    pub fn source_for(&self, platform: &str) -> Result<Option<InstallSource<'_>>> {
        match (&self.artifacts, &self.web) {
            (Some(artifacts), None) => Ok(artifacts.get(platform).map(InstallSource::Package)),
            (None, Some(web)) => {
                web.entry_url()
                    .with_context(|| format!("{} 的 Web 应用定义无效", self.product.name))?;
                Ok(Some(InstallSource::Web(web)))
            }
            _ => anyhow::bail!("{} 须指定 artifacts 或 web 其中一项", self.product.name),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Catalog {
    schema_version: u32,
    apps: Vec<Release>,
}

fn source_url(raw: &str) -> Result<Url> {
    let url = Url::parse(raw).context("请输入完整的软件源或下载地址")?;
    ensure!(
        url.has_host()
            && url.username().is_empty()
            && url.password().is_none()
            && matches!(url.scheme(), "http" | "https"),
        "请输入不含账号密码的 HTTP 或 HTTPS 地址"
    );
    Ok(url)
}

fn resource_url(raw: &str, source: &Url) -> Result<Url> {
    let url = source_url(raw)?;
    ensure!(
        url.scheme() == "https" || url.origin() == source.origin(),
        "HTTP 资源须与软件源使用同一主机和端口"
    );
    Ok(url)
}

fn icon_url(raw: &str, source: &Url) -> Option<String> {
    let path = raw.trim();
    if path.is_empty() {
        return None;
    }
    let url = source.join(path).ok()?;
    resource_url(url.as_str(), source).ok().map(Into::into)
}

fn fetch(url: Url, timeout: u64) -> Result<Response> {
    let client = Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(timeout))
        .user_agent(concat!("ModuDock/", env!("CARGO_PKG_VERSION")));
    let client = if url.scheme() == "http" {
        let origin = url.origin();
        let direct = matches!(url.host_str(), Some("127.0.0.1" | "[::1]" | "localhost"));
        let client = if direct { client.no_proxy() } else { client };
        client.redirect(Policy::custom(move |attempt| {
            let next = attempt.url();
            if attempt.previous().len() >= 10 {
                attempt.error("软件源重定向次数过多")
            } else if source_url(next.as_str()).is_ok()
                && (next.scheme() == "https"
                    || next.origin() == origin
                        && attempt
                            .previous()
                            .last()
                            .is_some_and(|last| last.scheme() == "http"))
            {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
    } else {
        client.https_only(true)
    };
    let response = client.build()?.get(url).send()?.error_for_status()?;
    ensure!(
        response.status().is_success(),
        "无法读取文件，HTTP 状态 {}",
        response.status()
    );
    Ok(response)
}

pub fn refresh(url: &str) -> Result<Vec<Release>> {
    let source = source_url(url)?;
    let response = fetch(source.clone(), 30)?;
    let icon_base = response.url().clone();
    let mut bytes = Vec::new();
    const LIMIT: u64 = 4 * 1024 * 1024;
    response.take(LIMIT + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= LIMIT, "软件源索引超过 4 MiB");
    let catalog: Catalog = serde_json::from_slice(&bytes).context("软件源索引的 JSON 格式错误")?;
    ensure!(catalog.schema_version == 1, "不支持的软件源格式");
    let mut seen = HashSet::new();
    let mut releases = Vec::new();
    let platform = target();
    for mut release in catalog.apps {
        let app = &release.product;
        check_identity(&app.id, &app.name, &app.version)?;
        ensure!(seen.insert(app.id.clone()), "软件源中有重复的应用 ID");
        let Some(install_source) = release.source_for(&platform)? else {
            continue;
        };
        if let InstallSource::Package(artifact) = install_source {
            resource_url(&artifact.url, &source)?;
            ensure!(
                artifact.sha256.len() == 64
                    && artifact.sha256.bytes().all(|c| c.is_ascii_hexdigit()),
                "无效的 SHA-256：{}",
                app.name
            );
        }
        release.icon = release
            .icon
            .as_deref()
            .and_then(|raw| icon_url(raw, &icon_base));
        releases.push(release);
    }
    Ok(releases)
}

pub fn download(
    artifact: &Artifact,
    source: &str,
    mut report: impl FnMut(u64, Option<u64>),
) -> Result<std::fs::File> {
    let mut response = fetch(resource_url(&artifact.url, &source_url(source)?)?, 300)?;
    let total = response.content_length();
    ensure!(total.unwrap_or(0) <= MAX_ARCHIVE, "下载包超过 1 GiB");
    report(0, total);
    let mut last_report = Instant::now();
    let mut file = tempfile::tempfile()?;
    let mut digest = Sha256::new();
    let mut bytes = 0u64;
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let n = response.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        bytes += n as u64;
        ensure!(bytes <= MAX_ARCHIVE, "下载包超过 1 GiB");
        digest.update(&buffer[..n]);
        file.write_all(&buffer[..n])?;
        if last_report.elapsed() >= Duration::from_millis(100) {
            report(bytes, total);
            last_report = Instant::now();
        }
    }
    report(bytes, total);
    ensure!(
        format!("{:x}", digest.finalize()).eq_ignore_ascii_case(&artifact.sha256),
        "下载文件的 SHA-256 与软件源记录不符"
    );
    file.seek(io::SeekFrom::Start(0))?;
    Ok(file)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn remote_http_catalog_and_same_origin_resources() {
        let url = source_url("http://catalog.example:8080/feed.json").unwrap();
        assert!(resource_url("http://catalog.example:8080/app.zip", &url).is_ok());
        assert!(resource_url("http://cdn.example/app.zip", &url).is_err());
        assert!(resource_url("https://cdn.example/app.zip", &url).is_ok());
        assert_eq!(
            icon_url("app.png", &url).as_deref(),
            Some("http://catalog.example:8080/app.png")
        );
        assert!(source_url("ftp://catalog.example/feed.json").is_err());
        assert!(source_url("http://user:pw@catalog.example/feed.json").is_err());
    }

    #[test]
    fn icons_resolve_relative_to_catalog_and_allow_only_supported_urls() {
        let base = Url::parse("http://127.0.0.1:8765/feed/catalog.json").unwrap();
        assert_eq!(
            icon_url("icons/app.png", &base).as_deref(),
            Some("http://127.0.0.1:8765/feed/icons/app.png")
        );
        assert_eq!(
            icon_url("https://example.org/icons/app.png", &base).as_deref(),
            Some("https://example.org/icons/app.png")
        );
        for raw in [
            "",
            "file:///tmp/icon.png",
            "https://user:pw@example.org/a.png",
            "http://127.0.0.1:1111/app.png",
            "http://example.org/a.png",
        ] {
            assert!(icon_url(raw, &base).is_none(), "{raw}");
        }
    }

    #[test]
    fn mixed_catalog_keeps_platform_filtering_for_native_apps() {
        let catalog: Catalog = serde_json::from_value(json!({"schemaVersion":1,"apps":[
            {"id":"native","name":"Native","version":"1.0.0",
             "artifacts":{"macos-aarch64":{"url":"https://example.org/app.zip","sha256":"0".repeat(64)}}},
            {"id":"whiteboard","name":"Whiteboard","version":"1.0.0",
             "web":{"url":"https://example.org/draw","window":{"width":1200,"height":800}}}
        ]})).unwrap();
        let [native, web] = catalog.apps.as_slice() else {
            panic!("expected two apps");
        };
        assert!(matches!(
            native.source_for("macos-aarch64").unwrap(),
            Some(InstallSource::Package(_))
        ));
        assert!(native.source_for("windows-x86_64").unwrap().is_none());
        for platform in ["macos-aarch64", "windows-x86_64", "linux-x86_64"] {
            let Some(InstallSource::Web(entry)) = web.source_for(platform).unwrap() else {
                panic!("expected web entry");
            };
            assert_eq!((entry.window.width, entry.window.height), (1200, 800));
        }
    }

    #[test]
    fn web_entries_validate_urls_dimensions_and_distribution() {
        let mut entry =
            json!({"id":"a","name":"A","version":"1.0.0","web":{"url":"https://example.org"}});
        let valid = |value: &serde_json::Value| -> bool {
            serde_json::from_value::<Release>(value.clone())
                .ok()
                .is_some_and(|release| {
                    release
                        .source_for("linux-x86_64")
                        .is_ok_and(|v| v.is_some())
                })
        };
        let parsed: Release = serde_json::from_value(entry.clone()).unwrap();
        let window = parsed.web.unwrap().window;
        assert_eq!(
            (window.width, window.height, window.resizable),
            (1024, 720, true)
        );
        entry["web"]["window"] = json!({"height": 480, "resizable": false});
        assert!(valid(&entry));
        for url in [
            "http://example.org",
            "file:///tmp/a.html",
            "https://tauri.localhost",
            "https://user:pass@example.org/",
            "tauri://localhost/",
            "/relative",
        ] {
            entry["web"]["url"] = json!(url);
            assert!(!valid(&entry), "{url}");
        }
        entry["web"]["url"] = json!("https://example.org/app");
        for width in [json!(0), json!(-1), json!(3.5), json!(8193)] {
            entry["web"]["window"]["width"] = width;
            assert!(!valid(&entry));
        }
        entry["web"]["window"]["width"] = json!(640);
        assert!(valid(&entry));
        entry["artifacts"] = json!({});
        assert!(!valid(&entry));
    }
}
