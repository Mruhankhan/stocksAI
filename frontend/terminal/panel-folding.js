import { gsap } from 'gsap';
import { icon } from '#components/icons.js';

// Fold a group, not its active tab. Panel IDs survive Dockview serialization
// even when a restored grid receives different group IDs.
export function panelFolding({maximize, options, save, touchTab}) {
  const groups=new Map();
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  function set(group, folded, savedHeight, instant=false) {
    const state=groups.get(group);
    if (!state || !group.activePanel || folded===state.folded) return;
    const header=state.element.closest('.dv-tabs-and-actions-container');
    const view=state.element.closest('.dv-groupview');
    if (!view || !header) return;
    state.animation?.kill();
    const height=group.api.height, width=group.api.width;
    const bar=header.offsetHeight+2;
    if (folded) {
      state.height=Math.max(68,savedHeight?.height||height);
      const dock=view.closest('.au-dock');
      state.width=savedHeight?.width || (dock && height>=dock.clientHeight-6 && width<dock.clientWidth-10 ? width : null);
    }
    state.folded=folded;
    state.toggle.title=folded?'Restore panel':'Collapse panel';
    state.toggle.setAttribute('aria-label',state.toggle.title);
    state.toggle.setAttribute('aria-expanded',!folded);
    view.classList.toggle('is-folding',folded);
    if (!folded) view.classList.remove('is-folded');
    const resize=value=>{
      const size={height:Math.round(value)};
      if(state.width){
        const compact=Math.min(state.width,Math.max(175,header.querySelector('.dv-active-tab')?.scrollWidth+78 || 180));
        const delta=(value-height)/(target-height || 1);
        size.width=Math.round(width+((folded?compact:state.width)-width)*delta);
      }
      group.api.setSize(size);
    };
    const target=folded?bar:state.height;
    const done=()=>{
      view.classList.toggle('is-folded',folded);
      if (!instant) save();
    };
    if(instant || motion.matches) {resize(target);done();return;}
    const tween={height};
    state.animation=gsap.to(tween,{height:target,duration:.24,ease:'power2.inOut',
      onUpdate:()=>resize(tween.height),onComplete:done});
  }
  function create(group) {
    const element=document.createElement('div');
    element.className='desk-actions';
    element.innerHTML=`<button title="Collapse panel" aria-expanded="true" aria-label="Collapse panel">${icon('close',15)}</button>
      <button title="Maximize or restore" aria-label="Maximize or restore">${icon('expand',14)}</button>`;
    const [toggle,zoom]=element.children;
    const state={element,toggle,folded:false};
    groups.set(group,state);
    const flip=()=>{
      if(group.activePanel?.api.isMaximized()) group.activePanel.api.exitMaximized?.();
      set(group,!state.folded);
    };
    toggle.onclick=flip;
    zoom.onclick=()=>{set(group,false,0,true);maximize(group.activePanel);};
    const listeners=new AbortController();
    queueMicrotask(()=>{
      const header=element.closest('.dv-tabs-and-actions-container');
      if(!header) return;
      const listen=(name,fn)=>header.addEventListener(name,fn,{capture:true,signal:listeners.signal});
      listen('pointerdown',e=>{
        const tab=e.target.closest('.dv-active-tab');
        if(tab && e.pointerType==='touch' && e.isPrimary && !e.target.closest('button,input')){
          touchTab(e,group.activePanel,tab);
        }
      });
      let restored=false;
      listen('click',e=>{
        if(!e.target.closest('.dv-tab') || e.target.closest('.dv-default-tab-action')) return;
        if(e.detail<=1) restored=state.folded;
        if(state.folded) set(group,false);
      });
      listen('dblclick',e=>{
        if(!e.target.closest('.dv-active-tab') || e.target.closest('.dv-default-tab-action')) return;
        e.preventDefault();e.stopPropagation();
        if(!restored) flip();
        restored=false;
      });
      listen('contextmenu',e=>{e.preventDefault();options(group.activePanel);});
      listen('keydown',e=>{if(e.key==='F10' && e.shiftKey){e.preventDefault();options(group.activePanel);}});
    });
    return {element,init(){},dispose(){listeners.abort();state.animation?.kill();groups.delete(group);}};
  }
  return {create, expand:group=>set(group,false,0,true),
    snapshot:()=>Array.from(groups,([g,s])=>s.folded?{id:g.activePanel?.id,height:s.height,width:s.width}:null).filter(Boolean),
    restore(entries){
      if(!Array.isArray(entries)) return;
      for(const group of groups.keys()){
        const entry=entries.find(item=>item?.id===group.activePanel?.id);
        if(Number.isFinite(entry?.height)) set(group,true,entry,true);
      }
    }};
}
