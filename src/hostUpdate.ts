import { Channel, invoke } from '@tauri-apps/api/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { native, type InstallEvent } from './workspace';

type Release =
  | { status: 'unpublished' }
  | { status: 'current'; notes: string | null }
  | { status: 'available'; version: string; notes: string; packaged: boolean };

export function useHostUpdate() {
  const [release, setRelease] = useState<Release | null>(null);
  const [checking, setChecking] = useState(false);
  const [progress, setProgress] = useState<InstallEvent | null>(null);
  const [error, setError] = useState('');
  const active = useRef(false);

  const check = useCallback(async () => {
    if (!native || active.current) return;
    active.current = true;
    setChecking(true);
    setError('');
    try {
      setRelease(await invoke<Release>('check_host_update'));
    } catch (err) {
      setError(String(err));
    } finally {
      active.current = false;
      setChecking(false);
    }
  }, []);

  useEffect(() => { void check(); }, [check]);

  async function install() {
    if (active.current || release?.status !== 'available' || !release.packaged) return;
    active.current = true;
    setError('');
    setProgress({ phase: 'downloading', received: 0, total: null });
    let channel: Channel<InstallEvent> | undefined;
    try {
      channel = new Channel<InstallEvent>(setProgress);
      await invoke('install_host_update', { version: release.version, progress: channel });
      // The native installer now owns the restart. Keep competing actions disabled until exit.
    } catch (err) {
      setError(String(err));
      setProgress(null);
      active.current = false;
    } finally {
      if (channel) channel.onmessage = () => {};
    }
  }
  return { release, checking, progress, error, check, install };
}
