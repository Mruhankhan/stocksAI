import { goldDrops } from './gold-drops.js';
import { islandGestures,touchParking } from './island-gestures.js';
import { gsap } from 'gsap';
import { icon } from '#components/icons.js';
import { goldenTerrain } from './golden-terrain.js';
import { enterExpert } from './expert-transition.js';
import './workspace-island.css';

function mark() {
  return `<svg aria-hidden="true" viewBox="0 0 34 34"><path fill="white" d="M2 30V19l8-3v14zM24 30V5l8-3v28z"/><path fill="#f5c451" d="M13 30V11l8-3v22z"/></svg>`;
}

export function mountWorkspaceIsland({panels,dock,reveal,menu,switchMode,root,place}) {
  let viewport=root || document.querySelector('#app');
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const island=document.createElement('aside');
  island.className='workspace-island';
  island.setAttribute('aria-label','AUREON workspace');
  island.innerHTML=`<button class="island-toggle" aria-label="Manage workspaces" aria-expanded="false" aria-controls="island-content">${mark()}</button>
    <div id="island-content" inert>
      <div class="island-heading"><strong>Workspace</strong>
        <button title="Manage layouts" aria-label="Manage layouts">${icon('layers',17)}</button>
        <button title="Minimize island" aria-label="Minimize island">${icon('close',16)}</button>
      </div>
      <div class="island-shortcuts"></div>
      <div class="expert-track">
        <canvas aria-hidden="true"></canvas><span>AUREON EXPERT</span>
        <div class="expert-grip" tabindex="0" role="slider" aria-label="Activate AUREON Expert" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">${mark()}</div>
      </div>
      <button class="island-return">Return to Terminal</button>
    </div>`;
  document.body.append(island);
  const [toggle,content]=island.children;
  const [heading,grid,track,back]=content.children;
  const [canvas,hint,handle]=track.children;
  const drops=goldDrops(handle,motion);
  const stateKey='stocksai.aureon.island.v1';
  function readState(){
    try {return JSON.parse(localStorage.getItem(stateKey)) || {};} catch {return {};}
  }
  const draw=goldenTerrain(canvas,true);
  let expanded=false, expert=false, busy=false, pointer=null, progress=0, startX, width;
  let raf,last=0,dragPanel;
  const names={chart:'Chart',watchlist:'Watchlist',alerts:'Alerts',overview:'Markets',sectors:'Sectors',
    instrument:'Instrument',results:'Backtest',allocation:'Allocation',correlation:'Correlation',compare:'Compare'};
  const glyphs=['candle','list','bell','trend','layers','news','replay','portfolio','layers','chart'];
  Object.keys(names).forEach((id,i)=>{
    const button=document.createElement('button');
    button.title=panels?.[id]?.title || names[id];
    button.dataset.panelId=id;
    button.innerHTML=icon(glyphs[i],15)+names[id];
    button.onclick=()=>{reveal(id);syncPanels();};
    grid.append(button);
  });
  const settle=islandGestures({island,toggle,expand,root,place,motion,dragging:()=>dragPanel});
  function animate(time=0) {
    if (!expanded || expert || document.hidden || busy) return;
    if (!time || time-last>=32) {draw(time/1000); last=time;}
    if (!motion.matches) raf=requestAnimationFrame(animate);
  }
  function refresh() {
    cancelAnimationFrame(raf);

    animate();
  }
  document.addEventListener('visibilitychange',refresh);
  motion.addEventListener('change',refresh);
  function position(value) {
    progress=Math.max(0,Math.min(1,value));
    const active=document.querySelector('.workspace-route') || root || document.querySelector('#app');
    if(active!==viewport) viewport?.classList.remove('island-tension');
    viewport=active;
    drops(progress);
    if(viewport && !motion.matches){
      const energy=Math.max(0,(progress-.25)/.75)**1.65;
      viewport.classList.toggle('island-tension',energy>0);
      viewport.style.setProperty('--tension',energy);
      viewport.style.setProperty('--tremor',(135-energy*65)+'ms');
    }
    gsap.set(handle,{x:progress*width,rotation:360*progress});
    hint.style.opacity=1-progress*.7;
    handle.setAttribute('aria-valuenow',Math.floor(progress*100));
  }
  function reset() {
    drops(0);
    viewport?.classList.remove('island-tension');
    pointer=null;
    progress=0;
    handle.setAttribute('aria-valuenow',0);
    gsap.to(handle,{x:0,rotation:0,duration:motion.matches?0:.48,ease:'back.out(1.35)',overwrite:true});
    gsap.to(hint,{opacity:1,duration:motion.matches?0:.25,overwrite:true});
  }
  function syncPanels(){
    let changed=false;
    for(const button of grid.children){
      const hidden=!!dock?.getPanel(button.dataset.panelId);
      if(hidden!==button.hidden){button.hidden=hidden;changed=true;}
    }
    grid.hidden=![...grid.children].some(button=>!button.hidden);
    if(changed && expanded && !busy) expand(true);
  }
  function expand(open, switching=false) {
    if (busy && !switching) return;
    expanded=open;
    toggle.setAttribute('aria-expanded',open);
    content.inert=!open;
    if(!open) reset();
    try{localStorage.setItem(stateKey,JSON.stringify({expanded:open,visible:true}));}catch{ /* session only */ }
    const duration=motion.matches ? 0 : open ? .53 : .34;
    gsap.to(island,{width:open?content.offsetWidth:52,height:open?content.offsetHeight:46,
      duration,ease:open?'back.out(1.18)':'power3.inOut',overwrite:true});
    gsap.to(content,{autoAlpha:open?1:0,y:open?0:12,duration:duration*.6,overwrite:true});
    refresh();
  }
  toggle.onclick=()=>expand(!expanded);
  heading.children[1].onclick=menu;
  heading.lastElementChild.onclick=()=>{expand(false);toggle.focus();};
  back.onclick=()=>switchMode(false);
  window.addEventListener('keydown',e=>{
    if(e.key==='Escape' && expanded && island.contains(document.activeElement) && !busy) {expand(false);toggle.focus();}
  });
  window.addEventListener('resize',()=>{
    if(expanded && !busy) {reset();expand(true);}
  });
  function startParking(panel){
    if(!panel) return;
    dragPanel=panel;
    island.classList.add('parking');
  }
  dock?.onWillDragPanel(({panel})=>startParking(panel));
  dock?.onWillDragGroup(({group})=>startParking(group.activePanel));
  document.addEventListener('dragend',()=>{dragPanel=null;island.classList.remove('parking','magnetic');});
  island.ondragover=e=>{
    if(!dragPanel) return;
    e.preventDefault();
    island.classList.add('magnetic');
  };
  island.ondragleave=()=>island.classList.remove('magnetic');
  island.ondrop=e=>{
    if (!dragPanel) return;
    e.preventDefault();
    park(dragPanel);
  };
  function park(panel){
    dragPanel=null;
    island.classList.remove('parking','magnetic');
    panel.api.close();
    syncPanels();
    settle();
    expand(true);
  };
  function activate() {
    if(busy || expert || !expanded) return;
    busy=true;
    pointer=null;
    if(progress<1) position(1);
    refresh();
    viewport.classList.remove('island-tension');
    enterExpert(handle,{viewport,reduced:motion.matches,switchMode,
      finish(){busy=false;expand(false);toggle.focus({preventScroll:true});}});
  }
  function measure() {
    gsap.killTweensOf([handle,hint]);
    width=track.clientWidth-handle.offsetWidth-8;
  }
  handle.onpointerdown=e=>{
    if(busy || pointer!==null || e.button!==0) return;
    measure();
    pointer=e.pointerId;
    startX=e.clientX-gsap.getProperty(handle,'x');
    handle.setPointerCapture(pointer);
  };
  handle.onpointermove=e=>{
    if(pointer!==e.pointerId) return;
    position((e.clientX-startX)/width);
    if(progress===1) activate();
  };
  handle.onpointerup=e=>{
    if(pointer!==e.pointerId) return;
    if(e.clientX-startX>=width) activate();
    else reset();
  };
  handle.onlostpointercapture=handle.onpointercancel=e=>{if(pointer===e.pointerId) reset();};
  handle.onkeydown=e=>{
    if(busy || pointer!==null) return;
    const next={ArrowRight:progress+.1,ArrowLeft:progress-.1,Home:0,End:1,Enter:1,' ':1};
    if(!Object.hasOwn(next,e.key)) return;
    e.preventDefault();e.stopPropagation();
    measure();
    position(Math.round(next[e.key]*10)/10);
    if(progress===1) activate();
  };
  handle.onblur=()=>{if(!busy && pointer===null) reset();};
  return {syncPanels,open:()=>{expand(true);toggle.focus({preventScroll:true});},touchTab:(e,p,t)=>touchParking(e,p,t,island,park),setExpert(enabled){
    expert=enabled;
    track.hidden=expert;
    back.hidden=!expert;
    heading.firstElementChild.textContent=expert?'AUREON Expert':'Workspace';
    syncPanels();
    expand(!busy && !expert && readState().expanded===true,true);
  }};
}
