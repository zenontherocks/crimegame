// A tiny original vector icon set (24×24 path data), shared by the canvas world overlays and the Preact UI.

export const ICONS: Record<string, string> = {
  cash: 'M3 6h18v12H3z M6 9a3 3 0 0 1-3 3 M18 9a3 3 0 0 0 3 3 M6 15a3 3 0 0 0-3-3 M18 15a3 3 0 0 1 3-3 M12 9.2a2.8 2.8 0 1 0 0.01 0z',
  fist: 'M6 10V7.5a1.5 1.5 0 0 1 3 0V10 M9 9.5V6.5a1.5 1.5 0 0 1 3 0v3 M12 9.5V7a1.5 1.5 0 0 1 3 0v3 M15 10V8.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-1a5 5 0 0 1-5-5v-3a2 2 0 0 1 2-2h3',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  key: 'M8 14a4 4 0 1 1 3.5-6H21v3h-2v3h-3v-3h-4.5A4 4 0 0 1 8 14z M7 10.5a.5.5 0 1 0 .01 0z',
  crown: 'M3 18h18 M4 16l-1-9 5 4 4-6 4 6 5-4-1 9z',
  badge: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z M12 8l1.3 2.6 2.8.4-2 2 .5 2.8L12 14.5l-2.6 1.3.5-2.8-2-2 2.8-.4z',
  eye: 'M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z M12 9a3 3 0 1 0 .01 0z',
  home: 'M3 11l9-7 9 7 M5 10v10h5v-6h4v6h5V10',
  wheel: 'M12 3a9 9 0 1 0 .01 0z M12 9a3 3 0 1 0 .01 0z M3.5 10h5.6 M14.9 10h5.6 M12 15v6',
  mask: 'M3 7c3-1.5 6-1.5 9 0 3-1.5 6-1.5 9 0v4c0 4-3 7-6 7-1.5 0-2.3-1-3-2-.7 1-1.5 2-3 2-3 0-6-3-6-7z M7 11h3 M14 11h3',
  chip: 'M7 7h10v10H7z M10 10h4v4h-4z M9 3v4 M12 3v4 M15 3v4 M9 17v4 M12 17v4 M15 17v4 M3 9h4 M3 12h4 M3 15h4 M17 9h4 M17 12h4 M17 15h4',
  heart: 'M12 20s-8-4.6-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15.4 12 20 12 20z',
  shield: 'M12 3l8 3v5c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10V6z',
  gun: 'M3 8h15l2 2v2h-6l-1 2h-3l-1 4H5l1-4H3z',
  clock: 'M12 3a9 9 0 1 0 .01 0z M12 7v5l3 2',
  phone: 'M6 3h4l1.5 5-2.5 1.5a11 11 0 0 0 5.5 5.5L16 12.5l5 1.5v4a2 2 0 0 1-2 2A17 17 0 0 1 4 5a2 2 0 0 1 2-2z',
  car: 'M4 16v-4l2-5h12l2 5v4z M4 16v2h3v-2 M17 16v2h3v-2 M7.5 13.5a1 1 0 1 0 .01 0z M16.5 13.5a1 1 0 1 0 .01 0z',
  bag: 'M5 8h14l-1 12H6z M9 8V6a3 3 0 0 1 6 0v2',
  map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z M9 4v14 M15 6v14',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  lock: 'M6 11h12v9H6z M8 11V8a4 4 0 0 1 8 0v3',
  skull: 'M12 3a8 8 0 0 0-8 8c0 2.6 1.3 4.6 3 5.8V20h10v-3.2c1.7-1.2 3-3.2 3-5.8a8 8 0 0 0-8-8z M9 11.5a1.5 1.5 0 1 0 .01 0z M15 11.5a1.5 1.5 0 1 0 .01 0z',
};

const cache = new Map<string, Path2D>();
/** Path2D for an icon (canvas drawing). Unknown names fall back to "star". */
export function iconPath(name: string): Path2D {
  let p = cache.get(name);
  if (!p) { p = new Path2D(ICONS[name] ?? ICONS.star); cache.set(name, p); }
  return p;
}

/** Category colours used for encounter markers and cards (with icons and pips, never colour alone). */
export const CATEGORY_COLOR: Record<string, string> = {
  street: '#ffd166', theft: '#ffd166', robbery: '#ff9f43', burglary: '#c9a0ff', vehicle: '#5fd3ff', gang: '#ff5d5d',
  racket: '#ff7ad9', police: '#7aa2ff', heist: '#ffb347', service: '#8be36a', recruit: '#4aa3ff', systemic: '#e6e6e6',
};
