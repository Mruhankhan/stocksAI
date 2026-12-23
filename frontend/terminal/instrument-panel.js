import {dataset} from '#services/instrument-data.js';
import {instrumentType} from './instruments.js';
import {mountOverview} from './instrument-overview.js';
import {mountNews} from './instrument-news.js';
import {mountEvents} from './instrument-events.js';
import {mountFundamentals} from './instrument-fundamentals.js';
import {add,button,notice} from './instrument-ui.js';

export function mountInstrument(root,historyFor) {
  let tab='Overview',ctx={},updateQuote,rendered='';
  const tabs=add(root,'div',null,'instrument-tabs');
  const panel=add(root,'section');
  const buttons=['Overview','News','Fundamentals','Events'].map(name=>button(tabs,name,()=>select(name)));
  function select(name) {
    if(!buttons.some(b=>b.textContent===name)) return;
    tab=name;
    render();
  }
  function render(){
    const {symbol,asset}=ctx;
    const key=[symbol,asset,tab].join('/');
    if(key===rendered) {
      updateQuote?.();
      return;
    }
    rendered=key;
    updateQuote=null;
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.textContent===tab)));
    const host=document.createElement('div');
    host.className='inst-data';
    // Requests close over this detached-on-switch subtree. Late results cannot
    // replace the active symbol, reset filters or overwrite another tab.
    panel.replaceChildren(host);
    root.scrollTop=0;
    if(root.parentElement) root.parentElement.scrollTop=0;
    if(asset==='unknown') {
      notice(host,'loading','Loading instrument…');
      return;
    }
    if(tab!=='Overview') add(host,'div',symbol+' · '+tab,'inst-label');
    if(tab==='Overview') updateQuote=mountOverview(host,ctx,historyFor);
    if(tab==='News') mountNews(host,ctx);
    if(tab==='Fundamentals') mountFundamentals(host,ctx);
    if(tab==='Events') mountEvents(host,symbol,asset);
  }
  function set(symbol,data){
    if(!symbol) return;
    if(symbol!==ctx.symbol) ctx={symbol,asset:instrumentType(symbol)};
    const current=ctx;
    if(data){
      if(data.summary) ctx.quote={...ctx.quote,...data.summary};
      ctx.meta=data.meta;
      const type=instrumentType(symbol,ctx.quote);
      if(type!=='unknown') ctx.asset=type;
      if(ctx.asset==='unknown' && !ctx.checking){
        ctx.checking=true;
        dataset(symbol,'identity').then(response=>{
          if(ctx!==current || ctx.asset!=='unknown') return;
          const match=response.rows[0];
          const type=instrumentType(symbol,{instrument_type:match?.quoteType});
          ctx.asset=type==='unknown'?'other':type;
          render();
        });
      }
    }
    render();
  }
  return {select,set};
}
