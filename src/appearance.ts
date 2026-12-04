import { useEffect, useLayoutEffect, useRef, useState } from 'react';

interface Palette {
  hue: number;
  saturation: number;
  lightness: number;
}
interface Theme extends Palette {
  id: string;
  name: string;
  url: string;
  position?: string;
}
type ImageRecord = Omit<Theme, 'url'> & { blob: Blob };
export const glassDefaults = { glass: 78, blur: 6 } as const;
const builtin: Theme[] = [
  {
    id: 'rime',
    name: '雾凇森林',
    url: '/assets/rime.webp',
    hue: 194,
    saturation: 0.44,
    lightness: 0.24,
  },
  {
    id: 'alpine',
    name: '冰川雪脊',
    url: '/assets/alpine.webp',
    hue: 202,
    saturation: 0.36,
    lightness: 0.32,
    position: '78% center',
  },
];
const themeKey = 'modudock.appearance.v1',
  glassKey = 'modudock.glass.v1',
  blurKey = 'modudock.glass.blur.v1';
type BackgroundMode = 'wallpaper' | 'solid';
const modeKey = 'modudock.background.mode.v1';
const colorKey = 'modudock.background.color.v1';
export const solidPresets = [
  { name: '深海', value: '#233d48' },
  { name: '石墨', value: '#33363c' },
  { name: '松林', value: '#3b5348' },
  { name: '暮紫', value: '#55475d' },
  { name: '雾白', value: '#e2e6e5' },
];
const hexColor = /^#[0-9a-f]{6}$/i;
function stored(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Session preferences remain available. */
  }
}
function number(key: string, initial: number, min: number, max: number) {
  const raw = stored(key);
  return raw !== null && raw !== '' && Number.isFinite(+raw)
    ? Math.max(min, Math.min(max, Math.round(+raw)))
    : initial;
}
let db: Promise<IDBDatabase> | undefined;
function database() {
  return (db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('modudock-themes', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('images', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      db = undefined;
      reject(request.error);
    };
  }));
}
async function images(): Promise<ImageRecord[]> {
  const databaseHandle = await database();
  return new Promise((resolve, reject) => {
    const req = databaseHandle.transaction('images').objectStore('images').getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function storeImage(record: ImageRecord) {
  const handle = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = handle.transaction('images', 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
    tx.objectStore('images').put(record);
  });
}
function rgb(hue: number, sat: number, light: number) {
  const k = (n: number) => (n + hue / 30) % 12,
    amplitude = sat * Math.min(light, 1 - light);
  return [0, 8, 4]
    .map((n) => Math.round(255 * (light - amplitude * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))))
    .join(',');
}
function palette(r: number, g: number, b: number): Palette {
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b);
  const delta = max - min,
    lightness = (max + min) / 2;
  if (!delta) return { hue: 0, saturation: 0, lightness };
  const part = max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return {
    hue: (part * 60 + 360) % 360,
    saturation: delta / (1 - Math.abs(2 * lightness - 1)),
    lightness,
  };
}
// Group nearby hues and give colorful midtones more weight than black shadows or white highlights.
function sampleImage(image: HTMLImageElement) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#242a2d';
  ctx.fillRect(0, 0, 64, 64);
  ctx.drawImage(image, 0, 0, 64, 64);
  const bytes = ctx.getImageData(0, 0, 64, 64).data;
  const bins = Array.from({ length: 24 }, () => ({ weight: 0, x: 0, y: 0, sat: 0 }));
  let totalLight = 0;
  for (let i = 0; i < bytes.length; i += 4) {
    const [r, g, b] = [bytes[i], bytes[i + 1], bytes[i + 2]].map((n) => n / 255);
    const { hue, saturation: sat, lightness: light } = palette(r, g, b);
    const delta = Math.max(r, g, b) - Math.min(r, g, b);
    totalLight += light;
    if (delta < 0.045 || light < 0.055 || light > 0.95) continue;
    const weight = delta * (1 - Math.abs(light - 0.48)) ** 2;
    const bin = bins[Math.floor(hue / 15)];
    bin.weight += weight;
    bin.x += Math.cos((hue * Math.PI) / 180) * weight;
    bin.y += Math.sin((hue * Math.PI) / 180) * weight;
    bin.sat += sat * weight;
  }
  const groups = bins.map((b, i) => [bins[(i + 23) % 24], b, bins[(i + 1) % 24]]);
  const strength = (group: typeof bins) => group.reduce((sum, b) => sum + b.weight, 0);
  const group = groups.reduce((best, next) => (strength(next) > strength(best) ? next : best));
  const weight = strength(group),
    lightness = totalLight / (bytes.length / 4);
  if (weight < 5) return { hue: 0, saturation: 0, lightness };
  const x = group.reduce((n, b) => n + b.x, 0),
    y = group.reduce((n, b) => n + b.y, 0);
  return {
    hue: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360,
    saturation: group.reduce((n, b) => n + b.sat, 0) / weight,
    lightness,
  };
}
async function readImage(file: File): Promise<ImageRecord> {
  if (file.size > 40 * 1024 * 1024) throw Error('请选择小于 40 MB 的图片。');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const palette = sampleImage(image),
      ratio = Math.min(1, 2400 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * ratio));
    canvas.height = Math.max(1, Math.round(image.height * ratio));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#242a2d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.88));
    if (!blob) throw Error('无法读取图片。');
    return {
      id: 'theme-' + crypto.randomUUID(),
      name: file.name.replace(/\.[^.]+$/, '') || '自定义主题',
      ...palette,
      blob,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function useAppearance() {
  const [themes, setThemes] = useState(builtin);
  const [active, setActive] = useState(() => stored(themeKey) || builtin[0].id);
  const [mode, setMode] = useState<BackgroundMode>(() =>
    stored(modeKey) === 'solid' ? 'solid' : 'wallpaper',
  );
  const [color, setColor] = useState(() => {
    const value = stored(colorKey);
    return value && hexColor.test(value) ? value : solidPresets[0].value;
  });
  const [glass, setGlass] = useState(() => number(glassKey, glassDefaults.glass, 15, 100));
  const [blur, setBlur] = useState(() => number(blurKey, glassDefaults.blur, 0, 24));
  const urls = useRef<string[]>([]);
  useEffect(() => {
    let mounted = true;
    images()
      .then((records) => {
        if (!mounted) return;
        const loaded = records.map(({ blob, ...record }) => {
          const url = URL.createObjectURL(blob);
          urls.current.push(url);
          return { ...record, url };
        });
        setThemes((current) => [
          ...current,
          ...loaded.filter((record) => !current.some((item) => item.id === record.id)),
        ]);
      })
      .catch(() => {});
    return () => {
      mounted = false;
      urls.current.forEach((url) => URL.revokeObjectURL(url));
      urls.current = [];
    };
  }, []);
  const theme = themes.find((item) => item.id === active) || builtin[0];
  const channels = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16) / 255);
  const activePalette = mode === 'solid' ? palette(channels[0], channels[1], channels[2]) : theme;
  const linear = channels.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const bright = mode === 'solid' && 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2] > 0.18;
  const h = activePalette.hue,
    saturation = activePalette.saturation;
  const s = saturation < 0.06 ? 0 : Math.min(0.84, 0.31 + saturation * 0.65);
  const colors = [rgb(h, s, 0.79), rgb(h, s * 0.62, 0.59), rgb(h, s * 0.48, 0.105)];
  useLayoutEffect(() => {
    const style = document.documentElement.style,
      surface = document.body.style;
    style.setProperty('--ice', 'rgb(' + rgb(h, s, 0.79) + ')');
    style.setProperty('--accent-high', 'rgb(' + rgb(h, s, 0.89) + ')');
    style.setProperty('--on-accent', 'rgb(' + rgb(h, s * 0.5, 0.13) + ')');
    surface.setProperty('--accent-low', 'rgb(' + rgb(h, s * 0.62, 0.59) + ')');
    surface.setProperty('--glass-rgb', rgb(h, s * 0.48, 0.105));
    document.documentElement.dataset.background = mode;
    document.documentElement.toggleAttribute('data-bright-background', bright);
    style.setProperty('--solid-color', color);
    style.setProperty('--wallpaper', 'url("' + theme.url + '")');
    style.setProperty('--wallpaper-position', theme.position || 'center');
    style.setProperty(
      '--wall-shade',
      String(theme.lightness > 0.57 ? 0.38 : theme.lightness > 0.42 ? 0.25 : 0.12),
    );
  }, [theme, h, s, color, mode, bright]);
  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--glass-density', String((100 - glass) / 100));
    document.documentElement.style.setProperty('--glass-blur', blur + 'px');
  }, [glass, blur]);
  function chooseMode(value: BackgroundMode) {
    setMode(value);
    save(modeKey, value);
  }
  function chooseColor(value: string) {
    if (!hexColor.test(value)) return;
    setColor(value);
    save(colorKey, value);
  }
  function choose(id: string) {
    chooseMode('wallpaper');
    setActive(id);
    save(themeKey, id);
  }
  async function add(file: File) {
    const { blob, ...metadata } = await readImage(file);
    let persisted = true;
    try {
      await storeImage({ ...metadata, blob });
    } catch {
      persisted = false;
    }
    const url = URL.createObjectURL(blob);
    urls.current.push(url);
    setThemes((list) => [...list, { ...metadata, url }]);
    choose(metadata.id);
    return persisted ? '壁纸与主题色已保存。' : '壁纸已应用到本次会话。';
  }
  return {
    themes,
    theme,
    colors,
    mode,
    color,
    chooseMode,
    chooseColor,
    glass,
    blur,
    choose,
    add,
    changeGlass: (v: number) => {
      setGlass(v);
      save(glassKey, String(v));
    },
    changeBlur: (v: number) => {
      setBlur(v);
      save(blurKey, String(v));
    },
  };
}
