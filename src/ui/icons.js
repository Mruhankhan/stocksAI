const paths = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  external: '<path d="M14 5h5v5m0-5-9 9"/><path d="M19 13v6H5V5h6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  chart: '<path d="M4 4v16h16M8 14v3m4-9v9m4-13v13m4-7v7"/>',
  play: '<path d="m8 5 11 7-11 7Z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  cursor: '<path d="m5 3 5 17 3-7 7-3Z"/>',
  crosshair: '<circle cx="12" cy="12" r="6"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>',
  trend: '<path d="m4 17 7-10 9 6M17 13h3v3"/>',
  level: '<path d="M4 12h16M7 8h4m2 8h4"/>',
  vertical: '<path d="M12 4v16M8 8v4m8 4v4"/>',
  box: '<rect x="5" y="6" width="14" height="12" rx="1"/>',
  text: '<path d="M5 5h14M12 5v14m-4 0h8"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13M10 11v5m4-5v5"/>',
  compare: '<path d="m8 4-4 4 4 4M4 8h12m0 8 4-4-4-4m4 4H8"/>',
  replay: '<path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/><path d="m10 8 5 4-5 4Z"/>',
  back: '<path d="m10 6-6 6 6 6M4 12h16"/>',
  forward: '<path d="m14 6 6 6-6 6M4 12h16"/>',
  bell: '<path d="M6 16V9a6 6 0 0 1 12 0v7l2 3H4Zm4 3h4"/>',
  sliders: '<path d="M4 7h6m4 0h6M4 17h10m4 0h2"/><circle cx="12" cy="7" r="2"/><circle cx="16" cy="17" r="2"/>',
  spark: '<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/>',
  chevron: '<path d="m8 10 4 4 4-4"/>',
  panel: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M15 4v16"/>',
  home: '<path d="m3 10 9-7 9 7M5 9v11h14V9M9 20v-6h6v6"/>',
  refresh: '<path d="M20 7a8 8 0 1 0 1 7M20 3v6h-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  eye: '<path d="M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6Z"/><circle cx="12" cy="12" r="2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-11v1"/>',
  zoom: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5M7 10h6m-3-3v6"/>',
};

export function icon(name, size = 20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.chart}</svg>`;
}

export function brandMark() {
  return '<svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true"><path d="M4 19V9m5 14V5m5 14V9m5 10V9m5 6V9" stroke="currentColor" stroke-width="3"/><path d="m3 17 6-6 5 3 10-9" stroke="currentColor" stroke-width="1.5"/></svg>';
}
