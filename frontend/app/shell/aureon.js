import { icon } from '#components/icons.js';
import './aureon.css';

export const actions = [
  ['chart','Chart','candle'],['news','News','news'],['events','Calendar','calendar'],
  ['workspace','Workspace layouts','layers'],
  ['alerts','Price alerts','bell'],['settings','Chart settings and themes','settings'],
  ['fullscreen','Fullscreen','expand'],['shortcuts','Keyboard shortcuts','keyboard']
];

export function mountNavigation(app, workspace, routes, rail, openCommand, help) {
  const header = document.createElement('header');
  header.className = 'au-header';
  header.innerHTML = `<button class="au-find" data-desk="search" aria-label="Search symbols and commands">${icon('search',17)}<span>Search symbols, commands, or data…</span><kbd>${/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd></button>`;
  app.prepend(header);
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
