import type { AppInfo, Installation, Workspace } from '../workspace';
import { Button, Tile } from './Controls';
import { InstallProgress } from './InstallProgress';

export function AppDetail({
  app,
  state,
  busy,
  installation,
  onFavorite,
  onInstall,
  onOpen,
  onUninstall,
}: {
  app: AppInfo;
  state: Workspace;
  busy: boolean;
  installation: Installation | null;
  onFavorite: () => void;
  onInstall: () => void;
  onOpen: () => void;
  onUninstall: () => void;
}) {
  const installed = Object.hasOwn(state.installed, app.id),
    favorite = state.favorites.includes(app.id);
  return (
    <article className="app-detail">
      <div className="detail-head">
        <Tile app={app} />
        <div className="detail-name">
          <h3>{app.name}</h3>
          {app.categories.length > 0 && <p>{app.categories.join(' · ')}</p>}
        </div>
        {installed && (
          <Button
            className="detail-favorite"
            glyph="bookmark"
            aria-pressed={favorite}
            disabled={busy}
            onClick={onFavorite}
          >
            {favorite ? '已收藏' : '收藏'}
          </Button>
        )}
      </div>
      {app.desc && <p className="detail-copy">{app.desc}</p>}
      <dl className="detail-meta">
        <div>
          <dt>应用版本</dt>
          <dd>
            <span className="version">v{app.version}</span>
            {app.next ? (
              <>
                <Button className="detail-update" glyph="download" disabled={busy} onClick={onInstall}>
                  更新至 v{app.next}
                </Button>
                {app.note && <small className="detail-release-note">{app.note}</small>}
                <small className="detail-release-note">更新前请先退出该应用。</small>
              </>
            ) : (
              <span className="detail-version-status">{installed ? '已安装' : '未安装'}</span>
            )}
          </dd>
        </div>
        <div>
          <dt>运行方式</dt>
          <dd>{app.web ? 'Web 应用 · 由 ModuDock 打开' : '独立窗口'}</dd>
        </div>
        {app.web && <>
          <div>
            <dt>应用网址</dt>
            <dd>{app.web.url}</dd>
          </div>
          <div>
            <dt>初始窗口</dt>
            <dd>{app.web.window.width} × {app.web.window.height} · {app.web.window.resizable ? '可调整大小' : '固定大小'}</dd>
          </div>
        </>}
      </dl>
      <div className="detail-actions">
        {installed && (
          <Button className="detail-uninstall" glyph="trash" disabled={busy} onClick={onUninstall}>
            卸载
          </Button>
        )}
        {installation ? (
          <InstallProgress installation={installation} />
        ) : (
          <Button
            className="primary"
            glyph={installed ? 'launch' : 'download'}
            disabled={busy}
            onClick={installed ? onOpen : onInstall}
          >
            {installed ? '打开应用' : '安装'}
          </Button>
        )}
      </div>
    </article>
  );
}
