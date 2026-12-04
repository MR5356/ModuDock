import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useState } from 'react';
import { Icon } from './Icon';

export function WindowControls({ resizable = true, draggable = false }: { resizable?: boolean; draggable?: boolean }) {
  const [maximized, setMaximized] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let mounted = true;
    const sync = () => {
      void getCurrentWindow().isMaximized().then(value => {
        if (mounted) setMaximized(value);
      }).catch(() => {});
    };
    sync();
    window.addEventListener('resize', sync);
    window.addEventListener('focus', sync);
    return () => {
      mounted = false;
      window.removeEventListener('resize', sync);
      window.removeEventListener('focus', sync);
    };
  }, []);

  async function act(action: 'minimize' | 'toggleMaximize' | 'close') {
    const current = getCurrentWindow();
    setError('');
    try {
      await current[action]();
      if (action === 'toggleMaximize') setMaximized(await current.isMaximized());
    } catch {
      setError('窗口操作失败，请重试');
    }
  }

  const maximizeLabel = maximized ? '还原窗口' : '最大化';
  return (
    <div className="floating-controls window-controls glass" role="group" aria-label="窗口控制">
      {draggable && <span className="frame-grip" title="拖动窗口" data-tauri-drag-region=""><Icon name="grip" /></span>}
      <button aria-label="最小化" title="最小化" onClick={() => act('minimize')}><Icon name="minimize" /></button>
      <button aria-label={maximizeLabel} title={maximizeLabel} disabled={!resizable} onClick={() => act('toggleMaximize')}>
        <Icon name={maximized ? 'restore' : 'maximize'} />
      </button>
      <button className="close-window" aria-label="关闭窗口" title="关闭窗口" onClick={() => act('close')}><Icon name="close" /></button>
      {error && <small className="control-error" role="alert">{error}</small>}
    </div>
  );
}
