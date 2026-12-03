// Runs in the top-level guest only. Keep the site's body and its application root untouched.
(name, entry, devOrigin) => {
  const start = location.pathname === '/web-launch.html' &&
    (location.protocol === 'tauri:' || location.hostname === 'tauri.localhost' || location.origin === devOrigin);
  if (!start && location.protocol !== 'https:') return;
  const mount = () => {
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'closed' });
    shadow.innerHTML = `<style>
      :host { all: initial; position: fixed; inset: 0; z-index: 2147483647; display: grid;
        place-items: center; pointer-events: none; font: 15px system-ui, sans-serif; }
      section { text-align: center; color: #193440; background: #f1f7fa;
        padding: 20px 28px; border-radius: 16px; box-shadow: 0 6px 30px #071b2414; }
      p { margin: 0 0 8px; font-weight: 600; } small { color: #476372; }
      button { pointer-events: auto; display: block; margin: 12px auto 0; padding: 7px 16px;
        border: 0; border-radius: 8px; color: #153643; background: #d4e7ef; cursor: pointer; }
      button[hidden] { display: none; }
      @media (prefers-color-scheme: dark) {
        section { color: #e7f2f7; background: #263a44; } small { color: #bbced8; }
      }
    </style><section><p role="status"></p><small></small><button hidden>重新加载</button></section>`;
    const status = shadow.querySelector('p');
    const retry = shadow.querySelector('button');
    status.textContent = '正在打开 ' + name + '…';
    shadow.querySelector('small').textContent = new URL(entry).host;
    retry.onclick = () => start ? location.replace(entry) : location.reload();
    document.documentElement.append(host);
    const slow = setTimeout(() => {
      status.textContent = '页面仍在加载';
      retry.hidden = false;
    }, 12000);
    if (start) {
      setTimeout(() => location.replace(entry), 0);
      return;
    }
    let scriptFailed = false;
    const onError = (event) => {
      if (event.target instanceof HTMLScriptElement && !event.target.async) scriptFailed = true;
    };
    window.addEventListener('error', onError, true);
    const finish = () => {
      clearInterval(poll);
      clearTimeout(slow);
      window.removeEventListener('error', onError, true);
      window.removeEventListener('load', loaded);
      host.remove();
    };
    // A page can become interactive before background fonts and analytics finish.
    const poll = setInterval(() => {
      if (!document.body?.querySelector('canvas, button, input, video, [role="button"]')) return;
      finish();
    }, 300);
    const loaded = () => {
      if (!scriptFailed) return finish();
      clearTimeout(slow);
      status.textContent = '部分页面资源加载失败';
      retry.hidden = false;
    };
    if (document.readyState === 'complete') loaded();
    else window.addEventListener('load', loaded, { once: true });
  };
  if (document.documentElement) mount();
  else {
    const observer = new MutationObserver(() => {
      if (document.documentElement) { observer.disconnect(); mount(); }
    });
    observer.observe(document, { childList: true });
  }
}
