import { useRef, useState } from 'react';
import { glassDefaults, solidPresets, type useAppearance } from '../appearance';
import { Button, Icon } from './Controls';

export function Appearance({ settings }: { settings: ReturnType<typeof useAppearance> }) {
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <>
      <div className="background-mode" role="group" aria-label="背景类型">
        {(['wallpaper', 'solid'] as const).map((mode) => (
          <button
            key={mode}
            aria-pressed={settings.mode === mode}
            onClick={() => {
              settings.chooseMode(mode);
              setStatus('');
            }}
          >
            {mode === 'wallpaper' ? '壁纸' : '纯色'}
          </button>
        ))}
      </div>
      {settings.mode === 'solid' ? (
        <div className="solid-options" role="group" aria-label="背景颜色">
          <div className="solid-presets">
            {solidPresets.map(({ name, value }) => (
              <button
                key={value}
                title={name}
                aria-label={name}
                aria-pressed={settings.color === value}
                style={{ backgroundColor: value }}
                onClick={() => settings.chooseColor(value)}
              >
                {settings.color === value && <Icon name="check" />}
              </button>
            ))}
          </div>
          <label className="custom-color">
            自选颜色
            <input
              type="color"
              aria-label="自选背景颜色"
              value={settings.color}
              onChange={(e) => settings.chooseColor(e.target.value)}
            />
          </label>
        </div>
      ) : (
        <div className="theme-list" role="group" aria-label="选择主题">
          {settings.themes.map((t) => (
            <button
              className="theme-choice"
              key={t.id}
              aria-pressed={t.id === settings.theme.id}
              onClick={() => settings.choose(t.id)}
            >
              <img src={t.url} alt="" />
              <span>{t.name}</span>
              {t.id === settings.theme.id && <Icon name="check" />}
            </button>
          ))}
        </div>
      )}
      <div className="option">
        <span>{settings.mode === 'solid' ? '随背景配色' : '从壁纸自动取色'}</span>
        <div className="theme-colors">
          {settings.colors.map((c, i) => (
            <i key={i} title={['强调色', '辅助色', '玻璃底色'][i]} style={{ background: 'rgb(' + c + ')' }} />
          ))}
        </div>
      </div>
      {[
        {
          id: 'glass',
          label: '玻璃通透度',
          value: settings.glass,
          initial: glassDefaults.glass,
          min: 15,
          max: 100,
          unit: '%',
          set: settings.changeGlass,
        },
        {
          id: 'blur',
          label: '磨砂模糊度',
          value: settings.blur,
          initial: glassDefaults.blur,
          min: 0,
          max: 24,
          unit: ' px',
          set: settings.changeBlur,
        },
      ].map(({ id, label, value, initial, min, max, unit, set }) => (
        <div className="glass-control" key={id}>
          <label htmlFor={id}>{label}</label>
          <button
            className="glass-value"
            type="button"
            disabled={value === initial}
            aria-label={`恢复${label}默认值 ${initial}${unit}`}
            title={`恢复默认值 ${initial}${unit}`}
            onClick={() => set(initial)}
          >
            {value !== initial && <Icon name="update" />}
            {value}
            {unit}
          </button>
          <input
            id={id}
            type="range"
            min={min}
            max={max}
            value={value}
            aria-valuetext={value + unit}
            onChange={(e) => set(e.target.valueAsNumber)}
          />
        </div>
      ))}
      <div className="theme-import">
        {settings.mode === 'wallpaper' && (
          <Button className="primary" glyph="image" disabled={busy} onClick={() => input.current?.click()}>
            导入壁纸
          </Button>
        )}
        <Button
          className="quiet"
          disabled={settings.glass === glassDefaults.glass && settings.blur === glassDefaults.blur}
          onClick={() => {
            settings.changeGlass(glassDefaults.glass);
            settings.changeBlur(glassDefaults.blur);
          }}
        >
          恢复玻璃默认值
        </Button>
        <input
          ref={input}
          type="file"
          className="theme-file"
          aria-label="选择壁纸图片"
          accept="image/jpeg,image/png,image/webp,image/avif"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            setBusy(true);
            setStatus('正在分析图片颜色…');
            try {
              setStatus(await settings.add(file));
            } catch (error) {
              setStatus(String(error instanceof Error ? error.message : error));
            } finally {
              setBusy(false);
            }
          }}
        />
      </div>
      <p className="theme-status" role="status">
        {status}
      </p>
    </>
  );
}
