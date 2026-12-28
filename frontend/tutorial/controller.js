import { resizeDrawer } from '#components/panel-edges.js';
import { driver } from 'driver.js';
import 'driver.js/dist/driver.css';
import '#components/grid-panel-resize.css';
import './tutorial.css';
import { categories, lessonPrompt, caution } from './lesson-guide.js';
import { tours } from './tours.js';

const routes = { terminal: '/terminal.html', backtest: '/backtest.html', paper: '/paper.html', portfolio: '/portfolio.html', maritime: '/maritime.html', home: '/' };
const route = ['/expert.html','/terminal'].includes(location.pathname) ? 'terminal' : Object.keys(routes).find(key => location.pathname === routes[key]) || 'home';
const KEY = 'stocksai.tutorial.v1', ACTIVE = 'stocksai.tutorial.active';
const read = (store, key, fallback) => { try { return JSON.parse(store.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (store, key, value) => { try { store.setItem(key, JSON.stringify(value)); } catch {} };
function loadProgress(){
  const saved=read(localStorage,KEY,{});
  const progress={
    completed:Array.isArray(saved.completed)?saved.completed:[],
    positions:{...saved.positions}, completedLessons:{}, lessonIds:{}, lastTour:saved.lastTour
  };
  // A count represents a contiguous prefix only in versions without Skip.
  for(const {id,steps} of tours){
    const legacy=progress.completed.includes(id)?steps.length:progress.positions[id];
    const count=saved.completedLessons?.[id] ?? legacy;
    const prefix=Number.isInteger(count)?Math.max(0,Math.min(count,steps.length)):0;
    const ids=saved.lessonIds?.[id];
    progress.lessonIds[id]=Array.isArray(ids)
      ? [...new Set(ids.filter(i=>Number.isInteger(i) && steps[i]))]
      : Array.from({length:prefix},(_,i)=>i);
    progress.completedLessons[id]=progress.lessonIds[id].length;
  }
  return progress;
}
let progress=loadProgress();
// The Terminal and its same-origin workspace frames share tutorial credit.
window.addEventListener('storage',event=>{
  if(event.key===KEY && event.storageArea===localStorage) progress=loadProgress();
});
let active = read(sessionStorage, ACTIVE, null);
let releaseDrawer, instance, menu, notice, trigger, observer, token = 0, cleanup = () => {};
const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const persist = () => write(localStorage, KEY, progress);
const setActive = value => { active = value; write(sessionStorage, ACTIVE, value); };
persist();
const find = id => tours.find(t => t.id === id);
const destination = (tour, index) => tour.steps[index]?.route || tour.routes[0];
const visible = element => {
  if (!element || !element.getClientRects().length) return false;
  const rect = element.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1 && getComputedStyle(element).visibility !== 'hidden';
};
function closePanels() {
  releaseDrawer?.(); releaseDrawer=null;
  menu?.remove(); menu = null;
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
  setActive({ id, index });
  progress.lastTour=id;
  progress.positions[id]=index;
  persist();
  const nextRoute = destination(tour, index);
  if (route !== nextRoute) {
    const owner=window.name==='aureon-workspace'?window.parent:window;
    owner.location.assign(routes[nextRoute]); return;
  }
  showStep();
}
function move(delta, skip=false) {
  if (!active) return;
  const {id,index}=active, tour=find(id), next=index+delta;
  const earned=progress.lessonIds[id];
  if(delta>0 && !skip && !earned.includes(index)) earned.push(index);
  progress.completedLessons[id]=earned.length;
  if(next>=tour.steps.length) return finish(earned.length===tour.steps.length);
  if(next>=0) start(id,next);
}
function prepare(tour, step) {
  if(route==='terminal'){
    const target=step.target;
    const panel=target.startsWith('#watchlist')?'watchlist':target.startsWith('#alert')?'alerts':
      target==='#market-overview'?'overview':
      ['#search-form','.quote-header','.timeframe-tabs','#chart-stage','#indicator-menu-toggle','#data-window','#shell-feed'].includes(target)?'chart':null;
    if(panel && !visible($('.desk-panel[data-panel="'+panel+'"]'))){
      $('.terminal-app')?.dispatchEvent(new CustomEvent('tutorial-reveal',{detail:panel}));
    }
    if(target==='#search-form' || target==='[data-shell-command]') return '.au-find';
    if(target==='#shell-rail' || target==='[data-shell-help]') return '.au-nav';
    if(target==='#shell-feed') return '.au-compact-source';
    if(target==='#backtest-toggle' && !visible($(target))) return '.au-nav a[href="/backtest.html"]';
    if(target==='.timeframe-tabs' && !visible($(target))) return 'select[aria-label="Candle interval"]';
    if(target==='#compare-form' && !visible($(target))) $('#chart-extra')?.showPopover();
  }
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
function lessonHtml(tour, step, unavailable=false) {
  const prompt=lessonPrompt(step), warning=caution(tour,step);
  const more=[step.what,step.why,step.how,step.look].filter(text=>text && text!==prompt);
  return `<div class="tour-lesson">
    ${unavailable?'<p class="tour-unavailable">Control unavailable. Skip this step or try again later.</p>':''}
    <p class="lesson-prompt">${escape(prompt)}</p>
    ${warning?'<p class="tour-unavailable">'+escape(warning)+'</p>':''}
    ${more.length?'<details><summary>Learn more</summary>'+more.map(text=>'<p>'+escape(text)+'</p>').join('')+'</details>':''}
    </div>`;
}
function lessonControls(root,tour,index,unavailable=false){
  const step=tour.steps[index], count=tour.steps.length;
  const bar=document.createElement('div');
  bar.className='tour-step-header';
  bar.innerHTML=`<span>${escape(tour.name)}</span><span>${index+1} / ${count}</span><button data-exit aria-label="Exit tutorial">×</button>
    <span class="lesson-tube"><span style="width:${100*(index+1)/count}%"></span></span>`;
  root.prepend(bar);
  bar.querySelector('[data-exit]').onclick=()=>finish();
  const controls=document.createElement('div');
  controls.className='tour-controls';
  controls.innerHTML=`<p role="status" class="tour-action-status"></p><div class="tour-control-row">
    <button data-tour-back>Back</button><button data-tour-skip>Skip</button>
    <button data-tour-next>${index===count-1?'Finish':'Next'}</button></div>`;
  root.append(controls);
  const back=controls.querySelector('[data-tour-back]'), next=controls.querySelector('[data-tour-next]');
  back.disabled=index===0;
  back.onclick=()=>move(-1);
  controls.querySelector('[data-tour-skip]').onclick=()=>move(1,true);
  next.disabled=Boolean(step.action) && !unavailable;
  next.onclick=()=>move(1);
  root.querySelector('details')?.addEventListener('toggle',()=>instance?.refresh());
  return {next,status:controls.querySelector('[role=status]')};
}
function readList(key) {
  try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; }
}
function bindAction(step, target, status, next, run) {
  const action = step.action;
  if (!action) return () => {};
  const selector = action.selector || step.target;
  const eventName = action.event || 'change';
  if(['expand','collapse'].includes(action.kind) && $('.island-toggle')?.ariaExpanded===String(action.kind==='expand')){
    next.disabled=false;
    status.textContent=action.kind==='expand'?'Island already open.':'Island already minimized.';
  }
  if (selector === '#indicator-menu-toggle' && $(selector)?.getAttribute('aria-expanded') === 'true') {
    next.disabled = false;
    status.textContent = 'Indicators is already open. Select Next to continue.';
  }
  let timers = [], finished = false;
  const listener = event => {
    if(finished) return;
    const control = event.target.closest?.(selector);
    if (!control || !control.isConnected) return;
    timers.forEach(clearTimeout); timers = [];
    if (selector === '.timeframe-tabs button' && control.getAttribute('aria-pressed') === 'true') {
      status.textContent='Choose a different interval.';
      return;
    }
    if (!['#search-form','.timeframe-tabs button'].includes(selector) &&
        !target.contains(control) && !control.contains(target)) return;
    if (eventName === 'submit' && !control.checkValidity()) return;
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
      if(kind==='expand' || kind==='collapse'){
        ok=control.ariaExpanded===String(kind==='expand');
      } else if (kind === 'watchlist-add' || (kind === 'submit' && selector === '#watchlist-add-form')) {
        ok = Boolean(symbol && !beforeWatch.includes(symbol) && readList('stocksai.watchlist').includes(symbol));
        if (!ok) status.textContent = 'Use a valid ticker that is not already in your watchlist, then add it.';
      } else if (kind === 'portfolio-add' || (kind === 'submit' && selector === '#allocation-form')) {
        ok = Boolean(portfolioSymbol && !beforePortfolio.some(x => x.symbol === portfolioSymbol) &&
          readList('stocksai.portfolio').some(x => x.symbol === portfolioSymbol));
        if (!ok) status.textContent = 'Add a valid ticker that is not already in the allocation.';
      } else if (kind === 'alert-add' || (kind === 'submit' && selector === '#alert-form')) {
        ok = readList('stocksai.alerts').length > (status.dataset.alertCount ? Number(status.dataset.alertCount) : 0);
      } else if (selector === '#search-form') {
        ok = Boolean(searched && $('#quote-symbol')?.textContent.trim() === searched);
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
        status.textContent = 'Done ✓';
        timers.push(setTimeout(()=>{if(run===token) move(1);},300));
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
    notice.innerHTML = `<h2>${escape(step.title)}</h2>${lessonHtml(tour,step,true)}`;
    document.body.append(notice);
    lessonControls(notice,tour,index,true).next.focus();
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
      const {status,next}=lessonControls(pop.wrapper,tour,index);
      cleanup = bindAction(step, target, status, next, run);
    },
    steps: [{ element: target, popover: { title: escape(step.title), description: lessonHtml(tour,step), side: 'right', align: 'center', showButtons: [] } }]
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
  const selected=local.find(t=>t.id===progress.lastTour) ||
    (route==='terminal' && find('beginner')) || local.find(t=>progress.completedLessons[t.id]<t.steps.length);
  const tube=(done,total)=>`<span class="lesson-tube" role="progressbar" aria-label="Lessons completed" aria-valuemin="0" aria-valuenow="${done}" aria-valuemax="${total}">
    <span style="width:${100*done/total}%"></span></span>`;
  const row = ({id,name,steps}) => {
    const done=progress.completedLessons[id], total=steps.length;
    const complete=done===total;
    const resume=!complete && (done>0 || Number.isInteger(progress.positions[id]));
    return `<button class="tour-menu-row" data-start="${escape(id)}" data-state="${complete?'complete':resume?'started':'new'}"
        ${selected?.id===id?'aria-current="step"':''}>
      <span class="lesson-title">${escape(name)}</span>
      ${resume?'<span class="lesson-resume">Resume</span>':''}
      <span class="lesson-level">${tube(done,total)}<span>${done} / ${total}</span>
        ${complete?'<span class="lesson-check" aria-label="Completed">✓</span>':''}</span>
    </button>`;
  };
  const scope=local.length?local:tours;
  const total=scope.reduce((n,t)=>n+t.steps.length,0);
  const done=scope.reduce((n,t)=>n+progress.completedLessons[t.id],0);
  menu.innerHTML = `<header><strong>Tutorials</strong><button data-close aria-label="Close Tutorials">×</button></header>
    <div class="lesson-summary"><span>Workspace progress</span><strong>${done} / ${total} lessons</strong>${tube(done,total)}</div>
    <div class="lesson-scroll">
      ${categories.map(([name,ids])=>{
        const group=ids.map(find);
        return `<details ${group.some(t=>local.includes(t))?'open':''}><summary>${escape(name)}</summary>${group.map(row).join('')}</details>`;
      }).join('')}
    </div>`;
  document.body.append(menu);
  releaseDrawer=resizeDrawer(menu,'tutorials');
  button.setAttribute('aria-expanded', 'true');
  menu.onclick = event => {
    const b = event.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-close')) { closePanels(); button.focus(); }
    const tour=find(b.dataset.start);
    if(tour){
      const index=tour.steps.findIndex((_,i)=>!progress.lessonIds[tour.id].includes(i));
      start(tour.id,Math.max(0,index));
    }
  };
  menu.querySelector('button').focus();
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
    if(event.target.closest('.shell-command-overlay')) return;
    if (event.key === 'Escape') {
      if (active) { event.preventDefault(); finish(); }
      else if (menu || notice) {
        closePanels(); trigger?.focus();
      }
    } else if (active && ['ArrowLeft', 'ArrowRight'].includes(event.key) &&
      !event.target.closest('input, textarea, select, [contenteditable]')) {
      if (event.key === 'ArrowRight' && !$('[data-tour-next]:enabled')) return;
      event.preventDefault(); move(event.key === 'ArrowRight' ? 1 : -1);
    }
  });
  if (active?.id && find(active.id) && destination(find(active.id), active.index) === route) start(active.id, active.index);
  else if (active) setActive(null);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
else mount();
