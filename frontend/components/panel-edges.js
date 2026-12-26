export function proximity(box,x,y,reach=6){
  if(x<box.left-reach || x>box.right+reach || y<box.top-reach || y>box.bottom+reach) return;
  const horizontal=Math.abs(x-box.left)<=reach?'left':Math.abs(x-box.right)<=reach?'right':'';
  const vertical=Math.abs(y-box.top)<=reach?'top':Math.abs(y-box.bottom)<=reach?'bottom':'';
  if(!horizontal && !vertical) return;
  const corner=vertical+horizontal;
  const cursor=!vertical?'ew':!horizontal?'ns':['topleft','bottomright'].includes(corner)?'nwse':'nesw';
  return {horizontal,vertical,corner,cursor:cursor+'-resize'};
}


export function attachEdges(root,hit,plan,save,signal){
  let drag;
  function cursor(value){
    root.classList.toggle('at-panel-edge',!!value);
    if(value) root.style.setProperty('--border-cursor',value);
  }
  root.addEventListener('pointerdown',e=>{
    if(drag || e.button!==0 || !e.isPrimary) return;
    const edge=hit(e);
    if(!edge) return;
    const x=edge.horizontal && plan(edge.panel,edge.horizontal);
    const y=edge.vertical && plan(edge.panel,edge.vertical);
    if(!x && !y) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    drag={id:e.pointerId,left:e.clientX,top:e.clientY,x,y};
    root.setPointerCapture(e.pointerId);
    cursor(edge.cursor);
    document.body.classList.add('resizing-panels');
  },true);
  root.addEventListener('pointermove',e=>{
    if(!drag){cursor(!e.buttons && hit(e)?.cursor);return;}
    if(drag.id!==e.pointerId) return;
    if(drag.x) drag.x(e.clientX-drag.left);
    if(drag.y) drag.y(e.clientY-drag.top);
  },true);
  root.addEventListener('pointerleave',()=>{if(!drag) cursor(null);});
  function end(e){
    if(!drag || (e.pointerId!=null && e.pointerId!==drag.id)) return;
    drag=null;
    cursor(null);
    document.body.classList.remove('resizing-panels');
    save();
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture']) root.addEventListener(type,end);
  window.addEventListener('blur',end,{signal});
}


export function resizeDrawer(panel,name){
  const events=new AbortController();
  const key='stocksai.drawer.'+name;
  const bounds=()=>({width:innerWidth,height:innerHeight});
  function apply(rect){
    const {width,height}=bounds();
    const w=Math.min(width,Math.max(290,rect.width)),h=Math.min(height,Math.max(210,rect.height));
    const left=Math.max(0,Math.min(width-w,rect.left)),top=Math.max(0,Math.min(height-h,rect.top));
    Object.assign(panel.style,{left:left+'px',top:top+'px',width:w+'px',height:h+'px',bottom:'auto',right:'auto'});
  }
  function restore(){
    try {
      const r=JSON.parse(localStorage.getItem(key));
      if(r && [r.width,r.height,r.top,r.right].every(Number.isFinite)){
        apply({...r,left:innerWidth-r.right-r.width});
      }
    } catch { /* storage unavailable */ }
  }
  restore();
  window.addEventListener('resize',restore,{signal:events.signal});
  attachEdges(panel,e=>{
    if(e.pointerType==='touch' || e.target.closest('button,input,a,select,textarea')) return;
    const edge=proximity(panel.getBoundingClientRect(),e.clientX,e.clientY);
    if(edge) return {panel,...edge};
  },(_,side)=>{
    const r=panel.getBoundingClientRect();
    const horizontal=side==='left'||side==='right';
    const leading=side==='left'||side==='top';
    const size=horizontal?'width':'height',origin=horizontal?'left':'top';
    const min=Math.min(r[size],horizontal?290:210);
    const max=leading?r[origin]+r[size]:bounds()[size]-r[origin];
    return delta=>{
      const value=Math.max(min,Math.min(max,r[size]+(leading?-delta:delta)));
      panel.style[size]=value+'px';
      panel.style[origin]=(r[origin]+(leading?r[size]-value:0))+'px';
      panel.style[horizontal?'right':'bottom']='auto';
    };
  },()=>{
    const {width,height,top,right}=panel.getBoundingClientRect();
    try {localStorage.setItem(key,JSON.stringify({width,height,top,right:innerWidth-right}));} catch { /* session only */ }
  },events.signal);
  return ()=>events.abort();
}
