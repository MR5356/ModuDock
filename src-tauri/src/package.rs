use anyhow::{Context, Result, bail, ensure};
use semver::Version;
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read},
    path::{Component, Path, PathBuf},
    process::{Command, Stdio},
};
use zip::ZipArchive;

pub const MAX_ARCHIVE: u64 = 1024 * 1024 * 1024;
const MAX_EXPANDED: u64 = 4 * MAX_ARCHIVE;

pub fn target() -> String {
    format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
}

pub fn check_identity(id: &str, name: &str, version: &str) -> Result<()> {
    ensure!(
        (1..=71).contains(&id.len())
            && id.as_bytes()[0].is_ascii_alphanumeric()
            && id
                .bytes()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, b'.' | b'-'))
            && !matches!(id, "constructor" | "prototype"),
        "无效的应用 ID"
    );
    ensure!(
        !name.trim().is_empty() && name.chars().count() <= 80,
        "无效的应用名称"
    );
    Version::parse(version).context("应用版本须符合 SemVer，例如 1.0.4")?;
    Ok(())
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Product {
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub description: String,
    #[serde(
        default,
        alias = "category",
        deserialize_with = "read_categories",
        skip_serializing_if = "Option::is_none"
    )]
    pub categories: Option<Vec<String>>,
}

fn read_categories<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Vec<String>>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Categories {
        Legacy(String),
        Multiple(Vec<String>),
    }
    let values = match Categories::deserialize(deserializer)? {
        Categories::Legacy(value) => vec![value],
        Categories::Multiple(values) => values,
    };
    let mut seen = std::collections::HashSet::new();
    let normalized = values
        .iter()
        .map(|v| v.trim())
        .filter(|v| !v.is_empty() && seen.insert(*v))
        .map(str::to_owned)
        .collect();
    Ok(Some(normalized))
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub schema_version: u32,
    #[serde(flatten)]
    pub product: Product,
    pub target: String,
    pub entry: String,
    pub icon: Option<String>,
}

fn safe_path(name: &str) -> Result<PathBuf> {
    ensure!(
        !name.is_empty() && !name.contains(['\\', ':', '\0']),
        "包内路径无效"
    );
    let trimmed = name.strip_suffix('/').unwrap_or(name);
    for part in trimmed.split('/') {
        ensure!(
            !part.is_empty() && part != "." && part != ".." && !part.ends_with(['.', ' ']),
            "无效的包内路径 {name}"
        );
        let stem = part.split('.').next().unwrap_or("").to_ascii_uppercase();
        let reserved = matches!(
            stem.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        ) || (stem.len() == 4
            && (stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.as_bytes()[3].is_ascii_digit());
        ensure!(
            !reserved
                && !part
                    .chars()
                    .any(|c| c.is_control() || "<>\"|?*".contains(c)),
            "不支持的包内文件名 {part}"
        );
    }
    Ok(PathBuf::from(trimmed))
}

fn payload_path(folder: &Path, name: &str) -> Result<PathBuf> {
    let path = safe_path(name)?;
    ensure!(
        path.starts_with("payload") && path != Path::new("payload"),
        "入口或图标必须在 payload/ 内"
    );
    let payload = folder.join("payload").canonicalize()?;
    ensure!(
        payload.starts_with(folder.canonicalize()?),
        "应用文件目录无效"
    );
    let resolved = folder
        .join(path)
        .canonicalize()
        .context("包中没有声明的文件")?;
    ensure!(resolved.starts_with(payload), "路径超出应用包");
    Ok(resolved)
}

pub fn entry_path(folder: &Path, manifest: &Manifest) -> Result<PathBuf> {
    let path = payload_path(folder, &manifest.entry)?;
    #[cfg(target_os = "macos")]
    if path.extension().is_some_and(|ext| ext == "app") && path.is_dir() {
        use std::os::unix::fs::PermissionsExt;
        let info = plist::Value::from_file(path.join("Contents/Info.plist"))
            .context("无法读取应用的 Info.plist")?;
        let binary = info
            .as_dictionary()
            .and_then(|d| d.get("CFBundleExecutable"))
            .and_then(plist::Value::as_string)
            .context("应用包未声明 CFBundleExecutable")?;
        let name = safe_path(binary)?;
        ensure!(name.components().count() == 1, "无效的应用可执行文件名");
        let executable = path
            .join("Contents/MacOS")
            .join(name)
            .canonicalize()
            .context("应用包缺少主可执行文件")?;
        ensure!(
            executable.starts_with(&path)
                && executable.is_file()
                && executable.metadata()?.permissions().mode() & 0o111 != 0,
            "应用包主程序缺少执行权限或位于包外"
        );
        return Ok(path);
    }
    ensure!(path.is_file(), "应用入口须为可执行文件");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        ensure!(
            path.metadata()?.permissions().mode() & 0o111 != 0,
            "入口缺少执行权限，请保留 ZIP 中的 Unix 文件模式"
        );
    }
    #[cfg(windows)]
    ensure!(
        path.extension()
            .and_then(|v| v.to_str())
            .is_some_and(|v| v.eq_ignore_ascii_case("exe")),
        "Windows 入口须为 .exe"
    );
    Ok(path)
}

pub fn read_icon(folder: &Path, manifest: &Manifest) -> Result<Option<String>> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let Some(name) = &manifest.icon else {
        return Ok(None);
    };
    let path = payload_path(folder, name)?;
    ensure!(
        path.is_file() && path.metadata()?.len() <= 128 * 1024,
        "应用图标须小于等于 128 KiB"
    );
    let bytes = fs::read(path)?;
    ensure!(bytes.starts_with(b"\x89PNG\r\n\x1a\n"), "应用图标须为 PNG");
    Ok(Some(format!(
        "data:image/png;base64,{}",
        STANDARD.encode(bytes)
    )))
}

pub fn unpack(file: File, folder: &Path) -> Result<Manifest> {
    ensure!(file.metadata()?.len() <= MAX_ARCHIVE, "应用包超过 1 GiB");
    let mut zip = ZipArchive::new(file).context("无法读取 ZIP 应用包")?;
    ensure!(zip.len() <= 65536, "应用包文件过多");
    let mut total = 0u64;
    let mut links = Vec::new();
    for i in 0..zip.len() {
        let mut member = zip.by_index(i)?;
        let path = safe_path(member.name())?;
        // Finder and ditto may include resource-fork metadata beside the actual archive.
        if path.starts_with("__MACOSX") || path == Path::new(".DS_Store") {
            continue;
        }
        ensure!(
            path == Path::new("modudock.json") || path.starts_with("payload"),
            "ZIP 根目录应包含 modudock.json 和 payload/"
        );
        let size = member.size();
        total = total.checked_add(size).context("包大小溢出")?;
        ensure!(total <= MAX_EXPANDED, "应用包展开后超过 4 GiB");
        let dest = folder.join(&path);
        let mode = member.unix_mode().unwrap_or(0o644);
        match mode & 0o170000 {
            0 | 0o100000 | 0o040000 | 0o120000 => (),
            _ => bail!("包内包含不支持的文件类型"),
        }
        if member.is_symlink() {
            ensure!(
                path.starts_with("payload") && path != Path::new("payload") && size <= 4096,
                "无效的符号链接"
            );
            let mut link = String::new();
            member.by_ref().take(4097).read_to_string(&mut link)?;
            ensure!(
                link.len() as u64 == size && !link.contains(['\\', ':', '\0']) && !link.is_empty(),
                "符号链接无效"
            );
            let target = PathBuf::from(link);
            // Resolve .. lexically first. No regular file is ever written through a link.
            let mut depth = path.parent().unwrap().components().count() - 1;
            for part in target.components() {
                match part {
                    Component::CurDir => (),
                    Component::Normal(_) => depth += 1,
                    Component::ParentDir if depth > 0 => depth -= 1,
                    _ => bail!("符号链接超出 payload/"),
                }
            }
            links.push((dest, target));
        } else if member.is_dir() {
            fs::create_dir_all(dest)?;
        } else {
            if path == Path::new("modudock.json") {
                ensure!(size <= 65536, "清单超过 64 KiB");
            }
            fs::create_dir_all(dest.parent().unwrap())?;
            let mut out = OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(&dest)?;
            let written = io::copy(&mut member.take(size + 1), &mut out)?;
            ensure!(written == size, "包内文件大小不一致");
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                out.set_permissions(fs::Permissions::from_mode(0o600 | (mode & 0o755)))?;
            }
        }
    }
    #[cfg(not(unix))]
    ensure!(links.is_empty(), "此平台的应用包应包含实体文件");
    #[cfg(unix)]
    for (path, _) in &links {
        fs::create_dir_all(path.parent().unwrap())?;
    }
    #[cfg(unix)]
    for (path, target) in &links {
        ensure!(
            path.parent()
                .unwrap()
                .canonicalize()?
                .starts_with(folder.join("payload").canonicalize()?),
            "无效的链接目录"
        );
        std::os::unix::fs::symlink(target, path)?;
    }
    for (path, _) in links {
        ensure!(
            path.canonicalize()?
                .starts_with(folder.join("payload").canonicalize()?),
            "链接未指向包内文件"
        );
    }
    let manifest: Manifest = serde_json::from_reader(
        File::open(folder.join("modudock.json")).context("应用包缺少 modudock.json")?,
    )
    .context("无法读取应用包清单")?;
    ensure!(manifest.schema_version == 1, "不支持的清单格式");
    check_identity(
        &manifest.product.id,
        &manifest.product.name,
        &manifest.product.version,
    )?;
    ensure!(
        manifest.target == target(),
        "应用包适用于 {}，当前平台为 {}",
        manifest.target,
        target()
    );
    entry_path(folder, &manifest)?;
    Ok(manifest)
}

pub fn launch(folder: &Path, manifest: &Manifest) -> Result<()> {
    let entry = entry_path(folder, manifest)?;
    #[cfg(target_os = "macos")]
    if entry.is_dir() {
        let result = Command::new("/usr/bin/open").arg(&entry).output()?;
        ensure!(
            result.status.success(),
            "系统未能打开应用：{}",
            String::from_utf8_lossy(&result.stderr).trim()
        );
        return Ok(());
    }
    let mut cmd = Command::new(&entry);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x00000008 | 0x00000200);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let mut child = cmd
        .current_dir(entry.parent().unwrap())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .context("系统未能启动应用")?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}
