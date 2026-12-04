import {
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { AppInfo } from '../workspace';

import { WindowControls } from './WindowControls';
import { Icon } from './Icon';
export { Icon } from './Icon';

export function Logo() {
  return (
    <svg className="brand-icon" viewBox="0 0 36 38" fill="none" aria-hidden="true">
      <path d="m18 1 14.7 8.2L18 17.7 3.2 9.2z" fill="#c7eef6" />
      <path d="M2 11.6 16.5 20v16.7L2 28.3z" fill="#78abbc" />
      <path d="m19.4 20 14.5-8.4v16.7l-14.5 8.4z" fill="#9dd5e5" />
      <path d="m8.1 15.2 5.1 2.9v7l-5.1-2.9z" fill="#c1e9f0" />
      <path d="m26.6 15.9 6.9-4v7.4l-6.9 4z" fill="#c2eaf2" />
    </svg>
  );
}
export function Tile({ app }: { app: AppInfo }) {
  const [failedIcon, setFailedIcon] = useState<string | null>(null);
  if (app.icon && app.icon !== failedIcon)
    return (
      <span className="app-icon native-icon" aria-hidden="true">
        <img src={app.icon} alt="" referrerPolicy="no-referrer" onError={() => setFailedIcon(app.icon)} />
      </span>
    );
  const hue = Array.from(app.id).reduce((n, c) => (31 * n + c.charCodeAt(0)) % 360, 0);
  const style = { '--tile1': `hsl(${hue} 29% 55%)`, '--tile2': `hsl(${hue} 26% 32%)` } as CSSProperties;
  return (
    <span className="app-icon initial-icon" style={style} aria-hidden="true">
      {Array.from(app.name.trim())[0]?.toLocaleUpperCase()}
    </span>
  );
}
export function TextInput(props: ComponentProps<'input'>) {
  return <input {...props} autoCorrect="off" autoCapitalize="none" spellCheck={false} />;
}
export function Button({
  children,
  glyph,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { glyph?: ComponentProps<typeof Icon>['name'] }) {
  return (
    <button type="button" className={'btn ' + className} {...rest}>
      {glyph && <Icon name={glyph} />} {children}
    </button>
  );
}
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <p>{children}</p>
      {action}
    </div>
  );
}
export function Dialog({
  title,
  onClose,
  manager = false,
  children,
}: {
  title: string;
  onClose: () => void;
  manager?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const caption = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    const controls = caption.current;
    controls?.showPopover?.();
    return () => {
      controls?.hidePopover?.();
      el.close();
    };
  }, []);
  return (
    <dialog
      id={manager ? 'app-manager' : 'dialog'}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
          onClose();
      }}
    >
      {window.moduDockHost?.overlay === false && (
        <div className="dialog-window-controls" popover="manual" ref={caption}>
          <WindowControls />
        </div>
      )}
      {manager ? (
        children
      ) : (
        <div id="dialog-body">
          <div className="dialog-head">
            <h2>{title}</h2>
            <button className="ib" onClick={onClose} aria-label="关闭">
              <Icon name="close" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
