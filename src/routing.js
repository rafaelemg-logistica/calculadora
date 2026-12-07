/**
 * Rutas viales OSRM. Solo se ofrecen alternativas realmente devueltas por el servicio.
 * En contingencia se genera una única estimación señalizada; nunca se presenta
 * como itinerario vial ni se infieren peajes de esa línea.
 */
const cache=new Map();
let secondarySlot=0;
async function secondaryThrottle(){const wait=Math.max(0,secondarySlot-Date.now());secondarySlot=Date.now()+wait+1200;if(wait)await new Promise(resolve=>setTimeout(resolve,wait));}
const rad=x=>x*Math.PI/180;
export function hasPoint(p){
 return Number.isFinite(p?.lat)&&Number.isFinite(p?.lng)
   &&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180;
}
export function haversineKm(a,b){
 if(!hasPoint(a)||!hasPoint(b))throw Error('Selecciona origen y destino para calcular el recorrido.');
 const r=6371.0088,dl=rad(b.lat-a.lat),dn=rad(b.lng-a.lng);
 const h=Math.sin(dl/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dn/2)**2;
 return 2*r*Math.atan2(Math.sqrt(h),Math.sqrt(Math.max(0,1-h)));
}
export function lineFallback(a,b,config){
 const distanceKm=haversineKm(a,b)*config.fallbackDistanceMultiplier;
 return {id:'estimated',distanceKm,durationMin:distanceKm/config.fallbackSpeedKmh*60,
  source:'estimate',coordinates:[[a.lat,a.lng],[b.lat,b.lng]]};
}
export function normalizeOsrmRoutes(data){
 if(data?.code!=='Ok'||!Array.isArray(data.routes))return [];
 return data.routes.flatMap((route,index)=>{
  const coords=route?.geometry?.coordinates;
  if(!Array.isArray(coords)||coords.length<2||!Number.isFinite(route.distance)
    ||!Number.isFinite(route.duration)||route.distance<0||route.duration<0)return [];
  if(!coords.every(p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])))return [];
  return [{
    id:'osrm-'+index,source:'osrm',distanceKm:route.distance/1000,
    durationMin:route.duration/60,coordinates:coords.map(([lng,lat])=>[lat,lng]),
    nodeIds:[...new Set((route.legs??[]).flatMap(l=>l.annotation?.nodes??[]).filter(n=>Number.isSafeInteger(n)&&n>0).map(String))]
  }];
 });
}
export async function fetchRoadAlternatives(a,b,config){
 if(!hasPoint(a)||!hasPoint(b))return [];
 const key=[a.lat,a.lng,b.lat,b.lng].map(x=>x.toFixed(5)).join('|');
 if(cache.has(key))return cache.get(key).map(r=>({...r}));
 const coords=a.lng+','+a.lat+';'+b.lng+','+b.lat;
 const query='?overview=full&geometries=geojson&steps=false&alternatives=true&annotations=nodes';
 const providers=[['OSRM','https://router.project-osrm.org/route/v1/driving/'],['FOSSGIS / OSRM','https://routing.openstreetmap.de/routed-car/route/v1/driving/']];
 for(const [provider,base] of providers){
  if(provider!=='OSRM')await secondaryThrottle();
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),9500);
  try{
   const response=await fetch(base+coords+query,{signal:controller.signal});
   if(!response.ok)throw Error('Servicio de rutas: '+response.status);
   const legs=normalizeOsrmRoutes(await response.json()).map(l=>({...l,provider}));
   if(!legs.length)throw Error('El servicio de rutas no devolvió trayectos.');
   cache.set(key,legs);return legs.map(l=>({...l}));
  }catch{}finally{clearTimeout(timeout);}
 }
 return [lineFallback(a,b,config)];
}
export async function fetchRoadLeg(a,b,config){
 const alternatives=await fetchRoadAlternatives(a,b,config);
 return alternatives[0]??null;
}
export async function routeScenario(scenario,config){
 const {origin,center,destination}=scenario.nodes;
 const points=scenario.viaCenter?[origin,center,destination]:[origin,destination];
 return Promise.all(points.slice(1).map((p,i)=>fetchRoadLeg(points[i],p,config)));
}
export function clearRouteCache(){cache.clear();}
