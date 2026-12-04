const glyphs = {
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.7" />
      <rect x="14" y="3" width="7" height="7" rx="1.7" />
      <rect x="3" y="14" width="7" height="7" rx="1.7" />
      <rect x="14" y="14" width="7" height="7" rx="1.7" />
    </>
  ),
  compass: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m16 8-2.8 5.2L8 16l2.8-5.2Z" />
    </>
  ),
  update: (
    <>
      <path d="M20 7a8.5 8.5 0 0 0-14-1l-2 3m0-5v5h5m-5 8a8.5 8.5 0 0 0 14 1l2-3m0 5v-5h-5" />
    </>
  ),
  settings: (
    <>
      <path d="m10 3 .5-1h3l.6 2 1.9.8 1.9-.8 2.1 2.1-.9 2 1 2 1.9.5v3l-1.9.6-1 2 .9 1.9-2.1 2.1-1.9-.9-2 .9-.5 1.9h-3l-.6-1.9-2-.9-1.9.9-2.1-2.1.9-1.9-1-2-1.9-.6v-3l1.9-.5 1-2-.9-2 2.1-2.1 1.9.8 2-.8z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.4-3.5 1.5 1.5 0 0 1 1-2.6h1.9c2.3 0 3.7-1.8 3.7-4.1C21 6.4 17 3 12 3Z" />
      <circle cx="8" cy="10" r=".85" />
      <circle cx="12" cy="7" r=".85" />
      <circle cx="16.2" cy="9" r=".85" />
    </>
  ),
  grip: <path d="M9 6h.1M15 6h.1M9 12h.1M15 12h.1M9 18h.1M15 18h.1" strokeWidth="3" />,
  minimize: <path d="M5 12h14" />,
  maximize: <rect x="5" y="5" width="14" height="14" rx="2" />,
  restore: <><path d="M9 6V4h11v11h-2" /><rect x="4" y="9" width="11" height="11" rx="1.5" /></>,
  back: <path d="m15 5-7 7 7 7" />,
  close: (
    <>
      <path d="m6 6 12 12M18 6 6 18" />
    </>
  ),
  right: (
    <>
      <path d="m9 5 7 7-7 7" />
    </>
  ),
  launch: (
    <>
      <path d="M7 17 18 6M8 6h10v10" />
    </>
  ),
  bookmark: (
    <>
      <path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4-6 4z" />
    </>
  ),
  trash: (
    <>
      <path d="M4 6h16M9 6V3h6v3m3 0-.8 14H6.8L6 6m4 4v6m4-6v6" />
    </>
  ),
  download: (
    <>
      <path d="M12 3v11m-4-4 4 4 4-4M4 16v4h16v-4" />
    </>
  ),
  plus: (
    <>
      <path d="M12 5v14M5 12h14" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <circle cx="8" cy="8" r="1.5" />
      <path d="m4 18 5-6 4 3 3-5 5 7" />
    </>
  ),
  check: (
    <>
      <path d="m4 12 5 5L20 6" />
    </>
  ),
};
export function Icon({ name }: { name: keyof typeof glyphs }) {
  return (
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
      {glyphs[name]}
    </svg>
  );
}
