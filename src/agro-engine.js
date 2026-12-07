import {selectFleet} from './fleet-optimizer.js';
import {catalogProducts,catalogProduct,catalogLimits,recommendations} from './catalog.js';
import {serviceCost,SERVICE_DEFAULTS} from './service-model.js';
import {fixedHour,operationalTravel,configuredVehicle,operationalCapacity,MASTER_ACTIVE} from './vehicle-model.js';
import {defaults as legacyDefaults,validateParameters} from './config.js';
import {vehicleCapacity} from './mango-engine.js';
import {hasPoint} from './routing.js';
import {matchTollsToRoute,tollSelection,tollVehicleKey,TOLL_CONFIRMATION} from './tolls.js?v=12';

export const KEY='calculadora-agrologistica-v1';
export const PRODUCTS=[
 ...catalogProducts,
 {id:'generic',name:'Otro producto',reference:'Parámetros definidos por el usuario',packagingKg:20,rejectPct:0}
];
// Los nombres históricos solo se utilizan para conservar operaciones guardadas, no para generar opciones.
const historicalNames={aguacate:'Aguacate',mora:'Mora de Castilla',tomate:'Tomate',arracacha:'Arracacha',cebolla:'Cebolla',citricos:'Cítricos',yuca:'Yuca',hortalizas:'Hortalizas'};
export function migrateCatalogProduct(op){
 if(op.product!=='generic'&&!catalogProduct(op.product)){
  op.customProduct=historicalNames[op.product]??(typeof op.customProduct==='string'&&op.customProduct.trim()?op.customProduct.trim():String(op.product??'Otro producto'));
  op.product='generic';
 }
 return op;
}
// Las tarifas y tiempos son aproximaciones del modelo, no tarifas del manual.
// unit: kg, lot, kgDay; horas expresan permanencia del lote, no mano de obra.
export const SERVICES=[
 ['recepcion','Recepción e inspección','Alistamiento',8,'kg',.5,'49','intermedio destino'],
 ['seleccion','Selección','Alistamiento',25,'kg',1,'49','origen intermedio destino'],
 ['clasificacion','Clasificación','Alistamiento',20,'kg',1,'51–54','origen intermedio destino'],
 ['lavado','Lavado','Alistamiento',18,'kg',1,'50','origen intermedio'],
 ['secado','Secado','Alistamiento',10,'kg',1,'50','origen intermedio'],
 ['desinfeccion','Desinfección','Alistamiento',15,'kg',1,'54–55','origen intermedio'],
 ['encerado','Encerado','Conservación',30,'kg',1,'55','origen intermedio'],
 ['preenfriamiento','Preenfriamiento','Conservación',35,'kg',2,'50','origen intermedio'],
 ['empaque','Empaque / reempaque (mano de obra)','Alistamiento',20,'kg',1,'56–57','origen intermedio destino'],
 ['consolidacion','Consolidación','Consolidación',15,'kg',1,'','origen intermedio'],
 ['transformacion','Transformación','Transformación',150,'kg',4,'63–75','origen intermedio destino'],
 ['comercio','Comercio intermedio','Comercio intermedio',20,'kg',1,'60–62','intermedio destino'],
 ['almacenamiento','Almacenamiento ambiente','Almacenamiento',2,'kgDay',24,'60','origen intermedio destino'],
 ['frio','Almacenamiento refrigerado','Conservación',5,'kgDay',24,'60','origen intermedio destino'],
 ['exhibicion','Disposición y conservación en góndola','Conservación',10,'kg',1,'60–62','destino']
].map(([id,name,group,rate,unit,hours,pages,suggest])=>({id,name,group,rate,unit,hours,pages,suggest:suggest.split(' ')}));
export const serviceById=id=>SERVICES.find(s=>s.id===id);
export const legKey=(a,b)=>a.id+'>'+b.id;
export const node=(id,role)=>({id,role,name:'',lat:null,lng:null,services:[]});
export function newOperation(parameters=legacyDefaults().parameters){
 return {product:'mango',customProduct:'',quantity:null,packageKg:null,packageCount:null,ripeness:'verde',packagingId:'canastilla',
 packagingIncluded:true,mode:'continuo',vehicleId:'C2',cycleMode:'ida',contractMode:'propio',commercialPct:0,
 preservation:'ambiente',rejectPct:2.3,nodes:[node('origin','origen'),node('destination','destino')],
 legs:{},parameters:structuredClone(parameters)};
}
export function newService(id){
 const s=serviceById(id);if(!s)throw Error('Servicio desconocido');
 return {id,rate:s.rate,unit:s.unit,hours:s.hours,fixed:0,lossPct:0,addedKg:0};
}
export function effectiveProduct(op){return op.product==='generic'?op.customProduct.trim()||'Otro producto agropecuario':PRODUCTS.find(p=>p.id===op.product)?.name??'Producto desconocido';}
export function effectivePackaging(op){
 const p=op.parameters.packaging.find(p=>p.id===op.packagingId);
 if(!p)throw Error('Seleccione el empaque');
 // El manual recomienda 10 kg para mangos maduros o pequeños; 20 kg máximo para verdes.
 return catalogLimits(op,p);
}
const num=(v,label,min=0,max=Infinity)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error(label+' fuera del rango válido.');return v;};
// Los campos de empaque son la fuente de verdad; quantity es solo un total derivado.
export function dispatchFromPackages(op){
 const box=effectivePackaging(op);
 const kgPerPackage=num(op.packageKg,'Peso neto por unidad de empaque',.001,box.capacityKg);
 const units=num(op.packageCount,'Número de unidades de empaque',1,10000000);
 if(!Number.isInteger(units))throw Error('El número de unidades de empaque debe ser un entero positivo.');
 const netKg=num(kgPerPackage*units,'Peso neto total',.001,10000000);
 return {units,kgPerPackage,netKg,grossKg:netKg+units*box.tareKg,volumeM3:units*box.lengthM*box.widthM*box.heightM,box:{...box,capacityKg:kgPerPackage}};
}
export function migrateDispatch(op){
 // Operaciones anteriores guardaban kg netos: recuperar el número estimado de cajas y
 // su peso medio sin alterar la masa, los nodos ni los parámetros existentes.
 if(!Object.hasOwn(op,'packageKg')&&!Object.hasOwn(op,'packageCount')){
  const limit=effectivePackaging(op).capacityKg;
  if(Number.isFinite(op.quantity)&&op.quantity>0){
   op.packageCount=Math.ceil(op.quantity/limit-1e-10);
   op.packageKg=op.quantity/op.packageCount;
  }else{op.packageKg=null;op.packageCount=null;}
 }
 return op;
}
const sum=a=>a.reduce((x,y)=>x+y,0);
const pct=(v,label)=>num(v,label,0,100)/100;
export function validateOperation(op){
 validateParameters(op.parameters);
 dispatchFromPackages(op);
 if(!Array.isArray(op.nodes)||op.nodes.length<2||op.nodes.length>12||new Set(op.nodes.map(n=>n.id)).size!==op.nodes.length)
  throw Error('La ruta debe contener entre 2 y 12 nodos distintos.');
 if(op.nodes[0].role!=='origen'||op.nodes.at(-1).role!=='destino'||op.nodes.slice(1,-1).some(n=>n.role!=='intermedio'))throw Error('Orden de nodos inválido.');
 if(op.nodes.some(n=>!hasPoint(n)))throw Error('Ubique todos los nodos en el mapa.');
 if(op.nodes.some((n,i)=>i>0&&n.lat===op.nodes[i-1].lat&&n.lng===op.nodes[i-1].lng))throw Error('Dos nodos consecutivos tienen la misma ubicación.');
 if(!PRODUCTS.some(p=>p.id===op.product)||op.product==='generic'&&!op.customProduct.trim())throw Error('Indique el producto.');
 if(!['continuo','relevo'].includes(op.mode))throw Error('Modo de transporte inválido.');
 if(!['ida','dedicado'].includes(op.cycleMode??'ida')||!['propio','contratado'].includes(op.contractMode??'propio'))throw Error('Modalidad económica inválida.');
 pct(op.commercialPct??0,'Recargo comercial');
 pct(op.rejectPct,'Rechazo final');
 return true;
}
function nodeFlow(n,input,parameters){
 let kg=input;const details=[];let added=0,removed=0;
 for(const s of n.services){
  const spec=serviceById(s.id);if(!spec)throw Error('Servicio desconocido');
  const rate=num(s.rate,'Tarifa del servicio'),fixed=num(s.fixed,'Costo fijo'),hours=num(s.hours,'Horas del servicio');
  if(!['kg','lot','kgDay'].includes(s.unit))throw Error('Unidad de tarifa inválida.');
  const incoming=kg;
  const loss=kg*pct(s.lossPct,'Pérdida del servicio');
  const addition=s.id==='consolidacion'?num(s.addedKg,'Consolidación adicional',0,10000000):0;
  const processed=kg+addition;
  const resource=s.costMode==='recursos'?serviceCost(s.id,processed,{hours,scenario:s.scenario??'base',parameters:parameters.services??SERVICE_DEFAULTS}):null;
  const missing=s.costMode==='sin_tarifa'||s.costMode==='recursos'&&!resource;
  // Legacy operations keep their original tariff basis; V0.7 uses processed mass including additions.
  const billed=s.costMode==='manual'?processed:incoming;
  const cost=missing?0:resource?resource.cost+fixed:fixed+rate*(s.unit==='kg'?billed:s.unit==='kgDay'?billed*hours/24:1);
  kg=kg-loss+addition;removed+=loss;added+=addition;
  details.push({id:s.id,name:spec.name,inputKg:incoming,outputKg:kg,lossKg:loss,addedKg:addition,cost,hours:resource?.hours??hours,resource,missing,holdVehicle:s.holdVehicle??true});
 }
 return {id:n.id,name:n.name,role:n.role,inputKg:input,outputKg:kg,lossKg:removed,addedKg:added,details,cost:sum(details.map(x=>x.cost)),hours:sum(details.map(x=>x.hours))};
}
export function planOperation(op,skipVehicle=false){
 validateOperation(op);
 const dispatch=dispatchFromPackages(op),box=dispatch.box;
 let kg=dispatch.netKg;
 const nodes=[],legs=[];
 const dedicatedCold=op.mode==='continuo'&&op.nodes.slice(0,-1).some((n,i)=>(op.legs[legKey(n,op.nodes[i+1])]?.preservation??op.preservation)==='refrigerado');
 for(let i=0;i<op.nodes.length;i++){
  const n=op.nodes[i];
  if(i===op.nodes.length-1){const rejected=kg*pct(op.rejectPct,'Rechazo final');kg-=rejected;const row=nodeFlow(n,kg,op.parameters);row.rejectedKg=rejected;row.receivedKg=kg+rejected;nodes.push(row);kg=row.outputKg;break;}
  const row=nodeFlow(n,kg,op.parameters);nodes.push(row);kg=row.outputKg;
  const key=legKey(n,op.nodes[i+1]),settings=op.legs[key]??{};
  const vehicleId=op.mode==='continuo'?op.vehicleId:settings.vehicleId??op.vehicleId;
  const vehicle=op.parameters.vehicles.find(v=>v.id===vehicleId)??(skipVehicle&&op.fleetMode!=='manual'?op.parameters.vehicles[0]:null);
  if(!vehicle)throw Error('Vehículo inválido');
  const preservation=settings.preservation??op.preservation;
  if(!['ambiente','refrigerado'].includes(preservation))throw Error('Conservación no válida');
  if(!skipVehicle&&preservation==='refrigerado'&&!vehicle.coldCapable)throw Error('El vehículo no admite refrigeración');
  const use=!skipVehicle&&vehicle.profileVersion===3?configuredVehicle(vehicle,dedicatedCold?'refrigerado':preservation):vehicle;
  const cap=skipVehicle?{unitsPerVehicle:1}:vehicle.profileVersion===3?operationalCapacity(box,use):vehicleCapacity(box,use);
  if(cap.unitsPerVehicle<1)throw Error('El vehículo no admite una unidad completa de este empaque.');
  const units=kg===dispatch.netKg?dispatch.units:Math.max(0,Math.ceil(kg/box.capacityKg-1e-10));
  const transitLoss=kg*pct(settings.transitLossPct??0,'Merma en tránsito');
  legs.push({key,from:n.id,to:op.nodes[i+1].id,kg,transitLoss,units,vehicle:use,preservation,capacity:cap.unitsPerVehicle,required:Math.ceil(units/cap.unitsPerVehicle),settings});
  kg-=transitLoss;
 }
 const fleet=op.mode==='continuo'?Math.max(...legs.map(l=>l.required)):null;
 return {nodes,legs,fleet,box,dispatch,acceptedKg:kg};
}
function validRoute(r){if(!r||!Number.isFinite(r.distanceKm)||r.distanceKm<0||!Number.isFinite(r.durationMin)||r.durationMin<0)throw Error('Recorrido sin distancia válida.');return r;}
function toll(route,leg,catalog){
 const settings=leg.settings,mode=settings.tollMode??'auto';
 if(mode==='manual')return {perTrip:num(settings.manualOut??0,'Peaje manual'),entries:[],missing:[]};
 const matches=matchTollsToRoute(route,catalog,leg.vehicle.tollCategory);
 return tollSelection(matches,settings.tollOut??{},tollVehicleKey(leg.vehicle));
}
function costTravel(route,leg,count,gross,parameters,tolls,cold){
 const t=parameters.transport,v=leg.vehicle,km=route.distanceKm,h=route.durationMin/60;
 if(v.profileVersion===3)return operationalTravel(route,v,count,t,tolls,cold);
 const load=count?Math.min(1,gross/(v.payloadKg*count)):0;
 const gallons=km*t.routeMultiplier*v.costFactor*t.surfaceFuelFactor[t.roadSurface]*(.85+.15*load)*
  sum(Object.entries(t.terrainMix).map(([k,s])=>s/t.baseFuelKmPerGallon[k]))*count;
 const c={fuel:gallons*t.dieselCOPPerGallon,parts:km*t.repairsCOPPerKm*v.costFactor*count,
 tires:km*t.tiresCOPPerKm*v.costFactor*count,supplies:km*t.lubricantsCOPPerKm*v.costFactor*count,
 time:h*t.vehicleTimeCOPPerH*v.costFactor*count,
 cold:cold?h*(v.coldFuelLh/3.785*t.dieselCOPPerGallon+v.coldEquipmentCOPH)*count:0,
 tolls:tolls.perTrip*count};
 return {...c,total:sum(Object.values(c))};
}
export function calculateAgro(op,routes,catalog=[]){
 if(MASTER_ACTIVE&&op.parameters.transportMasterVersion)return calculateMasterFleet(op,routes,catalog);
 const plan=planOperation(op),p=op.parameters,t=p.transport,box=plan.box;
 const results=[],warnings=[];let totalVehicles=0,batteryUsed=0;
 // Flota continua dimensionada por el tramo más exigente.
 for(const [i,leg] of plan.legs.entries()){
  const out=validRoute(routes[leg.key]?.outbound);
  const count=plan.fleet??leg.required;
  totalVehicles+=op.mode==='relevo'?count:i===0?count:0;
  let ot=toll(out,leg,catalog);
  // Una estación repetida justo en el límite de dos tramos de una flota continua
  // constituye un único paso presupuestado. No deducir viajes separados ni estaciones distintas.
  if(leg.vehicle.profileVersion===3&&op.mode==='continuo'&&i>0&&(leg.settings.tollMode??'auto')==='auto'){
   const prev=results.at(-1);if(prev.out.source==='osrm'&&out.source==='osrm'&&(prev.settings.tollMode??'auto')==='auto'){
    const nearEnd=new Set(prev.ot.entries.filter(x=>x.enabled&&(1-x.position)*prev.out.distanceKm<=.35).map(x=>x.id));
    const entries=ot.entries.map(x=>x.enabled&&nearEnd.has(x.id)&&x.position*out.distanceKm<=.35?{...x,enabled:false,duplicateBoundary:true,observation:'Paso ya presupuestado en el tramo anterior'}:x);
    ot={...ot,entries,perTrip:sum(entries.filter(x=>x.enabled).map(x=>x.rateCOP??0)),missing:entries.filter(x=>x.enabled&&x.rateCOP===null).map(x=>x.name),included:entries.filter(x=>x.enabled)};
   }
  }
  if(count===0&&leg.vehicle.profileVersion===3)ot={perTrip:0,entries:[],missing:[]};
  const outbound=costTravel(out,leg,count,leg.kg+leg.units*box.tareKg,p,ot,leg.preservation==='refrigerado');
  if(leg.vehicle.profileVersion===3&&leg.vehicle.energy==='Electricidad'&&count>0){
   batteryUsed=(op.mode==='continuo'?batteryUsed:0)+outbound.batteryHighKWh;
   if(batteryUsed>leg.vehicle.batteryKWh*(1-t.economy.batteryReserve)+1e-9)throw Error('Autonomía eléctrica acumulada insuficiente; no se supone recarga entre nodos.');
  }
  const fixed=leg.vehicle.profileVersion===3?0:(op.mode==='relevo'||i===0)?count*t.serviceFixedCOP*leg.vehicle.costFactor:0;
  if(leg.vehicle.profileVersion===3){
   if(leg.vehicle.volumeUnverified)warnings.push('Tramo '+(i+1)+': '+leg.vehicle.bodySource+'; dimensionamiento de planeación, no homologado.');
   if(leg.vehicle.coldScenario)warnings.push('Tramo '+(i+1)+': refrigeración ilustrativa V0.7, no acredita control térmico ni instalación.');
   warnings.push('Tramo '+(i+1)+': cobertura de terreno '+Math.round(outbound.coverage*100)+'%; consumo estimado de referencia para segmentos desconocidos.');
   if(leg.vehicle.pbvKg>=3500)warnings.push('Ruta OSRM de conducción general: no acredita restricciones de peso, altura o ejes.');
  }
  const coldPrepHours=(leg.preservation==='refrigerado'&&(op.mode==='relevo'||i===0||plan.legs[i-1].preservation!=='refrigerado'))?t.refrigeratedPreCoolH:0;
  const coldPrep=count*coldPrepHours*(leg.vehicle.coldFuelLh/3.785411784*t.dieselCOPPerGallon+leg.vehicle.coldEquipmentCOPH+(leg.vehicle.profileVersion===3?fixedHour(leg.vehicle,t):0));
  if(out.source!=='osrm')warnings.push('Tramo '+(i+1)+': distancia aproximada.');
  if((leg.settings.tollMode??'auto')==='auto'){
   if(leg.vehicle.profileVersion===3){if(out.source!=='osrm'||!catalog.length)warnings.push('Tramo '+(i+1)+': cobertura de peajes no disponible; subtotal incompleto.');}
   else {
   if(!ot.entries.length)warnings.push('Tramo '+(i+1)+': no se identificaron peajes. '+TOLL_CONFIRMATION+'.');
   if(ot.missing.length)warnings.push('Tramo '+(i+1)+': faltan tarifas de '+ot.missing.join(', ')+'. No se sumaron al total. '+TOLL_CONFIRMATION+'.');
   for(const [direction,selection] of [['ida',ot]]){
    if(selection.review?.length)warnings.push('Tramo '+(i+1)+' ('+direction+'): '+TOLL_CONFIRMATION+': '+selection.review.join(', ')+'.');
    for(const g of selection.groups??[])warnings.push('Tramo '+(i+1)+' ('+direction+'): cobro conjunto '+g.names.join(' / ')+'. Revise condiciones; no se aplica descuento automático.');
    for(const x of selection.entries)if(x.restriction)warnings.push(x.name+': '+x.restriction+'. La ruta no ha sido validada para camiones.');
   }
  }
  }
  if((leg.settings.tollMode??'auto')==='auto'&&leg.vehicle.profileVersion===3){
   if(ot.missing.length)warnings.push('Tramo '+(i+1)+': subtotal de peajes incompleto: '+ot.missing.join(', ')+'.');
   if(ot.entries.some(x=>x.enabled))warnings.push('Tramo '+(i+1)+': peajes presupuestados por proximidad; paso y sentido no certificados.');
  }
  results.push({...leg,out,count,outbound,fixed,coldPrep,coldPrepHours,ot,
   cost:outbound.total+fixed+coldPrep});
 }
 if(op.cycleMode==='dedicado'){
  let previous=null;
  for(const l of [...results].reverse()){
   const back=validRoute(routes[l.key]?.returning);let bt=toll(back,{...l,settings:{tollMode:'auto',tollOut:l.settings.tollBack??{}}},catalog);
   if(op.mode==='continuo'&&previous&&back.source==='osrm'&&previous.back.source==='osrm'){
    const near=new Set(previous.bt.entries.filter(x=>x.enabled&&(1-x.position)*previous.back.distanceKm<=.35).map(x=>x.id));
    const entries=bt.entries.map(x=>x.enabled&&near.has(x.id)&&x.position*back.distanceKm<=.35?{...x,enabled:false,duplicateBoundary:true}:x);
    bt={...bt,entries,perTrip:sum(entries.filter(x=>x.enabled).map(x=>x.rateCOP??0)),missing:entries.filter(x=>x.enabled&&x.rateCOP===null).map(x=>x.name)};
   }
   if(!l.count)bt={perTrip:0,entries:[],missing:[]};
   const returning=costTravel(back,l,l.count,0,p,bt,false);
   if(l.vehicle.energy==='Electricidad'&&l.count){batteryUsed=(op.mode==='continuo'?batteryUsed:l.outbound.batteryHighKWh)+returning.batteryHighKWh;if(batteryUsed>l.vehicle.batteryKWh*(1-t.economy.batteryReserve)+1e-9)throw Error('Autonomía eléctrica insuficiente para ciclo completo sin recarga.');}
   Object.assign(l,{back,bt,returning,cost:l.cost+returning.total});previous=l;
   if(back.source!=='osrm'||bt.missing.length||!catalog.length)warnings.push('Trayecto de retorno con cobertura incompleta.');
  }
  warnings.push('Ciclo dedicado: vuelta sin mercancía, sin refrigeración activa; consumo de referencia conservador, sin factor de ahorro por vacío no acreditado. No incluye carga de retorno ni pernocta.');
 }
 // Adjacent legs can match the same toll near a waypoint; flag it instead of silently deducing a free pass.
 for(const side of ['ot']){
  const seen=new Map(),groups=new Map();
  for(const l of results){
   for(const x of l[side].entries??[]){
    if(x.enabled){if(seen.has(x.id))warnings.push('Peaje '+x.name+' aparece en varios tramos; se presupuestan pasos separados fuera del límite de tramo.');seen.set(x.id,l.key);}
    if(x.chargeGroup){const previous=groups.get(x.chargeGroup);if(previous&&previous.key!==l.key&&previous.id!==x.id)warnings.push('Grupo de cobro '+x.chargeGroup+' en varios tramos: no se presume descuento sin condiciones documentadas.');groups.set(x.chargeGroup,{key:l.key,id:x.id});}
   }
  }
 }
 const rows=plan.nodes.map((row,i)=>{
  const previous=results[i-1],next=results[i];
  // No descargue/cargue implícito en una parada continua sin servicios. Con servicios
  // se supone manipulación de la carga completa; relevo siempre transfiere la carga.
  const handling=i===0||i===plan.nodes.length-1||row.details.length>0||op.mode==='relevo';
  const incomingKg=row.receivedKg??row.inputKg;
  const auto=p.services&&p.nodeCosts.handlingMode==='recursos';
  const load=next&&handling&&next.count>0?(auto?serviceCost('cargue',row.outputKg,{events:next.count,parameters:p.services}):{cost:row.outputKg*p.nodeCosts.loadingPerKg,hours:p.nodeCosts.loadingHours}):{cost:0,hours:0};
  const unload=previous&&handling&&previous.count>0?(auto?serviceCost('descargue',incomingKg,{events:previous.count,parameters:p.services}):{cost:incomingKg*p.nodeCosts.unloadingPerKg,hours:p.nodeCosts.unloadingHours}):{cost:0,hours:0};
  const loading=load.cost,unloading=unload.cost,handleHours=load.hours+unload.hours;
  const wait=next&&op.mode==='continuo'&&i>0?sum(row.details.filter(s=>s.holdVehicle).map(s=>s.hours)):0;
  const timeCost=(next?next.count*load.hours*fixedHour(next.vehicle,t):0)+
   (previous?previous.count*unload.hours*fixedHour(previous.vehicle,t):0)+
   (next?next.count*(wait+p.nodeCosts.waitingHours)*fixedHour(next.vehicle,t):0);
  const coldTime=(next&&(next.preservation==='refrigerado'||next.vehicle.coldScenario)?next.count*(p.nodeCosts.waitingHours+load.hours+wait)*((next.preservation==='refrigerado'?next.vehicle.coldFuelLh/3.785411784*t.dieselCOPPerGallon:0)+next.vehicle.coldEquipmentCOPH):0)+(previous&&(previous.preservation==='refrigerado'||previous.vehicle.coldScenario)?previous.count*unload.hours*((previous.preservation==='refrigerado'?previous.vehicle.coldFuelLh/3.785411784*t.dieselCOPPerGallon:0)+previous.vehicle.coldEquipmentCOPH):0);
  if(row.details.some(s=>s.missing))warnings.push('Servicio sin tarifa estimable en '+(row.name||row.role)+': subtotal incompleto.');
  return {...row,loading,unloading,timeCost,coldTime,handlingHours:handleHours,cost:row.cost+loading+unloading+timeCost+coldTime};
 });
 // Compra por uso del máximo de empaques simultáneos; no cobrar otra vez en cada tramo.
 const maxUnits=op.mode==='relevo'&&op.reusePackaging!==true?sum(plan.legs.map(l=>l.units)):Math.max(...plan.legs.map(l=>l.units));
 const packageReferenceCost=maxUnits*(box.returnable?box.purchaseCOP/box.cycles+box.purchaseCOP*box.replacementPct/100:box.purchaseCOP);
 // El valor de referencia se informa incluso si ya forma parte del precio del producto.
 const packageCost=op.packagingIncluded?0:packageReferenceCost;
 const nodeCost=sum(rows.map(n=>n.cost)),transportCost=sum(results.map(l=>l.cost));
 const commercialBase=transportCost-sum(results.map(l=>l.outbound.tolls+(l.returning?.tolls??0)))+sum(rows.map(n=>n.timeCost+n.coldTime));
 const commercialCost=op.contractMode==='contratado'?commercialBase*(op.commercialPct??0)/100:0,total=nodeCost+transportCost+packageCost+commercialCost;
 if(op.contractMode==='contratado')warnings.push('Contratación: recargo comercial de escenario sobre costos del vehículo, sin peajes ni servicios de terceros. No es cotización ni tarifa SICE-TAC.');
 const transitLossKg=sum(results.map(l=>l.transitLoss));
 const addedKg=sum(rows.map(n=>n.addedKg)),lossKg=sum(rows.map(n=>n.lossKg+(n.rejectedKg??0)))+transitLossKg;
 const forwardHours=sum(results.map(l=>l.out.durationMin/60))+sum(rows.map(n=>n.hours+n.handlingHours))+results.length*p.nodeCosts.waitingHours+sum(results.map(l=>l.vehicle.profileVersion===3?l.coldPrepHours:0));
 if(op.mode==='relevo'&&op.reusePackaging!==true)warnings.push('Cada tramo utiliza su propio conjunto de empaques; se contabiliza su adquisición o costo por uso.');
 if(results.some(l=>l.transitLoss>0)&&op.rejectPct>0)warnings.push('La merma física declarada por tramo y el rechazo final deben corresponder a fenómenos distintos para evitar duplicidades.');
 return {product:effectiveProduct(op),initialKg:plan.dispatch.netKg,initialUnits:plan.dispatch.units,kgPerPackage:plan.dispatch.kgPerPackage,initialGrossKg:plan.dispatch.grossKg,initialVolumeM3:plan.dispatch.volumeM3,firstLegUnits:plan.legs[0].units,firstLegGrossKg:plan.legs[0].kg+plan.legs[0].units*box.tareKg,firstLegVolumeM3:plan.legs[0].units*box.lengthM*box.widthM*box.heightM,addedKg,lossKg,transitLossKg,acceptedKg:plan.acceptedKg,
  nodes:rows,legs:results,totalVehicles,packageCost,packageReferenceCost,packagingIncluded:Boolean(op.packagingIncluded),nodeCost,transportCost,commercialCost,total,
  ...(op.cycleMode==='dedicado'?{returnKm:sum(results.map(l=>l.back.distanceKm)),returnHours:sum(results.map(l=>l.back.durationMin/60)),returnCost:sum(results.map(l=>l.returning.total))}:{}),
  perKg:plan.acceptedKg>0?total/plan.acceptedKg:null,forwardHours,
  incomplete:results.some(l=>l.back&&(l.back.source!=='osrm'||l.bt.missing.length||!catalog.length))||rows.some(n=>n.details.some(s=>s.missing))||results.some(l=>l.vehicle.profileVersion===3&&(l.settings.tollMode??'auto')==='auto'&&(l.ot.missing.length>0||l.out.source!=='osrm'||!catalog.length)),
  outboundKm:sum(results.map(l=>l.out.distanceKm)),warnings:[...new Set(warnings)]};
}

/** Maestro vehicular: un grupo se mantiene en toda la cadena continua; en relevo se dimensiona cada tramo. */
function calculateMasterFleet(op,routes,catalog){
 const plan=planOperation(op,true),p=op.parameters,t=p.transport,box=plan.box,auto=op.fleetMode!=='manual';
 const warnings=[],results=[],dedicated=op.cycleMode==='dedicado',commercial=op.contractMode==='contratado'?(op.commercialPct??0)/100:0;
 const handling=i=>i===0||i===plan.nodes.length-1||plan.nodes[i].details.length>0||op.mode==='relevo';
 const loading=(i,count)=>count&&handling(i)?p.services&&p.nodeCosts.handlingMode==='recursos'?serviceCost('cargue',plan.nodes[i].outputKg,{events:count,parameters:p.services}):{cost:plan.nodes[i].outputKg*p.nodeCosts.loadingPerKg,hours:p.nodeCosts.loadingHours}:{cost:0,hours:0};
 const unloading=(i,count)=>count&&handling(i)?p.services&&p.nodeCosts.handlingMode==='recursos'?serviceCost('descargue',plan.nodes[i].receivedKg??plan.nodes[i].inputKg,{events:count,parameters:p.services}):{cost:(plan.nodes[i].receivedKg??plan.nodes[i].inputKg)*p.nodeCosts.unloadingPerKg,hours:p.nodeCosts.unloadingHours}:{cost:0,hours:0};
 const wait=i=>p.nodeCosts.waitingHours+(op.mode==='continuo'&&i>0?sum(plan.nodes[i].details.filter(s=>s.holdVehicle).map(s=>s.hours)):0);
 const coldRate=(v,preservation)=>v.coldScenario?(preservation==='refrigerado'?v.coldFuelLh/(t.economy.litersPerGallon??3.785411784)*t.dieselCOPPerGallon:0)+v.coldEquipmentCOPH:0;
 // Geometry matching is independent of vehicle; cache the candidates by route.
 const matchCache=new WeakMap();
 function selectTolls(route,leg,v,returning=false){
  if(!returning&&(leg.settings.tollMode??'auto')==='manual')return {perTrip:num(leg.settings.manualOut??0,'Peaje manual'),entries:[],missing:[]};
  if(!matchCache.has(route))matchCache.set(route,matchTollsToRoute(route,catalog,'I'));
  return tollSelection(matchCache.get(route),returning?leg.settings.tollBack??{}:leg.settings.tollOut??{},tollVehicleKey(v));
 }
 function dedup(sel,route,previous){
  if(!previous||route.source!=='osrm'||previous.route.source!=='osrm')return sel;
  const near=new Set(previous.sel.entries.filter(x=>x.enabled&&(1-x.position)*previous.route.distanceKm<=.35).map(x=>x.id));
  const entries=sel.entries.map(x=>x.enabled&&near.has(x.id)&&x.position*route.distanceKm<=.35?{...x,enabled:false,duplicateBoundary:true,observation:'Paso presupuestado en tramo anterior'}:x);
  return {...sel,entries,perTrip:sum(entries.filter(x=>x.enabled).map(x=>x.rateCOP??0)),missing:entries.filter(x=>x.enabled&&x.rateCOP===null).map(x=>x.name)};
 }
 function candidate(v,indices){
  const cold=indices.some(i=>plan.legs[i].preservation==='refrigerado');
  const use=configuredVehicle(v,cold?'refrigerado':'ambiente');
  const weightCapacity=Math.floor(use.payloadKg/(box.capacityKg+box.tareKg)+1e-9);
  let physicalCapacity=0;try{physicalCapacity=operationalCapacity(box,use).unitsPerVehicle;}catch{}
  const capacity=op.restrictVolume===true?physicalCapacity:weightCapacity;
  if(capacity<1)throw Error(op.restrictVolume?'El empaque no cabe por peso, volumen o estiba.':'El peso bruto de una unidad excede la carga útil.');
  const parts=new Map();let distance=0,prev=null,incomplete=false;
  for(const i of indices){
   const leg=plan.legs[i],out=validRoute(routes[leg.key]?.outbound);
   let ot=selectTolls(out,leg,use);
   if(op.mode==='continuo'&&(leg.settings.tollMode??'auto')==='auto')ot=dedup(ot,out,prev);
   prev=(leg.settings.tollMode??'auto')==='auto'?{route:out,sel:ot}:null;
   const outbound=operationalTravel(out,use,1,t,ot,leg.preservation==='refrigerado');
   const coldPrepHours=leg.preservation==='refrigerado'&&(op.mode==='relevo'||i===0||plan.legs[i-1].preservation!=='refrigerado')?t.refrigeratedPreCoolH:0;
   const coldPrep=coldPrepHours*(coldRate(use,'refrigerado')+fixedHour(use,t));
   const missing=(leg.settings.tollMode??'auto')==='auto'&&(ot.missing.length>0||out.source!=='osrm'||!catalog.length);
   incomplete||=missing;distance+=out.distanceKm;
   parts.set(i,{out,ot,outbound,coldPrep,coldPrepHours,missing});
  }
  if(dedicated){prev=null;for(const i of [...indices].reverse()){
   const leg=plan.legs[i],back=validRoute(routes[leg.key]?.returning);
   let bt=selectTolls(back,leg,use,true);if(op.mode==='continuo')bt=dedup(bt,back,prev);prev={route:back,sel:bt};
   const returning=operationalTravel(back,use,1,t,bt,false),missing=bt.missing.length>0||back.source!=='osrm'||!catalog.length;
   incomplete||=missing;distance+=back.distanceKm;Object.assign(parts.get(i),{back,bt,returning,missing:parts.get(i).missing||missing});
  }}
  if(use.maxDistanceKm!=null&&distance>use.maxDistanceKm)throw Error('Distancia máxima excedida');
  // A vehicle forbidden at toll stations is not viable when route coverage is unknown.
  if(use.allowsTolls===false&&(incomplete||indices.some(i=>parts.get(i).out.source!=='osrm'||!catalog.length||matchCache.get(parts.get(i).out)?.some(x=>x.layer!=='OCULTO'))))throw Error('Cobertura de peajes insuficiente para perfil local');
  const rate=fixedHour(use,t);
  const unitCost=sum(indices.map(i=>{const q=parts.get(i),l=plan.legs[i];const travel=q.outbound.total+(q.returning?.total??0)+q.coldPrep;const h=loading(i,1).hours+unloading(i+1,1).hours+wait(i);return travel+h*(rate+coldRate(use,l.preservation));}));
  return {vehicle:use,capacity,weightCapacity,physicalCapacity,parts,rate,unitCost,incomplete};
 }
 const segments=op.mode==='continuo'?[plan.legs.map((_,i)=>i)]:plan.legs.map((_,i)=>[i]);
 function score(groups,indices){
  const count=sum(groups.map(g=>g.count));let total=0;
  for(const i of indices){
   const l=plan.legs[i],load=loading(i,count),unload=unloading(i+1,count),h=load.hours+unload.hours+wait(i);
   total+=load.cost+unload.cost;
   for(const g of groups){const q=g.parts.get(i),travel=q.outbound.total+(q.returning?.total??0)+q.coldPrep,vehicleTime=h*(g.rate+coldRate(g.vehicle,l.preservation)),tollCost=q.outbound.tolls+(q.returning?.tolls??0);total+=g.count*(travel+vehicleTime+commercial*(travel+vehicleTime-tollCost));}
  }
  return total;
 }
 const selected=[];
 for(const indices of segments){
  const demand=Math.max(...indices.map(i=>plan.legs[i].units));
  const wanted=op.mode==='continuo'?op.vehicleId:plan.legs[indices[0]].settings.vehicleId??op.vehicleId;
  const candidates=[];let reason='';
  for(const v of p.vehicles){if(!auto&&v.id!==wanted)continue;try{candidates.push(candidate(v,indices));}catch(err){reason=err.message;}}
  if(!candidates.length)throw Error('Sin vehículo compatible. '+(auto?'Comprueba las dimensiones del empaque, el recorrido y la conservación.':reason));
  let solution;
  if(auto)solution=selectFleet(candidates,demand,groups=>score(groups,indices),{capacityFirst:true});
  else {const g=candidates[0],count=Math.ceil(demand/g.capacity);solution={groups:count?[{...g,count}]:[],method:'vehículo personalizado',evaluated:1};}
  const groups=solution.groups;
  if(auto)warnings.push('Flota recomendada por '+(op.restrictVolume?'peso, volumen y estiba':'peso bruto')+': menor número de vehículos y menor capacidad útil sobrante entre '+solution.evaluated+' configuraciones evaluadas; costo como desempate. Búsqueda mixta acotada para cargas grandes.');
  if(groups.some(g=>g.incomplete))warnings.push('La recomendación se basa en subtotales condicionados; los peajes sin tarifa no se tratan como gratuitos.');
  selected.push({indices,groups,fallback:candidates[0].vehicle});
 }
 const aggregateTravel=(groups,i,side)=>{
  const list=groups.map(g=>({q:g.parts.get(i)[side],n:g.count}));const result={};
  for(const k of ['fuel','parts','tires','supplies','time','cold','tolls','total','energyLow','energyHigh'])result[k]=sum(list.map(x=>x.q[k]*x.n));
  result.terrain=list[0]?.q.terrain;result.coverage=list[0]?.q.coverage??0;
  const count=sum(groups.map(g=>g.count));result.rates={fixedHour:count?sum(list.map(x=>x.q.rates.fixedHour*x.n))/count:0,wear:count?sum(list.map(x=>x.q.rates.wear*x.n))/count:0};return result;
 };
 function aggregateTolls(groups,i,side){
  const count=sum(groups.map(g=>g.count)),entries=groups.flatMap(g=>g.parts.get(i)[side].entries.map(x=>({...x,vehicleName:g.vehicle.name,vehicleCount:g.count})));
  return {entries,perTrip:count?sum(groups.map(g=>g.parts.get(i)[side].perTrip*g.count))/count:0,missing:[...new Set(groups.flatMap(g=>g.parts.get(i)[side].missing))],review:[...new Set(entries.filter(x=>x.enabled&&x.needsConfirmation).map(x=>x.name))],included:entries.filter(x=>x.enabled)};
 }
 for(const {indices,groups,fallback} of selected)for(const i of indices){
  const leg=plan.legs[i],out=validRoute(routes[leg.key]?.outbound),count=sum(groups.map(g=>g.count)),outbound=aggregateTravel(groups,i,'outbound'),ot=aggregateTolls(groups,i,'ot');
  const fleet=groups.map(g=>({id:g.vehicle.id,name:g.vehicle.name,count:g.count,capacity:g.capacity,weightCapacity:g.weightCapacity,physicalCapacity:g.physicalCapacity,vehicle:g.vehicle}));
  const coldPrep=sum(groups.map(g=>g.parts.get(i).coldPrep*g.count)),coldPrepHours=Math.max(0,...groups.map(g=>g.parts.get(i).coldPrepHours));
  const physicalUnits=sum(fleet.map(g=>g.physicalCapacity*g.count)),weightUnits=sum(fleet.map(g=>g.weightCapacity*g.count));
  if(!op.restrictVolume&&physicalUnits<leg.units)warnings.push('Tramo '+(i+1)+': '+leg.units+' empaques; capacidad estimada por estiba '+physicalUnits+'. Active la restricción por volumen si desea exigir que todos quepan físicamente.');
  const row={...leg,vehicle:groups[0]?.vehicle??fallback,fleet,count,out,outbound,ot,coldPrep,coldPrepHours,fixed:0,cost:outbound.total+coldPrep,incomplete:groups.some(g=>g.parts.get(i).missing),weightUnits,physicalUnits,volumeRestricted:op.restrictVolume===true,tollCoverage:(leg.settings.tollMode??'auto')==='manual'||out.source==='osrm'&&catalog.length>0};
  if(dedicated){const back=validRoute(routes[leg.key]?.returning),bt=aggregateTolls(groups,i,'bt'),returning=aggregateTravel(groups,i,'returning');Object.assign(row,{back,bt,returning,cost:row.cost+returning.total,returnTollCoverage:back.source==='osrm'&&catalog.length>0});}
  results[i]=row;
 }
 const rows=plan.nodes.map((row,i)=>{
  const prev=results[i-1],next=results[i],load=loading(i,next?.count??0),unload=unloading(i,prev?.count??0);
  const rates=(leg,cold=false)=>sum((leg?.fleet??[]).map(g=>g.count*(cold?coldRate(g.vehicle,leg.preservation):fixedHour(g.vehicle,t))));
  const timeCost=rates(next)*(load.hours+(next?wait(i):0))+rates(prev)*unload.hours;
  const coldTime=rates(next,true)*(load.hours+(next?wait(i):0))+rates(prev,true)*unload.hours;
  return {...row,loading:load.cost,unloading:unload.cost,timeCost,coldTime,handlingHours:load.hours+unload.hours,cost:row.cost+load.cost+unload.cost+timeCost+coldTime};
 });
 const maxUnits=op.mode==='relevo'&&op.reusePackaging!==true?sum(plan.legs.map(l=>l.units)):Math.max(...plan.legs.map(l=>l.units));
 const packageReferenceCost=maxUnits*(box.returnable?box.purchaseCOP/box.cycles+box.purchaseCOP*box.replacementPct/100:box.purchaseCOP);
 // El valor de referencia se informa incluso si ya forma parte del precio del producto.
 const packageCost=op.packagingIncluded?0:packageReferenceCost;
 const nodeCost=sum(rows.map(n=>n.cost)),transportCost=sum(results.map(l=>l.cost)),commercialCost=commercial*(transportCost-sum(results.map(l=>l.outbound.tolls+(l.returning?.tolls??0)))+sum(rows.map(n=>n.timeCost+n.coldTime))),total=nodeCost+transportCost+packageCost+commercialCost;
 const transitLossKg=sum(results.map(l=>l.transitLoss)),addedKg=sum(rows.map(n=>n.addedKg)),lossKg=sum(rows.map(n=>n.lossKg+(n.rejectedKg??0)))+transitLossKg;
 const forwardHours=sum(results.map(l=>l.out.durationMin/60+l.coldPrepHours))+sum(rows.map(n=>n.hours+n.handlingHours))+results.length*p.nodeCosts.waitingHours;
 warnings.push('Capacidades y dimensiones de planeación; la ruta OSRM no acredita restricciones de peso, altura ni ejes. Peajes condicionados al paso, categoría y sentido; no se presumen descuentos.');
 if(results.some(l=>l.fleet.some(g=>g.vehicle.coldScenario)))warnings.push('Frío: escenario anterior de adecuación de camión; no certifica temperatura ni capacidad térmica.');
 if(rows.some(n=>n.details.some(s=>s.missing)))warnings.push('Existen servicios sin tarifa estimable.');
 if(dedicated)warnings.push('Vuelta por ruta independiente, sin carga ni frío activo; consumo conservador sin ahorro por vacío.');
 if(op.mode==='relevo'&&op.reusePackaging!==true)warnings.push('Empaques independientes por tramo.');
 return {product:effectiveProduct(op),initialKg:plan.dispatch.netKg,initialUnits:plan.dispatch.units,kgPerPackage:plan.dispatch.kgPerPackage,initialGrossKg:plan.dispatch.grossKg,initialVolumeM3:plan.dispatch.volumeM3,firstLegUnits:plan.legs[0].units,firstLegGrossKg:plan.legs[0].kg+plan.legs[0].units*box.tareKg,firstLegVolumeM3:plan.legs[0].units*box.lengthM*box.widthM*box.heightM,addedKg,lossKg,transitLossKg,acceptedKg:plan.acceptedKg,nodes:rows,legs:results,totalVehicles:sum(selected.map(s=>sum(s.groups.map(g=>g.count)))),packageCost,packageReferenceCost,packagingIncluded:Boolean(op.packagingIncluded),nodeCost,transportCost,commercialCost,total,...(dedicated?{returnKm:sum(results.map(l=>l.back.distanceKm)),returnHours:sum(results.map(l=>l.back.durationMin/60)),returnCost:sum(results.map(l=>l.returning.total))}:{}),perKg:plan.acceptedKg>0?total/plan.acceptedKg:null,forwardHours,incomplete:results.some(l=>l.incomplete)||rows.some(n=>n.details.some(s=>s.missing)),outboundKm:sum(results.map(l=>l.out.distanceKm)),warnings:[...new Set(warnings)],fleetMode:auto?'auto':'manual'};
}
