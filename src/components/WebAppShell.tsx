import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState } from 'react';
import { useAppearance } from '../appearance';
import { Icon } from './Icon';
import { WindowControls } from './WindowControls';

type HistoryState = { canGoBack: boolean; canGoForward: boolean };
type Action = 'state' | 'back' | 'forward' | 'reload';
const navigate = (action: Action) => invoke<HistoryState>('web_navigation', { action });

export function WebAppShell({ name, mac, resizable, toolbarHeight }: NonNullable<Window['moduDockWebShell']>) {
  useAppearance();
  const [history, setHistory] = useState<HistoryState>({ canGoBack: false, canGoForward: false });
  const [error, setError] = useState('');
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    document.title = name;
    let mounted = true;
    let pending = false;
    // History also changes inside single-page apps, without a page-load event.
    const sync = async () => {
      if (pending) return;
      pending = true;
      try {
        const state = await navigate('state');
        if (mounted) setHistory(state);
      } catch {
        // The host attaches the site after the local toolbar is created.
      } finally {
        pending = false;
      }
    };
    void sync();
    const toolbar = bar.current;
    const timer = window.setInterval(() => { if (!document.hidden) void sync(); }, 1000);
    toolbar?.addEventListener('pointerenter', sync);
    toolbar?.addEventListener('focusin', sync);
    window.addEventListener('modudock-navigation', sync);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      mounted = false;
      clearInterval(timer);
      toolbar?.removeEventListener('pointerenter', sync);
      toolbar?.removeEventListener('focusin', sync);
      window.removeEventListener('modudock-navigation', sync);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [name]);
  async function act(action: Action) {
    setError('');
    try {
      setHistory(await navigate(action));
    } catch {
      setError('网页操作失败，请重试');
    }
  }
  return (
    <>
      <div id="wallpaper" aria-hidden="true" />
      <header ref={bar} className={'web-chrome' + (mac ? ' mac-chrome' : '')} style={{ height: toolbarHeight }} data-tauri-drag-region="">
        <div className="floating-controls glass" role="group" aria-label="网页导航">
          <button aria-label="后退" title="后退" disabled={!history.canGoBack} onClick={() => act('back')}><Icon name="back" /></button>
          <button aria-label="前进" title="前进" disabled={!history.canGoForward} onClick={() => act('forward')}><Icon name="right" /></button>
          <button aria-label="重新加载" title="重新加载" onClick={() => act('reload')}><Icon name="update" /></button>
        </div>
        <span className="web-window-title" data-tauri-drag-region="">{name}</span>
        {error && <small role="alert" className="web-control-error">{error}</small>}
        {!mac && <WindowControls resizable={resizable} />}
      </header>
    </>
  );
}
