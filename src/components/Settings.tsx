import { useState } from 'react';
import { hostVersion, native, type Workspace } from '../workspace';
import { Button, TextInput } from './Controls';

export function Settings({
  state,
  busy,
  onOrder,
  onSave,
}: {
  state: Workspace;
  busy: boolean;
  onOrder: () => void;
  onSave: (url: string) => void;
}) {
  const [url, setUrl] = useState(state.source);
  return (
    <>
      <div className="option">
        <span>最近使用的应用排在前面</span>
        <button
          role="switch"
          className="switch"
          aria-label="最近使用的应用排在前面"
          aria-checked={state.showRecent}
          onClick={onOrder}
          disabled={busy}
        />
      </div>
      <dl>
        <div>
          <dt>主程序版本</dt>
          <dd className="version">{hostVersion ? 'ModuDock v' + hostVersion : '浏览器预览'}</dd>
        </div>
        <div>
          <dt>运行环境</dt>
          <dd>{native ? 'Tauri 桌面主程序' : '浏览器'}</dd>
        </div>
      </dl>
      <form
        id="catalog-settings"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(url.trim());
        }}
      >
        <label htmlFor="catalog-source">软件源地址</label>
        <p className="muted" id="source-help">
          填写软件源 JSON 索引地址。远程源使用 HTTPS，本机测试可使用 http://127.0.0.1。
        </p>
        <TextInput
          className="catalog-source"
          type="url"
          id="catalog-source"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://example.org/catalog.json"
          aria-describedby="source-help"
        />
        <div className="action-row">
          <Button type="submit" disabled={busy}>
            保存软件源
          </Button>
        </div>
      </form>
    </>
  );
}
