import { useState, type KeyboardEvent } from 'react';
import { matches, type Workspace, type AppInfo } from '../workspace';
import { Button, Empty, Icon, Tile } from './Controls';

interface Props {
  state: Workspace;
  query: string;
  busy: boolean;
  onManage: () => void;
  onDiscover: () => void;
  onLaunch: (app: AppInfo) => void;
  onDetails: (app: AppInfo) => void;
  onClear: () => void;
}
export function Workbench({
  state,
  query,
  busy,
  onManage,
  onDiscover,
  onLaunch,
  onDetails,
  onClear,
}: Props) {
  const [favorites, setFavorites] = useState(false);
  const apps = state.apps.filter(
    (a) =>
      Object.hasOwn(state.installed, a.id) &&
      (!favorites || state.favorites.includes(a.id)) &&
      matches(a, query),
  );
  if (state.showRecent) {
    const rank = new Map(state.recent.map((id, i) => [id, i]));
    apps.sort((a, b) => (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size));
  }
  function navigate(e: KeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.home-app'));
    const i = buttons.indexOf(e.target as HTMLButtonElement);
    if (i < 0) return;
    const pos: Record<string, number> = {
      ArrowLeft: i - 1,
      ArrowRight: i + 1,
      Home: 0,
      End: buttons.length - 1,
    };
    if (Object.hasOwn(pos, e.key)) {
      e.preventDefault();
      buttons[Math.max(0, Math.min(buttons.length - 1, pos[e.key]))].focus();
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      document.getElementById('home-query')?.focus();
    }
    if (e.shiftKey && e.key === 'F10') {
      e.preventDefault();
      onDetails(apps[i]);
    }
  }
  return (
    <section className="workbench glass" aria-labelledby="shelf-title">
      <div className="shelf-toolbar">
        <div className="shelf-label">
          <h1 id="shelf-title">我的应用</h1>
          <span className="workbench-count">{apps.length}</span>
        </div>
        <div className="shelf-actions">
          <div className="home-scope" role="group" aria-label="显示应用">
            <button aria-pressed={!favorites} onClick={() => setFavorites(false)}>
              全部
            </button>
            <button aria-pressed={favorites} onClick={() => setFavorites(true)}>
              已收藏
            </button>
          </div>
          <button className="manage-link" onClick={onManage} aria-haspopup="dialog">
            管理应用
            <Icon name="right" />
          </button>
        </div>
      </div>
      <div className="home-apps" onKeyDown={navigate}>
        {apps.map((app) => (
          <button
            className="home-app"
            key={app.id}
            disabled={busy}
            aria-label={'启动 ' + app.name}
            onClick={() => onLaunch(app)}
            onContextMenu={(e) => {
              e.preventDefault();
              onDetails(app);
            }}
          >
            <span className="dock-icon">
              <Tile app={app} />
              {app.next && <i className="dock-update-dot" aria-label="可更新" />}
            </span>
            <strong>{app.name}</strong>
            <small>{app.categories.join(' · ')}</small>
          </button>
        ))}
        {!apps.length && (
          <Empty
            action={
              <Button onClick={query ? onClear : favorites ? onManage : onDiscover}>
                {query ? '清空搜索' : favorites ? '管理收藏' : '发现应用'}
              </Button>
            }
          >
            {query ? '没有匹配的应用' : favorites ? '还没有收藏的应用' : '工作台里还没有应用'}
          </Empty>
        )}
      </div>
    </section>
  );
}
