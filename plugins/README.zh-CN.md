# 插件开发与发布

[English](README.md) · **简体中文**

ModuDock 支持原生桌面应用和在线 Web 应用。在线应用直接在软件源中声明网址和窗口配置，示例见下文。原生插件是可单独运行的桌面应用。可以放在本仓库的 `plugins/<id>/`，也可以在自己的仓库中开发。工作台按照平台包清单启动应用。应用自行创建页面和窗口，可使用 Tauri 或其他桌面技术。下面以 Vovis 为例。

## 插件工程

```text
plugins/vovis/
  README.md         该应用自己的启动、构建和发布命令
  ui/               该应用自己的页面和资源
  src-tauri/        Rust 入口、Cargo.toml、Cargo.lock、打包配置
  scripts/          该应用自己的发布脚本
```

新建的仓内 Rust 插件在自己的 `Cargo.toml` 中使用 `edition = "2024"`。已有工程可以保留原目录。每个插件使用自己的入口、版本和锁文件，依赖应能从单独检出的插件目录解析。同仓发布标签例如 `plugins/vovis/v1.0.4`，主程序使用 `v1.0.0`。从插件自身版本生成清单，按目标平台分别发布。

## 本地安装包

ZIP 根目录直接放置 `modudock.json` 和 `payload/`。将能够独立运行的发行文件连同资源、依赖放进 `payload/`。插件把持久化数据写入自己的系统用户数据目录，更新时工作台会替换整个程序副本。

```text
modudock.json
payload/
  Vovis.app/
  icon.png
```

Mac Apple Silicon 的清单示例：

```json
{
  "schemaVersion": 1,
  "id": "vovis",
  "name": "Vovis",
  "version": "1.0.4",
  "description": "准备讲稿、彩排与双屏演示",
  "categories": ["演示工具", "效率"],
  "target": "macos-aarch64",
  "entry": "payload/Vovis.app",
  "icon": "payload/icon.png"
}
```

`version` 使用 SemVer。工作台按稳定的 `id` 关联安装记录和收藏。`entry` 是相对 ZIP 根目录的固定入口。macOS 可指向 .app，Windows 指向 .exe，Linux 指向具备执行权限的文件。平台名取桌面主程序的操作系统和架构，例如 `macos-aarch64`、`macos-x86_64`、`windows-x86_64`、`linux-x86_64`。`icon` 可省略，提供时使用包内小于等于 128 KiB 的 PNG。工作台用应用名首字符作为默认图标。

在放有清单和 payload 的临时发布目录运行以下命令，可为已经构建好的 macOS 应用生成 ZIP，保留执行位和包内相对符号链接：

```sh
zip -qry ../vovis-macos-aarch64.zip modudock.json payload
shasum -a 256 ../vovis-macos-aarch64.zip
```

本地用户可直接导入该 ZIP，也可解压后通过系统打开其中的应用。程序自身按平台要求签名、打包。发布到其他系统时应提供该平台可直接运行的文件及依赖。

## 发布软件源

在 HTTPS 站点发布一个静态 JSON 文件，用户在「设置 → 软件源地址」填入它的完整地址，例如 `https://example.org/catalog.json`。一个新建的空软件源可以直接使用 `{"schemaVersion":1,"apps":[]}`。

本机测试也支持 `http://127.0.0.1` 或 `http://[::1]`，可指定端口。本地 HTTP 下载使用与索引相同的主机和端口，直接返回 ZIP 文件。远程下载使用 HTTPS。

每个应用 ID 在索引中只出现一次，`version` 是该应用要分发的 SemVer 版本。原生应用用 `artifacts` 按平台列出 ZIP 下载地址及其 SHA-256。`description`、`categories` 和 `notes` 可选。工作台按已安装应用的 `categories` 数组生成分类，刷新软件源会同步已安装应用的分类。旧版单值 `category` 仍可读取。用空数组可以清除已有分类。下面的域名和摘要是格式示例，发布时用实际地址和上一步计算的 SHA-256 替换。

```json
{
  "schemaVersion": 1,
  "apps": [
    {
      "id": "vovis",
      "name": "Vovis",
      "icon": "icons/vovis.png",
      "version": "1.0.4",
      "description": "准备讲稿、彩排与双屏演示",
      "categories": ["演示工具", "效率"],
      "notes": "增加双屏彩排。",
      "artifacts": {
        "macos-aarch64": {
          "url": "https://example.org/releases/vovis-macos-aarch64.zip",
          "sha256": "0000000000000000000000000000000000000000000000000000000000000000"
        }
      }
    }
  ]
}
```

用户在设置中保存软件源地址后即可发现适用于当前平台的应用。安装原生包时，工作台会校验下载摘要、包内 ID、版本、目标平台和入口。软件源同步失败时保留先前的缓存。更新发布时，先上传新的版本包，再替换软件源索引 JSON。

产品元数据、可安装 ZIP 清单和软件源索引分别见[元数据格式](../contracts/plugin-manifest.v1.schema.json)、[应用包格式](../contracts/plugin-package.v1.schema.json)和[软件源格式](../contracts/plugin-catalog.v1.schema.json)。

## 在线 Web 应用

把下面这一项放进软件源的 `apps` 数组，所有支持的桌面平台都能发现它。网站本身也可以在普通浏览器中独立使用。

```json
{
  "id": "excalidraw",
  "name": "Excalidraw",
  "categories": ["绘图工具", "创意"],
  "icon": "https://excalidraw.com/apple-touch-icon.png",
  "version": "1.0.0",
  "web": {
    "url": "https://excalidraw.com/",
    "window": { "width": 1200, "height": 800, "resizable": true }
  }
}
```

原生应用和 Web 应用都可以在软件源条目顶层填写可选的 `icon`。支持 HTTPS 图片地址或相对软件源的路径，例如 `icons/vovis.png`。本机 HTTP 软件源也可以使用同一主机和端口提供图标。建议使用 PNG。已安装的原生应用优先展示包内图标，缺少图片或加载失败时显示应用名首字。

每个条目在 `web` 和 `artifacts` 中选择一项。安装 Web 应用时，ModuDock 将网址和窗口配置保存在本机。点击「打开」才加载在线页面，再次打开同一应用会切回已有窗口。

`width` 和 `height` 表示窗口**内容区**的初始宽高，单位是逻辑像素，取值为 1 到 8192 的整数。三个窗口字段都可单独省略，默认尺寸为 1024 × 720，允许调整大小。初始尺寸会适配可用屏幕空间。设置 `resizable: false` 可固定窗口大小。

入口使用不含账号密码的完整 HTTPS 网址。窗口支持 HTTPS 页面导航和在当前窗口完成的登录跳转。localhost 保留域、网页弹出的新窗口和工作台管理命令均受限。变更入口或窗口配置时，递增软件源条目的 SemVer 版本即可分发更新。网页内容随站点部署更新。
