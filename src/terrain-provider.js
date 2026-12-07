import {sampleRoute,segmentsFromSamples,summarize,unknownTerrain,haversineM} from './terrain.js';
const cache=new Map();let queue=Promise.resolve(),lastElevation=0;
const CACHE_VERSION='v4-terreno-1',TTL=7*86400000;
function hash(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(16);}
function cached(key){try{const data=JSON.parse(localStorage.getItem(CACHE_VERSION+':'+hash(key)));if(data?.key===key&&Date.now()-data.at<TTL)return data.terrain;}catch{}return null;}
function store(key,terrain){if(!terrain||terrain.coverage<=0)return;try{const k=CACHE_VERSION+':'+hash(key);localStorage.setItem(k,JSON.stringify({key,at:Date.now(),terrain}));const keys=Object.keys(localStorage).filter(x=>x.startsWith(CACHE_VERSION+':'));for(const x of keys.slice(0,Math.max(0,keys.length-12)))if(x!==k)localStorage.removeItem(x);}catch{}}
const DANE='https://geoportal.dane.gov.co/mparcgis/rest/services/MGN2025/Serv_CapasMGN_2025/FeatureServer/305/query';
const serial=fn=>{const p=queue.then(fn,fn);queue=p.catch(()=>{});return p;};
async function json(url,options={}){const c=new AbortController(),timer=setTimeout(()=>c.abort(),12000);try{const r=await fetch(url,{...options,signal:c.signal});if(!r.ok)throw Error('Proveedor '+r.status);return await r.json();}finally{clearTimeout(timer);}}
const pointSegment=(p,a,b)=>{const k=Math.cos(p.lat*Math.PI/180),ax=(a.lon-p.lng)*k,ay=a.lat-p.lat,bx=(b.lon-p.lng)*k,by=b.lat-p.lat,dx=bx-ax,dy=by-ay,den=dx*dx+dy*dy;const f=den?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/den)):0;return Math.hypot(ax+f*dx,ay+f*dy)*111000;};
// GeoJSON exterior and holes; coordinates [longitude,latitude].
export function inRing(p,ring){let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [ax,ay]=ring[i],[bx,by]=ring[j];const cross=(p.lng-ax)*(by-ay)-(p.lat-ay)*(bx-ax);if(Math.abs(cross)<1e-12&&p.lng>=Math.min(ax,bx)&&p.lng<=Math.max(ax,bx)&&p.lat>=Math.min(ay,by)&&p.lat<=Math.max(ay,by))return true;if((ay>p.lat)!==(by>p.lat)&&p.lng<(bx-ax)*(p.lat-ay)/(by-ay)+ax)inside=!inside;}return inside;}
export function inUrban(p,features){return features.some(f=>{const g=f.geometry;const polys=g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[];return polys.some(poly=>poly.length&&inRing(p,poly[0])&&!poly.slice(1).some(r=>inRing(p,r)));});}
export function daneUrban(p,data){if(data?.type!=='FeatureCollection'||!Array.isArray(data.features)||data.exceededTransferLimit||data.properties?.exceededTransferLimit||data.features.length>=2000||data.features.some(f=>!['Polygon','MultiPolygon'].includes(f.geometry?.type)))return null;return inUrban(p,data.features);}
async function dane(bbox){const [ymin,xmin,ymax,xmax]=bbox;const q=new URLSearchParams({where:'1=1',geometry:JSON.stringify({xmin,ymin,xmax,ymax,spatialReference:{wkid:4326}}),geometryType:'esriGeometryEnvelope',inSR:'4326',outSR:'4326',spatialRel:'esriSpatialRelIntersects',outFields:'OBJECTID',returnGeometry:'true',f:'geojson',geometryPrecision:'6'});return json(DANE+'?'+q.toString());}
function attrs(p,ways){let best=Infinity,next=Infinity,chosen=null;for(const w of ways){let d=Infinity;for(let i=1;i<w.geometry.length;i++)d=Math.min(d,pointSegment(p,w.geometry[i-1],w.geometry[i]));if(d<best){next=best;best=d;chosen=w;}else next=Math.min(next,d);}
 if(!chosen||best>25||next-best<8)return {surface:null,urban:null,structure:null};
 const t=chosen.tags??{},structure=Boolean(t.bridge&&t.bridge!=='no'||t.tunnel&&t.tunnel!=='no');
 // OSM explicit urban/rural context only; absent evidence remains unknown. Do not infer pavement from highway.
 const urban=t.urban==='yes'||t['maxspeed:type']==='CO:urban'?true:t.urban==='no'||t['maxspeed:type']==='CO:rural'?false:null;
 const incline=typeof t.incline==='string'&&/^[+-]?\d+(\.\d+)?%$/.test(t.incline)?Math.abs(parseFloat(t.incline)):null;
 return {surface:t.surface??null,urban,structure,gradePct:incline};
}
export function enrichRoute(route,isCurrent=()=>true){
 if(route.source!=='osrm')return Promise.resolve(unknownTerrain(route.distanceKm));
 const key=JSON.stringify([route.coordinates,route.nodeIds??[],route.distanceKm]);const old=cached(key);if(old)return Promise.resolve(old);if(cache.has(key))return cache.get(key);
 const work=serial(async()=>{try{if(!isCurrent())return null;
 // Public services are optional and rate-bounded; 600 samples maximum per route.
 const samples=sampleRoute(route.coordinates,Math.max(100,Math.ceil(route.distanceKm*1000/599)));
 if(samples.length<2||samples.length>610)return unknownTerrain(route.distanceKm);
 // Do not submit giant Overpass bounding boxes; small, route-aligned batches.
 const mid=samples.slice(0,-1).map((p,i)=>({lat:(p.lat+samples[i+1].lat)/2,lng:(p.lng+samples[i+1].lng)/2}));
 const intervals=mid.map(()=>({surface:null,urban:null,structure:null}));
 const routeNodes=new Set(route.nodeIds??[]),tollNodes=new Map();
 for(let start=0;start<mid.length;start+=50){if(!isCurrent())return null;
  const part=mid.slice(start,start+50),lat=part.map(p=>p.lat),lng=part.map(p=>p.lng);
  const bbox=[Math.min(...lat)-.0004,Math.min(...lng)-.0004,Math.max(...lat)+.0004,Math.max(...lng)+.0004];
  if((bbox[2]-bbox[0])*(bbox[3]-bbox[1])>.035)continue;
  const box=bbox.join(',');const q='[out:json][timeout:10];(way["highway"]('+box+');node["barrier"="toll_booth"]('+box+'););out tags geom;';
  const [osm,urban]=await Promise.all([json('https://overpass-api.de/api/interpreter?data='+encodeURIComponent(q)).catch(()=>null),dane(bbox).catch(()=>null)]);
  const ways=(osm?.elements??[]).filter(w=>w.type==='way'&&Array.isArray(w.geometry)&&w.geometry.length>1);
  for(const n of osm?.elements??[])if(n.type==='node'&&n.tags?.barrier==='toll_booth'&&routeNodes.has(String(n.id))&&Number.isFinite(n.lat)&&Number.isFinite(n.lon))tollNodes.set(String(n.id),{id:String(n.id),lat:n.lat,lng:n.lon});
  for(let j=0;j<part.length;j++){const a=attrs(part[j],ways),official=daneUrban(part[j],urban);intervals[start+j]={...a,urban:official===null?a.urban:official};}
 }
 // SRTM30m, 100 points/request, <=1 call/second. No elevation through structures.
 // Only request elevation when it can resolve an economically classifiable segment.
 if(intervals.some(x=>x.urban===false&&x.surface&&x.structure===false)){
  for(let start=0;start<samples.length;start+=100){if(!isCurrent())return null;const part=samples.slice(start,start+100);try{const delay=Math.max(0,1100-(Date.now()-lastElevation));if(delay)await new Promise(r=>setTimeout(r,delay));lastElevation=Date.now();const data=await json('https://api.opentopodata.org/v1/srtm30m?interpolation=bilinear&locations='+encodeURIComponent(part.map(p=>p.lat+','+p.lng).join('|')));if(data.status==='OK'&&data.results?.length===part.length)part.forEach((p,i)=>{if(Number.isFinite(data.results[i].elevation))p.elevM=data.results[i].elevation;});}catch{}}
 }
 const segments=segmentsFromSamples(samples,intervals,route.distanceKm,Math.max(300,Math.ceil(route.distanceKm*1000/599)*3));return {...summarize(segments),segments:segments.map((s,i)=>({costClass:s.costClass,relief:s.relief,surface:s.surfaceClass,urban:s.urban,gradePct:s.gradePct,km:s.km,coordinates:[[samples[i].lat,samples[i].lng],[samples[i+1].lat,samples[i+1].lng]]})),method:'DANE MGN 2025 / OSM / SRTM30m',sampleCount:samples.length,tollNodes:[...tollNodes.values()]};
 }catch{return unknownTerrain(route.distanceKm);}});
 cache.set(key,work);if(cache.size>32)cache.delete(cache.keys().next().value);work.then(t=>{if(t?.coverage>0)store(key,t);else cache.delete(key);});return work;
}
