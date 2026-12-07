import {sampleRoute,segmentsFromSamples,summarize,unknownTerrain,haversineM} from './terrain.js';
const cache=new Map();let queue=Promise.resolve();
const serial=fn=>{const p=queue.then(fn,fn);queue=p.catch(()=>{});return p;};
async function json(url,options={}){const c=new AbortController(),timer=setTimeout(()=>c.abort(),12000);try{const r=await fetch(url,{...options,signal:c.signal});if(!r.ok)throw Error('Proveedor '+r.status);return await r.json();}finally{clearTimeout(timer);}}
const pointSegment=(p,a,b)=>{const k=Math.cos(p.lat*Math.PI/180),ax=(a.lon-p.lng)*k,ay=a.lat-p.lat,bx=(b.lon-p.lng)*k,by=b.lat-p.lat,dx=bx-ax,dy=by-ay,den=dx*dx+dy*dy;const f=den?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/den)):0;return Math.hypot(ax+f*dx,ay+f*dy)*111000;};
function attrs(p,ways){let best=Infinity,next=Infinity,chosen=null;for(const w of ways){let d=Infinity;for(let i=1;i<w.geometry.length;i++)d=Math.min(d,pointSegment(p,w.geometry[i-1],w.geometry[i]));if(d<best){next=best;best=d;chosen=w;}else next=Math.min(next,d);}
 if(!chosen||best>25||next-best<8)return {surface:null,urban:null,structure:null};
 const t=chosen.tags??{},structure=Boolean(t.bridge&&t.bridge!=='no'||t.tunnel&&t.tunnel!=='no');
 // OSM explicit urban/rural context only; absent evidence remains unknown. Do not infer pavement from highway.
 const urban=t.urban==='yes'||t['maxspeed:type']==='CO:urban'?true:t.urban==='no'||t['maxspeed:type']==='CO:rural'?false:null;
 const incline=typeof t.incline==='string'&&/^[+-]?\d+(\.\d+)?%$/.test(t.incline)?Math.abs(parseFloat(t.incline)):null;
 return {surface:t.surface??null,urban,structure,gradePct:incline};
}
export function enrichRoute(route){
 if(route.source!=='osrm')return Promise.resolve(unknownTerrain(route.distanceKm));
 const key=JSON.stringify(route.coordinates)+':'+route.distanceKm;if(cache.has(key))return cache.get(key);
 const work=serial(async()=>{try{
 // Public services are optional and rate-bounded; 600 samples maximum per route.
 const samples=sampleRoute(route.coordinates,Math.max(100,Math.ceil(route.distanceKm*1000/599)));
 if(samples.length<2||samples.length>610)return unknownTerrain(route.distanceKm);
 // Do not submit giant Overpass bounding boxes; small, route-aligned batches.
 const mid=samples.slice(0,-1).map((p,i)=>({lat:(p.lat+samples[i+1].lat)/2,lng:(p.lng+samples[i+1].lng)/2}));
 const intervals=mid.map(()=>({surface:null,urban:null,structure:null}));
 for(let start=0;start<mid.length;start+=100){
  const part=mid.slice(start,start+100),lat=part.map(p=>p.lat),lng=part.map(p=>p.lng);
  const bbox=[Math.min(...lat)-.0004,Math.min(...lng)-.0004,Math.max(...lat)+.0004,Math.max(...lng)+.0004];
  if((bbox[2]-bbox[0])*(bbox[3]-bbox[1])>.035)continue;
  try{const q='[out:json][timeout:10];way["highway"]('+bbox.join(',')+');out tags geom;';const data=await json('https://overpass-api.de/api/interpreter?data='+encodeURIComponent(q));const ways=(data.elements??[]).filter(w=>Array.isArray(w.geometry)&&w.geometry.length>1);for(let j=0;j<part.length;j++)intervals[start+j]=attrs(part[j],ways);}catch{}
 }
 // Elevation: public OpenTopoData SRTM90m, 100 points/request. No elevation through structures.
 // Only request elevation when it can resolve an economically classifiable segment.
 if(intervals.some(x=>x.urban===false&&x.surface&&x.structure===false)){
  for(let start=0;start<samples.length;start+=100){const part=samples.slice(start,start+100);try{const data=await json('https://api.opentopodata.org/v1/srtm90m?locations='+encodeURIComponent(part.map(p=>p.lat+','+p.lng).join('|')));if(data.status==='OK'&&data.results?.length===part.length)part.forEach((p,i)=>{if(Number.isFinite(data.results[i].elevation))p.elevM=data.results[i].elevation;});}catch{}}
 }
 return summarize(segmentsFromSamples(samples,intervals,route.distanceKm,Math.max(300,Math.ceil(route.distanceKm*1000/599)*3)));
 }catch{return unknownTerrain(route.distanceKm);}});
 cache.set(key,work);if(cache.size>32)cache.delete(cache.keys().next().value);return work;
}
