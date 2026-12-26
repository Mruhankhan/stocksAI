import { proximity,attachEdges } from './panel-edges.js';

const grids='.pf-grid,.pf-stack,#panel-strategy,.lab-strip,.marine-desk,.marine-side';
const panels='.pf-panel:not(.pf-closed),.bt-config,.bt-rules,.lab-box,.marine-panel';
const clamp=(x,min,max)=>Math.max(min,Math.min(x,max));
const pixels=value=>parseFloat(value)||0;

// Locate the nearest shared grid line. At a nested grid's outside edge,
// walk up to the enclosing tracks so spanning panels keep their alignment.
function plan(panel,side){
  const horizontal=side==='left'||side==='right';
  const start=horizontal?'left':'top';
  const end=horizontal?'right':'bottom';
  const prop=horizontal?'gridTemplateColumns':'gridTemplateRows';
  const padding='padding'+side[0].toUpperCase()+side.slice(1);
  const leading=side===start;
  const edge=panel.getBoundingClientRect()[side];
  let outer;
  for(let grid=panel.parentElement.closest(grids);grid;grid=grid.parentElement.closest(grids)){
    const style=getComputedStyle(grid);
    if(style.display!=='grid') continue;
    const sizes=style[prop].split(' ').map(parseFloat);
    if(!sizes.every(Number.isFinite)) continue;
    const gap=pixels(horizontal?style.columnGap:style.rowGap);
    const box=grid.getBoundingClientRect();
    let line=box[start]+pixels(horizontal?style.paddingLeft:style.paddingTop)-(horizontal?grid.scrollLeft:grid.scrollTop);
    const minimum=i=>Math.min(sizes[i],horizontal?(grid.matches('.lab-strip')?120:220):68);
    for(let i=0;i<sizes.length;i++){
      const pos=leading?line:line+sizes[i];
      line+=sizes[i]+gap;
      if(Math.abs(pos-edge)>3) continue;
      const neighbor=i+(leading?-1:1);
      const outside=neighbor<0||neighbor>=sizes.length;
      const pad=pixels(style[padding]);
      const initialTracks=grid.style[prop],initialPad=grid.style[padding];
      const nested=grid.matches('.marine-side,.lab-strip');
      const fn=delta=>{
        const growth=clamp(leading?-delta:delta,minimum(i)-sizes[i],outside?pad:sizes[neighbor]-minimum(neighbor));
        if(!growth){
          grid.style[padding]=initialPad;
          grid.style[prop]=initialTracks;
          grid.classList.toggle('sized-grid',!!(grid.style.gridTemplateColumns||grid.style.gridTemplateRows));
          return;
        }
        const tracks=sizes.slice();
        tracks[i]+=growth;
        if(outside) grid.style[padding]=pad-growth+'px';
        else tracks[neighbor]-=growth;
        grid.style[prop]=tracks.map(n=>nested?'minmax(0,'+n+'fr)':n+'px').join(' ');
        grid.classList.add('sized-grid');
      };
      if(!outside) return fn;
      // Side stacks have independent row heights and shared columns.
      if(!horizontal && grid.matches('.pf-stack,.marine-side')) return fn;
      outer=fn;
    }
  }
  return outer;
}

export function mountGridResizing(root){
  if(!root) return;
  const key=()=>'stocksai.grid.'+location.pathname+'.'+innerWidth+'x'+innerHeight;
  const props=['gridTemplateColumns','gridTemplateRows','paddingLeft','paddingRight','paddingTop','paddingBottom'];
  function entries(){
    return [root,...root.querySelectorAll(grids)];
  }
  function save(){
    const data=entries().map(grid=>({count:grid.children.length,styles:props.map(prop=>grid.style[prop])}));
    try {localStorage.setItem(key(),JSON.stringify(data));} catch { /* private mode */ }
  }
  function restore(){
    let data;
    try {data=JSON.parse(localStorage.getItem(key()));} catch { /* defaults */ }
    entries().forEach((grid,i)=>{
      const record=data?.[i];
      const values=record?.count===grid.children.length?record.styles:null;
      props.forEach((prop,j)=>{
        const value=values?.[j];
        grid.style[prop]=typeof value==='string' && /^(?:(?:[\d.]+px|minmax\(0(?:px)?, ?[\d.]+fr\))\s*)+$/.test(value)?value:'';
      });
      grid.classList.toggle('sized-grid',!!(grid.style.gridTemplateColumns||grid.style.gridTemplateRows));
    });
  }
  // The strategy panel replaces the summary strip after a report loads.
  if(root.id==='panel-strategy'){
    let strip=root.querySelector('.lab-strip');
    new MutationObserver(()=>{
      const next=root.querySelector('.lab-strip');
      if(next!==strip){strip=next;restore();}
    }).observe(root,{childList:true,subtree:true});
  }
  restore();
  window.addEventListener('resize',restore);
  function hit(e){
    if(e.pointerType==='touch') return;
    const current=e.target.closest(panels);
    for(const panel of current?[current]:root.querySelectorAll(panels)){
      const rect=panel.getBoundingClientRect();
      if(!rect.width || !rect.height) continue;
      const edge=proximity(rect,e.clientX,e.clientY);
      if(!edge) continue;
      if(e.target.closest('input,button,a,select,textarea,[contenteditable=true]') &&
        Math.min(e.clientX-rect.left,rect.right-e.clientX,e.clientY-rect.top,rect.bottom-e.clientY)>3) return;
      return {panel,...edge};
    }
  }
  attachEdges(root,hit,plan,save);
}
