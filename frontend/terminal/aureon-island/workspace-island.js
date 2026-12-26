import { tools,runTool,toolLabel } from './island-tools.js';
import { islandGestures,touchParking } from './island-gestures.js';
import { gsap } from 'gsap';
import { icon } from '#components/icons.js';
import { goldenTerrain } from './golden-terrain.js';
import { enterExpert } from './expert-transition.js';
import './workspace-island.css';

function mark() {
  return `<svg aria-hidden="true" viewBox="0 0 34 34"><path fill="white" d="M2 30V19l8-3v14zM24 30V5l8-3v28z"/><path fill="#f5c451" d="M13 30V11l8-3v22z"/></svg>`;
}

export function mountWorkspaceIsland({panels,dock,reveal,menu,switchMode,root,place,reset:resetLayout}) {
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const island=document.createElement('aside');
  island.className='workspace-island';
  island.setAttribute('aria-label','AUREON workspace');
  island.innerHTML=`<button class="island-toggle" aria-label="Manage workspaces" aria-expanded="false" aria-controls="island-content">${mark()}</button>
    <div id="island-content" inert>
      <div class="island-heading"><strong>AUREON</strong><button class="island-page">Tools</button>
        <button title="Manage layouts" aria-label="Manage layouts">${icon('layers',17)}</button>
        <button title="Minimize island" aria-label="Minimize island">${icon('close',16)}</button>
      </div>
      <div class="island-shortcuts"></div>
      <div class="island-preferences"><span>AUREON EXPERT</span><button>Reset layout</button></div>
      <div class="expert-track">
        <canvas aria-hidden="true"></canvas><span>Slide to activate  ››</span>
        <div class="expert-grip" tabindex="0" role="slider" aria-label="Activate AUREON Expert" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">${mark()}</div>
      </div>
      <button class="island-return">Return to Terminal</button>
    </div>`;
  document.body.append(island);
  const [toggle,content]=island.children;
  const [heading,grid,preferences,track,back]=content.children;
  const [canvas,hint,handle]=track.children;
  const viewport=root || document.querySelector('#app');
  preferences.querySelector('button').onclick=()=>{resetLayout();expand(false);};
  const draw=goldenTerrain(canvas,true);
  let expanded=false, expert=false, busy=false, pointer=null, progress=0, startX, width;
  let raf,last=0,dragPanel;
  const names={chart:'Chart',watchlist:'Watchlist',alerts:'Alerts',overview:'Markets',sectors:'Sectors',
    instrument:'Instrument',results:'Backtest',allocation:'Allocation',correlation:'Correlation',compare:'Compare'};
  const glyphs=['candle','list','bell','trend','layers','news','replay','portfolio','layers','chart'];
  const pages=[Object.keys(names),Object.keys(tools).slice(0,8),Object.keys(tools).slice(8)];
  let page=0;
  function showPage(index){
    page=index;
    heading.children[1].textContent=['Tools','Status','Panels'][page];
    for(const button of grid.children) button.hidden=!pages[page].includes(button.dataset.panelId);
    grid.scrollTop=0;
  }
  heading.children[1].onclick=()=>{showPage((page+1)%pages.length);expand(true);};
  pages.flat().forEach((id,i)=>{
    const button=document.createElement('button');
    button.title=panels?.[id]?.title || tools[id]?.[0] || names[id];
    button.dataset.panelId=id;
    button.innerHTML=icon(tools[id]?.[1] || glyphs[i],15)+'<span></span>';
    button.lastElementChild.textContent=names[id] || tools[id][0];
    if(tools[id]?.[3]){
      toolLabel(id,button.lastElementChild);
      if(id==='clock'||id==='connection') button.className='wide-tool';
    }
    button.onclick=()=>{
      if(tools[id] && (!tools[id][3] || id==='layout')) runTool(id);
      else reveal(id);
      expand(false);
    };
    grid.append(button);
  });
  showPage(0);
  const settle=islandGestures({island,toggle,expand,root,place,motion});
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
    if(viewport && !motion.matches){
      const energy=Math.max(0,progress*2-1);
      viewport.classList.toggle('island-tension',energy>0);
      viewport.style.setProperty('--tension',energy);
      viewport.style.setProperty('--tremor',(135-energy*65)+'ms');
    }
    gsap.set(handle,{x:progress*width,rotation:360*progress});
    hint.style.opacity=Math.max(0,1-progress*3);
    handle.setAttribute('aria-valuenow',Math.floor(progress*100));
  }
  function reset() {
    viewport?.classList.remove('island-tension');
    pointer=null;
    progress=0;
    handle.setAttribute('aria-valuenow',0);
    gsap.to(handle,{x:0,rotation:0,duration:motion.matches?0:.48,ease:'back.out(1.35)',overwrite:true});
    gsap.to(hint,{opacity:1,duration:motion.matches?0:.25,overwrite:true});
  }
  function expand(open, switching=false) {
    if (busy && !switching) return;
    expanded=open;
    toggle.setAttribute('aria-expanded',open);
    content.inert=!open;
    if(!open) {reset();showPage(0);}
    for(const button of grid.children) button.classList.toggle('docked',!!dock?.getPanel(button.dataset.panelId));
    const duration=motion.matches ? 0 : open ? .53 : .34;
    gsap.to(island,{width:open?content.offsetWidth:52,height:open?content.offsetHeight:46,
      duration,ease:open?'back.out(1.18)':'power3.inOut',overwrite:true});
    gsap.to(content,{autoAlpha:open?1:0,y:open?0:12,duration:duration*.6,overwrite:true});
    refresh();
  }
  toggle.onclick=()=>expand(!expanded);
  heading.children[2].onclick=()=>{expand(false);menu();};
  heading.lastElementChild.onclick=()=>{expand(false);toggle.focus();};
  back.onclick=()=>{expand(false);switchMode(false);};
  document.addEventListener('pointerdown',e=>{
    if(expanded && !island.contains(e.target) && pointer===null) expand(false);
  });
  window.addEventListener('keydown',e=>{
    if(e.key==='Escape' && expanded && !busy) {expand(false);toggle.focus();}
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
    settle();
    showPage(Math.max(0,pages.findIndex(ids=>ids.includes(panel.id))));
    expand(true);
  };
  function activate() {
    if(busy || expert || !expanded) return;
    busy=true;
    pointer=null;
    position(1);
    refresh();
    viewport?.classList.remove('island-tension');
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
  return {open:()=>expand(true),
    touchTab:(event,panel,tab)=>touchParking(event,panel,tab,island,park),
    setExpert(enabled){
    expert=enabled;
    showPage(0);
    track.hidden=expert;
    preferences.firstElementChild.textContent=expert?'EXPERT':'AUREON EXPERT';
    back.hidden=!expert;
    heading.firstElementChild.textContent=expert?'AUREON EXPERT':'AUREON';
    expand(false,true);
  }};
}
