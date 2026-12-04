import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useState } from 'react';
import { hostVersion, native } from '../workspace';
import type { useHostUpdate } from '../hostUpdate';
import { Button, Logo } from './Controls';
import { InstallProgress } from './InstallProgress';

export function HostUpdate({ update, workspaceBusy }: {
  update: ReturnType<typeof useHostUpdate>;
  workspaceBusy: boolean;
}) {
  const { release, checking, progress, checkFailed, installError, check, install } = update;
  const available = release?.status === 'available';
  const notes = release && release.status !== 'unpublished' ? release.notes?.trim() : '';
  const [linkError, setLinkError] = useState('');
  let status = '主程序';
  if (!native) status = '请在桌面客户端检查更新';
  else if (checking) status = '正在检查主程序更新…';
  else if (checkFailed) status = '检查失败';
  else if (available) status = '可更新至 v' + release.version;
  else if (release?.status === 'current') status = '已是最新版本';
  else if (release?.status === 'unpublished') status = '尚未发布正式版本';

  return (
    <section className="host-update glass" aria-label="主程序更新">
      <div className="host-update-head">
        <Logo />
        <div className="host-update-title">
          <h2>ModuDock {hostVersion && <small className="version">v{hostVersion}</small>}</h2>
          <p role="status">{status}</p>
        </div>
        <div className="host-update-actions">
          {progress ? <InstallProgress installation={progress} /> : (
            <>
              <Button glyph="update" disabled={!native || checking} onClick={check}>检查主程序更新</Button>
              {available && release.packaged && (
                <Button className="primary" glyph="download" disabled={checking || workspaceBusy} onClick={install}>
                  更新并重启
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      {available && !release.packaged && <p className="muted">开发模式可查看更新，安装版可下载并重启。</p>}
      {installError && <p className="error" role="alert">{installError}</p>}
      {(notes || available) && (
        <details className="release-notes" key={available ? release.version : hostVersion} open={available}>
          <summary>更新日志</summary>
          <div className="release-markdown">
            <Markdown remarkPlugins={[remarkGfm]} skipHtml components={{
              a: ({ href, children }) => {
                if (!href) return <>{children}</>;
                let url: URL;
                try { url = new URL(href, 'https://github.com/MR5356/ModuDock/'); }
                catch { return <>{children}</>; }
                if (!['https:', 'http:'].includes(url.protocol)) return <>{children}</>;
                return <a href={url.href} target="_blank" rel="noopener noreferrer" onClick={(e) => {
                  if (native) {
                    e.preventDefault();
                    setLinkError('');
                    void openUrl(url.href).catch(() => setLinkError('无法在浏览器中打开该链接。'));
                  }
                }}>{children}</a>;
              },
            }}>{notes || '此版本未提供更新日志。'}</Markdown>
            {linkError && <p className="error" role="alert">{linkError}</p>}
          </div>
        </details>
      )}
    </section>
  );
}
