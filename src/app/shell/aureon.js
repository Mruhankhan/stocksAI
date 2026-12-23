import { icon } from '#components/icons.js';
import './aureon.css';

export const actions = [
  ['chart','Chart','candle'],['news','News','news'],['events','Calendar','calendar'],
  ['workspace','Workspace layouts','layers'],['data','Data sources','database'],
  ['alerts','Price alerts','bell'],['settings','Chart settings and themes','settings'],
  ['fullscreen','Fullscreen','expand'],['shortcuts','Keyboard shortcuts','keyboard']
];

export function mountNavigation(app, workspace, routes, rail, openCommand, help) {
  const link = (key, label, glyph) => {
    const route = routes.find(item => item.key === key);
    const content = (glyph ? icon(glyph,20) : '') + '<span>' + label + '</span>';
    return route ? '<a href="' + route.href + '"' + (workspace === key ? ' aria-current="page"' : '') + '>' + content + '</a>'
      : '<button type="button" data-desk="' + key + '">' + content + '</button>';
  };
  const header = document.createElement('header');
  header.className = 'au-header';
  header.innerHTML = `<a class="au-brand" href="/" aria-label="stocksAI research home">
    <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><defs><linearGradient id="metal" x2=".3" y2="1"><stop stop-color="var(--color-accent-bright)"/><stop offset=".45" stop-color="var(--color-accent)"/><stop offset="1" stop-color="var(--color-accent-2)"/></linearGradient></defs><path fill="url(#metal)" d="M2 30V19l8-3v14zm11 0V11l8-3v22zm11 0V5l8-3v28z"/></svg>
    <span>stocks<b>AI</b><small>AUREON</small></span></a>
    <nav aria-label="Workspaces">${link('terminal','Terminal')}${link('backtest','Backtesting')}${link('portfolio','Portfolio')}${link('home','Research')}${link('maritime','Maritime')}${link('data','Data')}</nav>
    <button data-desk="workspace" aria-label="Manage workspaces" title="Manage workspaces">${icon('plus')}</button>
    <button class="au-find" data-desk="search" aria-label="Search symbols and commands">${icon('search',17)}<span>Search symbols, commands, or data…</span><kbd>${/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd></button>
    <button data-desk="alerts" aria-label="Price alerts" title="Price alerts">${icon('bell')}</button>
    <button data-desk="settings" aria-label="Chart settings" title="Chart settings">${icon('settings')}</button>`;
  app.prepend(header);
  const nav = document.createElement('nav');
  nav.className = 'au-nav';
  nav.setAttribute('aria-label','Research tools');
  nav.innerHTML = [['terminal','Market','trend'],['chart','Chart','candle'],['home','Research','news'],['backtest','Backtest','replay'],['portfolio','Portfolio','portfolio'],['maritime','Maritime','globe'],['news','News','list'],['events','Calendar','calendar'],['workspace','Workspace','layers']].map(item => link(...item)).join('');
  rail.prepend(nav);
  function act(key) {
    if (key === 'search') return openCommand();
    if (key === 'shortcuts') return help();
    if (key === 'fullscreen') {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen().catch(help);
      return;
    }
    if (workspace !== 'terminal') {
      location.assign('/terminal.html?panel=' + encodeURIComponent(key));
      return;
    }
    app.dispatchEvent(new CustomEvent('desk-action', {detail:key}));
  }
  app.addEventListener('click', event => {
    const target = event.target.closest('[data-desk]');
    if (target) act(target.dataset.desk);
  });
  return act;
}
