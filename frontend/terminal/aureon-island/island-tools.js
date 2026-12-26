export const tools={
  market:['Market','trend','/terminal.html'], backtest:['Backtesting','replay','/backtest.html'],
  portfolio:['Portfolio','portfolio','/portfolio.html'], maritime:['Maritime','globe','/maritime.html'],
  news:['News','news'], events:['Calendar','calendar'], workspace:['Layouts','layers'],
  settings:['Settings','settings'], home:['Home','trend','/'],
  connection:['Connection','trend',null,['shell-connection','shell-feed','shell-market']],
  clock:['Market time','calendar',null,['shell-freshness','shell-clock']],
  layout:['Workspace','layers',null,['desk-layout']],
  symbol:['Linked symbol','candle',null,['desk-link']], version:['Version','list',null,['shell-version']]
};
export function runTool(id){
  const href=tools[id]?.[2];
  const action=id==='layout'?'workspace':id;
  if(href) return location.assign(href);
  const app=document.querySelector('.terminal-app');
  if(!app) return location.assign('/terminal.html?panel='+encodeURIComponent(action));
  app.dispatchEvent(new CustomEvent('desk-action',{detail:action}));
}

export function toolLabel(id,el){
  const ids=tools[id]?.[3];
  if(!ids) return;
  const fields=ids.map(key=>document.getElementById(key)).filter(Boolean);
  const update=()=>{
    const text=fields.map(field=>field.textContent.trim()).filter(Boolean).join(' · ');
    el.textContent=text || tools[id][0];
    el.title=el.textContent;
  };
  const observer=new MutationObserver(update);
  for(const field of fields) observer.observe(field,{subtree:true,childList:true,characterData:true});
  update();
}

export function addIslandTools(panels){
  for(const [id,[title,,,fields]] of Object.entries(tools)){
    const node=document.createElement('div');
    node.className='island-tool-panel';
    const control=document.createElement(fields && id!=='layout'?'span':'button');
    control.textContent=title;
    control.onclick=()=>runTool(id);
    toolLabel(id,control);
    node.append(control);
    panels[id]={title,node};
  }
}
