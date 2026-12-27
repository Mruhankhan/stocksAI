import { gsap } from 'gsap';
import { goldenTerrain } from './golden-terrain.js';

function fullscreenWave(canvas){
  let worker,draw,time=.28,distance=0;
  const viewport=()=>({width:canvas.clientWidth,height:canvas.clientHeight,dpr:devicePixelRatio});
  const resize=()=>worker?.postMessage({viewport:viewport()});
  function dispose(){
    window.removeEventListener('resize',resize);
    worker?.terminate();
    worker=null;
  }
  function fallback(){
    dispose();
    if(!canvas.isConnected) return;
    const replacement=document.createElement('canvas');
    canvas.replaceWith(replacement);
    draw=goldenTerrain(replacement);
    draw(time,distance);
  }
  try {
    if(!canvas.transferControlToOffscreen || !window.Worker) fallback();
    else {
      worker=new Worker(new URL('./expert-wave.worker.js',import.meta.url),{type:'module'});
      worker.onerror=fallback;
      const surface=canvas.transferControlToOffscreen();
      worker.postMessage({canvas:surface,viewport:viewport()},[surface]);
      window.addEventListener('resize',resize);
    }
  } catch { fallback(); }
  return {
    update(t,d){
      time=t;
      distance=d;
      draw?.(t,d);
    },
    start(t){worker?.postMessage({time:t});},
    dispose
  };
}

export function enterExpert(handle, {viewport, reduced, switchMode, finish}) {
  if (reduced) {
    switchMode(true);
    finish();
    return;
  }
  const rect=handle.getBoundingClientRect();
  const stage=document.createElement('div');
  stage.className='expert-arrival';
  stage.setAttribute('aria-hidden','true');
  stage.innerHTML=`<div class="expert-impact"><i></i><b></b></div>
    <div class="expert-landscape"><canvas></canvas>
      <div class="expert-signature">${handle.innerHTML}<strong>AUREON</strong><span>EXPERT</span></div>
    </div>`;
  document.body.append(stage);
  const [rim,scene]=stage.children;
  const [pulse,ring]=rim.children;
  const [canvas,title]=scene.children;
  gsap.set([pulse,ring],{left:rect.left+rect.width/2,top:rect.top+rect.height/2,xPercent:-50,yPercent:-50});
  const wave=fullscreenWave(canvas);
  const camera={distance:0};
  const timeline=gsap.timeline({onComplete(){
    wave.dispose();
    stage.remove();
    finish();
  }});
  timeline.fromTo(pulse,{opacity:0,scale:.22},{opacity:1,scale:1,duration:.2},0)
    .to(pulse,{opacity:0,scale:1.6,duration:.32},.2)
    .fromTo(ring,{opacity:.85,scale:.15},{opacity:0,scale:4.8,duration:.55,ease:'power2.out'},.18)
    .fromTo(rim,{opacity:0},{opacity:1,duration:.12},.09)
    .to(rim,{opacity:0,duration:.42},.23);
  if (viewport) {
    viewport.classList.add('expert-impact-active');
    const origin=viewport.style.translate;
    for (const [i,offset] of ['4px -3px','-3px 2px','2px 1px','-1px -1px','0px 0px'].entries()) {
      timeline.to(viewport,{translate:offset,duration:.04,ease:'sine.inOut'},.2+i*.04);
    }
    timeline.call(()=>{
      viewport.style.translate=origin;
      viewport.classList.remove('expert-impact-active');
    },[],.67);
  }
  timeline.fromTo(scene,{opacity:0},{opacity:1,duration:.36},.28)
    .to(camera,{distance:1,duration:1.96,ease:'power2.inOut',
      onStart(){wave.start(timeline.time());},
      onUpdate(){wave.update(timeline.time(),camera.distance);}},.28)
    .call(()=>switchMode(true),[],.85)
    .fromTo(title,{opacity:0,y:16},{opacity:1,y:0,duration:.44},.98)
    .from(title.querySelector('svg'),{rotationY:-270,scale:.52,duration:.72,ease:'power3.out'},.96)
    .to(scene,{opacity:0,duration:.54,ease:'power2.inOut'},1.76);
}
