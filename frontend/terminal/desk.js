import { mountWorkspace } from './workspace.js';
import { historyFor,mountMarkets } from './markets.js';
import { mountInstrument } from './instrument-panel.js';
import { mountNewsDrawer } from './instrument-news.js';
import { mountResearch } from './research.js';
import { loadAllocations,mountAllocation,mountCorrelation } from '#components/allocation.js';
import { fetchSummary } from '#services/market-data.js';
import { icon } from '#components/icons.js';
import { TerminalChart } from '#components/charts/TerminalChart.js';
import './desk.css';
import './instrument.css';

const $ = selector=>document.querySelector(selector);
const part = (className,html='')=>{
  const el=document.createElement('div');
  el.className=className;
  el.innerHTML=html;
  return el;
};

export function mountDesk(state, chart, load) {
  const app=$('.terminal-app');
  app.classList.add('au-terminal');
  const main=$('.chart-workspace');
  const toolbar=$('.chart-toolbar');
  const watch=$('#watchlist-panel');
  watch.hidden=false;
  const tools=part('au-chart-tools');
  tools.id='au-chart-tools';
  toolbar.querySelectorAll('.toolbar-separator,.toolbar-spacer').forEach(el=>el.remove());
  document.querySelectorAll('.drawing-rail button, .chart-toolbar button').forEach(b=>{b.title=b.dataset.tooltip || b.getAttribute('aria-label') || b.textContent.trim();});
  const ranges=part('au-ranges');
  for(const [label,count] of [['1D',1],['5D',5],['1M',30],['3M',90],['6M',180],['1Y',365],['All',Infinity]]) {
    const button=document.createElement('button');
    button.textContent=label;
    button.title='Fit '+label+' within loaded history';
    button.onclick=()=>{
      if (!chart.candles.length) return;
      const since=chart.candles.at(-1).time-count*86400;
      const n=chart.candles.filter(c=>c.time>=since).length;
      chart.spacing=Math.min(64,Math.max(.2,(chart.plotWidth-15)/n));
      chart.followLive=true; chart.render();
      ranges.querySelectorAll('button:not([data-scale-mode])').forEach(b=>b.classList.toggle('active',b===button));
    };
    ranges.append(button);
  }
  ranges.append($('.scale-mode-menu'));
  const bottom=part('au-chart-foot');
  bottom.append(ranges,$('.replay-bar'));
  const overflow=part('au-overflow',`<button type="button" title="More chart tools" popovertarget="chart-extra" aria-label="More chart tools">${icon('more',18)}</button><div id="chart-extra" popover></div>`);
  const extras=overflow.lastChild;
  extras.append($('#compare-form'),$('#layout-toggle'),$('#orderflow-panel-toggle'),$('#levels-panel-toggle'),$('#ai-panel-toggle'),$('.workspace-status'));
  toolbar.append(tools,overflow);
  const interval = document.createElement('select');
  interval.setAttribute('aria-label','Candle interval');
  const tabs = [...toolbar.querySelectorAll('[data-interval]')];
  for (const tab of tabs) {
    interval.add(new Option(tab.textContent, tab.dataset.interval));
    tab.addEventListener('click',()=>{interval.value=tab.dataset.interval;});
  }
  interval.value=state.interval;
  interval.onchange=()=>tabs.find(tab=>tab.dataset.interval===interval.value)?.click();
  toolbar.prepend(interval);
  extras.addEventListener('click',e=>{
    if(e.target.closest('#ai-panel-toggle,#levels-panel-toggle,#orderflow-panel-toggle,#layout-toggle')) extras.hidePopover();
  });
  extras.querySelector('form').addEventListener('submit',()=>extras.hidePopover());
  const price=part('au-price');
  price.append($('.drawing-rail'),main);
  main.append(bottom);
  const center=part('au-chart');
  center.append($('.quote-header'),price);
  const quote=center.querySelector('.quote-header');
  const source = part('au-compact-source');
  const badge = center.querySelector('#data-provider');
  const syncSource = () => {
    source.textContent = badge.textContent.toLowerCase().replace(' · ', ' / ');
    source.title = [badge.textContent,badge.dataset.asOf].filter(Boolean).join(' · ');
  };
  new MutationObserver(syncSource).observe(badge,{childList:true,attributes:true});
  syncSource();
  quote.append($('#market-state'),source,quote.querySelector('#backtest-toggle'));
  const side=part('au-watch');
  side.append(watch);
  const alert=part('au-alert');
  alert.append(watch.querySelector('#alert-form'));
  const root=part('au-dock');
  const frame=part('panel-frame');
  frame.append(root);
  app.append(frame);
  const panels = {};
  function panel(id,title,node=part('au-'+id),link=false) {panels[id]={title,node,link}; return node;}
  panel('chart','Price chart',center,true);
  panel('watchlist','Watchlist',side,true);
  panel('alerts','Price alerts',alert);
  panel('overview','Market overview',$('#market-overview'),true);
  const tiles=panel('sectors','Sector heatmap',undefined,true);
  const instrument=mountInstrument(panel('instrument','Instrument',undefined,true),historyFor);
  const newsDrawer=mountNewsDrawer(app,state);
  const research=mountResearch(panel('results','Backtest results',undefined,true),historyFor);
  const allocation=panel('allocation','Allocation',part('au-weights'));
  const matrix=panel('correlation','Correlation matrix');
  let matrixView, matrixVersion=0, assetKey='';
  async function updateMatrix(symbol){
    const assets=[...new Set([symbol,...state.watchlistSymbols])].slice(0,5);
    if(assets.join(',')===assetKey) return;
    assetKey=assets.join(',');
    const version=++matrixVersion;
    if(!matrixView) matrix.textContent='Aligning daily returns…';
    const rows=await Promise.all(assets.map(async id=>[id,await historyFor(id).catch(()=>[])]));
    if(version!==matrixVersion) return;
    if(matrixView) matrixView.update(rows);
    else matrixView=mountCorrelation(matrix,new Map(rows));
  }
  const comparison=panel('compare','Second chart',part('au-secondary','<form><input aria-label="Second chart symbol" value="SPY" maxlength="12"><button>Load daily</button><span></span></form><div><canvas></canvas><div class="data-window"></div></div>'),true);
  const aux=new TerminalChart(comparison.querySelector('canvas'),comparison.querySelector('.data-window'),{spacing:7});
  const picks={chart:state.symbol,watchlist:state.symbol,instrument:state.symbol,results:state.symbol,compare:'SPY'};
  let desk;
  function selected(id,symbol) {
    if (id==='instrument') {
      updateMatrix(symbol);
      instrument.set(symbol,null);
      fetchSummary(symbol).then(data=>{if (picks.instrument===symbol) instrument.set(symbol,data);}).catch(()=>{
        if(picks.instrument===symbol) instrument.set(symbol,{meta:{freshness:'Quote unavailable'}});
      });
    }
    if (id==='results') research.run(symbol);
    if (id==='compare') {
      comparison.querySelector('input').value=symbol;
      const label=comparison.querySelector('span');
      label.textContent='Loading…';
      aux.setData([]);
      historyFor(symbol).then(bars=>{
        if (picks.compare!==symbol) return;
        label.textContent=symbol+' / Historical daily';
        aux.setData(bars,true);
      }).catch(()=>{if(picks.compare===symbol) label.textContent='History unavailable';});
    }
    if (id==='watchlist') document.querySelectorAll('[data-watch-symbol]').forEach(el=>el.classList.toggle('selected',el.dataset.watchSymbol===symbol));
  }
  function syncLabel(){
    $('#desk-link').textContent=desk.groupOf('chart')+' / '+picks.chart;
  }
  function select(from,symbol,alreadyLoading=false) {
    const group=desk.groupOf(from);
    for (const [id,p] of Object.entries(panels)) {
      if (!p.link || (id!==from && (group==='Independent' || group!==desk.groupOf(id)))) continue;
      if (picks[id]===symbol && id!==from) continue;
      picks[id]=symbol;
      if (id==='chart') {
        newsDrawer.update(symbol);
        if (!alreadyLoading) { if(desk.compact) desk.reveal('chart'); load(symbol); }
      } else selected(id,symbol);
    }
    syncLabel();
  }
  comparison.querySelector('form').onsubmit=e=>{
    e.preventDefault();
    const symbol=comparison.querySelector('input').value.toUpperCase().replace(/[^A-Z0-9.-]/g,'');
    if (symbol) select('compare',symbol);
  };
  desk=mountWorkspace(root,panels,(_,id)=>{
    if (!desk) return;
    if(id && desk.groupOf(id)!=='Independent') {
      const peer=Object.keys(picks).find(other=>other!==id && desk.groupOf(other)===desk.groupOf(id));
      if(peer) select(peer,picks[peer],peer==='chart');
    }
    syncLabel();
  });
  syncLabel();
  selected('instrument',state.symbol);
  selected('results',state.symbol);
  selected('compare','SPY');
  mountMarkets(panels.overview.node,tiles,(_,symbol)=>{
    desk.reveal('chart');
    select('chart',symbol);
  });
  mountAllocation(allocation,loadAllocations(),null);
  app.addEventListener('watchlist-change',()=>updateMatrix(picks.instrument));
  function action(key) {
    if(key==='workspace') return desk.openIsland();
    if(key==='layouts') return desk.menu();
    if(key==='chart') return desk.maximize('chart');
    if(key==='settings') {
      desk.reveal('chart');
      queueMicrotask(()=>tools.querySelector('[aria-haspopup="dialog"]')?.click());
      return;
    }
    if(key==='news') return newsDrawer.open('Symbol');
    if(key==='events') {
      desk.reveal('instrument'); instrument.select('Events');return;
    }
    if (Object.hasOwn(panels,key)) desk.reveal(key);
  }
  app.addEventListener('desk-action',event=>action(event.detail));
  app.addEventListener('tutorial-reveal',({detail})=>{
    if(Object.hasOwn(panels,detail)) desk.reveal(detail);
  });
  const requested=new URLSearchParams(location.search).get('panel');
  if (requested) action(requested);
  return {select,desk,picks,tools,
    quote(symbol,summary,meta){
      if(picks.chart===symbol) newsDrawer.update(symbol,summary);
      if(picks.instrument===symbol) instrument.set(symbol,{summary,meta});
    }
  };
}
