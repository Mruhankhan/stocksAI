import { driver } from 'driver.js';
import 'driver.js/dist/driver.css';
import './tutorial.css';
import { tours } from './tours.js';

const KEY = 'stocksai.tutorial.v1';
const ACTIVE = 'stocksai.tutorial.active';
const routes = { terminal: '/terminal.html', backtest: '/backtest.html', portfolio: '/portfolio.html', maritime: '/maritime.html', home: '/' };
const route = Object.keys(routes).find(k => location.pathname === routes[k]) || 'home';
const read = (storage, key, fallback) => { try { return JSON.parse(storage.getItem(key)) ?? fallback; } catch { return fallback; } };
const save = (storage, key, value) => { try { storage.setItem(key, JSON.stringify(value)); } catch {} };
const progress = read(localStorage, KEY, { onboarded: false, completed: [], positions: {} });
let active = read(sessionStorage, ACTIVE, null);
let instance, menu, welcome, notice, lastFocus, token = 0, detach = () => {};
const persist = () => save(localStorage, KEY, progress);
const setActive = value => { active = value; save(sessionStorage, ACTIVE, value); };
const escape = s => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const findTour = id => tours.find(t => t.id === id);
const currentRoute = tour => tour.routes[0];
const stepRoute = (tour, index) => tour.steps[index]?.route || currentRoute(tour);
function closePanels() {
  menu?.remove(); menu = null;
  welcome?.remove(); welcome = null;
  notice?.remove(); notice = null;
  document.querySelector('[data-tour-help]')?.setAttribute('aria-expanded', 'false');
}
function finish(completed = false) {
  token++; detach(); detach = () => {}; closePanels();
  const id = active?.id;
  if (completed && id) {
    if (!progress.completed.includes(id)) progress.completed.push(id);
    delete progress.positions[id];
  }
  if (id === 'beginner' || id === 'advanced') progress.onboarded = true;
  persist(); setActive(null);
  const old = instance; instance = null; old?.destroy();
  lastFocus?.focus?.();
}
function start(id, index = 0) {
  const tour = findTour(id);
  if (!tour) return;
  closePanels();
  if (active?.id !== id || route !== stepRoute(tour, index)) {
    const old = instance; instance = null; old?.destroy();
  }
  detach();
  setActive({ id, index });
  progress.positions[id] = index; persist();
  const destination = stepRoute(tour, index);
  if (route !== destination) { location.assign(routes[destination]); return; }
  showStep();
}
async function showStep() {
  const run = ++token;
  detach(); detach = () => {};
  const tour = findTour(active?.id);
  if (!tour) return finish();
  const index = active.index, step = tour.steps[index];
  if (!step) return finish(true);
  if (step.openTab) document.querySelector(step.target)?.click();
  if (step.target === '#ema9-toggle' && document.querySelector('#indicator-panel')?.hidden) {
    document.querySelector('#indicator-menu-toggle')?.click();
  }
  if (tour.id === 'navigation' && index > 0 && matchMedia('(max-width: 1000px)').matches &&
      !document.querySelector('#shell-rail')?.classList.contains('is-open')) {
    document.querySelector('.shell-menu-button')?.click();
  }
  // The watchlist lives in a collapsible terminal panel.
  if (['#watchlist-add-form', '#alert-form'].includes(step.target)) {
    const target = document.querySelector(step.target);
    if (!target || !target.getClientRects().length) document.querySelector('[data-shell-action="watchlist"]')?.click();
  }
  const id = /^#([a-zA-Z0-9_-]+)$/.exec(step.target)?.[1];
  const selector = step.target === '#shell-rail' && matchMedia('(max-width: 1000px)').matches
    ? '.shell-menu-button'
    : id && document.querySelector(`[data-tour="${id}"]`) ? `[data-tour="${id}"]` : step.target;
  let el;
  for (let n = 0; n < 35 && run === token; n++) {
    el = document.querySelector(selector);
    if (el?.getClientRects().length) break;
    await new Promise(r => setTimeout(r, 100));
  }
  if (run !== token) return;
  if (!el?.getClientRects().length) {
    const old = instance; instance = null; old?.destroy();
    notice = document.createElement('section');
    notice.className = 'tour-menu'; notice.setAttribute('role', 'dialog');
    notice.innerHTML = `<header><strong>Feature unavailable</strong></header><p>This control is currently hidden or unavailable. You can continue to the next step.</p><div class="tour-extra"><button data-back>Back</button><button data-next>Continue</button><button data-exit>Exit tutorial</button></div>`;
    document.body.append(notice);
    notice.querySelector('[data-back]').onclick = () => index ? move(-1) : finish();
    notice.querySelector('[data-next]').onclick = () => index + 1 < tour.steps.length ? move(1) : finish();
    notice.querySelector('[data-exit]').onclick = () => finish();
    return;
  }
  if (!el.dataset.tour) el.dataset.tour = step.target.replace(/[^a-zA-Z0-9_-]/g, '');
  el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  let done = false;
  if (step.event) {
    const handler = event => {
      if (el === event.target || el.contains(event.target)) {
        if (event.type === 'submit' && !el.checkValidity()) return;
        done = true;
        const status = document.querySelector('.tour-action-status');
        if (status) status.textContent = 'Action detected. Press Next to continue.';
        const next = document.querySelector('[data-tour-next]');
        if (next) next.disabled = false;
      }
    };
    document.addEventListener(step.event, handler, true);
    detach = () => document.removeEventListener(step.event, handler, true);
  }
  const config = {
    animate: true, smoothScroll: true, overlayOpacity: 0.8, stagePadding: 5, stageRadius: 9,
    allowClose: true, allowKeyboardControl: false, disableActiveInteraction: false,
    popoverClass: 'stocks-tour-popover', showProgress: false,
    onCloseClick: () => finish(),
    onDoneClick: () => move(1),
    onDestroyed: () => {},
    onPopoverRender: pop => {
      const root = pop.wrapper;
      const status = document.createElement('p');
      status.className = 'tour-action-status';
      if (step.event) {
        status.textContent = done ? 'Action detected. Press Next to continue.' : 'Try this action, then press Next, or skip the exercise.';
        pop.description.parentElement.append(status);
      }
      const controls = document.createElement('div');
      controls.className = 'tour-controls';
      controls.innerHTML = `<div class="tour-control-row"><span class="tour-count">${index + 1} of ${tour.steps.length}</span><button type="button" data-tour-back>Back</button><button type="button" data-tour-next>${index === tour.steps.length - 1 ? 'Finish tutorial' : 'Next'}</button></div><div class="tour-extra"><button type="button" data-exit>Exit tutorial</button>${step.event ? '<button type="button" data-skip>Skip exercise</button>' : ''}</div>`;
      root.append(controls);
      controls.querySelector('[data-exit]').onclick = () => finish();
      controls.querySelector('[data-skip]')?.addEventListener('click', () => move(1));
      controls.querySelector('[data-tour-back]').disabled = index === 0;
      controls.querySelector('[data-tour-back]').onclick = () => move(-1);
      controls.querySelector('[data-tour-next]').disabled = Boolean(step.event);
      controls.querySelector('[data-tour-next]').onclick = () => move(1);
    },
    onNextClick: () => move(1),
    onPrevClick: () => move(-1),
    steps: [{ element: el, popover: {
      title: escape(step.title), description: escape(step.description),
      side: 'right', align: 'center',
      showButtons: ['previous', 'next', 'close'],
      prevBtnText: 'Back', nextBtnText: index === tour.steps.length - 1 ? 'Finish tutorial' : 'Next',
      onPopoverRender: undefined
    } }]
  };
  // Keep the existing overlay between targets so Driver can animate the stage.
  if (instance) {
    instance.setConfig(config);
    instance.highlight(config.steps[0]);
  } else {
    instance = driver(config);
    instance.drive();
  }
}
function move(delta) {
  if (!active) return;
  const tour = findTour(active.id);
  const index = active.index + delta;
  if (index >= tour.steps.length) return finish(true);
  if (index < 0) return;
  start(active.id, index);
}
function openMenu() {
  if (menu) { closePanels(); return; }
  closePanels();
  menu = document.createElement('section');
  menu.className = 'tour-menu'; menu.setAttribute('aria-label', 'Help Center');
  if (document.querySelector('[data-tour-help]')?.classList.contains('tour-help-floating')) menu.classList.add('tour-menu-floating');
  const local = tours.filter(t => t.routes.includes(route));
  const list = items => items.map(t => `<div class="tour-menu-row"><button data-start="${t.id}">${escape(t.name)}${progress.completed.includes(t.id) ? ' · Restart' : ''}</button>${Number.isInteger(progress.positions[t.id]) ? `<button data-resume="${t.id}">Resume</button>` : ''}</div>`).join('');
  menu.innerHTML = `<header><strong>Help Center</strong><button data-close aria-label="Close Help Center">×</button></header><p>In this workspace</p>${local.length ? list(local) : '<p>Choose a tour below.</p>'}<details><summary>All tutorials</summary>${list(tours.filter(t => !local.includes(t)))}</details><button data-shortcuts>Keyboard shortcuts</button>`;
  document.body.append(menu);
  document.querySelector('[data-tour-help]')?.setAttribute('aria-expanded', 'true');
  menu.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-close')) closePanels();
    if (b.dataset.start) start(b.dataset.start);
    if (b.dataset.resume) start(b.dataset.resume, progress.positions[b.dataset.resume] || 0);
    if (b.hasAttribute('data-shortcuts')) {
      closePanels();
      const shortcut = document.querySelector('[data-shell-help]');
      if (shortcut) shortcut.click();
      else {
        notice = document.createElement('section'); notice.className = 'tour-menu tour-menu-floating';
        notice.setAttribute('role', 'dialog'); notice.setAttribute('aria-label', 'Keyboard shortcuts');
        notice.innerHTML = '<header><strong>Keyboard shortcuts</strong><button data-close>Close</button></header><p>In the Terminal, Ctrl or Command + K opens the command palette. Use G then T, P, M or H to navigate workspaces.</p><p>In Backtesting, Alt + 1 through 8 switches research tabs.</p>';
        document.body.append(notice); notice.querySelector('button').onclick = closePanels; notice.querySelector('button').focus();
      }
    }
  };
  menu.querySelector('button')?.focus();
}
function showWelcome() {
  closePanels();
  welcome = document.createElement('div'); welcome.className = 'tour-welcome-backdrop';
  welcome.innerHTML = `<section class="tour-welcome" role="dialog" aria-modal="true" aria-labelledby="tour-welcome-title"><h2 id="tour-welcome-title">Welcome to StocksAI</h2><p>Research markets, test strategies and assess portfolio risk in one workspace.</p><div class="tour-welcome-choices"><button data-choice="beginner"><strong>Beginner</strong><span>Learn the essential workflows</span></button><button data-choice="advanced"><strong>Advanced</strong><span>Explore quantitative research</span></button></div><button data-skip-welcome>Skip onboarding</button></section>`;
  document.body.append(welcome);
  welcome.onclick = e => {
    const choice = e.target.closest('[data-choice]')?.dataset.choice;
    if (choice) { progress.onboarded = true; persist(); start(choice); }
    else if (e.target.closest('[data-skip-welcome]')) { progress.onboarded = true; persist(); closePanels(); }
  };
  welcome.querySelector('button')?.focus();
}
function mount() {
  const button = document.createElement('button');
  button.type = 'button'; button.dataset.tourHelp = ''; button.className = 'tour-help';
  button.setAttribute('aria-label', 'Help Center'); button.setAttribute('aria-expanded', 'false');
  button.innerHTML = '<span aria-hidden="true">?</span><span class="tour-help-label">Help Center</span>';
  const foot = document.querySelector('.shell-rail-foot');
  const mobile = matchMedia('(max-width: 1000px)');
  const placeHelp = () => {
    if (foot && !mobile.matches) {
      button.classList.remove('tour-help-floating'); foot.prepend(button);
    } else {
      button.classList.add('tour-help-floating'); document.body.append(button);
    }
  };
  placeHelp(); mobile.addEventListener('change', placeHelp);
  button.onclick = () => { lastFocus = button; openMenu(); };
  document.addEventListener('keydown', e => {
    if (welcome && e.key === 'Tab') {
      const buttons = [...welcome.querySelectorAll('button')];
      const first = buttons[0], last = buttons.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      return;
    }
    if (e.key === 'Escape') {
      if (active) { e.preventDefault(); finish(); }
      else if (menu || welcome || notice) {
        if (welcome) { progress.onboarded = true; persist(); }
        closePanels(); button.focus();
      }
    } else if (active && ['ArrowLeft', 'ArrowRight'].includes(e.key) && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) {
      e.preventDefault(); move(e.key === 'ArrowRight' ? 1 : -1);
    }
  });
  if (active?.id && findTour(active.id) && stepRoute(findTour(active.id), active.index) === route) start(active.id, active.index);
  else if (active) setActive(null);
  else if (!progress.onboarded) showWelcome();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
else mount();
