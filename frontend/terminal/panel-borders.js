import { proximity } from '../components/panel-edges.js';
// Dockview 8 exposes splitters as .dv-sash and floating borders as
// .dv-resize-handle-*. Reuse their pointer sessions, constraints and layout
// serialization. No overlays are placed above charts or scrolling panels.
const reach=6;
const sides=['left','top','right','bottom'];
const clamp=(n,max)=>Math.max(0,Math.min(n,max));

// A panel can sit inside several nested rows/columns. Only a splitter
// belonging to an ancestor can own this particular panel boundary.
function splitter(view,side,box){
  const x=side==='left'||side==='right';
  const selector='.dv-split-view-container.'+(x?'dv-horizontal':'dv-vertical');
  for(let parent=view.closest(selector);parent;parent=parent.parentElement?.closest(selector)){
    for(const sash of parent.querySelectorAll(':scope > .dv-sash-container > .dv-sash')){
      const r=sash.getBoundingClientRect();
      const center=x?r.left+r.width/2:r.top+r.height/2;
      if(r.width && r.height && Math.abs(center-box[side])<=reach) return sash;
    }
  }
}

export function enablePanelBorders(root,dock,persist){
  const frame=root.parentElement;
  let inset={},drag,forwarding=false;
  function apply(values={}){
    const width=Math.max(0,frame.clientWidth-Math.max(180,dock.minimumWidth || 0)-10);
    const height=Math.max(0,frame.clientHeight-Math.max(100,dock.minimumHeight || 0)-10);
    const read=(side,max)=>clamp(Number.isFinite(values?.[side])?values[side]:0,max);
    const left=read('left',width),top=read('top',height);
    const right=read('right',width-left),bottom=read('bottom',height-top);
    inset={left,right,top,bottom};
    frame.style.padding=`${top}px ${right}px ${bottom}px ${left}px`;
  }
  // Read current bounds instead of replaying an older observer entry after
  // a diagonal drag has already adjusted the inner split.
  function layout(){
    if(root.clientWidth && root.clientHeight) dock.layout(root.clientWidth,root.clientHeight);
  }
  const observer=new ResizeObserver(()=>{
    if(drag) return;
    apply(inset);
    layout();
  });
  observer.observe(frame);
  observer.observe(root);

  function hit(e){
    if(e.pointerType==='touch' || dock.hasMaximizedGroup() || !frame.contains(e.target)) return;
    const x=e.clientX,y=e.clientY;
    let view=e.target.closest('.dv-groupview');
    const floating=e.target.closest('.dv-resize-container');
    if(floating){
      const bounds=floating.getBoundingClientRect();
      // A floating window can have a title strip above its single tab group.
      const edge=proximity(view?.getBoundingClientRect() || bounds,x,y);
      if (edge && floating.querySelectorAll('.dv-groupview').length===1) return {...edge,floating};
      const outer=proximity(bounds,x,y);
      if(outer) return {...outer,floating};
    }
    if(!view){
      // The five-pixel grid gap is shared. Prefer the closest corner.
      let best;
      for(const candidate of root.querySelectorAll('.dv-groupview')){
        const box=candidate.getBoundingClientRect();
        if(!box.width || !box.height || candidate.closest('.dv-resize-container')!==floating) continue;
        const edge=proximity(box,x,y);
        if(!edge) continue;
        if(!best || edge.horizontal && edge.vertical) best={...edge,view:candidate,box};
      }
      return best;
    }
    const box=view.getBoundingClientRect();
    const edge=proximity(box,x,y);
    if(!edge) return;
    // Let controls sitting against the edge and native scrollbars win.
    if(e.target.closest('input,select,textarea,button,a,[contenteditable=true]') &&
        Math.min(x-box.left,box.right-x,y-box.top,box.bottom-y)>2) return;
    if(e.target.scrollHeight>e.target.clientHeight && e.target.offsetWidth>e.target.clientWidth+3 &&
        x>=e.target.getBoundingClientRect().left+e.target.clientWidth) return;
    return {...edge,box,view};
  }
  function cursor(value){
    if(value) {
      if(frame.style.getPropertyValue('--border-cursor')!==value) frame.style.setProperty('--border-cursor',value);
      frame.classList.add('at-panel-edge');
    } else if(frame.classList.contains('at-panel-edge')) {
      frame.classList.remove('at-panel-edge');
      frame.style.removeProperty('--border-cursor');
    }
  }
  function begin(e){
    if(forwarding || drag || !e.isPrimary || e.button!==0) return;
    const edge=hit(e);
    if(!edge) return;
    const targets=[],outer=[];
    if(edge.floating){
      const handle=edge.floating.querySelector(':scope > .dv-resize-handle-'+edge.corner);
      if(!handle) return;
      targets.push(handle);
    } else {
      const bounds=root.getBoundingClientRect();
      for(const side of sides){
        if(side!==edge.horizontal && side!==edge.vertical) continue;
        const divider=splitter(edge.view,side,edge.box);
        if(divider) targets.push(divider);
        else if(Math.abs(bounds[side]-edge.box[side])<=reach) outer.push(side);
      }
    }
    if(!targets.length && !outer.length) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    cursor(edge.cursor);
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,outer,start:inset};
    document.body.classList.add('resizing-panels');
    frame.setPointerCapture(e.pointerId);
    forwarding=true;
    try {
      // Resize ancestors first, then apply the nested split on the other axis.
      targets.sort((a,b)=>a.closest('.dv-split-view-container').contains(b)?-1:1);
      for(const target of targets) target.dispatchEvent(new PointerEvent('pointerdown',e));
      // Floating windows take their initial coordinates on the first move.
      if(edge.floating) window.dispatchEvent(new PointerEvent('pointermove',e));
    } finally {forwarding=false;}
  }
  function move(e){
    if(!drag) {cursor(e.buttons?null:hit(e)?.cursor);return;}
    if(drag.id!==e.pointerId || !drag.outer.length) return;
    const next={...drag.start};
    for(const side of drag.outer){
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      const delta={left:dx,right:-dx,top:dy,bottom:-dy}[side];
      // Keep the opposite edge fixed when reaching the minimum size.
      const across=side==='left'||side==='right';
      const limit=across ? frame.clientWidth-10-Math.max(180,dock.minimumWidth)-drag.start[side==='left'?'right':'left']
        :frame.clientHeight-10-Math.max(100,dock.minimumHeight)-drag.start[side==='top'?'bottom':'top'];
      next[side]=clamp(next[side]+delta,limit);
    }
    apply(next);
    // Flush the outer layout before Dockview processes the shared divider.
    layout();
  }
  function end(e){
    if(!drag || e.pointerId!==drag.id) return;
    drag=null;
    cursor(null);
    document.body.classList.remove('resizing-panels');
    requestAnimationFrame(persist);
  }
  function cancel(){
    if(drag) document.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId:drag.id}));
  }
  frame.addEventListener('pointerdown',begin,true);
  frame.addEventListener('pointermove',move,true);
  frame.addEventListener('pointerleave',()=>{if(!drag) cursor(null);});
  document.addEventListener('pointerup',end,true);
  document.addEventListener('pointercancel',end,true);
  window.addEventListener('blur',cancel);
  return {restore:apply,snapshot:()=>inset};
}
