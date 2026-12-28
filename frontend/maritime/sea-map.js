import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import {LAND_RINGS} from './land.js';
import {PORTS} from './reference.js';
import {describePort} from './corridors.js';
import {haversineNm,positionFreshness} from './geo.js';

const points=PORTS.map(describePort);
const latlng=p=>[p.latitude,p.longitude];
const jumps=[
  ['Global'],['Oslofjord','Oslo'],['Finland AIS','Helsinki'],['Strait of Hormuz','Strait of Hormuz'],['Suez / Red Sea','Suez Canal'],
  ['Strait of Malacca','Strait of Malacca'],['Panama Canal','Panama Canal'],
  ['Rotterdam / North Sea','Rotterdam'],['Houston / US Gulf','Houston'],['East Asia','Shanghai']
];
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
function nearest(p){
  return points.filter(q=>q.locode && q!==p).sort((a,b)=>haversineNm(p,a)-haversineNm(p,b));
}
export function mountSeaMap(el,selectVessel){
  const map=L.map(el,{minZoom:0,maxZoom:15,zoomSnap:.25,zoomDelta:1,worldCopyJump:true,
    maxBounds:[[-85,-215],[85,215]],attributionControl:true,preferCanvas:true});
  const drawer=document.querySelector('#sea-inspector');
  const tools=document.querySelector('.sea-jumps');
  const vesselLayer=L.layerGroup().addTo(map);
  const routes=L.layerGroup().addTo(map);
  const clusters=L.markerClusterGroup({maxClusterRadius:34,disableClusteringAtZoom:8,
    showCoverageOnHover:false,animate:!reduced(),iconCreateFunction:g=>L.divIcon({
      className:'sea-count',html:String(g.getChildCount()),iconSize:[28,28]})}).addTo(map);
  let globalView=true, focusPoint=null;
  const pins=new Map();
  map.on('dragstart',()=>{focusPoint=null;});
  map.on('dragstart zoomstart',()=>{globalView=false;});
  const reset=()=>{focusPoint=null;map.fitBounds([[-50,-175],[68,175]],{animate:false,padding:[6,6]});globalView=true;};
  reset();
  map.attributionControl.setPrefix(false).setPosition('bottomleft');
  map.createPane('coast').style.zIndex=180;
  const coast=L.canvas({pane:'coast'});
  for(const ring of LAND_RINGS) L.polygon(ring.map(([x,y])=>[y,x]),{
    interactive:false,renderer:coast,pane:'coast',color:'#39465b',fillColor:'#172330',fillOpacity:1,weight:1
  }).addTo(map);
  const key=import.meta.env.VITE_CARTO_BASEMAP_KEY;
  const tiles=key?'https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png?key='+encodeURIComponent(key):
    'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  L.tileLayer(tiles,{className:key?'':'sea-night',maxZoom:15,noWrap:true,
    attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'+
      (key?' · © <a href="https://carto.com/attributions">CARTO</a>':'')
  }).addTo(map);
  map.attributionControl.addAttribution('<a href="https://github.com/newzealandpaul/Shipping-Lanes">Shipping Lanes · newzealandpaul</a>');
  const laneControl=L.control.layers({}, {'Shipping corridors':routes,'Ports & chokepoints':clusters,'Vessel tracks':vesselLayer},{collapsed:false}).addTo(map);
  const status=document.createElement('small');
  laneControl.getContainer().append(status);
  status.textContent='Loading routes…';
  let active=null, observations=[];
  function traffic(){
    if(!active) return;
    const fixes=observations.filter(pos=>pos && haversineNm(active,pos)<=60);
    const newest=fixes.reduce((stamp,pos)=>Math.max(stamp,pos.timestamp),0);
    const label=drawer.querySelector('.sea-observed');
    label.textContent=newest
      ? fixes.length+' AIS contacts within 60 NM · '+positionFreshness(newest).label+' · '+new Date(newest*1000).toLocaleString()
      : 'No AIS observations within 60 NM';
  }
  const hide=()=>{active=null;drawer.hidden=true;};
  function quotes(){
    if(!active) return;
    const list=drawer.querySelector('.sea-quotes');
    list.replaceChildren();
    const energy=active.types?.match(/Crude|LNG|fuel/);
    for(const symbol of energy?['CL=F','BZ=F','NG=F','HO=F','FRO','STNG','ZIM']:['ZIM','GOGL','SBLK','CL=F','BZ=F']){
      const origin=[...document.querySelectorAll('.intel-symbol')].find(s=>s.textContent===symbol)?.parentElement;
      const item=document.createElement('div');
      const code=encodeURIComponent(symbol);
      item.innerHTML='<b>'+symbol+'</b><span></span><a href="/terminal.html?symbol='+code+'">Chart</a><a href="/backtest.html?tab=strategy&symbol='+code+'">Backtest</a>';
      item.querySelector('span').textContent=(origin?.querySelector('strong')?.textContent||'—')+' '+(origin?.querySelector('small')?.textContent||'');
      item.title=origin?.title||'';
      list.append(item);
    }
  }
  new MutationObserver(quotes).observe(document.querySelector('#market-intel'),{subtree:true,childList:true});
  function inspect(p,zoom=6){
    selectVessel(null);
    globalView=false;
    active=p;
    const location=latlng(p);
    focusPoint=location;
    const width=map.getSize().x;
    const offset=width>640?150:0;
    const center=map.unproject(map.project(location,zoom).add([offset,width<=640?map.getSize().y*.18:0]),zoom);
    map.flyTo(center,zoom,{animate:!reduced(),duration:.75});
    drawer.hidden=false;
    drawer.innerHTML=`<header><strong>${p.name}</strong><button aria-label="Close maritime details">×</button></header>
      <small>${p.locode||p.country} · ${p.latitude.toFixed(2)}°, ${p.longitude.toFixed(2)}°</small>
      <p>${p.overview}</p><b>${p.types}</b>
      ${p.source?'<p><a target="_blank" rel="noopener" href="'+p.source+'">2024 ↗</a> · '+p.volume+'</p>':''}
      <p class="sea-observed"></p><small>Operating status unavailable</small><h3>Nearest reference ports</h3><div class="sea-near"></div>
      <h3>Linked markets</h3><div class="sea-quotes"></div>`;
    drawer.querySelector('button').onclick=hide;
    for(const port of nearest(p).slice(0,2)){
      const b=document.createElement('button');
      b.textContent=port.name+' · '+port.locode+' · '+Math.round(haversineNm(p,port))+' NM';
      b.title=latlng(port).join(', ')+' · '+port.types;
      b.onclick=()=>inspect(port,8);
      drawer.querySelector('.sea-near').append(b);
    }
    drawer.scrollTop=0;
    traffic();
    quotes();
  }
  for(const [title,name] of jumps){
    const b=document.createElement('button');
    b.textContent=title;
    b.onclick=()=>{if(name) inspect(points.find(p=>p.name===name),title==='East Asia'?4:6);
      else {hide();selectVessel(null);reset();}};
    tools.append(b);
  }
  const picker=document.createElement('select');
  picker.setAttribute('aria-label','Find port or chokepoint');
  picker.add(new Option('All locations',''));
  for(const p of points){
    picker.add(new Option(p.name,p.name));
    const size=10+Math.round(14*p.weight);
    const icon=L.divIcon({className:'sea-marker '+(p.locode?'port':'passage'),iconSize:[size,size],
      html:'<i style="--halo:'+Math.round(3+11*p.weight)+'px"></i>'});
    L.marker(latlng(p),{icon,title:p.name,alt:p.name})
      .bindTooltip(p.name+' · '+(p.source?'2024 · ':'')+p.volume)
      .on('click',()=>inspect(p)).addTo(clusters);
  }
  picker.onchange=()=>{tools.scrollLeft=0;if(picker.value) inspect(points.find(p=>p.name===picker.value));picker.value='';};
  tools.prepend(picker);
  fetch('/shipping-lanes.geojson').then(r=>r.json()).then(data=>{
    const glow=L.canvas({padding:.25});
    for(const feature of data.features){
      const type=feature.properties.Type;
      const weight={Major:2.4,Middle:1.4,Minor:.7}[type];
      const color=type==='Major'?'#f5be41':'#38c7de';
      L.geoJSON(feature,{renderer:glow,style:{color,weight:weight*4,opacity:.10},interactive:false}).addTo(routes);
      L.geoJSON(feature,{renderer:glow,style:{color,weight,opacity:type==='Minor'?.33:.78}})
        .bindTooltip(type+' shipping corridor').on('click',({latlng:at})=>inspect({
          name:type+' shipping corridor',country:'Route',latitude:at.lat,longitude:at.lng,types:'Mixed cargo',
          overview:'Route class from the 2012 World Oceans map. Line intensity indicates route class, not current vessel counts.'
        },Math.min(13,map.getZoom()+2))).addTo(routes);
    }
    status.textContent='2012 routes · not live density';
  }).catch(()=>{status.textContent='Routes unavailable';});
  return {hide,onMove:fn=>map.on('moveend',fn),focus(){
    const center=map.getCenter().wrap();
    return globalView?[59.5,10.5]:focusPoint||[center.lat,center.lng];
  },update(vessels,demo,selected){
    observations=demo?[]:vessels.map(v=>v.positions.at(-1));
    traffic();
    const size=map.getSize();
    if(size.x!==el.clientWidth || size.y!==el.clientHeight){
      map.invalidateSize({pan:false});
      if(globalView) reset();
    }
    const visible=new Set();
    for(const vessel of vessels){
      if(!vessel.positions.length) continue;
      const id=(demo?'demo:':'ais:')+vessel.mmsi;
      visible.add(id);
      const color=demo?'#e6ad53':selected===vessel.mmsi?'#fff':'#13dca4';
      const prior=pins.get(id);
      const latest=vessel.positions.at(-1);
      if(prior && prior.latest===latest && prior.color===color && prior.first===vessel.positions[0]) continue;
      if(prior) {prior.pin.removeFrom(vesselLayer);prior.line?.removeFrom(vesselLayer);}
      const track=vessel.positions.map(latlng);
      const line=track.length>1?L.polyline(track,{color,weight:2,interactive:false}).addTo(vesselLayer):null;
      const pin=L.circleMarker(track.at(-1),{radius:5,color,fillOpacity:.95}).addTo(vesselLayer);
      const text=document.createElement('span');
      text.textContent=demo?'Simulated vessel':'MMSI '+vessel.mmsi;
      pin.bindTooltip(text);
      if(!demo) pin.on('click',()=>selectVessel(vessel));
      pins.set(id,{pin,line,color,latest,first:vessel.positions[0]});
    }
    for(const [id,{pin,line}] of pins){
      if(visible.has(id)) continue;
      pin.removeFrom(vesselLayer);
      line?.removeFrom(vesselLayer);
      pins.delete(id);
    }
  }};
}
