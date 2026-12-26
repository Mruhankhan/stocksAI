import { gsap } from 'gsap';

export function islandGestures({island,toggle,expand,root,place,motion}){
  const preview=document.createElement('div');
  preview.className='island-drop-zone';
  // A preferred corner survives navigation between the independent HTML pages.
  const heading=island.querySelector('.island-heading strong');
  const remember=right=>{
    island.classList.toggle('island-right',right);
    try {sessionStorage.setItem('aureon.island.corner',right?'right':'left');} catch { /* private browsing */ }
  };
  try {remember(sessionStorage.getItem('aureon.island.corner')==='right');} catch { /* default left */ }
  let drag;
  function finish(cancel){
    if(!drag) return;
    const {source,ghost,zone,x,y}=drag;
    drag=null;
    source.classList.remove('island-lifted');
    if(source===heading){
      if(!cancel && Number.isFinite(x)) remember(x>innerWidth/2);
      island.style.translate='';
    }
    preview.remove();
    ghost?.remove();
    if(!ghost || cancel || !zone) return;
    place(source.dataset.panelId,zone,x,y);
    const id=source.dataset.panelId;
    const panel=root.querySelector('[data-panel="'+id+'"]');
    if(panel && !motion.matches) gsap.fromTo(panel,{scale:.97,opacity:.5},{scale:1,opacity:1,duration:.24,clearProps:'scale,opacity'});
    expand(false);
    settle();
  }
  function settle(){
    if(!motion.matches) island.animate([{outline:'1px solid #f5be41',outlineOffset:'0px'},{outline:'1px solid transparent',outlineOffset:'14px'}],{duration:340});
    if(!motion.matches) gsap.fromTo(island,{scale:.96},{scale:1,duration:.36,ease:'back.out(2)'});
  }
  function begin(e){
    if(drag || e.button!==0 || !e.isPrimary) return;
    const source=e.target.closest('[data-panel-id],.island-toggle,.island-heading strong');
    if(!source || (!root && source!==toggle && source!==heading)) return;
    drag={source,startX:e.clientX,startY:e.clientY,id:e.pointerId,origin:island.getBoundingClientRect().left};
    source.setPointerCapture(e.pointerId);
  }
  island.addEventListener('pointerdown',begin);
  island.addEventListener('pointermove',e=>{
    if(!drag || e.pointerId!==drag.id) return;
    const {startX,startY,source}=drag;
    const dx=e.clientX-startX,dy=e.clientY-startY;
    if(Math.hypot(dx,dy)<7 && !drag.ghost) return;
    if(source===heading){
      drag.x=e.clientX;
      island.style.translate=Math.max(6-drag.origin,Math.min(innerWidth-island.offsetWidth-6-drag.origin,dx))+'px';
      return;
    }
    if(source===toggle){
      if(!drag.moved && (dy<-12 || Math.abs(dx)>12)) {
        drag.moved=true;
        expand(true);
      }
      return;
    }
    if(!drag.ghost){
      const ghost=document.createElement('div');
      ghost.className='island-drag-ghost';
      ghost.textContent=source.textContent;
      document.body.append(preview,ghost);
      source.classList.add('island-lifted');
      drag.ghost=ghost;
    }
    const tilt=motion.matches?0:Math.max(-6,Math.min(6,e.movementX*.38));
    drag.ghost.style.transform=`translate(${e.clientX+10}px,${e.clientY-18}px) rotate(${tilt}deg) scale(1.04)`;
    const {left,top,width,height}=root.getBoundingClientRect();
    const x=e.clientX-left,y=e.clientY-top;
    const valid=x>=0 && x<=width && y>=0 && y<=height && !island.contains(document.elementFromPoint(e.clientX,e.clientY));
    const zone=x<width*.2?'left':x>width*.8?'right':y<height*.2?'top':y>height*.8?'bottom':'float';
    Object.assign(drag,{x,y,zone:valid?zone:null});
    preview.hidden=!valid;
    const w=zone==='float'?Math.min(510,width*.8):['left','right'].includes(zone)?width*.33:width;
    const h=zone==='float'?Math.min(380,height*.72):['top','bottom'].includes(zone)?height*.33:height;
    Object.assign(preview.style,{width:w+'px',height:h+'px',
      left:left+(zone==='right'?width-w:zone==='float'?Math.max(0,Math.min(width-w,x-w/2)):0)+'px',
      top:top+(zone==='bottom'?height-h:zone==='float'?Math.max(0,Math.min(height-h,y-24)):0)+'px'});
  });
  island.addEventListener('pointerup',e=>{
    if(drag?.id!==e.pointerId) return;
    if(drag.ghost || drag.moved){
      const block=event=>{event.stopImmediatePropagation();event.preventDefault();};
      island.addEventListener('click',block,{capture:true,once:true});
      setTimeout(()=>island.removeEventListener('click',block,true),300);
    }
    finish(false);
  });
  island.addEventListener('pointercancel',()=>finish(true));
  window.addEventListener('keydown',e=>{if(e.key==='Escape') finish(true);});
  window.addEventListener('blur',()=>finish(true));
  return settle;
}


// Dockview owns mouse drags. Touch needs an explicit path to the external
// target because native HTML drag/drop isn't available on every touch device.
export function touchParking(event,panel,source,island,park){
  const {pointerId,clientX,clientY}=event;
  const listeners=new AbortController();
  const {signal}=listeners;
  let ghost;
  function stop(){
    listeners.abort();
    source.classList.remove('island-lifted');
    island.classList.remove('parking','magnetic');
    ghost?.remove();
  }
  const over=e=>island.contains(document.elementFromPoint(e.clientX,e.clientY));
  source.setPointerCapture(pointerId);
  source.addEventListener('pointermove',e=>{
    if(e.pointerId!==pointerId) return;
    if(!ghost){
      if(Math.hypot(e.clientX-clientX,e.clientY-clientY)<9) return;
      ghost=document.createElement('div');
      ghost.className='island-drag-ghost';
      ghost.textContent=source.textContent;
      document.body.append(ghost);
      source.classList.add('island-lifted');
      island.classList.add('parking');
    }
    ghost.style.transform=`translate(${e.clientX+8}px,${e.clientY-36}px) scale(1.04)`;
    island.classList.toggle('magnetic',over(e));
  },{signal});
  source.addEventListener('pointerup',e=>{
    if(e.pointerId!==pointerId) return;
    stop();
    if(ghost && over(e)) park(panel);
  },{signal});
  source.addEventListener('lostpointercapture',stop,{signal});
  source.addEventListener('pointercancel',stop,{signal});
  window.addEventListener('keydown',e=>{if(e.key==='Escape') stop();},{signal});
}
