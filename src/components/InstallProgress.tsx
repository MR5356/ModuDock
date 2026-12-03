import type { InstallEvent } from '../workspace';

export function InstallProgress({ installation }: { installation: InstallEvent }) {
  const downloading = installation.phase === 'downloading';
  const label = downloading ? '正在下载' : installation.phase === 'preparing' ? '准备安装' : '正在安装';
  let percent: number | undefined;
  let amount = '';
  if (downloading) {
    const { received, total } = installation;
    if (total && total > 0) {
      percent = Math.min(100, Math.floor((received / total) * 100));
      amount = percent + '%';
    } else if (received > 0) {
      amount = received < 1024 * 1024
        ? Math.ceil(received / 1024) + ' KiB'
        : (received / (1024 * 1024)).toFixed(1) + ' MiB';
    }
  }
  return (
    <div className="install-progress">
      <span className="install-progress-label">
        <span role="status">{label}</span>
        <span>{amount}</span>
      </span>
      <progress aria-label={label} aria-valuetext={amount || undefined} max={100} value={percent} />
    </div>
  );
}
