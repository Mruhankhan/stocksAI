// Keep the live Terminal, its chart state and the island in the host document.
// Only the independent multi-page workspaces change inside this route outlet.
const pages=new Set(['/backtest.html','/paper.html','/portfolio.html','/maritime.html']);
export function installWorkspacePortal(island){
  const host=document.querySelector('#app');
  let outlet,observer;
  function removeOutlet(){
    observer?.disconnect();
    outlet?.remove();
    outlet=null;
    host.inert=false;
    host.style.visibility='';
    document.body.classList.remove('auxiliary-modal');
  }
  function show(path){
    removeOutlet();
    if(!pages.has(path)) return;
    const frame=document.createElement('iframe');
    outlet=frame;
    frame.className='workspace-route';
    frame.name='aureon-workspace';
    frame.title='StocksAI workspace';
    let attached;
    function attachNavigation(){
      if(outlet!==frame) return;
      const doc=frame.contentDocument;
      if(!doc || doc===attached) return;
      attached=doc;
      observer?.disconnect();
      document.title=doc.title;
      doc.addEventListener('click',navigate,true);
      doc.addEventListener('workspace-route',command);
      doc.addEventListener('keydown',shortcut,true);
      const sync=()=>document.body.classList.toggle('auxiliary-modal',
        !!doc.querySelector('dialog[open],.shell-command-overlay:not([hidden]),.tour-menu,.driver-overlay'));
      observer=new MutationObserver(sync);
      observer.observe(doc.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','open']});
      sync();
    }
    frame.addEventListener('workspace-ready',attachNavigation);
    frame.addEventListener('load',attachNavigation);
    frame.src=path+location.search+location.hash;
    host.inert=true;host.style.visibility='hidden';
    document.body.append(frame);
  }
  const homeTitle=document.title;
  function route(path,push=true){
    if(push) history.pushState(null,'',path);
    show(location.pathname);
    if(!outlet) {
      document.title=homeTitle;
      if(push) window.dispatchEvent(new Event('workspace-return'));
    }
  }
  function command(e){
    const url=new URL(e.detail,location.href);
    if(url.origin!==location.origin || !(pages.has(url.pathname) || url.pathname==='/terminal.html')) return;
    e.preventDefault();
    route(url.pathname+url.search+url.hash);
  }
  function navigate(e){
    if(e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button!==0) return;
    const el=e.target.closest('a,[data-desk]');
    if(!el) return;
    const action=el.dataset.desk;
    if(action==='workspace'){
      e.preventDefault();e.stopImmediatePropagation();island.open();return;
    }
    if(action && action!=='search' && outlet){
      e.preventDefault();e.stopImmediatePropagation();
      route('/terminal.html');
      document.querySelector('.terminal-app').dispatchEvent(new CustomEvent('desk-action',{detail:action}));
      return;
    }
    if(!el.href || el.target || el.hasAttribute('download')) return;
    const url=new URL(el.href);
    if(url.origin!==location.origin) return;
    if(pages.has(url.pathname) || url.pathname==='/terminal.html'){
      e.preventDefault();e.stopImmediatePropagation();
      if(location.pathname!==url.pathname) route(url.pathname+url.search+url.hash);
      if(url.pathname==='/terminal.html' && url.searchParams.has('symbol')){
        const input=document.querySelector('#symbol-input');
        input.value=url.searchParams.get('symbol');
        document.querySelector('#search-form').requestSubmit();
      }
    } else if(outlet && url.pathname==='/'){
      e.preventDefault();location.assign(url.href);
    }
  }
  function shortcut(e){
    if(e.altKey && e.code==='KeyI'){
      e.preventDefault();island.open();
    }
  }
  document.addEventListener('workspace-route',command);
  document.addEventListener('click',navigate,true);
  document.addEventListener('keydown',shortcut,true);
  window.addEventListener('popstate',()=>route(location.pathname,false));
  return {
    active:()=>!!outlet,
    terminal(){if(outlet) route('/terminal.html');},
    leave:removeOutlet
  };
}
