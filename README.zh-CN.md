# ModuDock

[English](README.md) · **简体中文**

ModuDock 是一个桌面应用启动器。你可以从软件源或本地 ZIP 安装应用，再从工作台底栏一键打开常用应用。

![ModuDock 工作台，底部应用栏中显示 Vovis](docs/images/workbench.png)

## 下载

前往 [GitHub Releases](https://github.com/MR5356/ModuDock/releases)，选择最新稳定版，展开 **Assets**，下载对应系统的文件。

| 系统 | Apple 芯片 / ARM64 | Intel / AMD64 | 打开方式 |
| --- | --- | --- | --- |
| macOS | `_macOS_arm64.dmg` | `_macOS_x64.dmg` | 打开磁盘映像，把 ModuDock 拖入「应用程序」。 |
| Windows | `_Windows_arm64-setup.exe` | `_Windows_x64-setup.exe` | 运行安装程序，完成后从开始菜单打开。 |
| Linux | `_Linux_arm64.AppImage` | `_Linux_amd64.AppImage` | 在文件属性中允许作为程序执行，再打开。 |

## 使用

- **安装第一个应用。** 如果已有 ModuDock ZIP 包，在「发现应用 → 导入应用」中选择文件。如果发布者提供了软件源地址，在「设置 → 软件源地址」中填入并保存，再到「发现应用」点击「安装」。
- **启动和管理应用。** 点击工作台底栏的图标即可启动。选择「管理应用」，再点图标进入详情，可以收藏、更新或卸载。更新或卸载前请先退出该应用。Web 应用在独立窗口中打开。拖动悬浮导航栏左侧的手柄可调整位置，再次点击应用图标可切回已有窗口。
- **获取更新。** ModuDock 启动时会自动检查主程序新版。在「更新中心」可以阅读更新日志，点击「更新并重启」完成升级。已安装应用的可用更新也会列在这里。
- **调整外观。** 在「主题」中可以选择纯色背景或导入壁纸。主题色随背景取色，玻璃面板的透明度和模糊程度可分别调整。

ModuDock 采用 [MIT 开源许可证](LICENSE)。
