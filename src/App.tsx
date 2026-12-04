import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAppearance } from './appearance';
import { hostVersion, matches, useWorkspace, type AppInfo } from './workspace';
import { Button, Dialog, Empty, Icon, Logo, TextInput, Tile } from './components/Controls';
import { WindowControls } from './components/WindowControls';
import { AppManager } from './components/AppManager';
import { Workbench } from './components/Workbench';
import { AppDetail } from './components/AppDetail';
import { Catalog } from './components/Catalog';
import { Settings } from './components/Settings';
import { Appearance } from './components/Appearance';
import { useHostUpdate } from './hostUpdate';
import { HostUpdate } from './components/HostUpdate';

const pages = { home: '工作台', discover: '发现应用', updates: '更新中心' } as const;
type Page = keyof typeof pages;
type Panel = 'settings' | 'themes' | 'search' | 'detail' | 'uninstall' | null;
const route = (): Page =>
  Object.hasOwn(pages, location.hash.slice(1)) ? (location.hash.slice(1) as Page) : 'home';
const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';

export default function App() {
  const { workspace: state, ready, busy: workspaceBusy, notice, run, installation } = useWorkspace();
  const hostUpdate = useHostUpdate();
  const busy = workspaceBusy || !!hostUpdate.progress;
  const newVersion = hostUpdate.release?.status === 'available' ? hostUpdate.release.version : null;
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const appearance = useAppearance();
  const [page, setPage] = useState<Page>(route);
  const [panel, setPanel] = useState<Panel>(null);
  const [manager, setManager] = useState(location.hash === '#library');
  const [selected, setSelected] = useState('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const app = state.apps.find((a) => a.id === selected);
  function go(next: Page) {
    if (next === 'updates') setDismissedVersion(newVersion);
    setPage(next);
    setPanel(null);
    setManager(false);
    setQuery('');
    if (location.hash !== '#' + next) history.pushState(null, '', '#' + next);
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    const routeChange = () => {
      setPage(route());
      setQuery('');
      setPanel(null);
      setManager(location.hash === '#library');
    };
    window.addEventListener('hashchange', routeChange);
    return () => window.removeEventListener('hashchange', routeChange);
  }, []);
  useLayoutEffect(() => {
    document.body.dataset.page = page;
    document.body.classList.toggle('native-titlebar-overlay', !!window.moduDockHost?.overlay);
    document.title = 'ModuDock · ' + pages[page];
  }, [page]);
  function openSearch() {
    setSearch('');
    setPanel('search');
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !e.isComposing) {
        e.preventDefault();
        if (panel === 'search') document.getElementById('query')?.focus();
        else if (panel) return;
        else if (manager) document.getElementById('manager-input')?.focus();
        else if (page === 'home') {
          input.current?.focus();
          input.current?.select();
        } else openSearch();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [page, manager, panel]);
  function details(a: AppInfo) {
    setSelected(a.id);
    setPanel('detail');
  }
  function closePanel() {
    setPanel(panel === 'uninstall' ? 'detail' : null);
  }
  async function launch(a: AppInfo) {
    if (await run({ type: 'launch', id: a.id }, '正在打开 ' + a.name + '…', '已打开 ' + a.name)) {
      setPanel(null);
      setManager(false);
    }
  }
  async function install(a: AppInfo) {
    const version = a.next || a.version;
    await run(
      { type: 'install', id: a.id, version },
      '',
      a.name + ' v' + version + ' 已安装',
    );
  }
  async function importPackage() {
    const data = await run({ type: 'import' }, '选择 ZIP 应用包…', '应用包已导入');
    if (data?.changedId) go('home');
  }
  const status = notice.text && (
    <p
      className={'host-status ' + (notice.error ? 'error' : 'muted')}
      role={notice.error ? 'alert' : 'status'}
    >
      {notice.text}
    </p>
  );
  const visible = state.apps.filter((a) => matches(a, search));
  const navIcons = { home: 'grid', discover: 'compass', updates: 'update' } as const;
  const titles = {
    settings: '工作台设置',
    themes: '主题与外观',
    search: '搜索应用',
    detail: '应用详情',
    uninstall: '卸载 ' + (app?.name ?? '应用') + '？',
  };
  return (
    <>
      <div id="wallpaper" aria-hidden="true" />
      <a
        className="skip"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        跳到主内容
      </a>
      <header>
        <div className="bar" data-tauri-drag-region="">
          <button className="brand" onClick={() => go('home')} aria-label="ModuDock 工作台">
            <Logo />
            ModuDock
          </button>
          <div className="tools">
            {page === 'home' ? (
              <div className={'home-search' + (query ? ' has-query' : '')}>
                <label htmlFor="home-query" aria-label="搜索已安装应用">
                  <Icon name="search" />
                </label>
                <TextInput
                  id="home-query"
                  ref={input}
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索应用"
                  aria-label="搜索已安装应用"
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    const first = document.querySelector<HTMLButtonElement>('.home-app');
                    if (e.key === 'Enter') first?.click();
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      first?.focus();
                    }
                    if (e.key === 'Escape') setQuery('');
                  }}
                />
                <kbd>{shortcut}</kbd>
                <button
                  className="ib clear-query"
                  aria-label="清空搜索"
                  onClick={() => {
                    setQuery('');
                    input.current?.focus();
                  }}
                >
                  <Icon name="close" />
                </button>
              </div>
            ) : (
              <button className="search-trigger" onClick={openSearch} aria-label="搜索应用">
                <Icon name="search" />
                <span>搜索应用</span>
                <kbd>{shortcut}</kbd>
              </button>
            )}
            <button className="theme-trigger" onClick={() => setPanel('themes')} aria-label="主题与外观">
              <Icon name="palette" />
              <span>主题</span>
            </button>
            {window.moduDockHost?.overlay === false && <WindowControls />}
          </div>
        </div>
        <nav className="rail glass" aria-label="主导航">
          {(Object.keys(pages) as Page[]).map((p) => (
            <button
              key={p}
              className="rail-item"
              onClick={() => go(p)}
              aria-label={pages[p]}
              aria-current={page === p ? 'page' : undefined}
            >
              <Icon name={navIcons[p]} />
              {p === 'updates' && (newVersion || state.apps.some((a) => a.next)) && <i className="rail-dot" />}
              <span className="tooltip">{pages[p]}</span>
            </button>
          ))}
          <i className="rail-separator" />
          <button className="rail-item" onClick={() => setPanel('settings')} aria-label="工作台设置">
            <Icon name="settings" />
            <span className="tooltip">设置</span>
          </button>
        </nav>
      </header>
      <main id="main" tabIndex={-1}>
        {!ready && page !== 'updates' ? (
          <Empty action={!busy && <Button onClick={() => run({ type: 'read' })}>重试</Button>}>
            {busy ? '正在载入本地应用…' : '无法载入本地工作区'}
          </Empty>
        ) : page === 'home' ? (
          <Workbench
            state={state}
            query={query}
            busy={busy}
            onClear={() => setQuery('')}
            onManage={() => setManager(true)}
            onDiscover={() => go('discover')}
            onLaunch={launch}
            onDetails={details}
          />
        ) : (
          <Catalog
            hostUpdate={<HostUpdate update={hostUpdate} workspaceBusy={workspaceBusy} />}
            state={state}
            installation={installation}
            updates={page === 'updates'}
            busy={busy}
            onSync={() => run({ type: 'refresh' }, '正在检查软件源…', '软件源已同步', page === 'updates' ? '检查失败' : undefined)}
            onImport={importPackage}
            onSettings={() => setPanel('settings')}
            onDetails={details}
            onInstall={install}
            onOpen={launch}
          />
        )}
      </main>
      {newVersion && newVersion !== dismissedVersion && !panel && !manager && page !== 'updates' && !hostUpdate.progress && (
        <aside className="host-update-notice glass" aria-label="主程序有更新">
          <span>ModuDock v{newVersion} 可更新</span>
          <Button onClick={() => go('updates')}>查看更新</Button>
          <button className="ib" aria-label="稍后提醒" onClick={() => setDismissedVersion(newVersion)}><Icon name="close" /></button>
        </aside>
      )}
      <footer>
        <div className="footer-inner">
          <span className="footer-version">ModuDock{hostVersion ? ' v' + hostVersion : ''}</span>
        </div>
      </footer>
      {manager && (
        <AppManager
          state={state}
          status={panel ? null : status}
          onClose={() => setManager(false)}
          onDetails={details}
        />
      )}
      {panel && (
        <Dialog title={titles[panel]} onClose={closePanel}>
          {panel === 'themes' && <Appearance settings={appearance} />}
          {panel === 'settings' && (
            <Settings
              state={state}
              busy={busy}
              onOrder={() => run({ type: 'recentOrder', enabled: !state.showRecent })}
              onSave={(url) =>
                run(
                  { type: 'setSource', url },
                  '正在保存软件源…',
                  url ? '软件源已同步' : '已清除软件源地址',
                )
              }
            />
          )}
          {panel === 'detail' && app && (
            <AppDetail
              app={app}
              installation={installation?.id === app.id ? installation : null}
              state={state}
              busy={busy}
              onFavorite={() =>
                run({ type: 'setFavorite', id: app.id, enabled: !state.favorites.includes(app.id) })
              }
              onInstall={() => install(app)}
              onOpen={() => launch(app)}
              onUninstall={() => setPanel('uninstall')}
            />
          )}
          {panel === 'uninstall' && app && (
            <>
              <p className="detail-copy">
                {app.web
                  ? '请先关闭应用窗口。卸载会从工作台移除这个网页入口，并清除它的收藏和最近使用记录。'
                  : '请先退出该应用。卸载会删除工作台管理的程序副本，并清除它的收藏和最近使用记录。'}
              </p>
              <div className="action-row">
                <Button autoFocus onClick={closePanel}>
                  取消
                </Button>
                <Button
                  className="danger"
                  glyph="trash"
                  disabled={busy}
                  onClick={async () => {
                    if (await run({ type: 'uninstall', id: app.id }, '正在卸载…', '已卸载 ' + app.name))
                      setPanel(null);
                  }}
                >
                  确认卸载
                </Button>
              </div>
            </>
          )}
          {panel === 'search' && (
            <>
              <label className="search-input">
                <Icon name="search" />
                <TextInput
                  autoFocus
                  id="query"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  aria-label="搜索名称、类别或功能"
                  placeholder="搜索名称、类别或功能"
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === 'Enter' && visible[0]) details(visible[0]);
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      document.querySelector<HTMLButtonElement>('.result')?.focus();
                    }
                  }}
                />
              </label>
              <div className="results">
                {visible.map((a) => (
                  <button className="result" key={a.id} onClick={() => details(a)}>
                    <Tile app={a} />
                    <span>
                      {a.name}
                      <small>
                        {[...a.categories, Object.hasOwn(state.installed, a.id) ? '已安装' : '可安装'].join(' · ')}
                      </small>
                    </span>
                    <Icon name="right" />
                  </button>
                ))}
                {!visible.length && <Empty>没有找到匹配的应用</Empty>}
              </div>
            </>
          )}
          {status}
        </Dialog>
      )}
      {!panel && !manager && !!notice.text && (
        <div id="toast" className="shown" role={notice.error ? 'alert' : 'status'}>
          {notice.text}
        </div>
      )}
    </>
  );
}
