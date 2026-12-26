// Screen-space particles are independent of the moving workspace layer.
export function goldDrops(handle,motion){
  const canvas=document.createElement('canvas');
  canvas.className='expert-gold-drops';
  canvas.setAttribute('aria-hidden','true');
  const ctx=canvas.getContext('2d');
  const balls=[];
  let energy=0, frame=0, last=0, budget=0;
  function spawn(count){
    const box=handle.getBoundingClientRect();
    for(let i=0;i<count && balls.length<110;i++){
      const r=1.6+Math.random()*3;
      balls.push({x:box.left+box.width/2,y:box.top+box.height/2,r,
        vx:(Math.random()-.5)*(145+energy*380),vy:-45-Math.random()*110,
        life:1,bounced:false});
    }
  }
  function tick(now){
    const dt=Math.min(.04,(now-last)/1000);
    last=now;
    if(canvas.width!==innerWidth || canvas.height!==innerHeight){
      canvas.width=innerWidth;canvas.height=innerHeight;
    }
    ctx.clearRect(0,0,canvas.width,canvas.height);
    if(energy && !motion.matches){
      budget+=dt*(5+energy*95);
      if(budget>=1){spawn(Math.floor(budget));budget%=1;}
    }
    ctx.shadowColor='#eab308';ctx.shadowBlur=7;
    for(let i=balls.length-1;i>=0;i--){
      const b=balls[i];
      b.x+=b.vx*dt;b.vy+=800*dt;b.y+=b.vy*dt;
      if(b.y>canvas.height-b.r){
        b.y=canvas.height-b.r;b.vy*=-.37;b.bounced=true;
      }
      if(b.bounced)b.life-=dt*3.3;
      if(b.life<=0 || motion.matches){balls.splice(i,1);continue;}
      ctx.globalAlpha=b.life;
      ctx.fillStyle=i%2?'#f5be41':'#eab308';
      ctx.beginPath();ctx.arc(b.x,b.y,b.r,0,Math.PI*2);ctx.fill();
      ctx.fillStyle='#fff0b5';ctx.fillRect(b.x-b.r*.45,b.y-b.r*.6,1.6,1.6);
    }
    if((energy && !motion.matches) || balls.length) frame=requestAnimationFrame(tick);
    else {canvas.remove();frame=0;}
  }
  return value=>{
    energy=value<.25 || motion.matches || !ctx ? 0 : Math.max(.01,(value-.25)/.75);
    if(!energy){budget=0;return;}
    if(!frame){document.body.append(canvas);last=performance.now();spawn(1);frame=requestAnimationFrame(tick);}
    if(value===1){spawn(44);energy=0;}
  };
}
