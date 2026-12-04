import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useAppearance } from '../appearance';
import { Icon } from './Icon';
import { WindowControls } from './WindowControls';

type HistoryState = { canGoBack: boolean; canGoForward: boolean };
type Action = 'state' | 'back' | 'forward' | 'reload';
const navigate = (action: Action) => invoke<HistoryState>('web_navigation', { action });

function MoveHandle({ onError }: { onError: () => void }) {
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const queue = useRef(Promise.resolve());
  const pending = useRef({ x: 0, y: 0 });
  const frame = useRef(0);
  const ignoreClick = useRef(false);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function move(dx: number, dy: number, nextCorner = false) {
    queue.current = queue.current
      .then(() => invoke<void>('move_web_toolbar', { dx, dy, nextCorner }))
      .catch(onError);
  }
  function flush() {
    frame.current = 0;
    const { x, y } = pending.current;
    pending.current = { x: 0, y: 0 };
    if (x || y) move(x, y);
  }
  function track(event: PointerEvent<HTMLButtonElement>) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.screenX - start.x,
      dy = event.screenY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 3) return;
    start.moved = true;
    start.x = event.screenX;
    start.y = event.screenY;
    pending.current.x += dx;
    pending.current.y += dy;
    if (!frame.current) frame.current = requestAnimationFrame(flush);
  }
  function finish(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.id !== event.pointerId) return;
    ignoreClick.current = drag.current.moved;
    drag.current = null;
    cancelAnimationFrame(frame.current);
    flush();
  }
  return (
    <button
      type="button"
      className="toolbar-grip"
      aria-label="移动导航栏"
      title="拖动导航栏，单击切换角落，方向键微调。按住 Alt / Option 拖动窗口"
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        ignoreClick.current = event.altKey;
        if (event.altKey) {
          void getCurrentWindow().startDragging().catch(onError);
          return;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { id: event.pointerId, x: event.screenX, y: event.screenY, moved: false };
      }}
      onPointerMove={track}
      onPointerUp={(event) => {
        track(event);
        finish(event);
      }}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onClick={(event) => {
        if (!ignoreClick.current || event.detail === 0) move(0, 0, true);
        ignoreClick.current = false;
      }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 48 : 12;
        const offsets: Record<string, [number, number]> = {
          ArrowLeft: [-step, 0],
          ArrowRight: [step, 0],
          ArrowUp: [0, -step],
          ArrowDown: [0, step],
        };
        if (offsets[event.key]) {
          event.preventDefault();
          move(...offsets[event.key]);
        }
      }}
    >
      <Icon name="grip" />
    </button>
  );
}

export function WebAppShell({ kind, resizable }: NonNullable<Window['moduDockWebShell']>) {
  useAppearance();
  if (kind === 'frame') return <WindowControls resizable={resizable} draggable />;
  return <NavigationBar />;
}

function NavigationBar() {
  const [history, setHistory] = useState<HistoryState>({ canGoBack: false, canGoForward: false });
  const [error, setError] = useState('');
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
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
    const timer = window.setInterval(() => {
      if (!document.hidden) void sync();
    }, 1000);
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
  }, []);
  async function act(action: Action) {
    setError('');
    try {
      setHistory(await navigate(action));
    } catch {
      setError('网页操作失败，请重试');
    }
  }
  return (
    <div ref={bar} className="floating-controls web-nav glass" role="group" aria-label="网页导航">
      <MoveHandle onError={() => setError('导航栏移动失败')} />
      <button aria-label="后退" title="后退" disabled={!history.canGoBack} onClick={() => act('back')}>
        <Icon name="back" />
      </button>
      <button aria-label="前进" title="前进" disabled={!history.canGoForward} onClick={() => act('forward')}>
        <Icon name="right" />
      </button>
      <button aria-label="重新加载" title="重新加载" onClick={() => act('reload')}>
        <Icon name="update" />
      </button>
      {error && (
        <button className="toolbar-error" role="alert" title="点击关闭提示" onClick={() => setError('')}>
          {error}
        </button>
      )}
    </div>
  );
}
