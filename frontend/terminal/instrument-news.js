import {dataset} from '#services/instrument-data.js';
import {icon} from '#components/icons.js';
import {instrumentType} from './instruments.js';
import {mountEvents} from './instrument-events.js';
import {add,button,evidence,format,image,link,localTime,notice,pct,select,tone} from './instrument-ui.js';

const topics=[['','All markets'],['equities','US equities'],['technology','Technology'],['ai','AI'],
  ['chips','Semiconductors'],['fed','Federal Reserve'],['inflation','Inflation'],['rates','Interest rates'],
  ['treasury','Treasuries'],['commodities','Commodities'],['energy','Energy'],['crypto','Crypto']];
const categories=['All categories','Breaking','Company news','Earnings','Analyst updates','M&A','Regulation','Macroeconomics','Industry'];

function words(title) {
  return new Set(title.toLowerCase().match(/[\p{L}\d]{4,}/gu)?.filter(w=>!['from','what','this','with','that','stock','after','into','more'].includes(w))||[]);
}

// Only group coverage with several shared headline terms and nearby dates.
// Retain every distinct publisher link in the expanded article.
export function groupNews(rows) {
  const groups=[];
  for(const row of rows) {
    const terms=words(row.title);
    const group=groups.find(g=>{
      if(Math.abs(Date.parse(g.primary.published)-Date.parse(row.published))>3*86400000) return false;
      const overlap=[...terms].filter(w=>g.terms.has(w)).length;
      return overlap>=3 && overlap/Math.min(terms.size,g.terms.size)>=.5;
    });
    if(group) group.related.push(row);
    else groups.push({terms,primary:row,related:[]});
  }
  return groups;
}

export function newsSelection(rows, {query='',category='All categories',sort='Latest',symbol=''}={}) {
  const search=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const score=row=>(symbol && row.ticker===symbol?(row.feedOnly||row.relatedOnly?2:5):0)+(symbol && row.title.toUpperCase().includes(symbol)?3:0)+
    (row.filing?1:0)+search.filter(w=>row.title.toLowerCase().includes(w)).length*2;
  return rows.filter(row=>{
    if(category!=='All categories' && row.category!==category) return false;
    const text=[row.title,row.ticker,row.topic,row.summary,row.publisher,row.category,...(row.related||[])].join(' ').toLowerCase();
    return search.every(w=>text.includes(w));
  }).sort((a,b)=>(sort==='Relevance'?score(b)-score(a):0)||Date.parse(b.published)-Date.parse(a.published));
}

function renderStory(parent,{primary,related}) {
  const card=add(parent,'details',null,'inst-news');
  const header=add(card,'summary');
  const meta=add(header,'small');
  const label=primary.ticker || primary.related?.[0] || primary.topic;
  if(label) add(meta,'b',label+(primary.feedOnly?' feed':primary.relatedOnly?' related':''));
  add(meta,'span',primary.category);
  if(related.length) add(meta,'span','+'+related.length+' related');
  image(header,primary.image);
  add(header,'strong',primary.title);
  const timing=primary.shared?'Shared ':primary.indexed?'Indexed ':primary.report?'Report date ':'';
  add(header,'small',primary.publisher+' · '+timing+localTime(primary.published));
  if(primary.report && Number.isFinite(primary.openInterest))
    add(header,'small','Weekly open interest · '+primary.openInterest.toLocaleString('en-US')+' contracts');
  if(primary.summary) add(card,'p',primary.summary);
  if(primary.shared) add(card,'small','Community-submitted title and sharing time. Open the publisher for the original article.');
  link(card,'Read at '+primary.publisher+' ↗',primary.url);
  for(const item of related) link(card,item.publisher+' · '+item.title+' ↗',item.url);
  add(card,'small',[primary.provider,'Retrieved '+localTime(primary.fetched)].join(' · '));
}

export function mountNews(host,{symbol='',asset='',market=false}={}) {
  const controls=add(host,'div',null,'inst-controls inst-news-controls');
  const filters={symbol};
  const search=add(controls,'input');
  search.type='search';search.placeholder='Search news';search.setAttribute('aria-label','Search news');
  const meta=add(host,'div');
  const output=add(host,'div',null,'inst-stories');
  let limit=10,revision=0,data,topic='';
  const reset=()=>{limit=10;render();};
  search.oninput=()=>{filters.query=search.value;reset();};
  const refresh=button(controls,'',()=>load(true),'Refresh news');
  refresh.innerHTML=icon('refresh',15);
  if(market || !symbol) select(controls,'Market topic',topics,'',v=>{topic=v;load(false);});
  select(controls,'News category',categories,categories[0],v=>{filters.category=v;reset();});
  select(controls,'Sort news',['Latest','Relevance'],'Latest',v=>{filters.sort=v;reset();});

  function render(){
    if(!data) return;
    output.replaceChildren();
    if(data.status!=='ok'){
      notice(output,data.status,data.status==='restricted'?'No accessible headline feed for this selection.':undefined);
      return;
    }
    const groups=groupNews(newsSelection(data.rows,filters));
    if(!groups.length) return notice(output,'empty','No matching headlines. Try another category or search.');
    for(const story of groups.slice(0,limit)) renderStory(output,story);
    if(groups.length>limit) button(output,'Show more · '+(groups.length-limit),()=>{limit+=10;render();},'Show more headlines');
  }
  async function load(force){
    const id=++revision;
    refresh.disabled=true;
    data=null;
    meta.replaceChildren();output.replaceChildren();
    notice(output,'loading');
    const current=await dataset(symbol,'news',{asset,topic,refresh:force});
    if(id!==revision) return;
    refresh.disabled=false;
    data=current;
    evidence(meta,data,(symbol || 'Market')+' · '+(data.status==='ok'?data.rows.length+(data.contextOnly?' updates':' headlines'):'Source details'));
    if(data.contextOnly){
      add(meta,'p','Direct '+data.metal+' headlines are unavailable.'+(data.rows.length?' Showing official market reports and monetary policy releases.':''));
      link(meta,'Open '+data.metal+' futures news on Yahoo Finance ↗','https://finance.yahoo.com/quote/'+encodeURIComponent(symbol)+'/news/');
    } else if(data.rows.some(row=>row.indexed)) link(meta,'Article discovery by the GDELT Project ↗','https://www.gdeltproject.org/');
    const shared=data.rows.some(row=>row.shared);
    if(shared) link(meta,'Links shared on Hacker News via Algolia ↗','https://hn.algolia.com/');
    if(symbol && !data.contextOnly && (shared || !data.rows.length || data.rows.every(row=>row.filing))){
      if(symbol==='AAPL') link(meta,'Apple Newsroom ↗','https://www.apple.com/newsroom/');
      link(meta,'Open '+symbol+' news on Yahoo Finance ↗','https://finance.yahoo.com/quote/'+encodeURIComponent(symbol)+'/news/');
    }
    reset();
  }
  load(false);
}

export function mountNewsDrawer(app,state) {
  const drawer=add(app,'aside',null,'au-news-drawer');
  drawer.hidden=true;
  drawer.id='terminal-news';
  drawer.setAttribute('aria-label','Market news and events');
  const header=add(drawer,'div',null,'inst-drawer-title');
  add(header,'strong','News & events');
  const title=add(header,'span');
  const close=button(header,'×',hide,'Close news panel');
  const nav=add(drawer,'div',null,'inst-drawer-tabs');
  const scroll=add(drawer,'div',null,'inst-drawer-body');
  const bar=app.querySelector('.au-header');
  const trigger=button(bar,'',()=>drawer.hidden?open():hide(),'Toggle news panel');
  trigger.innerHTML=icon('news');
  trigger.setAttribute('aria-controls',drawer.id); trigger.setAttribute('aria-expanded','false');
  trigger.className='inst-trigger';
  bar.querySelector('[data-desk="alerts"]')?.before(trigger);
  const tabs=['Symbol','Markets','Watchlist','Events'];
  let tab=localStorage.getItem('stocksai.news.view');
  if(!tabs.includes(tab)) tab=state.symbol?'Symbol':'Markets';
  let symbol=state.symbol, quote, watchSymbol,returnFocus;

  function fitDrawer(){
    const price=app.querySelector('.au-chart')?.getBoundingClientRect();
    const available=price?.width ? Math.floor(innerWidth-price.right)-3:0;
    drawer.style.setProperty('--news-width',available>=255 ? Math.min(410,available)+'px' : '410px');
  }
  const observer=new ResizeObserver(fitDrawer);
  observer.observe(app);
  function selectView(view){
    tab=view;
    watchSymbol=null;
    localStorage.setItem('stocksai.news.view',tab);
    paint();
  }
  const buttons=tabs.map(view=>button(nav,view,()=>selectView(view)));
  function paint(){
    if(drawer.hidden) return;
    buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(tab===tabs[i])));
    title.textContent=tab==='Symbol'?symbol||'Markets':tab==='Watchlist'?(watchSymbol||''):tab==='Events'?'Economic':'All markets';
    const host=document.createElement('div');
    host.className='inst-data';
    scroll.replaceChildren(host);scroll.scrollTop=0;
    if(tab==='Watchlist'){
      if(watchSymbol){
        button(host,'‹ Watchlist',()=>selectView('Watchlist'));
        mountNews(host,{symbol:watchSymbol,asset:instrumentType(watchSymbol,state.watchlist.get(watchSymbol))});
      } else {
        if(!state.watchlistSymbols.length) notice(host,'empty','Your terminal watchlist is empty.');
        for(const ticker of state.watchlistSymbols) {
          const row=button(host,'',()=>{watchSymbol=ticker;paint();},'Read news for '+ticker);
          row.className='inst-watch-row';
          add(row,'strong',ticker);
          const summary=state.watchlist.get(ticker);
          add(row,'span',summary?.display_name||'');
          const value=summary?.regular_market_price??summary?.current_price;
          const prior=summary?.regular_market_previous_close??summary?.previous_close;
          const change=prior>0 && Number.isFinite(value)?(value/prior-1)*100:null;
          add(row,'span',format(value)+'  '+pct(change,true),tone(change));
        }
      }
    } else if(tab==='Events') {
      const calendar=add(host,'div');
      const refresh=button(host,'Refresh calendar',()=>{
        const next=document.createElement('div');
        calendar.replaceChildren(next);
        mountEvents(next,'','',true);
      });
      host.prepend(refresh);
      mountEvents(add(calendar,'div'));
    } else if(tab==='Markets'||!symbol) mountNews(host,{market:true});
    else mountNews(host,{symbol,asset:instrumentType(symbol,quote)});
  }
  function open(view){
    if(drawer.hidden) returnFocus=document.activeElement;
    const currentChart=app.querySelector('.au-chart');
    if(currentChart) observer.observe(currentChart);
    fitDrawer();
    drawer.hidden=false;
    trigger.setAttribute('aria-expanded','true');
    if(view) selectView(view);
    else paint();
    close.focus({preventScroll:true});
  }
  function hide(){
    drawer.hidden=true;
    trigger.setAttribute('aria-expanded','false');
    returnFocus?.focus?.({preventScroll:true});
  }
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape' && !drawer.hidden && !document.querySelector('dialog[open]')) hide();
  });
  return {open,update(ticker,summary){
    const changed=symbol!==ticker;
    symbol=ticker;quote=summary;
    if(changed && tab==='Symbol') paint();
  }};
}
