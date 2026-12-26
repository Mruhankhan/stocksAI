import { installWorkspacePortal } from './aureon-island/workspace-portal.js';
import { enablePanelBorders } from './panel-borders.js';
import { createDockview, themeDark } from 'dockview';
import 'dockview/dist/styles/dockview.css';
import { icon } from '#components/icons.js';
import { mountWorkspaceIsland } from './aureon-island/workspace-island.js';

const terminalPresets = {
  'Multi-Market Terminal': [['watchlist','overview','sectors'],['chart'],['instrument','correlation']],
  'AUREON Command Center': [['watchlist','overview','sectors'],['chart','results'],['instrument','allocation','correlation']],
  'Technical Research': [['watchlist','sectors'],['chart'],['instrument','results']],
  'Multi-Chart Analysis': [['watchlist','overview'],['chart','compare']],
  'Quantitative Research': [['chart','results'],['instrument','correlation']],
  'Portfolio Intelligence': [['watchlist','sectors'],['allocation','correlation'],['instrument','chart']],
  'Macro Research': [['overview','sectors'],['chart'],['correlation','instrument']],
  'Historical Replay': [['watchlist'],['chart'],['instrument']],
  'Minimal Chart': [['chart']],
  'Custom Workspace': [['chart','results']]
};
const expertName = 'AUREON Expert';
const expertPreset = [];
const colors = ['Gold','Cyan','Violet','Emerald','Independent'];
const isExpert = () => location.pathname === '/expert.html';
const mode = () => innerWidth <= 640 || (innerWidth <= 960 && innerHeight <= 500) ? 'phone' : innerWidth <= 1100 ? 'tablet' : 'desktop';
const read = key => {
  try {
    const saved=JSON.parse(localStorage.getItem(key) ?? (key.endsWith('workspace.v3') ? localStorage.getItem('stocksai.aureon.workspace.v1') : null));
    if ([1,3].includes(saved?.version) && Array.isArray(saved.layouts) && saved.layouts.length<=80) {
      const layouts=saved.layouts.filter(row=>typeof row?.name==='string' && row.name && row.layout?.grid?.root &&
        row.layout.panels && (isExpert() || Object.keys(row.layout.panels).length));
      const current={};
      for(const screen of ['desktop','tablet','phone']){
        const name=saved.current?.[screen];
        if(layouts.some(l=>l.name===name && l.mode===screen)) current[screen]=name;
      }
      return {version:3,layouts,current};
    }
  } catch { /* Rebuild from the built-in layout */ }
  return {version:3, layouts:[], current:{}};
};
export function mountWorkspace(root, panels, onLink) {
  const app = root.closest('.terminal-app');
  const parked = document.createElement('div');
  parked.hidden = true;
  app.append(parked);
  let expert = isExpert();
  const presets = {...terminalPresets};
  const storageKey = () => expert ? 'stocksai.aureon.expert.v3' : 'stocksai.aureon.workspace.v3';
  const defaultLayout = () => expert ? expertName : Object.keys(presets)[0];
  let key = storageKey(), first = defaultLayout(), store = read(key);
  let size = mode(), current = store.current?.[size] || first, loading = false, timer;
  let links = {};
  const saved = name => store.layouts.find(item => item?.name === name && item.mode === size);
  const groupOf = id => links[id] || (id === 'compare' ? 'Independent' : 'Gold');
  const dialog = document.createElement('dialog');
  dialog.className = 'desk-dialog';
  document.body.append(dialog);
  dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
  const dock = createDockview(root, {
    disableAutoResizing:true,
    theme:{...themeDark, gap:5},
    floatingGroupBounds:'boundedWithinViewport',
    createComponent({id}) {
      if (!Object.hasOwn(panels,id)) throw Error('Unknown workspace panel');
      const element = document.createElement('section');
      element.className = 'desk-panel';
      element.dataset.panel = id;
      const node = panels[id].node;
      // Keep hidden controls addressable without placing visible content on a
      // separate overlay that can retain a stale size after maximize/restore.
      let visibility;
      return {
        element,
        init({api}) {
          const sync = () => (api.isVisible ? element : parked).append(node);
          visibility = api.onDidVisibilityChange(sync);
          sync();
        },
        dispose() {
          visibility?.dispose();
          if (element.contains(node)) parked.append(node);
        }
      };
    },
    createRightHeaderActionComponent(group) {
      const element = document.createElement('div');
      element.className = 'desk-actions';
      element.innerHTML = `<button title="Close panel group" aria-label="Close panel group">${icon('close',15)}</button><button title="Maximize or restore" aria-label="Maximize or restore">${icon('expand',14)}</button>`;
      const [close, zoom] = element.children;
      close.onclick = () => {
        focus(false);
        if (dock.hasMaximizedGroup()) dock.exitMaximizedGroup();
        group.api.close();
        persist();
      };
      const listeners=new AbortController();
      queueMicrotask(()=>{
        const header=element.closest('.dv-tabs-and-actions-container');
        if(!header) return;
        const opts={capture:true,signal:listeners.signal};
        header.addEventListener('contextmenu',e=>{e.preventDefault();panelOptions(group.activePanel);},opts);
        header.addEventListener('keydown',e=>{
          if(e.shiftKey && e.key==='F10'){e.preventDefault();panelOptions(group.activePanel);}
        },opts);
        header.addEventListener('pointerdown',e=>{
          const tab=e.target.closest('.dv-active-tab');
          if(tab && e.pointerType==='touch' && e.isPrimary && !e.target.closest('button,input')){
            island.touchTab(e,group.activePanel,tab);
          }
        },opts);
      });
      zoom.onclick = () => maximize(group.activePanel);
      // Mobile Chrome may suppress the compatibility click after a pinch.
      let touch;
      zoom.addEventListener('touchstart',event=>{
        touch=event.touches.length===1 ? event.touches[0] : null;
      },{passive:true});
      zoom.addEventListener('touchend',event=>{
        const end=event.changedTouches[0];
        if (!touch || !event.cancelable || event.touches.length ||
            Math.hypot(touch.clientX-end.clientX,touch.clientY-end.clientY)>10) return;
        event.preventDefault();
        zoom.click();
      },{passive:false});
      return {element,init(){},dispose(){listeners.abort();}};
    }
  });
  const borders=enablePanelBorders(root,dock,persist);
  const focus = enabled => app.classList.toggle('desk-focus',enabled);
  const focused = () => app.classList.contains('desk-focus');
  window.addEventListener('keydown',event=>{
    if(event.key==='Escape' && focused() && !document.querySelector('dialog[open]')) focus(false);
  });
  const maximize = panel => {
    if (!panel) return;
    if (size === 'phone') {
      panel.api.setActive();
      focus(!focused());
      return;
    }
    if (panel.api.isMaximized()) dock.exitMaximizedGroup();
    else panel.api.maximize();
  };
  function add(id, referencePanel, direction, dimensions = {}) {
    return dock.addPanel({id,component:id,title:panels[id].title,renderer:'onlyWhenVisible',
      minimumWidth: size === 'phone' ? 130 : 175, minimumHeight: 68,
      ...(referencePanel ? {position:{referencePanel,direction}} : {}), ...dimensions});
  }
  function reveal(id) {
    if (dock.hasMaximizedGroup()) dock.exitMaximizedGroup();
    const panel = dock.getPanel(id) || add(id, dock.activePanel, 'within');
    panel.api.setActive();
    return panel;
  }
  function initial(name) {
    const cols = presets[name] || presets[first];
    if(!cols.length) return;
    const all = cols.flat();
    const width = root.clientWidth, height = root.clientHeight;
    if (size !== 'desktop') {
      add('chart');
      let side;
      if (size === 'tablet' && all.length > 1) {
        side = all.includes('watchlist') ? 'watchlist' : all.find(id=>id!=='chart');
        add(side,'chart','left',{initialWidth:Math.round(width*.34)});
      }
      const lower = side && height>640 && side!=='sectors' && all.includes('sectors');
      const report = side && height>790 && side!=='results' && all.includes('results');
      if (lower) add('sectors',side,'below',{initialHeight:Math.round(height*.43)});
      if (report) add('results','chart','below',{initialHeight:Math.round(height*.36)});
      for (const id of all) {
        if (dock.getPanel(id)) continue;
        const target = lower && ['overview','correlation'].includes(id) ? 'sectors'
          : side && !['results','compare'].includes(id) ? side : 'chart';
        add(id,target,'within',{inactive:true});
      }
    } else {
      const center = cols.find(col=>col.includes('chart') && col.includes('results')) || cols.find(col=>col.includes('allocation') && col.includes('correlation') && name==='Portfolio Intelligence') || cols.find(col=>col.includes('chart'));
      const main = center[0];
      add(main);
      const sizes = {watchlist:.405, overview:.258, chart:.68, instrument:.365, allocation:.255, results:.32, sectors:.33, correlation:.35};
      if(name===first && !expert) Object.assign(sizes,{watchlist:.32,overview:.31,sectors:.37,instrument:.53,correlation:.47});
      for (const col of cols) {
        const id = col[0];
        if (col !== center) {
          const left = cols.indexOf(col) < cols.indexOf(center);
          add(id,main,left ? 'left':'right',{initialWidth:Math.round(Math.max(left?236:270,width*(left?.19:.218)))});
        }
      }
      for (const col of cols) {
        if(!expert && name===first && height<710 && col.length===3){
          add(col[1],col[0],'below',{initialHeight:Math.round(height*.53)});
          add(col[2],col[1],'within',{inactive:true});
          continue;
        }
        for (let i=1;i<col.length;i++) add(col[i],col[i-1],'below');
        let total = col.reduce((sum,id)=>sum+(sizes[id]||.5),0);
        col.slice(0,-1).forEach(id=>dock.getPanel(id).api.setSize({height:Math.round((height-5*(col.length-1))*(sizes[id]||.5)/total)}));
      }
    }
    dock.getPanel('chart')?.api.setActive();
  }
  const recovery=document.createElement('section');
  recovery.className='terminal-recovery';
  recovery.hidden=true;
  recovery.innerHTML=`<div><strong>Build your workspace</strong>
    <p>Drag panels here from the island or start with the multi-market layout.</p>
    <button class="restore-terminal">Restore default terminal</button><nav aria-label="Add a panel"></nav></div>`;
  root.parentElement.append(recovery);
  recovery.querySelector('button').onclick=()=>restore(first,true);
  for(const [id,label] of Object.entries({overview:'Markets',sectors:'Heatmap',watchlist:'Watchlist',correlation:'Correlation',chart:'Price Chart',instrument:'Instrument'})){
    const chip=document.createElement('button');
    chip.textContent=label;
    chip.onclick=()=>{reveal(id);persist();};
    recovery.querySelector('nav').append(chip);
  }
  function persist() {
    if (loading) return;
    recovery.hidden=expert || dock.panels.length>0;
    island.syncPanels();
    const entry = {name:current,mode:size,links:{...links},insets:borders.snapshot(),layout:dock.toJSON()};
    store.layouts = store.layouts.filter(item => item?.name !== current || item.mode !== size);
    store.layouts.push(entry);
    store.current = {...store.current,[size]:current};
    try { localStorage.setItem(key,JSON.stringify(store)); }
    catch { document.querySelector('#desk-layout').textContent = 'Layout unsaved'; }
    return entry;
  }
  function restore(name, reset = false) {
    focus(false);
    loading = true;
    clearTimeout(timer);
    const item = !reset && saved(name);
    current = item || Object.hasOwn(presets,name) ? name : first;
    links = {};
    dock.clear();
    borders.restore(item?.insets);
    dock.layout(root.clientWidth,root.clientHeight);
    try {
      if (item) {
        const ids = Object.keys(item.layout.panels);
        if (ids.some(id=>!Object.hasOwn(panels,id)) || item.layout.popoutGroups?.length) throw Error();
        for (const id of ids) {
          if (colors.includes(item.links?.[id])) links[id] = item.links[id];
          Object.assign(item.layout.panels[id],{id,component:id,title:panels[id].title,renderer:'onlyWhenVisible'});
        }
        if(ids.length) dock.fromJSON(item.layout);
        if(!expert && !dock.panels.length) throw Error('Empty layout');
      } else initial(current);
    } catch {
      dock.clear(); borders.restore();dock.layout(root.clientWidth,root.clientHeight);
      current = first; links = {}; initial(first);
    }
    for (const {node} of Object.values(panels)) if (!root.contains(node)) parked.append(node);
    loading = false;
    document.querySelector('#desk-layout').textContent = current;
    onLink(links);
    persist();
  }
  function list(title) {
    dialog.innerHTML = `<article><header><h2></h2><button aria-label="Close">${icon('close',17)}</button></header><div class="desk-list"></div></article>`;
    dialog.querySelector('h2').textContent = title;
    dialog.querySelector('button').onclick = () => dialog.close();
    if (!dialog.open) dialog.showModal();
    const box = dialog.querySelector('.desk-list');
    return (label, action, active=false) => {
      const el = document.createElement(action ? 'button' : 'strong');
      el.textContent = label;
      if (action) el.onclick = () => { dialog.close(); action(); };
      el.classList.toggle('selected',active);
      box.append(el);
      return el;
    };
  }
  const collapsed = new WeakMap();
  function panelOptions(panel) {
    if (!panel) return;
    const id = panel.id, api = panel.api, group = api.group;
    const button = list(panels[id].title);
    button(focused() || api.isMaximized()?'Restore':'Maximize',()=>maximize(panel));
    if (size==='desktop' && api.location.type==='grid') {
      button('Float panel',()=>dock.addFloatingGroup(panel,{width:Math.min(680,root.clientWidth*.7),height:Math.min(500,root.clientHeight*.7)}));
      button(collapsed.has(group)?'Expand':'Collapse',()=>{
        if (collapsed.has(group)) { api.setSize({height:collapsed.get(group)}); collapsed.delete(group); }
        else { collapsed.set(group,group.api.height); api.setSize({height:68}); }
      });
    }
    button('Close panel',()=>{focus(false);api.close();});
    button('Manage workspace',menu);
    if (panels[id].link) {
      button('Symbol link');
      for (const color of colors) button(color,()=>{links[id]=color; onLink(links,id); persist();},groupOf(id)===color);
    }
  }
  function nameLayout(rename=false, imported=null) {
    const name = prompt('Workspace name',current+' copy')?.trim().slice(0,52);
    if (!name) return;
    if (saved(name) || Object.hasOwn(presets,name)) return alert('Choose a different workspace name.');
    if (imported) {store.layouts.push({...imported,name,mode:size});restore(name);return;}
    if (rename) store.layouts = store.layouts.filter(item=>item!==saved(current));
    current = name;
    document.querySelector('#desk-layout').textContent = current;
    persist();
  }
  function menu() {
    const button = list('Workspaces');
    button('Panels');
    for (const [id,panel] of Object.entries(panels)) button((dock.getPanel(id)?'Show ':'Add ')+panel.title,()=>reveal(id));
    button('Layouts');
    for (const name of new Set([...Object.keys(presets),...store.layouts.filter(item=>item?.mode===size).map(item=>item.name)])) {
      button(name,()=>{persist();restore(name);},name===current);
    }
    button('Maritime Intelligence',()=>location.assign('/maritime.html'));
    button('Manage');
    button('Save layout',persist);
    button('Duplicate layout',()=>nameLayout());
    if (!Object.hasOwn(presets,current)) {
      button('Rename layout',()=>nameLayout(true));
      button('Delete layout',()=>{
        if (confirm('Delete this saved layout?')) {
          store.layouts=store.layouts.filter(item=>item!==saved(current)); restore(first);
        }
      });
    }
    button('Reset to template',()=>{if (confirm('Reset this layout to its original arrangement?')) restore(current,true);});
    button('Export layout',()=>{
      const file = new Blob([JSON.stringify({version:1,...persist()})],{type:'application/json'});
      const link = document.createElement('a');
      link.href = URL.createObjectURL(file); link.download='aureon-layout.json'; link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),500);
    });
    button('Import layout',()=>{
      const input = document.createElement('input');
      input.type='file'; input.accept='.json';
      input.onchange = async () => {
        try {
          if (!input.files[0] || input.files[0].size>200000) throw Error();
          const data = JSON.parse(await input.files[0].text());
          if (data.version!==1 || data.mode!==size || !data.layout.grid?.root || data.layout.popoutGroups?.length ||
              !Object.keys(data.layout.panels).every(id=>Object.hasOwn(panels,id))) throw Error();
          nameLayout(false,data);
        } catch { alert('Choose a valid AUREON layout exported for this screen size.'); }
      };
      input.click();
    });
  }
  const standardTitle = document.title;
  const island = mountWorkspaceIsland({
    panels, dock, root,
    reveal(id){portal.terminal();reveal(id);},
    menu(){portal.terminal();menu();},
    place(id,slot,existing){
      portal.terminal();
      if(dock.getPanel(id) !== existing) return false;
      if(dock.hasMaximizedGroup()) dock.exitMaximizedGroup();
      if(slot.reset) {
        borders.restore();
        dock.layout(root.clientWidth,root.clientHeight);
      }
      const {zone,width,height,x,y}=slot;
      if(existing && zone==='float') dock.addFloatingGroup(existing,{width,height,x,y});
      else if(zone==='float') add(id,null,null,{floating:{width,height,x,y}});
      else if(zone==='center') reveal(id);
      else add(id,null,null,{position:{direction:zone},initialWidth:width,initialHeight:height});
      persist();
      return true;
    },
    switchMode(enabled) {
      portal.leave();
      history.pushState(null,'',(enabled ? '/expert.html' : '/terminal.html')+location.search+location.hash);
      syncMode();
    }
  });
  const portal=installWorkspacePortal(island);
  function syncMode() {
    if (expert !== isExpert()) {
      persist();
      expert = isExpert();
      key = storageKey();
      first = defaultLayout();
      store = read(key);
      current = store.current?.[size] || first;
    }
    if (expert) presets[expertName] = expertPreset;
    else delete presets[expertName];
    document.title = expert ? 'stocksAI AUREON EXPERT' : standardTitle;
    document.body.classList.toggle('expert-workspace',expert);
    island.setExpert(expert);
    restore(current);
  }
  syncMode();
  function returnToWorkspace(){
    if(!portal.active() && expert !== isExpert()) syncMode();
  }
  window.addEventListener('popstate',returnToWorkspace);
  window.addEventListener('workspace-return',returnToWorkspace);
  dock.onDidRemovePanel(()=>focus(false));
  dock.onDidMovePanel(()=>{
    if(!loading) root.dispatchEvent(new Event('workspace-panel-moved',{bubbles:true}));
  });
  dock.onDidLayoutChange(()=>{
    if (loading) return;
    clearTimeout(timer);
    timer=setTimeout(persist,180);
  });
  const resize = () => {
    if (size !== mode()) {
      persist(); size=mode(); restore(store.current?.[size] || first);
    }
  };
  window.addEventListener('resize',resize);
  window.addEventListener('pagehide',persist);
  app.dispatchEvent(new CustomEvent('desk-commands',{detail:[
    {group:'Panels',label:'Open AUREON Island',run:island.open},
    ...Object.entries(panels).map(([id,p])=>({group:'Panels',label:'Show '+p.title,run:()=>reveal(id)})),
    ...Object.keys(terminalPresets).map(name=>({group:'Layouts',label:name,run:()=>restore(name)})),
    {group:'Layouts',label:'Save layout',run:persist}
  ]}));
  return {menu,openIsland:island.open,reveal,groupOf,maximize:id=>maximize(dock.getPanel(id) || reveal(id)),
    get name(){return current;}, get compact(){return size==='phone';}};
}
