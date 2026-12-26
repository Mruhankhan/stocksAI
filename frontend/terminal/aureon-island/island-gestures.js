import { gsap } from 'gsap';

export function islandGestures({island,toggle,expand,root,place,motion,dragging}){
  const preview=document.createElement('div');
  preview.className='island-drop-zone';
  // A preferred corner survives navigation between the independent HTML pages.
  const heading=island.querySelector('.island-heading strong');
  const remember=right=>{
    island.classList.toggle('island-right',right);
    try {localStorage.setItem('aureon.island.corner',right?'right':'left');} catch { /* private browsing */ }
  };
  try {remember(localStorage.getItem('aureon.island.corner')==='right');} catch { /* default left */ }
  const palette=document.createElement('div');
  palette.className='terminal-drop-palette';
  palette.innerHTML='<i></i><i></i><i></i><i></i><i></i>';
  const toast=document.createElement('div');
  toast.className='terminal-drop-toast';
  toast.setAttribute('role','status');
  let timer,drag;
  function failed(){
    toast.textContent='Drop in a gold slot to dock';
    document.body.append(toast);
    clearTimeout(timer);
    timer=setTimeout(()=>toast.remove(),2000);
  }
  function paint(e){
    const frame=root.parentElement.getBoundingClientRect();
    const desk=root.getBoundingClientRect();
    const margin=innerWidth<=640?3:5;
    const left=frame.left+margin,top=frame.top+margin;
    const w=frame.width-2*margin,h=frame.height-2*margin;
    const x=e.clientX-left,y=e.clientY-top;
    Object.assign(palette.style,{left:left+'px',top:top+'px',width:w+'px',height:h+'px'});
    const valid=x>=-margin && y>=-margin && x<=w+margin && y<=h+margin;
    preview.hidden=!valid;
    if(!valid) return null;
    const reset=Math.abs(desk.width-w)>2 || Math.abs(desk.height-h)>2;
    const empty=!root.querySelector('.dv-groupview');
    const slot={x:0,y:0,width:w,height:h,zone:'center',reset};
    const side=x<w*.18?'left':x>w*.82?'right':'';
    const vertical=y<h*.18?'above':y>h*.82?'below':'';
    const corner=side && vertical;
    const free=e.clientX<desk.left || e.clientX>desk.right || e.clientY<desk.top || e.clientY>desk.bottom;
    if(!empty && !free && !corner && side && w>=750){
      slot.zone=side;slot.width=Math.round(w*.3);
      if(side==='right')slot.x=w-slot.width;
    } else if(!empty && !free && !corner && vertical && h>=440){
      slot.zone=vertical;slot.height=Math.round(h*.3);
      if(vertical==='below')slot.y=h-slot.height;
    } else if(w>=560 && (!empty || corner || free)){
      slot.zone='float';
      slot.width=Math.min(510,Math.round(w*.6));
      slot.height=Math.min(380,Math.round(h*.64));
      slot.x=Math.max(6,Math.min(w-slot.width-6,x-slot.width/2));
      slot.y=Math.max(6,Math.min(h-slot.height-6,y-24));
    }
    Object.assign(preview.style,{width:slot.width+'px',height:slot.height+'px',
      left:left+slot.x+'px',top:top+slot.y+'px'});
    return slot;
  }
  // Dockview handles native tab drops inside the grid. Its listeners cannot
  // reach the padding exposed by resizing the outer edges of the grid.
  if(root){
    const frame=root.parentElement;
    function clearNative(){
      if(!drag){palette.remove();preview.remove();}
    }
    function gutter(e){
      const panel=dragging();
      if(!panel || root.contains(e.target)) return clearNative();
      e.preventDefault();
      e.stopPropagation();
      const slot=paint(e);
      if(e.type==='drop'){
        clearNative();
        if(!slot || !place(panel.id,slot,panel)) failed();
      } else {
        if(!palette.isConnected) document.body.append(palette,preview);
        e.dataTransfer.dropEffect='move';
      }
    }
    frame.addEventListener('dragover',gutter,true);
    frame.addEventListener('drop',gutter,true);
    frame.addEventListener('dragleave',e=>{if(!frame.contains(e.relatedTarget)) clearNative();});
    document.addEventListener('dragend',clearNative,true);
  }
  function finish(cancel){
    if(!drag) return;
    const {source,ghost,slot,x}=drag;
    drag=null;
    source.classList.remove('island-lifted');
    if(source===heading){
      if(!cancel && Number.isFinite(x)) remember(x>innerWidth/2);
      island.style.translate='';
    }
    island.classList.remove('island-in-transit');
    palette.remove();
    preview.remove();
    ghost?.remove();
    if(!ghost || cancel) return;
    if(!slot || !place(source.dataset.panelId,slot)) return failed();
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
      island.classList.add('island-in-transit');
      document.body.append(palette,preview,ghost);
      source.classList.add('island-lifted');
      drag.ghost=ghost;
    }
    const tilt=motion.matches?0:Math.max(-6,Math.min(6,e.movementX*.38));
    drag.ghost.style.transform=`translate(${e.clientX+10}px,${e.clientY-18}px) rotate(${tilt}deg) scale(1.04)`;
    drag.slot=paint(e);
  });
  island.addEventListener('pointerup',e=>{
    if(drag?.id!==e.pointerId) return;
    if(drag.ghost || drag.moved){
      const block=event=>{event.stopImmediatePropagation();event.preventDefault();};
      island.addEventListener('click',block,{capture:true,once:true});
      setTimeout(()=>island.removeEventListener('click',block,true),300);
    }
    if(drag.ghost) drag.slot=paint(e);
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
