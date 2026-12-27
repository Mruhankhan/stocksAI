// Pre-render the highlights once. The settled bed reuses a seamless tile,
// so only airborne beads need individual draws on each animation frame.
function beadSprite(light,mid,shade){
  const image=document.createElement('canvas');
  image.width=image.height=32;
  const ctx=image.getContext('2d');
  const gold=ctx.createRadialGradient(12,11,1,16,16,15);
  for(const [offset,color] of [[0,'#fffce1'],[.18,light],[.52,mid],[.8,shade],[.95,mid],[1,'transparent']]){
    gold.addColorStop(offset,color);
  }
  ctx.fillStyle=gold;
  ctx.fillRect(0,0,32,32);
  return image;
}

function goldBed(ctx,sprites){
  const tile=document.createElement('canvas');
  tile.width=480;tile.height=360;
  const bed=tile.getContext('2d');
  bed.fillStyle='#583205';
  bed.fillRect(0,0,tile.width,tile.height);
  for(let row=0;row<40;row++){
    for(let col=0;col<48;col++){
      const x=col*10+row%2*5+Math.random()*4;
      const y=row*9+Math.random()*4;
      const size=8+Math.random()*7;
      const sprite=sprites[Math.floor(Math.random()*sprites.length)];
      for(const dx of [0,x<10?480:-480]){
        for(const dy of [0,y<10?360:-360]){
          bed.drawImage(sprite,x+dx-size/2,y+dy-size/2,size,size);
        }
      }
    }
  }
  return ctx.createPattern(tile,'repeat');
}

export function goldDrops(motion){
  const canvas=document.createElement('canvas');
  canvas.className='expert-gold-drops';
  canvas.setAttribute('aria-hidden','true');
  const ctx=canvas.getContext('2d');
  const rain=[];
  let sprites,bed,frame=0,last=0,budget=0,level=0,target=0,elapsed=0;
  function stop(){
    cancelAnimationFrame(frame);
    canvas.remove();
    rain.length=0;
    frame=level=budget=elapsed=0;
  }
  function tick(now){
    const dt=Math.min(.06,(now-last)/1000);
    last=now;
    elapsed+=dt;
    if(motion.matches || !target) return stop();
    const w=innerWidth,h=innerHeight;
    if(canvas.width!==w || canvas.height!==h){
      canvas.width=w;canvas.height=h;
    }
    ctx.clearRect(0,0,w,h);
    // Give the first drops time to reach the floor before the pile rises.
    const energy=(target-.25)/.75;
    const flight=.55-.34*energy;
    if(elapsed>=flight || level>0){
      level+=(target-level)*(1-Math.exp(-dt*(target===1?18:8)));
      if(target===1 && level>=.99) level=1;
    }
    const surface=h*(1-level);
    const crest=x=>surface+Math.sin(x*.018+elapsed*2)*5+Math.sin(x*.053-elapsed*3)*3;
    if(level>0){
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0,h);
      for(let x=0;x<=w+6;x+=6) ctx.lineTo(x,crest(x));
      ctx.lineTo(w,h);ctx.closePath();ctx.clip();
      ctx.fillStyle=bed;
      ctx.fillRect(0,0,w,h);
      const depth=ctx.createLinearGradient(0,surface,0,h);
      depth.addColorStop(0,'#fff2a94d');
      depth.addColorStop(.12,'#6a370019');
      depth.addColorStop(1,'#29130085');
      ctx.fillStyle=depth;
      ctx.fillRect(0,0,w,h);
      ctx.restore();
      // Whole beads at the surface conceal the clipped edge of the bed.
      for(let x=0,i=0;x<w;x+=7,i++){
        const size=10+3*Math.sin(i*47);
        ctx.drawImage(sprites[i%3],x-size/2,crest(x)-size/2+2*Math.sin(i*17),size,size);
      }
    }
    // Rate is measured per second and capped on wide displays.
    budget+=dt*Math.min(w,1920)*(.38+energy*6);
    while(budget>=1 && rain.length<3000){
      const size=4+Math.random()*9;
      rain.push({x:Math.random()*w,y:-size,size,v:h*(.4+Math.random()*.55)/flight,
        sprite:sprites[Math.floor(Math.random()*sprites.length)]});
      budget--;
    }
    budget%=1;
    for(let i=rain.length-1;i>=0;i--){
      const b=rain[i];
      b.v+=dt*h/(flight*flight);
      b.y+=dt*b.v;
      const floor=crest(b.x)-b.size/2;
      if(b.y>=floor && !b.bounced && floor>0){
        b.y=floor;
        b.v=-Math.min(440,b.v*.15);
        b.bounced=true;
      }else if(b.y>=floor){
        rain[i]=rain[rain.length-1];
        rain.pop();
        continue;
      }
      ctx.drawImage(b.sprite,b.x-b.size/2,b.y-b.size/2,b.size,b.size);
    }
    // Hold the filled surface beneath the incoming landscape until reset.
    if(level===1){
      frame=0;
      return;
    }
    frame=requestAnimationFrame(tick);
  }
  return value=>{
    target=value<.25 || motion.matches || !ctx ? 0 : value;
    if(!target) return stop();
    if(frame) return;
    if(!bed){
      sprites=[beadSprite('#fff7bb','#f5be41','#955008'),beadSprite('#ffe997','#eab308','#713504'),
        beadSprite('#fffbd8','#ffda63','#b17010')];
      bed=goldBed(ctx,sprites);
    }
    document.body.append(canvas);
    last=performance.now();
    frame=requestAnimationFrame(tick);
  };
}
