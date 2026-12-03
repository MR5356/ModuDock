import { Button, Empty, Tile } from './Controls';
import { InstallProgress } from './InstallProgress';
import type { ReactNode } from 'react';
import type { AppInfo, Installation, Workspace } from '../workspace';

export function Catalog({
  updates,
  hostUpdate,
  state,
  busy,
  installation,
  onImport,
  onSync,
  onSettings,
  onDetails,
  onInstall,
  onOpen,
}: {
  updates: boolean;
  hostUpdate: ReactNode;
  state: Workspace;
  busy: boolean;
  installation: Installation | null;
  onImport: () => void;
  onSync: () => void;
  onSettings: () => void;
  onDetails: (app: AppInfo) => void;
  onInstall: (app: AppInfo) => void;
  onOpen: (app: AppInfo) => void;
}) {
  const apps = state.apps.filter((a) => (updates ? !!a.next : a.inSource));
  return (
    <>
      <div className="heading">
        <h1>{updates ? '更新中心' : '发现应用'}</h1>
        <div className="catalog-actions">
          {state.source ? (
            <Button glyph="update" disabled={busy} onClick={onSync}>
              {updates ? '检查应用更新' : '刷新软件源'}
            </Button>
          ) : (
            updates && <Button onClick={onSettings}>设置软件源</Button>
          )}
          {!updates && (
            <Button glyph="plus" disabled={busy} onClick={onImport}>
              导入应用
            </Button>
          )}
        </div>
      </div>
      {updates && hostUpdate}
      <p className="subhead">
        {updates
          ? '应用更新 · ' + apps.length + ' 项可用'
          : '从软件源或本地 ZIP 包安装应用。'}
      </p>
      <div className={updates ? 'updates' : 'cards'}>
        {apps.map((a) =>
          updates ? (
            <article key={a.id} className="update-row">
              <Tile app={a} />
              <div>
                <h3>{a.name}</h3>
                <span className="version">
                  v{a.version} → v{a.next}
                </span>
                <p>{a.note}</p>
              </div>
              <Button glyph="download" onClick={() => onDetails(a)}>
                查看更新
              </Button>
            </article>
          ) : (
            <article key={a.id} className="card">
              <div className="app-heading">
                <button aria-label={'查看 ' + a.name + ' 详情'} onClick={() => onDetails(a)}>
                  <Tile app={a} />
                </button>
                <div className="app-name">
                  <h3>
                    <button onClick={() => onDetails(a)}>{a.name}</button>
                  </h3>
                  {a.categories.length > 0 && <span className="category">{a.categories.join(' · ')}</span>}
                </div>
              </div>
              <p className="card-desc">{a.desc}</p>
              <div className="card-foot">
                <span className="version">v{a.version}</span>
                {installation?.id === a.id ? (
                  <InstallProgress installation={installation} />
                ) : Object.hasOwn(state.installed, a.id) ? (
                  <Button glyph="launch" disabled={busy} onClick={() => onOpen(a)}>打开</Button>
                ) : (
                  <Button glyph="download" disabled={busy} onClick={() => onInstall(a)}>安装</Button>
                )}
              </div>
            </article>
          ),
        )}
        {!apps.length && (
          <Empty
            action={
              !state.source && !updates ? <Button onClick={onSettings}>设置软件源</Button> : undefined
            }
          >
            {updates
              ? state.source
                ? '当前软件源没有可用更新。'
                : '设置软件源后可检查更新，也可在「发现应用」导入新版应用包。'
              : state.source
                ? '当前软件源没有可安装的应用。'
                : '尚未设置软件源。'}
          </Empty>
        )}
      </div>
    </>
  );
}
