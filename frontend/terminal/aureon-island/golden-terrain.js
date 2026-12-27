// Project a moving grid in camera space. Bucket dots by light level to
// batch the draw calls and avoid a second WebGL context alongside charts.
const gold = ['#614315','#93651d','#b8862b','#d9a439','#f5c451','#ffe39a','#fff3c0'];
const rgb=gold.map(hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)));

// Rasterize the fullscreen dots in one reusable buffer. Subpixel coverage
// keeps the far rows steady without submitting thousands of canvas paths.
function waveBuffer(ctx,width,height,scale){
  const image=ctx.createImageData(width,height);
  const pixels=image.data;
  const words=new Uint32Array(pixels.buffer);
  pixels.set([3,5,9,255]);
  const background=words[0];
  return layers=>{
    words.fill(background);
    for(let i=0;i<layers.length;i++){
      const points=layers[i], [red,green,blue]=rgb[i];
      for(let j=0;j<points.length;j+=3){
        const x=points[j]*scale-.5,y=points[j+1]*scale-.5,r=points[j+2]*scale+.5;
        const right=Math.min(width-1,x+r), bottom=Math.min(height-1,y+r);
        const left=Math.max(0,Math.ceil(x-r));
        for(let v=Math.max(0,Math.ceil(y-r));v<=bottom;v++){
          const dy2=(v-y)**2;
          let offset=(v*width+left)*4;
          for(let u=left;u<=right;u++,offset+=4){
            const alpha=Math.min(1,r-Math.sqrt((u-x)**2+dy2));
            if(alpha<=0) continue;
            pixels[offset]+=(red-pixels[offset])*alpha;
            pixels[offset+1]+=(green-pixels[offset+1])*alpha;
            pixels[offset+2]+=(blue-pixels[offset+2])*alpha;
          }
        }
      }
    }
    ctx.putImageData(image,0,0);
  };
}

export function goldenTerrain(canvas, miniature = false) {
  const ctx = canvas.getContext('2d',{alpha:miniature});
  if (!ctx) return () => {};
  const layers = gold.map(()=>[]);
  let width, height, stride, paint;
  return (time, travel=0, viewport) => {
    const w=viewport?.width ?? canvas.clientWidth, h=viewport?.height ?? canvas.clientHeight;
    if (!w || !h) return;
    if (width!==w || height!==h) {
      width=w; height=h;
      const scale=Math.min(viewport?.dpr ?? devicePixelRatio, miniature ? 2 : 1.5, Math.sqrt(1_250_000/(w*h)));
      canvas.width=w*scale; canvas.height=h*scale;
      if(miniature) ctx.setTransform(scale,0,0,scale,0,0);
      else paint=waveBuffer(ctx,canvas.width,canvas.height,scale);
      stride=miniature ? .33 : w<700 ? .21 : .15;
    }
    if(miniature) ctx.clearRect(0,0,w,h);
    for (const layer of layers) layer.length=0;
    const focal=miniature ? w*.8 : Math.max(h,w*.65);
    const camera=travel*6;
    const horizon=h*(miniature ? .28 : .34-.12*travel);
    const drift=miniature ? time*.85 : .32*Math.sin(time);
    for (let row=Math.ceil((camera+2)/stride); row*stride<camera+19; row++) {
      const z=row*stride, depth=z-camera, perspective=focal/depth;
      const span=w*.52/perspective;
      const swell=Math.sin(.85*z+time*1.4);
      const radius=Math.max(.45, Math.min(miniature?1.18:2.65, perspective*stride*.115));
      for(let col=Math.floor((-span-drift)/stride); col*stride<span-drift; col++) {
        const x=col*stride;
        const crest=Math.sin(.83*x+.41*z-time*1.6+swell*.65);
        const surface=crest*.88+swell*.65+.38*Math.cos(x*1.32-z*.72+time);
        const y=horizon+perspective*(miniature ? .56-surface*.32 : 1.68-surface);
        if(y < -4 || y>h+4) continue;
        const light=3.7+crest*1.45+swell+Math.sin(x*1.9+time*2)-depth*.21;
        const layer=layers[Math.max(0,Math.min(6,Math.round(light)))];
        layer.push(w*.5+(x+drift)*perspective,y,radius);
      }
    }
    if(paint) return paint(layers);
    layers.forEach((points,i)=>{
      ctx.fillStyle=gold[i];
      ctx.beginPath();
      for(let j=0;j<points.length;j+=3) {
        const x=points[j],y=points[j+1],r=points[j+2];
        ctx.moveTo(x+r,y);
        ctx.arc(x,y,r,0,Math.PI*2);
      }
      ctx.fill();
    });
  };
}
