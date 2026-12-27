import { goldenTerrain } from './golden-terrain.js';

let draw, frame, start, viewport;
function render(){
  const elapsed=(performance.now()-start)/1000;
  const p=Math.min(1,Math.max(0,elapsed/1.96));
  // Match GSAP power2.inOut without waiting for the main thread to finish docking.
  const distance=p<.5 ? 4*p*p*p : 1-4*(1-p)**3;
  draw(.28+1.96*p,distance,viewport);
  if(p<1) frame=requestAnimationFrame(render);
}

self.onmessage=({data})=>{
  if(data.viewport) viewport=data.viewport;
  if(data.canvas){
    draw=goldenTerrain(data.canvas);
    draw(.28,0,viewport);
    return;
  }
  if(data.time!==undefined){
    start=performance.now()-(data.time-.28)*1000;
    cancelAnimationFrame(frame);
    render();
  }
};
