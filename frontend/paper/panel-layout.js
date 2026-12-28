import { attachEdges, proximity } from '#components/panel-edges.js';
import '#components/grid-panel-resize.css';

const key='stocksai.grid.paper.v1';
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const gap=5;

// Store proportions, including any inset made by dragging an exterior edge.
// Restore them against the current viewport, never the previous pixel size.
export function mountPaperLayout(root){
  let saved={};
  try {saved=JSON.parse(localStorage.getItem(key)) || {};} catch {}
  const desktop=matchMedia('(min-width: 960px)');
  const [main,side]=root.children;
  const groups=[
    {el:root,id:'columns',min:[500,330],defaults:[.69,.31],horizontal:true},
    {el:main,id:'reports',min:[208,84,84,84],defaults:[.54,.16,.14,.16]},
    {el:side,id:'ticket',min:[365,130],defaults:[.73,.27]}
  ];
  for(const g of groups){
    const values=saved[g.id];
    g.ratios=Array.isArray(values) && values.length===g.min.length+2 &&
      values.every(v=>Number.isFinite(v)&&v>=0&&v<=1) && Math.abs(values.reduce((a,b)=>a+b)-1)<.001
      ? values : [0,...g.defaults,0];
    g.prop=g.horizontal?'gridTemplateColumns':'gridTemplateRows';
  }
  function paint(g){
    const {el,horizontal,min,ratios}=g;
    const total=(horizontal?el.clientWidth:el.clientHeight)-gap*(min.length-1);
    const values=ratios.map(n=>n*total);
    const floors=[0,...min,0];
    // Shrink only tracks that have space to spare.
    const deficit=values.reduce((sum,n,i)=>sum+Math.max(0,floors[i]-n),0);
    const spare=values.reduce((sum,n,i)=>sum+Math.max(0,n-floors[i]),0);
    g.px=values.map((n,i)=>floors[i]+Math.max(0,n-floors[i])*Math.max(0,1-deficit/(spare||1)));
    el.style[g.prop]=g.px.slice(1,-1).map(v=>v+'px').join(' ');
    el.style[horizontal?'paddingInline':'paddingBlock']=g.px[0]+'px '+g.px.at(-1)+'px';
  }
  function layout(){
    for(const g of groups){
      if(desktop.matches) paint(g);
      else {g.el.style[g.prop]='';g.el.style.paddingInline='';g.el.style.paddingBlock='';}
    }
  }
  layout();
  const observer=new ResizeObserver(layout);
  observer.observe(root,{box:'border-box'});
  desktop.addEventListener('change',layout);
  function plan(panel,sideName){
    const horizontal=['left','right'].includes(sideName);
    const g=horizontal?groups[0]:groups.find(group=>group.el===panel.parentElement);
    const item=horizontal?panel.parentElement:panel;
    const i=[...g.el.children].indexOf(item)+1;
    const leading=['top','left'].includes(sideName);
    const j=i+(leading?-1:1);
    const initial=g.px.slice();
    const total=initial.reduce((a,b)=>a+b);
    return delta=>{
      const amount=clamp(leading?-delta:delta,g.min[i-1]-initial[i],initial[j]-(g.min[j-1]||0));
      const px=initial.slice();
      px[i]+=amount;
      px[j]-=amount;
      g.ratios=px.map(v=>v/total);
      paint(g);
    };
  }
  const panes=[...root.querySelectorAll('.pp-pane')];
  let manual=Boolean(saved.reports);
  attachEdges(root,event=>{
    if(!desktop.matches || event.pointerType==='touch' || event.target.closest('input,button,select,a,summary')) return;
    const target=event.target.closest('.pp-pane');
    for(const panel of target?[target]:panes){
      const edge=proximity(panel.getBoundingClientRect(),event.clientX,event.clientY);
      if(edge) return {panel,...edge};
    }
  },plan,()=>{
    manual=true;
    try {localStorage.setItem(key,JSON.stringify(Object.fromEntries(groups.map(g=>[g.id,g.ratios]))));} catch {}
  });
  return counts=>{
    if(manual || document.body.classList.contains('resizing-panels')) return;
    const reports=groups[1];
    const weights=counts.map(n=>Math.min(n,5));
    const total=weights.reduce((sum,n)=>sum+n,0);
    reports.ratios=total
      ? [0,.49,...weights.map(n=>.105+.195*n/total),0]
      : [0,...reports.defaults,0];
    if(desktop.matches) paint(reports);
  };
}
