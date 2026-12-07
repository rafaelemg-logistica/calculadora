import {TRANSPORT_MASTER} from './transport-data.js';
import {profileTariff,TOLL_REFERENCE_WARNING} from './profile-tolls.js';
/**
 * Peajes de referencia sobre una geometría vial OSRM.
 *
 * La proximidad espacial NO acredita paso efectivo por la estación, sentido de cobro
 * ni vigencia de tarifas. Los candidatos se revisan y se pueden excluir en pantalla.
 */
export const TOLL_CATALOG_VERSION=TRANSPORT_MASTER?'2026-v8.1:'+TRANSPORT_MASTER.toll_sha256:'2026-v8';
export const TOLL_CONFIRMATION='Se debe confirmar valor, sentido u otro';
export const tollVehicleKey=v=>v?String(v.id)+':'+String(v.tollCategory)+(v.profileVersion===3?':'+v.tollClass:''):'';
const radians=degrees=>degrees*Math.PI/180;
const validCoord=point=>Number.isFinite(point?.lat)&&Number.isFinite(point?.lng)
  &&Math.abs(point.lat)<=90&&Math.abs(point.lng)<=180;

export function parseTollCatalog(value){
  if(value?.type!=='FeatureCollection'||!Array.isArray(value.features))
    throw new Error('Catálogo de peajes no válido');
  return value.features.flatMap((feature,index)=>{
    const p=feature?.properties??{}, geo=feature?.geometry;
    if(geo?.type!=='Point'||!Array.isArray(geo.coordinates))return [];
    const [lng,lat]=geo.coordinates;
    if(!validCoord({lat,lng}))return [];
    const v8=value.version==='2026-v8',v5=v8||value.version==='2026-v5';
    const validRates=source=>Object.fromEntries(Object.entries(source??{}).filter(([k,v])=>k&&typeof v==='number'&&Number.isFinite(v)&&v>=0));
    const rates=v5?validRates(p.rates):Object.fromEntries(['I','II','III','IV','V','VI','VII'].map(category=>{
      const v=Number(p['rate_'+category]);
      return [category,Number.isFinite(v)&&v>0?v:null];
    }));
    return [{
      id:String(p.id??index),name:String(p.name??'Peaje sin nombre'),lat,lng,
      sector:String(p.sector??''),direction:String(p.direction??''),
      operator:String(p.operator??''),rates,v5,v8,layer:p.layer??'',retired:p.retired===true,routeEnabled:p.routeEnabled===true,tariffs:p.tariffs??{},profileTariffs:p.profileTariffs,schemeEvidence:p.schemeEvidence,policy:p.policy,rules:p.rules??[],
      effectiveRates:v5?validRates(p.effectiveRates):{},
      vehicleDescriptions:v5?p.vehicleDescriptions??{}:{},
      routeUse:v5?String(p.routeUse??'REVISIÓN MANUAL'):'',
      chargeStatus:p.chargeStatus??'',tariffStatus:p.tariffStatus??'',
      tariffSource:p.tariffSource??'',tariffDate:p.tariffDate??'',operationSource:p.operationSource??'',
      rule:p.rule??'',restriction:p.restriction??'',chargeGroup:p.chargeGroup??'',
      alerts:p.alerts??'',coordinateStatus:p.coordinateStatus??'',scope:p.scope??'',
      notes:p.notes??'',reportedThrough:p.reportedThrough??'',department:p.department??'',municipality:p.municipality??''
    }];
  });
}

/** Distancia entre un punto y un segmento corto en proyección equirectangular local. */
export function distanceToSegmentM(point,a,b){
  const latitude=radians((a[0]+b[0]+point[0])/3);
  const x=111320*Math.cos(latitude),y=110540;
  const ax=(a[1]-point[1])*x,ay=(a[0]-point[0])*y;
  const bx=(b[1]-point[1])*x,by=(b[0]-point[0])*y;
  const dx=bx-ax,dy=by-ay, len2=dx*dx+dy*dy;
  const t=len2?Math.min(1,Math.max(0,-(ax*dx+ay*dy)/len2)):0;
  return {distanceM:Math.hypot(ax+t*dx,ay+t*dy),fraction:t};
}

export function matchTollsToRoute(route,tolls,category,toleranceM=300){
  // Nunca atribuir peajes a una línea recta de contingencia.
  if(route?.source!=='osrm'||!Array.isArray(route.coordinates)||route.coordinates.length<2)return [];
  const coords=route.coordinates;
  const lengths=[];let total=0;
  for(let i=1;i<coords.length;i++){
    const lat=radians((coords[i-1][0]+coords[i][0])/2);
    const length=Math.hypot((coords[i][1]-coords[i-1][1])*111320*Math.cos(lat),(coords[i][0]-coords[i-1][0])*110540);
    lengths.push(length);total+=length;
  }
  const found=[];
  for(const toll of tolls){
    if(!toll.v8&&toll.v5&&toll.routeUse==='EXCLUIR')continue;
    const point=[toll.lat,toll.lng],limit=toll.v8?toleranceM:Math.min(toleranceM,160),events=[];
    let traveled=0,active=null;
    for(let i=1;i<coords.length;i++){
      const test=distanceToSegmentM(point,coords[i-1],coords[i]);
      if(test.distanceM<=limit){const progress=traveled+test.fraction*lengths[i-1];
       // A second approach separated by >=1 km outside the first event is a new candidate.
       if(active&&progress-active.last>1000){events.push(active);active=null;}
       if(!active)active={nearest:test.distanceM,progress,last:progress,index:i};
       if(test.distanceM<active.nearest)Object.assign(active,{nearest:test.distanceM,progress,index:i});
       active.last=progress;
      }else if(active&&traveled-active.last>1000){events.push(active);active=null;}
      traveled+=lengths[i-1];
    }
    if(active)events.push(active);
    const candidates=toll.v8?events:events.sort((a,b)=>a.nearest-b.nearest).slice(0,1);
    for(const {nearest,progress,index} of candidates){
      const needsCategory=Boolean(toll.v8||toll.v5&&Object.keys(toll.vehicleDescriptions??{}).length);
      // Un nodo toll_booth presente en las anotaciones OSRM aporta evidencia de paso.
      // La ausencia de nodo OSM no demuestra que la estación no exista o no cobre.
      const node=(route.terrain?.tollNodes??[]).find(n=>distanceToSegmentM(point,[n.lat,n.lng],[n.lat,n.lng]).distanceM<=60);
      found.push({
        ...toll,category,needsCategory,
        rateCOP:needsCategory?null:referenceRate(toll,category),
        distanceM:Math.round(nearest),position:total?progress/total:0,
        confidence:node?'nodo de peaje en ruta OSRM':'proximidad espacial',osmTollNode:node?.id??null,eventId:toll.id+'@'+Math.round(progress),passBearing:Math.atan2((coords[index][1]-coords[index-1][1])*Math.cos(radians(coords[index][0])),coords[index][0]-coords[index-1][0])*180/Math.PI
      });
    }
  }
  return found.sort((a,b)=>a.position-b.position||a.name.localeCompare(b.name));
}

// Effective V5 zero is a real tariff exception. A nominal zero is not evidence of a free passage.
export function referenceRate(toll,category){
  if(toll.v8){
    const t=toll.tariffs?.[category];
    if(!t||t.retired||(!t.visible&&toll.layer!=='OCULTO'))return null;
    return Number.isFinite(t.effective)&&t.effective>=0?t.effective:Number.isFinite(t.nominal)&&t.nominal>0?t.nominal:null;
  }
  const effective=toll.effectiveRates?.[category];
  if(Number.isFinite(effective)&&effective>=0)return effective;
  const nominal=toll.rates?.[category];
  return Number.isFinite(nominal)&&nominal>0?nominal:null;
}
// Resolve ordinary vehicle classes when station descriptions support a match.
const norm=s=>String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export function v8CategoryOptions(toll){
 return Object.keys(toll.tariffs??{}).filter(k=>!toll.tariffs[k].retired&&(toll.tariffs[k].visible||toll.layer==='OCULTO'));
}
function defaultV8Category(toll,vehicleKey){
 const vehicle=vehicleKey.split(':')[0],ordinary=v8CategoryOptions(toll).filter(k=>/^(I|II|III|IV|V|VI|VII|II-C2P|II-C2G|IIB|IIC)$/.test(k));
 const desc=k=>norm(toll.tariffs[k].description||toll.vehicleDescriptions?.[k]);
 const find=regex=>ordinary.find(k=>regex.test(desc(k)));
 const configured=toll.category,standard={LIV:'II',C2:'IV',C3:'V',TRACTO:'VI'}[vehicle];
 let mapped;
 if(standard===configured){
  if(vehicle==='LIV')mapped=find(/camiones? pequenos|carga pequenos/)||find(/bus.*camion|camion.*2 ejes|carga dos ejes/);
  if(vehicle==='C2')mapped=find(/camiones? grandes|carga dos ejes/)||find(/bus.*camion|camion.*2 ejes/);
  if(vehicle==='C3')mapped=find(/3\s*(?:y|[–-])\s*4\s*ejes/);
  if(vehicle==='TRACTO')mapped=find(/(?:^|\s)5 ejes/);
 }
 if(mapped)return mapped;
 if(!ordinary.includes(configured))return '';
 const description=desc(configured);
 if(description&&standard===configured){
  if(vehicle==='LIV'||vehicle==='C2'){
   if(/(?:3\s*(?:y|[–-])\s*4|5|6)\s*ejes/.test(description)||/bus/.test(description)&&!/camion|carga/.test(description))return '';
  }
  if(vehicle==='C3'&&!/3\s*(?:y|[–-])\s*4/.test(description))return '';
  if(vehicle==='TRACTO'&&!/5 ejes/.test(description))return '';
 }
 return configured;
}
function v8NoCharge(toll){
 return /desmontado|cobro eliminado|conteo \/ aforo sin cobro|suspendido segun resolucion|no instalacion documentada|instalacion pendiente/.test(norm(toll.chargeStatus));
}
export function tollSelection(matches,overrides={},vehicleKey=''){
  const entries=matches.map(match=>{
    const saved=overrides[match.id]??{};
    // Do not carry an override from a different vehicle or from the former regional catalog.
    const custom=match.v5&&saved.vehicleKey!==vehicleKey?{}:saved;
    if(match.v8){
      const profileClass=vehicleKey.split(':')[2];
     if(profileClass){
      const p=profileTariff(match,profileClass),enabled=!p.excluded&&custom.enabled!==false;
      const explicit=typeof custom.category==='string'&&v8CategoryOptions(match).includes(custom.category);
      const manual=Number.isFinite(custom.rateCOP)&&custom.rateCOP>=0;
      const category=explicit?custom.category:p.category;
      const rateCOP=p.excluded?null:manual?custom.rateCOP:explicit?referenceRate(match,category):p.rateCOP;
      const referenceOnly=!manual&&!explicit&&Boolean(p.referenceOnly),reserve=referenceOnly&&Boolean(p.reserve);
      const needsConfirmation=enabled&&!manual&&rateCOP!==null;
      const observation=(needsConfirmation?TOLL_REFERENCE_WARNING+' ':'')+(reserve?'Reserva de presupuesto sin equivalencia acreditada. ':referenceOnly?'Categoría o cobro por confirmar. ':'')+(rateCOP===null&&enabled?'Sin tarifa disponible. ':'')+(match.direction?'Sentido publicado: '+match.direction:'Sentido no acreditado')+(match.restriction?' · '+match.restriction:'');
      return {...match,category,categoryResolved:!!category,referenceOnly,reserve,enabled,rateCOP,documentedNoCharge:rateCOP===0&&!manual,needsConfirmation,observation:p.excluded?p.reason:observation,rateOrigin:manual?'Valor ajustado por usuario':explicit?'Categoría elegida por usuario':p.reason,tariffSource:match.tariffs?.[category]?.source??p.referenceSource??'',tariffDate:match.tariffs?.[category]?.date??'',lowCOP:p.lowCOP};
     }
     const allowed=v8CategoryOptions(match);
      const explicit=typeof custom.category==='string'&&allowed.includes(custom.category);
      const category=explicit?custom.category:defaultV8Category(match,vehicleKey);
      const tariff=match.tariffs?.[category];
      const categoryResolved=Boolean(category&&allowed.includes(category));
      const documentedNoCharge=v8NoCharge(match);
      const manual=Number.isFinite(custom.rateCOP)&&custom.rateCOP>=0;
      const rateCOP=manual?custom.rateCOP:documentedNoCharge?0:categoryResolved?referenceRate(match,category):null;
      const enabled=custom.enabled!==false;
      const needsConfirmation=Boolean(!match.routeEnabled||match.layer!=='PRINCIPAL'||!tariff?.eligible||!categoryResolved||!explicit||
       match.rule||match.restriction||match.alerts||match.chargeGroup||!match.direction||!/(ambos sentidos|bidireccional)/i.test(match.direction)||
       match.distanceM>160||rateCOP===null||documentedNoCharge||manual||/validar|verificar|pendiente|no recertificada/i.test([match.chargeStatus,tariff?.scope,tariff?.status,tariff?.reason].join(' ')));
      return {...match,category,categoryResolved,eligible:rateCOP!==null,enabled,rateCOP,documentedNoCharge,needsConfirmation,
        observation:needsConfirmation?TOLL_CONFIRMATION:'',
        rateOrigin:manual?'Valor ajustado por usuario':documentedNoCharge?'Sin cobro según la base':rateCOP===null?'Sin tarifa para este vehículo':Number.isFinite(tariff?.effective)?'Cobro efectivo documentado':'Tarifa nominal de referencia',
        tariffDate:tariff?.date??'',tariffSource:tariff?.source??'',scope:tariff?.scope??'',tariffStatus:tariff?.status??'',tariffReason:tariff?.reason??''};
    }
    const category=typeof custom.category==='string'&&custom.category?custom.category:match.category;
    const categoryResolved=!match.needsCategory||Boolean(custom.category);
    const automatic=!match.v5||match.routeUse==='CANDIDATO PRELIMINAR';
    const enabled=custom.enabled===true||custom.enabled!==false&&automatic&&categoryResolved;
    const rateCOP=Number.isFinite(custom.rateCOP)&&custom.rateCOP>=0?custom.rateCOP:
      categoryResolved?(match.v5?referenceRate(match,category):match.rateCOP):null;
    return {...match,category,enabled,rateCOP,categoryResolved,
      rateOrigin:Number.isFinite(custom.rateCOP)&&custom.rateCOP>=0?'manual':
        !categoryResolved?'sin categoría':Number.isFinite(match.effectiveRates?.[category])?'cobro efectivo':'tarifa de referencia'};
  });
  const groups=new Map();
  for(const x of entries)if(x.chargeGroup){if(!groups.has(x.chargeGroup))groups.set(x.chargeGroup,[]);groups.get(x.chargeGroup).push(x.name);}
  return {
    entries,
    perTrip:entries.reduce((sum,toll)=>sum+(toll.enabled?(toll.rateCOP??0):0),0),
    missing:entries.filter(toll=>toll.enabled&&toll.rateCOP===null).map(toll=>toll.name),
    review:entries.filter(toll=>toll.v8?toll.needsConfirmation:toll.v5&&(!toll.enabled||!toll.categoryResolved||toll.routeUse==='REVISIÓN MANUAL'||toll.restriction||toll.rule)).map(toll=>toll.name),
    groups:[...groups].filter(([,names])=>names.length>1).map(([group,names])=>({group,names})),
    included:entries.filter(toll=>toll.enabled)
  };
}

/** Sobrescrituras específicas por tramo; conserva compatibilidad con claves globales antiguas. */
export function overridesForLeg(matches,allOverrides={},legIndex=0){
  return Object.fromEntries(matches.map(toll=>[
    toll.id,allOverrides[`${legIndex}:${toll.id}`]??allOverrides[toll.id]??{}
  ]));
}
