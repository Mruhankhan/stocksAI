import { AIS_PROVIDER_INFO } from './reference.js';

// Anonymous aiscast subscription. Only display reports with an open license
// and preserve attribution for each position and static record.
const licenses = new Set(['CC0-1.0','CC-BY-4.0','NLOD-2.0']);
const positionTypes = new Set(['PositionReport','StandardClassBPositionReport','ExtendedClassBPositionReport']);
const valid = (n,max) => Number.isFinite(n) && n>=0 && n<max ? n : null;

export function focusBox(lat,lon){
  const south=Math.max(-90,Math.min(82,lat-4));
  const west=Math.max(-180,Math.min(172,lon-4));
  return [south,west,south+8,west+8];
}

export function ingest(records,event,box,now=Date.now()/1000){
  if(event?.type!=='event' || !licenses.has(event.license) || !event.source ||
     !event.attribution || !event.message || !/^\d{9}$/.test(event.mmsi)) return;
  const {lat,lon,message,source,license,attribution}=event;
  const [south,west,north,east]=box;
  const timestamp=Date.parse(event.time)/1000;
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<south||lat>north||lon<west||lon>east||
     !Number.isFinite(timestamp)||timestamp>now+60) return;
  const mmsi=String(event.mmsi);
  const vessel=records.get(mmsi) || {mmsi,positions:[]};
  const credit={source,license,attribution};
  if(event.msg_type==='ShipStaticData'){
    if(vessel.static?.timestamp>=timestamp) return;
    vessel.static={...credit,timestamp,name:message.Name,shipType:message.Type,destination:message.Destination};
  } else {
    if(!positionTypes.has(event.msg_type)||message.Valid===false||timestamp<now-1800||
       timestamp<=vessel.latest?.timestamp) return;
    vessel.latest={...credit,timestamp,latitude:lat,longitude:lon,sog:valid(message.Sog,102.3),
      cog:valid(message.Cog,360),heading:valid(message.TrueHeading,360)};
    vessel.positions.push(vessel.latest);
    if(vessel.positions.length>60) vessel.positions.shift();
  }
  if(records.size>=2000 && !records.has(mmsi)) records.delete(records.keys().next().value);
  records.set(mmsi,vessel);
}

export function watchWaters(map,update){
  const records=new Map();
  let socket, retry, debounce, timer, box, status='Connecting', failures=0;
  function publish(){
    const cutoff=Date.now()/1000-1800;
    const rows=[];
    for(const [id,v] of records){
      if((v.latest?.timestamp??v.static.timestamp)<cutoff){records.delete(id);continue;}
      if(!v.latest) continue;
      v.positions=v.positions.filter(p=>p.timestamp>=cutoff);
      rows.push(v);
    }
    update(rows,status);
  }
  function subscribe(){
    const next=focusBox(...map.focus());
    if(box && next.every((n,i)=>Math.abs(n-box[i])<.1)) return;
    box=next;
    records.clear();
    socket.send(JSON.stringify({type:'subscribe',bbox:[box],snapshot:true}));
    status='Connecting';
    publish();
  }
  function moved(){
    clearTimeout(debounce);
    debounce=setTimeout(()=>{if(socket?.readyState===1) subscribe();},450);
  }
  function connect(){
    if(document.hidden || socket) return;
    box=null;
    let client;
    try {client=socket=new WebSocket(AIS_PROVIDER_INFO.websocket);}
    catch {
      status='Stream blocked';
      publish();
      return;
    }
    client.onopen=subscribe;
    client.onmessage=({data})=>{
      let event;
      try {event=JSON.parse(data);} catch {return;}
      if(event.type==='error'){client.close();return;}
      if(event.type==='ack'||event.type==='event'){
        failures=0;
        status='Connected';
        ingest(records,event,box);
      }
    };
    client.onclose=()=>{
      if(client!==socket) return;
      socket=null;
      status='Reconnecting';
      publish();
      retry=setTimeout(connect,Math.min(120000,10000*2**failures++));
    };
  }
  function stop(){
    clearTimeout(retry);
    clearTimeout(debounce);
    clearInterval(timer);
    const prior=socket;
    socket=null;
    if(prior){prior.onopen=prior.onmessage=null;prior.close();}
  }
  function resume(){
    stop();
    if(document.hidden) return;
    timer=setInterval(publish,3000);
    connect();
  }
  map.onMove(moved);
  document.addEventListener('visibilitychange',resume);
  window.addEventListener('pagehide',stop);
  window.addEventListener('pageshow',e=>{if(e.persisted) resume();});
  resume();
}
