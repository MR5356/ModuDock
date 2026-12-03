# Developing and publishing plugins

**English** · [简体中文](README.zh-CN.md)

ModuDock supports native desktop apps and hosted web apps. For a web app, add its URL and window settings directly to the catalog as shown below. A native plugin is a standalone desktop app. It can live under `plugins/<id>/` or in its own repository. The app owns its executable, windows and release cycle. Tauri and other desktop frameworks are supported. The following examples use Vovis.

## Project layout

```text
plugins/vovis/
  README.md         Run, build and release instructions
  ui/               App pages and assets
  src-tauri/        Rust entry, Cargo.toml, Cargo.lock and bundle configuration
  scripts/          Release scripts
```

Use Rust edition 2024 for new Rust plugins in this repository. Existing apps can keep their layout. Dependencies must resolve when the app directory is checked out on its own. Give each plugin a stable ID and a SemVer version. For example, an in-repository release tag can be `plugins/vovis/v1.0.4`. Publish one package per supported OS and architecture.

## Platform package

Put `modudock.json` and `payload/` directly at the ZIP root. Include the runnable app and its resources and dependencies in `payload/`. Store user data in the app’s own OS data directory because ModuDock replaces the managed program copy on update.

```text
modudock.json
payload/
  Vovis.app/
  icon.png
```

An Apple Silicon package can use this manifest.

```json
{
  "schemaVersion": 1,
  "id": "vovis",
  "name": "Vovis",
  "version": "1.0.4",
  "description": "Prepare, rehearse and deliver a dual-screen presentation",
  "categories": ["Presentation", "Productivity"],
  "target": "macos-aarch64",
  "entry": "payload/Vovis.app",
  "icon": "payload/icon.png"
}
```

The entry is relative to the archive root. macOS supports an app bundle, Windows expects an executable ending in `.exe`, and Linux expects a file with executable permissions. Example targets are `macos-aarch64`, `macos-x86_64`, `windows-x86_64` and `linux-x86_64`. Icons are optional PNG files up to 128 KiB. The workbench uses the first character of the app name as a fallback.

From the staging directory containing the manifest and payload, package a built macOS app with its executable permissions and relative symbolic links intact.

```sh
zip -qry ../vovis-macos-aarch64.zip modudock.json payload
shasum -a 256 ../vovis-macos-aarch64.zip
```

Users can import the ZIP or extract it and launch the app independently. Apply the signing and distribution requirements of each target platform.

## Catalog

Publish a static JSON index on HTTPS. Users can paste its full URL into the catalog field in Settings. An empty catalog is `{"schemaVersion":1,"apps":[]}`. For local testing, HTTP on `127.0.0.1` or `[::1]` is supported when the archive shares the index host and port.

List each app ID once. For a native app, under `artifacts`, give each supported target its ZIP URL and SHA-256 digest. Description, categories and notes are optional. The workbench groups installed apps by the names in the `categories` array. Refreshing the catalog applies category changes to installed apps. Older entries with a single `category` still work. An empty array clears the installed classifications. Replace the example URL and digest below with the values for your release.

```json
{
  "schemaVersion": 1,
  "apps": [{
    "id": "vovis",
    "name": "Vovis",
    "icon": "icons/vovis.png",
    "version": "1.0.4",
    "description": "Prepare, rehearse and deliver a dual-screen presentation",
    "categories": ["Presentation", "Productivity"],
    "notes": "Adds dual-screen rehearsal.",
    "artifacts": {
      "macos-aarch64": {
        "url": "https://example.org/releases/vovis-macos-aarch64.zip",
        "sha256": "0000000000000000000000000000000000000000000000000000000000000000"
      }
    }
  }]
}
```

ModuDock selects native releases for the host’s OS and architecture. It verifies downloaded bytes, package ID, version, target and entry. Failed refreshes retain the previous catalog cache. Upload the new package before updating the catalog. [Product metadata](../contracts/plugin-manifest.v1.schema.json) · [Package manifest](../contracts/plugin-package.v1.schema.json) · [Catalog schema](../contracts/plugin-catalog.v1.schema.json)

## Hosted web apps

Add this entry to the catalog’s `apps` array. It works across all supported desktop platforms. The website can also run independently in a browser.

```json
{
  "id": "excalidraw",
  "name": "Excalidraw",
  "categories": ["Drawing", "Creative"],
  "icon": "https://excalidraw.com/apple-touch-icon.png",
  "version": "1.0.0",
  "web": {
    "url": "https://excalidraw.com/",
    "window": { "width": 1200, "height": 800, "resizable": true }
  }
}
```

Both native and web entries can set an optional top-level `icon`. Use an HTTPS image URL or a path such as `icons/vovis.png` relative to the catalog. A local HTTP catalog can serve icons on the same host and port. PNG is recommended. Installed native apps prefer their packaged icon. If an image is missing or cannot be displayed, the workbench uses the first character of the app name.

Each entry declares exactly one of `web` or `artifacts`. Installing a web app saves the URL and window settings locally. Opening it loads the live site in a ModuDock window. Opening it again brings the same window forward.

`width` and `height` set the initial **content area** in logical pixels (integers from 1 to 8192). Each field is optional. Defaults are 1024 × 720 with resizing enabled. The initial size fits the available screen. Set `resizable` to `false` for a fixed-size window.

Use an absolute HTTPS URL without embedded credentials. The window supports ordinary HTTPS navigation, including same-window sign-in redirects. Localhost domains, new pop-up windows and access to ModuDock workspace commands are disabled. Bump the entry’s SemVer version to distribute a new URL or window settings. Website content updates on the publisher’s own schedule.
