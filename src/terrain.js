import {TRANSPORT_MASTER} from './transport-data.js';
// Clasificador puro. Datos faltantes no se convierten en terreno plano.
// SINC: 3, 6 y 8%; factores de consumo ANDI 2018 / UPME 2020 y supuestos V2.
export const CLASSES=['plano','ondulado','montana','urbano','afirmado','desconocido'];
export const MIX=TRANSPORT_MASTER?.Mezcla_terreno??{plano:.5,ondulado:.25,montana:.15,urbano:.1,afirmado:0};
export const FACTORS=TRANSPORT_MASTER?Object.fromEntries(Object.entries(TRANSPORT_MASTER.Terreno).map(([k,v])=>[k,Object.fromEntries(TRANSPORT_MASTER.terrain_keys.map((t,i)=>[t,v[i]]))])):{LIV:{plano:1,ondulado:1.15,montana:1.35,urbano:1.2,afirmado:1.3},RIG:{plano:1,ondulado:12.7/10.01,montana:12.7/7.81,urbano:1.2,afirmado:1.35},T2:{plano:1,ondulado:8.76/6.76,montana:8.76/5.07,urbano:1.2,afirmado:1.35},T3:{plano:1,ondulado:6.64/4.92,montana:6.64/3.34,urbano:1.2,afirmado:1.35}};
const rad=x=>x*Math.PI/180;
export function haversineM(a,b){const h=Math.sin(rad(b[0]-a[0])/2)**2+Math.cos(rad(a[0]))*Math.cos(rad(b[0]))*Math.sin(rad(b[1]-a[1])/2)**2;return 6371008.8*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));}
export function sampleRoute(coords,stepM=100){
 if(!Array.isArray(coords)||coords.length<2||!Number.isFinite(stepM)||stepM<=0||!coords.every(p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=90&&Math.abs(p[1])<=180))throw Error('Geometría inválida');
 const cum=[0];for(let i=1;i<coords.length;i++)cum.push(cum[i-1]+haversineM(coords[i-1],coords[i]));
 const total=cum.at(-1);if(!total)return [{lat:coords[0][0],lng:coords[0][1],sM:0}];
 const d=[];for(let x=0;x<total;x+=stepM)d.push(x);d.push(total);
 let i=1;return d.map(sM=>{while(i<cum.length-1&&cum[i]<sM)i++;const f=cum[i]===cum[i-1]?0:(sM-cum[i-1])/(cum[i]-cum[i-1]);return {sM,lat:coords[i-1][0]+f*(coords[i][0]-coords[i-1][0]),lng:coords[i-1][1]+f*(coords[i][1]-coords[i-1][1])};});
}
export function gradeClass(g){if(!Number.isFinite(g))return 'desconocido';const a=Math.abs(g);return a<3?'plano':a<6?'ondulado':a<8?'montana':'escarpado';}
export function surfaceClass(s){const t=String(s??'').toLowerCase().trim();if(['paved','asphalt','concrete','concrete:lanes','concrete:plates','paving_stones','sett','cobblestone','chipseal'].includes(t))return 'pavimentado';if(['unpaved','gravel','fine_gravel','compacted','dirt','earth','ground','sand','mud','grass','pebblestone','rock','clay','laterite'].includes(t))return 'afirmado';return 'desconocido';}
export function classify(s){
 const relief=gradeClass(s.gradePct),surface=surfaceClass(s.surface);
 const costClass=s.urban===true?'urbano':s.urban!==false?'desconocido':surface==='afirmado'?'afirmado':surface!=='pavimentado'?'desconocido':relief==='escarpado'?'montana':relief;
 return {...s,relief,surfaceClass:surface,costClass};
}
export function segmentsFromSamples(samples,intervals,routeKm,windowM=300){
 if(!samples.length||intervals.length!==samples.length-1||!Number.isFinite(routeKm)||routeKm<0||windowM<=0)throw Error('Muestras incompatibles');
 if(samples[0].sM!==0||samples.some((p,i)=>!Number.isFinite(p.sM)||(i>0&&p.sM<=samples[i-1].sM)))throw Error('Abscisas inválidas');
 const total=samples.at(-1).sM;if(!total){if(routeKm!==0)throw Error('Distancia sin geometría');return [];}
 const scale=routeKm*1000/total;if(scale<=0||Math.abs(scale-1)>.10)throw Error('Distancia de geometría difiere más del 10% de OSRM');
 let left=0,right=1;return intervals.map((attr,i)=>{
  const a=samples[i],b=samples[i+1],mid=(a.sM+b.sM)/2;
  while(left<i&&samples[left+1].sM<=mid-windowM/2)left++;
  right=Math.max(right,i+1);while(right<samples.length-1&&samples[right].sM<mid+windowM/2)right++;
  let g=Number.isFinite(attr.gradePct)?attr.gradePct:null;
  if(g===null&&intervals.slice(left,right).every(x=>x.structure===false)&&samples.slice(left,right+1).every(x=>Number.isFinite(x.elevM))&&samples[right].sM>samples[left].sM)g=100*(samples[right].elevM-samples[left].elevM)/(samples[right].sM-samples[left].sM);
  return classify({...attr,gradePct:g,km:(b.sM-a.sM)*scale/1000,fromM:a.sM,toM:b.sM});
 });
}
export function summarize(segments){const km=Object.fromEntries(CLASSES.map(k=>[k,0]));const relief={plano:0,ondulado:0,montana:0,escarpado:0,desconocido:0};let total=0;for(const s of segments){if(!Number.isFinite(s.km)||s.km<0)throw Error('Longitud inválida');const c=classify(s);km[c.costClass]+=s.km;relief[c.relief]+=s.km;total+=s.km;}const surface={pavimentado:0,afirmado:0,desconocido:0},environment={urbano:0,rural:0,desconocido:0};for(const s of segments){surface[surfaceClass(s.surface)]+=s.km;environment[s.urban===true?'urbano':s.urban===false?'rural':'desconocido']+=s.km;}return {km,relief,surface,environment,totalKm:total,coverage:total?1-km.desconocido/total:1};}
export function unknownTerrain(km){return summarize([{km,urban:null,surface:null,gradePct:null}]);}
export function energyCost(summary,group,unitsPer100Km,price,mix=MIX){
 const f=FACTORS[group];if(!f||!Number.isFinite(unitsPer100Km)||unitsPer100Km<=0||!Number.isFinite(price)||price<=0)throw Error('Perfil energético inválido');
 const keys=Object.keys(f);if(keys.some(k=>!Number.isFinite(mix[k])||mix[k]<0)||Math.abs(keys.reduce((s,k)=>s+mix[k],0)-1)>1e-8)throw Error('Mezcla inválida');
 if(CLASSES.some(k=>!Number.isFinite(summary.km[k])||summary.km[k]<0))throw Error('Distancia por clase inválida');
 const z=keys.reduce((s,k)=>s+mix[k]*f[k],0),c=unitsPer100Km*price/100;
 const known=keys.reduce((s,k)=>s+summary.km[k]*f[k]/z*c,0),unknown=summary.km.desconocido;
 return {baseCOP:known+unknown*c,lowCOP:known+unknown*c*Math.min(...Object.values(f))/z,highCOP:known+unknown*c*Math.max(...Object.values(f))/z,normalizer:z,coverage:summary.coverage};
}
