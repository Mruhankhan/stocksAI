import { icon } from '#components/icons.js';
import { brandMarkup } from '#components/brand.js';
import './aureon.css';

export const actions = [
  ['chart','Chart','candle'],['news','News','news'],['events','Calendar','calendar'],
  ['workspace','Workspace layouts','layers'],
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
  header.innerHTML = `<a class="au-brand" href="/" aria-label="stocksAI AUREON">${brandMarkup()}</a>
    <button class="au-find" data-desk="search" aria-label="Search symbols and commands">${icon('search',17)}<span>Search symbols, commands, or data…</span><kbd>${/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd></button>
    <button data-desk="alerts" aria-label="Price alerts" title="Price alerts">${icon('bell')}</button>
    <button data-desk="settings" aria-label="Chart settings" title="Chart settings">${icon('settings')}</button>`;
  app.prepend(header);
  const nav = document.createElement('nav');
  nav.className = 'au-nav';
  nav.setAttribute('aria-label','Research tools');
  nav.innerHTML = [['terminal','Market','trend'],['chart','Chart','candle'],['backtest','Backtest','replay'],['paper','Paper','paper'],['portfolio','Portfolio','portfolio'],['maritime','Maritime','globe'],['news','News','list'],['events','Calendar','calendar']].map(item => link(...item)).join('');
  rail.prepend(nav);
  // Map tiles may finish much later than the rail. Let the host bind navigation now.
  if(window.name==='aureon-workspace') window.frameElement?.dispatchEvent(new Event('workspace-ready'));
  let routeIsland;
  if(workspace!=='terminal' && window.name!=='aureon-workspace'){
    import('../../terminal/aureon-island/workspace-island.js').then(({mountWorkspaceIsland})=>{
      routeIsland=mountWorkspaceIsland({
        reveal:id=>location.assign('/terminal.html?panel='+encodeURIComponent(id)),
        menu:()=>location.assign('/terminal.html?panel=layouts'),
        switchMode:()=>location.assign('/expert.html')
      });
      routeIsland.setExpert(false);
      document.addEventListener('keydown',e=>{if(e.altKey && e.code==='KeyI') routeIsland.open();});
    });
  }
  function act(key) {
    if (key==='workspace' && routeIsland) return routeIsland.open();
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
