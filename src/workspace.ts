import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface AppInfo {
  id: string;
  name: string;
  version: string;
  categories: string[];
  desc: string;
  icon: string | null;
  web: { url: string; window: { width: number; height: number; resizable: boolean } } | null;
  inSource: boolean;
  next: string | null;
  note: string;
}

export interface Workspace {
  installed: Record<string, string>;
  apps: AppInfo[];
  favorites: string[];
  recent: string[];
  showRecent: boolean;
  source: string;
  changedId: string | null;
}

type Action =
  | { type: 'read' | 'refresh' | 'import' }
  | { type: 'install'; id: string; version: string }
  | { type: 'launch' | 'uninstall'; id: string }
  | { type: 'setFavorite'; id: string; enabled: boolean }
  | { type: 'recentOrder'; enabled: boolean }
  | { type: 'setSource'; url: string };

export type InstallEvent =
  | { phase: 'downloading'; received: number; total: number | null }
  | { phase: 'preparing' | 'installing' };

export type Installation = { id: string } & InstallEvent;

const empty: Workspace = {
  installed: {},
  apps: [],
  favorites: [],
  recent: [],
  showRecent: true,
  source: '',
  changedId: null,
};
declare global {
  interface Window {
    moduDockWebShell?: { name: string; mac: boolean; resizable: boolean; toolbarHeight: number };
    moduDockHost?: { version: string; overlay: boolean };
  }
}

export const native = isTauri();
export const hostVersion = window.moduDockHost?.version;

export function matches(app: AppInfo, text: string) {
  const fields = [app.name, app.desc, ...app.categories, app.id, 'v' + app.version]
    .join(' ')
    .toLocaleLowerCase();
  return text
    .toLocaleLowerCase()
    .trim()
    .split(/\s+/)
    .every((word) => fields.includes(word));
}

export function useWorkspace() {
  const [workspace, setWorkspace] = useState<Workspace>(empty);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [installation, setInstallation] = useState<Installation | null>(null);
  const [notice, setNotice] = useState({ text: '', error: false });
  const inFlight = useRef(false);
  const run = useCallback(async (action: Action, pending = '', success = '', failure?: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setNotice({ text: pending, error: false });
    let progress: Channel<InstallEvent> | undefined;
    try {
      if (!native && action.type !== 'read') throw new Error('请在 ModuDock 桌面窗口中管理本地应用。');
      if (action.type === 'install') {
        const update = (event: InstallEvent) => setInstallation({ id: action.id, ...event });
        progress = new Channel(update);
        update({ phase: 'preparing' });
      }
      const data = native ? await invoke<Workspace>('workspace_command', { action, progress }) : empty;
      setWorkspace(data);
      setReady(true);
      setNotice({ text: action.type === 'import' && !data.changedId ? '' : success, error: false });
      return data;
    } catch (error) {
      setNotice({ text: failure ?? String(error instanceof Error ? error.message : error), error: true });
    } finally {
      if (progress) {
        progress.onmessage = () => {};
        setInstallation(null);
      }
      inFlight.current = false;
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void run({ type: 'read' });
  }, [run]);
  useEffect(() => {
    if (!notice.text || notice.error || busy) return;
    const timer = window.setTimeout(() => setNotice({ text: '', error: false }), 3200);
    return () => window.clearTimeout(timer);
  }, [notice, busy]);
  return { workspace, ready, busy, notice, run, installation };
}
