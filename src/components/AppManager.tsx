import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { matches, type Workspace, type AppInfo } from '../workspace';
import { Dialog, Icon, TextInput, Tile } from './Controls';

export function AppManager({
  state,
  status,
  onClose,
  onDetails,
}: {
  state: Workspace;
  status: ReactNode;
  onClose: () => void;
  onDetails: (app: AppInfo) => void;
}) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const apps = state.apps.filter((app) => Object.hasOwn(state.installed, app.id));
  const categories = [...new Set(apps.flatMap((app) => app.categories))];
  const current = group !== null && categories.includes(group) ? group : null;
  const filtered = apps.filter(
    (app) => (current === null || app.categories.includes(current)) && matches(app, query),
  );
  const recent =
    state.showRecent && !query.trim() && current === null
      ? state.recent
          .map((id) => apps.find((a) => a.id === id))
          .filter((a): a is AppInfo => !!a)
          .slice(0, 6)
      : [];
  const section = (name: string, list: AppInfo[]) => (
    <section className="manager-section">
      <h3>{name}</h3>
      <div className="manager-grid">
        {list.map((app) => (
          <button
            className="manager-app"
            key={app.id}
            aria-label={'查看 ' + app.name + ' 详情'}
            onClick={() => onDetails(app)}
          >
            <span className="manager-tile">
              <Tile app={app} />
              {app.next && <i className="dock-update-dot" />}
            </span>
            <span className="manager-name">{app.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
  function navigate(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return;
    const buttons = Array.from(
      results.current?.querySelectorAll<HTMLButtonElement>('.manager-app') || [],
    );
    const i = buttons.indexOf(e.target as HTMLButtonElement);
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      input.current?.focus();
      return;
    }
    if (e.target === input.current && buttons[0] && ['Enter', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      if (e.key === 'Enter') buttons[0].click();
      else buttons[0].focus();
      return;
    }
    if (i < 0) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const rect = buttons[i].getBoundingClientRect(),
        sign = e.key === 'ArrowUp' ? -1 : 1;
      const rows = buttons
        .map((button) => ({ button, r: button.getBoundingClientRect() }))
        .filter(({ r }) => (r.y - rect.y) * sign > 1)
        .sort((a, b) => (a.r.y - b.r.y) * sign || Math.abs(a.r.x - rect.x) - Math.abs(b.r.x - rect.x));
      if (rows[0]) rows[0].button.focus();
      else if (sign < 0) input.current?.focus();
    } else if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      const n =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? buttons.length - 1
            : i + (e.key === 'ArrowRight' ? 1 : -1);
      buttons[Math.max(0, Math.min(buttons.length - 1, n))].focus();
    }
  }
  return (
    <Dialog manager title="应用管理" onClose={onClose}>
      <div className="manager-head" onKeyDown={navigate}>
        <label htmlFor="manager-input" aria-label="搜索已安装应用">
          <Icon name="search" />
        </label>
        <TextInput
          autoFocus
          id="manager-input"
          ref={input}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="应用程序"
          aria-label="搜索已安装应用"
          autoComplete="off"
        />
        <button className="ib manager-close" aria-label="关闭应用管理" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="manager-categories" role="group" aria-label="应用分类">
        <button aria-pressed={current === null} onClick={() => setGroup(null)}>全部</button>
        {categories.map((g) => (
          <button key={g} aria-pressed={current === g} onClick={() => setGroup(g)}>
            {g}
          </button>
        ))}
      </div>
      <div id="manager-results" ref={results} onKeyDown={navigate}>
        {recent.length > 0 && section('最近使用', recent)}
        {filtered.length ? (
          section(query ? '搜索结果' : current === null ? '所有应用' : current + '应用', filtered)
        ) : (
          <p className="manager-empty">{apps.length ? '没有匹配的应用' : '还没有已安装的应用'}</p>
        )}
      </div>
      <p className="sr" role="status">
        {filtered.length} 款应用
      </p>
      {status}
    </Dialog>
  );
}
