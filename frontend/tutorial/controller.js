import { driver } from 'driver.js';
import 'driver.js/dist/driver.css';
import './tutorial.css';
import { tours } from './tours.js';

const routes = { terminal: '/terminal.html', backtest: '/backtest.html', portfolio: '/portfolio.html', maritime: '/maritime.html', home: '/' };
const route = location.pathname==='/expert.html' ? 'terminal' : Object.keys(routes).find(key => location.pathname === routes[key]) || 'home';
const KEY = 'stocksai.tutorial.v1', ACTIVE = 'stocksai.tutorial.active';
const read = (store, key, fallback) => { try { return JSON.parse(store.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (store, key, value) => { try { store.setItem(key, JSON.stringify(value)); } catch {} };
const progress = read(localStorage, KEY, { onboarded: false, completed: [], positions: {} });
progress.completed ||= []; progress.positions ||= {};
let active = read(sessionStorage, ACTIVE, null);
let instance, menu, welcome, notice, trigger, observer, token = 0, cleanup = () => {};
const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const persist = () => write(localStorage, KEY, progress);
const setActive = value => { active = value; write(sessionStorage, ACTIVE, value); };
const find = id => tours.find(t => t.id === id);
const destination = (tour, index) => tour.steps[index]?.route || tour.routes[0];
const visible = element => {
  if (!element || !element.getClientRects().length) return false;
  const rect = element.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1 && getComputedStyle(element).visibility !== 'hidden';
};
function closePanels() {
  menu?.remove(); menu = null;
  welcome?.remove(); welcome = null;
  notice?.remove(); notice = null;
  document.querySelectorAll('[data-tour-help], [data-tour-help-mobile]').forEach(b => b.setAttribute('aria-expanded', 'false'));
}
function finish(completed = false) {
  token++; observer?.disconnect(); cleanup(); cleanup = () => {}; closePanels();
  if (active?.id) {
    if (completed) {
      if (!progress.completed.includes(active.id)) progress.completed.push(active.id);
      delete progress.positions[active.id];
    }
    if (['beginner', 'advanced'].includes(active.id)) progress.onboarded = true;
  }
  persist(); setActive(null);
  const old = instance; instance = null; old?.destroy();
  if (visible(trigger)) trigger.focus();
}
function start(id, index = 0) {
  const tour = find(id);
  if (!tour || !tour.steps[index]) return;
  observer?.disconnect(); closePanels(); cleanup(); cleanup = () => {};
  if (active?.id !== id || destination(tour, index) !== route) {
    const old = instance; instance = null; old?.destroy();
  }
  setActive({ id, index }); progress.positions[id] = index; persist();
  const nextRoute = destination(tour, index);
  if (route !== nextRoute) { location.assign(routes[nextRoute]); return; }
  showStep();
}
function move(delta) {
  if (!active) return;
  const tour = find(active.id), index = active.index + delta;
  if (index >= tour.steps.length) return finish(true);
  if (index >= 0) start(active.id, index);
}
function prepare(tour, step) {
  const tab = step.tab || tour.tab;
  if (tab) {
    const button = $('#tab-' + tab);
    if (button && button.getAttribute('aria-selected') !== 'true') button.click();
  }
  if (step.prepare?.click) {
    const hidden = step.prepare.ifHidden && !visible($(step.prepare.ifHidden));
    const button = $(step.prepare.click);
    if ((hidden || !step.prepare.ifHidden) && button?.getAttribute('aria-expanded') !== 'true') button?.click();
  }
  if (['#watchlist-add-form', '#alert-form', '#watchlist', '#alert-list', '#alert-condition', '#alert-price'].includes(step.target) && !visible($(step.target))) {
    $('[data-shell-action="watchlist"]')?.click();
  }
  if (step.target === '#shell-rail' && $('.island-toggle')) return '.island-toggle';
  if (step.target === '#shell-rail' && matchMedia('(max-width: 1000px)').matches) return '.shell-menu-button';
  if (['[data-shell-command]', '[data-shell-help]'].includes(step.target) &&
      matchMedia('(max-width: 1000px)').matches && $('#shell-rail') && !$('#shell-rail').classList.contains('is-open')) {
    $('.shell-menu-button')?.click();
  }
  if (matchMedia('(max-width: 560px)').matches) {
    if (step.target === '#ai-panel-toggle') return '#mobile-ai-toggle';
    const tool = { '#orderflow-panel-toggle': 'orderflow', '#levels-panel-toggle': 'levels' }[step.target];
    if (tool) {
      if (!$('#shell-rail')?.classList.contains('is-open')) $('.shell-menu-button')?.click();
      return `[data-shell-action="${tool}"]`;
    }
  }
  return step.target;
}
function lessonHtml(step, unavailable = false) {
  const part = (label, text) => text ? `<p><strong>${label}</strong> ${escape(text)}</p>` : '';
  return `<div class="tour-lesson">${unavailable ? '<p class="tour-unavailable">This control is unavailable in the current state. Read the guidance below and return when its required data is available.</p>' : ''}
    ${part('What it does', step.what)}${part('Why it matters', step.why)}${part('How to use it', step.how)}${part('What to look for', step.look)}</div>`;
}
function readList(key) {
  try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; }
}
function bindAction(step, target, status, next, run) {
  const action = step.action;
  if (!action) return () => {};
  const selector = action.selector || step.target;
  const eventName = action.event || 'change';
  if (selector === '#indicator-menu-toggle' && $(selector)?.getAttribute('aria-expanded') === 'true') {
    next.disabled = false;
    status.textContent = 'Indicators is already open. Select Next to continue.';
  }
  let timers = [], finished = false;
  const listener = event => {
    const control = event.target.closest?.(selector);
    if (!control || !(target.contains(control) || control.contains(target) || target === control)) return;
    if (eventName === 'submit' && !control.checkValidity()) return;
    timers.forEach(clearTimeout); timers = [];
    const kind = action.kind;
    const searched = ($('#symbol-input')?.value || '').trim().toUpperCase().replace(/[^A-Z0-9.^=-]/g, '');
    const comparison = ($('#compare-input')?.value || '').trim().toUpperCase().replace(/[^A-Z0-9.^=-]/g, '');
    const symbol = ($('#watchlist-add-input')?.value || '').trim().toUpperCase().replace(/[^A-Z0-9.^=-]/g, '');
    const portfolioSymbol = ($('#alloc-symbol')?.value || '').trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '').slice(0, 10);
    const beforeWatch = readList('stocksai.watchlist');
    const beforePortfolio = readList('stocksai.portfolio');
    const verify = () => {
      if (run !== token || finished) return;
      let ok = true;
      if (kind === 'watchlist-add' || (kind === 'submit' && selector === '#watchlist-add-form')) {
        ok = Boolean(symbol && !beforeWatch.includes(symbol) && readList('stocksai.watchlist').includes(symbol));
        if (!ok) status.textContent = 'Use a valid ticker that is not already in your watchlist, then add it.';
      } else if (kind === 'portfolio-add' || (kind === 'submit' && selector === '#allocation-form')) {
        ok = Boolean(portfolioSymbol && !beforePortfolio.some(x => x.symbol === portfolioSymbol) &&
          readList('stocksai.portfolio').some(x => x.symbol === portfolioSymbol));
        if (!ok) status.textContent = 'Add a valid ticker that is not already in the allocation.';
      } else if (kind === 'alert-add' || (kind === 'submit' && selector === '#alert-form')) {
        ok = readList('stocksai.alerts').length > (status.dataset.alertCount ? Number(status.dataset.alertCount) : 0);
      } else if (selector === '#search-form') {
        ok = Boolean(searched && $('#quote-symbol')?.textContent.trim() === searched && !visible($('#chart-error')) && !visible($('#chart-loading')));
        if (!ok) status.textContent = 'Waiting for the selected chart. Check the ticker and data status.';
      } else if (selector === '#compare-form') {
        ok = Boolean(comparison && $('#status')?.textContent.includes(comparison + ' comparison loaded'));
        if (!ok) status.textContent = 'Waiting for comparison data. Use a different supported ticker if loading fails.';
      } else if (selector === '#indicator-menu-toggle') {
        ok = $('#indicator-menu-toggle')?.getAttribute('aria-expanded') === 'true';
        if (!ok) { next.disabled = true; status.textContent = 'Open Indicators to continue.'; }
      } else if (selector === '.timeframe-tabs button') {
        ok = control.getAttribute('aria-pressed') === 'true';
      }
      if (ok) {
        finished = true; next.disabled = false;
        status.textContent = ['watchlist-add', 'portfolio-add', 'alert-add'].includes(kind)
          ? 'Saved successfully. Select Next to continue.' : 'Action detected. Select Next to continue.';
      } else if (timers.length < 150) timers.push(setTimeout(verify, 200));
    };
    timers.push(setTimeout(verify, 0));
  };
  if (eventName === 'submit' && selector === '#alert-form') status.dataset.alertCount = String(readList('stocksai.alerts').length);
  document.addEventListener(eventName, listener, true);
  return () => { document.removeEventListener(eventName, listener, true); timers.forEach(clearTimeout); };
}
async function showStep(replacement = null) {
  const run = ++token;
  observer?.disconnect();
  cleanup(); cleanup = () => {};
  const tour = find(active?.id), index = active?.index, step = tour?.steps[index];
  if (!step) return finish();
  const selector = replacement || prepare(tour, step);
  let target;
  for (let i = 0; i < 25 && run === token; i++) {
    target = $(selector);
    if (visible(target)) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (run !== token) return;
  if (!visible(target)) {
    const old = instance; instance = null; old?.destroy();
    notice = document.createElement('section'); notice.className = 'tour-fallback';
    notice.setAttribute('role', 'dialog'); notice.setAttribute('aria-label', step.title);
    notice.innerHTML = `<h2>${escape(step.title)}</h2>${lessonHtml(step, true)}<div class="tour-control-row"><span>${index + 1} of ${tour.steps.length}</span><button data-back>Back</button><button data-next>${index === tour.steps.length - 1 ? 'Finish tutorial' : 'Next'}</button></div><button data-exit>Exit tutorial</button>`;
    document.body.append(notice);
    notice.querySelector('[data-back]').disabled = index === 0;
    notice.querySelector('[data-back]').onclick = () => move(-1);
    notice.querySelector('[data-next]').onclick = () => move(1);
    notice.querySelector('[data-exit]').onclick = () => finish();
    notice.querySelector('[data-next]').focus();
    return;
  }
  target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  const config = {
    animate: !matchMedia('(prefers-reduced-motion: reduce)').matches,
    smoothScroll: false, overlayOpacity: .8, stagePadding: 5, stageRadius: 8,
    allowClose: true, allowKeyboardControl: false, disableActiveInteraction: false, overlayClickBehavior: 'none',
    showButtons: [], focus: 'popover',
    popoverClass: 'stocks-tour-popover', onCloseClick: () => finish(),
    onPopoverRender: pop => {
      const root = pop.wrapper;
      const status = document.createElement('p'); status.className = 'tour-action-status';
      if (step.action) {
        status.textContent = 'Complete the action on the highlighted control to continue.';
        pop.description.parentElement.append(status);
      }
      const controls = document.createElement('div'); controls.className = 'tour-controls';
      const upcoming = tour.steps[index + 1];
      const nextHint = document.createElement('p'); nextHint.className = 'tour-next-hint';
      nextHint.textContent = upcoming ? 'Up next: ' + upcoming.title : 'Finish to return to the workspace.';
      controls.append(nextHint);
      const buttons = document.createElement('div');
      buttons.innerHTML = `<div class="tour-control-row"><span class="tour-count">${index + 1} of ${tour.steps.length}</span><button data-tour-back>Back</button><button data-tour-next>${index === tour.steps.length - 1 ? 'Finish tutorial' : 'Next'}</button></div><button class="tour-exit" data-exit>Exit tutorial</button>`;
      controls.append(buttons);
      root.append(controls);
      const back = controls.querySelector('[data-tour-back]'), next = controls.querySelector('[data-tour-next]');
      back.disabled = index === 0; next.disabled = Boolean(step.action);
      back.onclick = () => move(-1); next.onclick = () => move(1);
      controls.querySelector('[data-exit]').onclick = () => finish();
      cleanup = bindAction(step, target, status, next, run);
    },
    steps: [{ element: target, popover: { title: escape(step.title), description: lessonHtml(step), side: 'right', align: 'center', showButtons: [] } }]
  };
  if (instance) { instance.setConfig(config); instance.highlight(config.steps[0]); }
  else { instance = driver(config); instance.drive(); }
  // Strategy editors and replay panels can replace their DOM after an edit.
  observer = new MutationObserver(() => {
    if (target.isConnected || run !== token) return;
    observer.disconnect();
    const liveReplay = step.target === '#rp-start' && visible($('#rp-pos'));
    showStep(liveReplay ? '#rp-pos' : null);
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

function openMenu(button) {
  trigger = button;
  if (menu) { closePanels(); button.focus(); return; }
  closePanels();
  menu = document.createElement('section'); menu.className = 'tour-menu'; menu.id = 'stocksai-tutorials-panel';
  menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-label', 'Tutorials');
  const local = tours.filter(t => t.routes.includes(route));
  const row = t => {
    const total=t.steps.length;
    const resume=Number.isInteger(progress.positions[t.id]);
    const done=progress.completed.includes(t.id)?total:Math.max(0,Math.min(total,progress.positions[t.id]||0));
    return `<div class="tour-menu-row"><button data-start="${escape(t.id)}">${escape(t.name)}
      <small>${done} / ${total} lessons</small><span class="lesson-glass" aria-hidden="true"><i style="width:${total?done/total*100:0}%"></i></span></button>
      ${resume?`<button data-resume="${escape(t.id)}">Resume</button>`:''}</div>`;
  };
  menu.innerHTML = `<header><strong>Tutorials</strong><button data-close aria-label="Close Tutorials">×</button></header>
    <p>Choose a workflow to learn in the application.</p>
    <h3>This workspace</h3>${local.map(row).join('') || '<p>No workspace-specific lessons.</p>'}
    <details open><summary>All other tutorials</summary>${tours.filter(t => !local.includes(t)).map(row).join('')}</details>
    <button class="tour-path-button" data-onboarding>Choose a learning path</button>`;
  document.body.append(menu);
  button.setAttribute('aria-expanded', 'true');
  menu.onclick = event => {
    const b = event.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-close')) { closePanels(); button.focus(); }
    if (b.hasAttribute('data-onboarding')) { showWelcome(); return; }
    if (b.dataset.start) start(b.dataset.start);
    if (b.dataset.resume) start(b.dataset.resume, progress.positions[b.dataset.resume] || 0);
  };
  menu.querySelector('button').focus();
}
function showWelcome() {
  closePanels();
  welcome = document.createElement('div'); welcome.className = 'tour-welcome-backdrop';
  welcome.innerHTML = `<section class="tour-welcome" role="dialog" aria-modal="true" aria-labelledby="tour-welcome-title"><h2 id="tour-welcome-title">Welcome to StocksAI</h2><p>Learn to research markets, test strategies and assess portfolio risk in the actual workspaces.</p><div class="tour-welcome-choices"><button data-choice="beginner"><strong>Beginner</strong><span>Start with the terminal and core workflows</span></button><button data-choice="advanced"><strong>Advanced</strong><span>Build, test and validate a strategy</span></button></div><button data-skip-welcome>Skip onboarding</button></section>`;
  document.body.append(welcome);
  welcome.onclick = event => {
    const choice = event.target.closest('[data-choice]')?.dataset.choice;
    if (choice) { progress.onboarded = true; persist(); start(choice); }
    else if (event.target.closest('[data-skip-welcome]')) { progress.onboarded = true; persist(); closePanels(); }
  };
  welcome.querySelector('button').focus();
}
function mount() {
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'tour-launcher'; button.dataset.tourHelp = '';
  button.setAttribute('aria-label', 'Tutorials'); button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', 'stocksai-tutorials-panel');
  button.innerHTML = `<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 6.5C9 4.5 5.5 4.2 2.5 5.5v13c3-1.3 6.5-1 9.5 1 3-2 6.5-2.3 9.5-1v-13C18.5 4.2 15 4.5 12 6.5Z"/><path d="M12 6.5v13"/></svg><span>Tutorials</span>`;
  button.onclick = () => openMenu(button); document.body.append(button);
  document.addEventListener('pointerdown', event => {
    if (menu && !menu.contains(event.target) && !button.contains(event.target)) closePanels();
  });
  document.addEventListener('keydown', event => {
    if (welcome && event.key === 'Tab') {
      const buttons = [...welcome.querySelectorAll('button')], first = buttons[0], last = buttons.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      return;
    }
    if (event.key === 'Escape') {
      if (active) { event.preventDefault(); finish(); }
      else if (menu || welcome || notice) {
        if (welcome) { progress.onboarded = true; persist(); }
        closePanels(); trigger?.focus();
      }
    } else if (active && ['ArrowLeft', 'ArrowRight'].includes(event.key) &&
      !event.target.closest('input, textarea, select, [contenteditable]')) {
      if (event.key === 'ArrowRight' && find(active.id)?.steps[active.index]?.action && $('[data-tour-next]')?.disabled) return;
      event.preventDefault(); move(event.key === 'ArrowRight' ? 1 : -1);
    }
  });
  if (active?.id && find(active.id) && destination(find(active.id), active.index) === route) start(active.id, active.index);
  else if (active) setActive(null);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
else mount();


if(route!=='terminal'){
  import('../terminal/aureon-island/workspace-island.js').then(({mountWorkspaceIsland})=>{
    const openPanel=id=>location.assign('/terminal.html?panel='+encodeURIComponent(id));
    const island=mountWorkspaceIsland({reveal:openPanel,menu:()=>openPanel('workspace'),
      switchMode:()=>location.assign('/expert.html'),reset:()=>openPanel('reset-layout')});
    island.setExpert(false);
  });
}
