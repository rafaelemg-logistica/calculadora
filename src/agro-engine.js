import {defaults as legacyDefaults,validateParameters} from './config.js';
import {vehicleCapacity} from './mango-engine.js';
import {hasPoint} from './routing.js';
import {matchTollsToRoute,tollSelection,tollVehicleKey} from './tolls.js?v=8';

export const KEY='calculadora-agrologistica-v1';
export const PRODUCTS=[
 {id:'mango',name:'Mango fresco',reference:'AGROSAVIA–RAP-E (2025), pp. 48–62',packagingKg:20,rejectPct:2.3},
 {id:'generic',name:'Otro producto agropecuario',reference:'Parámetros definidos por el usuario',packagingKg:20,rejectPct:0}
];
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
 packagingIncluded:true,returnPackaging:true,returnShare:100,mode:'continuo',vehicleId:'C2',
 preservation:'ambiente',rejectPct:2.3,nodes:[node('origin','origen'),node('destination','destino')],
 legs:{},parameters:structuredClone(parameters)};
}
export function newService(id){
 const s=serviceById(id);if(!s)throw Error('Servicio desconocido');
 return {id,rate:s.rate,unit:s.unit,hours:s.hours,fixed:0,lossPct:0,addedKg:0};
}
export function effectiveProduct(op){return op.product==='mango'?'Mango fresco':op.customProduct.trim()||'Otro producto agropecuario';}
export function effectivePackaging(op){
 const p=op.parameters.packaging.find(p=>p.id===op.packagingId);
 if(!p)throw Error('Seleccione el empaque');
 // El manual recomienda 10 kg para mangos maduros o pequeños; 20 kg máximo para verdes.
 return {...p,capacityKg:op.product==='mango'?Math.min(p.capacityKg,op.ripeness==='maduro'?10:20):p.capacityKg};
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
 if(!['mango','generic'].includes(op.product)||op.product==='generic'&&!op.customProduct.trim())throw Error('Indique el producto.');
 if(!['continuo','relevo'].includes(op.mode))throw Error('Modo de transporte inválido.');
 pct(op.rejectPct,'Rechazo final');pct(op.returnShare,'Recuperación de empaques');
 return true;
}
function nodeFlow(n,input){
 let kg=input;const details=[];let added=0,removed=0;
 for(const s of n.services){
  const spec=serviceById(s.id);if(!spec)throw Error('Servicio desconocido');
  const rate=num(s.rate,'Tarifa del servicio'),fixed=num(s.fixed,'Costo fijo'),hours=num(s.hours,'Horas del servicio');
  if(!['kg','lot','kgDay'].includes(s.unit))throw Error('Unidad de tarifa inválida.');
  const incoming=kg,cost=fixed+rate*(s.unit==='kg'?kg:s.unit==='kgDay'?kg*hours/24:1);
  const loss=kg*pct(s.lossPct,'Pérdida del servicio');
  const addition=s.id==='consolidacion'?num(s.addedKg,'Consolidación adicional',0,10000000):0;
  kg=kg-loss+addition;removed+=loss;added+=addition;
  details.push({id:s.id,name:spec.name,inputKg:incoming,outputKg:kg,lossKg:loss,addedKg:addition,cost,hours});
 }
 return {id:n.id,name:n.name,role:n.role,inputKg:input,outputKg:kg,lossKg:removed,addedKg:added,details,cost:sum(details.map(x=>x.cost)),hours:sum(details.map(x=>x.hours))};
}
export function planOperation(op){
 validateOperation(op);
 const dispatch=dispatchFromPackages(op),box=dispatch.box;
 let kg=dispatch.netKg;
 const nodes=[],legs=[];
 for(let i=0;i<op.nodes.length;i++){
  const n=op.nodes[i];
  if(i===op.nodes.length-1){const rejected=kg*pct(op.rejectPct,'Rechazo final');kg-=rejected;const row=nodeFlow(n,kg);row.rejectedKg=rejected;row.receivedKg=kg+rejected;nodes.push(row);kg=row.outputKg;break;}
  const row=nodeFlow(n,kg);nodes.push(row);kg=row.outputKg;
  const key=legKey(n,op.nodes[i+1]),settings=op.legs[key]??{};
  const vehicleId=op.mode==='continuo'?op.vehicleId:settings.vehicleId??op.vehicleId;
  const vehicle=op.parameters.vehicles.find(v=>v.id===vehicleId);
  if(!vehicle)throw Error('Vehículo inválido');
  const preservation=settings.preservation??op.preservation;
  if(!['ambiente','refrigerado'].includes(preservation))throw Error('Conservación no válida');
  if(preservation==='refrigerado'&&!vehicle.coldCapable)throw Error('El vehículo no admite refrigeración');
  const cap=vehicleCapacity(box,vehicle),units=kg===dispatch.netKg?dispatch.units:Math.max(0,Math.ceil(kg/box.capacityKg-1e-10));
  const transitLoss=kg*pct(settings.transitLossPct??0,'Merma en tránsito');
  legs.push({key,from:n.id,to:op.nodes[i+1].id,kg,transitLoss,units,vehicle,preservation,capacity:cap.unitsPerVehicle,required:Math.ceil(units/cap.unitsPerVehicle),settings});
  kg-=transitLoss;
 }
 const fleet=op.mode==='continuo'?Math.max(...legs.map(l=>l.required)):null;
 return {nodes,legs,fleet,box,dispatch,acceptedKg:kg};
}
function validRoute(r){if(!r||!Number.isFinite(r.distanceKm)||r.distanceKm<0||!Number.isFinite(r.durationMin)||r.durationMin<0)throw Error('Recorrido sin distancia válida.');return r;}
function toll(route,leg,catalog,direction){
 const settings=leg.settings,mode=settings.tollMode??'auto';
 if(mode==='manual')return {perTrip:num(settings[direction==='ida'?'manualOut':'manualBack']??0,'Peaje manual'),entries:[],missing:[]};
 const matches=matchTollsToRoute(route,catalog,leg.vehicle.tollCategory);
 return tollSelection(matches,settings[direction==='ida'?'tollOut':'tollBack']??{},tollVehicleKey(leg.vehicle));
}
function costTravel(route,leg,count,gross,parameters,tolls,cold){
 const t=parameters.transport,v=leg.vehicle,km=route.distanceKm,h=route.durationMin/60;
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
 const plan=planOperation(op),p=op.parameters,t=p.transport,box=plan.box;
 const results=[],warnings=[];let totalVehicles=0;
 const rc={returnLoadingPerKg:25,returnUnloadingPerKg:20,returnLoadingHours:.5,returnUnloadingHours:.5,...p.nodeCosts};
 // Retorno continuo por los mismos nodos en orden inverso; cada relevo retorna a su base.
 // La flota continua se dimensiona por el tramo más exigente y paga disposición una sola vez.
 const finalUnits=plan.legs.at(-1).units;
 const returnedFinal=op.returnPackaging&&box.returnable?Math.floor(finalUnits*op.returnShare/100):0;
 for(const [i,leg] of plan.legs.entries()){
  const out=validRoute(routes[leg.key]?.outbound),back=validRoute(routes[leg.key]?.returning);
  const count=plan.fleet??leg.required;
  totalVehicles+=op.mode==='relevo'?count:i===0?count:0;
  const returnedUnits=op.mode==='continuo'?returnedFinal:(op.returnPackaging&&box.returnable?Math.floor(leg.units*op.returnShare/100):0);
  // Conservador: usa geometría de cajas llenas para el retorno; no asume anidamiento.
  const maxEmpty=Math.min(Math.floor(leg.vehicle.payloadKg/Math.max(box.tareKg,.000001)),
   vehicleCapacity({...box,capacityKg:.000001},leg.vehicle).unitsPerVehicle);
  if(returnedUnits>maxEmpty*count)throw Error('Los empaques retornados superan la capacidad de regreso.');
  const ot=toll(out,leg,catalog,'ida'),bt=toll(back,leg,catalog,'regreso');
  const outbound=costTravel(out,leg,count,leg.kg+leg.units*box.tareKg,p,ot,leg.preservation==='refrigerado');
  const returnGrossKg=returnedUnits*box.tareKg;
  const returnLoadedVehicles=returnedUnits?Math.ceil(returnedUnits/maxEmpty):0;
  const returning=costTravel(back,leg,count,returnGrossKg,p,bt,false);
  const returnLoad=returnedUnits>0&&(op.mode==='relevo'||i===plan.legs.length-1);
  const returnUnload=returnedUnits>0&&(op.mode==='relevo'||i===0);
  const returnLoading=returnLoad?returnGrossKg*rc.returnLoadingPerKg:0;
  const returnUnloading=returnUnload?returnGrossKg*rc.returnUnloadingPerKg:0;
  const returnHandlingHours=(returnLoad?rc.returnLoadingHours:0)+(returnUnload?rc.returnUnloadingHours:0);
  const returnHandlingTime=returnHandlingHours*returnLoadedVehicles*t.vehicleTimeCOPPerH*leg.vehicle.costFactor;
  const returnHandlingCost=returnLoading+returnUnloading+returnHandlingTime;
  const returnCost=returning.total+returnHandlingCost;
  const fixed=(op.mode==='relevo'||i===0)?count*t.serviceFixedCOP*leg.vehicle.costFactor:0;
  const coldPrep=(leg.preservation==='refrigerado'&&(op.mode==='relevo'||i===0||plan.legs[i-1].preservation!=='refrigerado'))?count*t.refrigeratedPreCoolH*(leg.vehicle.coldFuelLh/3.785*t.dieselCOPPerGallon+leg.vehicle.coldEquipmentCOPH):0;
  if(out.source!=='osrm'||back.source!=='osrm')warnings.push('Tramo '+(i+1)+': distancia aproximada en al menos un sentido.');
  if((leg.settings.tollMode??'auto')==='auto'){
   if(!ot.entries.length||!bt.entries.length||ot.missing.length||bt.missing.length)warnings.push('Tramo '+(i+1)+': compruebe peajes; el catálogo no confirma todos los cobros.');
   for(const [direction,selection] of [['ida',ot],['regreso',bt]]){
    if(selection.review?.length)warnings.push('Tramo '+(i+1)+' ('+direction+'): revisar peajes '+selection.review.join(', ')+'. Los no incluidos no se cobran.');
    for(const g of selection.groups??[])warnings.push('Tramo '+(i+1)+' ('+direction+'): cobro conjunto '+g.names.join(' / ')+'. Revise condiciones; no se aplica descuento automático.');
    for(const x of selection.entries)if(x.restriction)warnings.push(x.name+': '+x.restriction+'. La ruta no ha sido validada para camiones.');
   }
  }
  results.push({...leg,out,back,count,returnedUnits,returnGrossKg,returnLoadedVehicles,returnLoading,returnUnloading,returnHandlingHours,returnHandlingTime,returnHandlingCost,returnCost,outbound,returning,fixed,coldPrep,ot,bt,
   cost:outbound.total+returnCost+fixed+coldPrep});
 }
 // Adjacent legs can match the same toll near a waypoint; flag it instead of silently deducing a free pass.
 for(const side of ['ot','bt']){
  const seen=new Map(),groups=new Map();
  for(const l of results){
   for(const x of l[side].entries??[]){
    if(x.enabled){if(seen.has(x.id))warnings.push('Peaje '+x.name+' aparece en varios tramos ('+(side==='ot'?'ida':'regreso')+'); revisa si corresponde a un solo paso.');seen.set(x.id,l.key);}
    if(x.chargeGroup){const previous=groups.get(x.chargeGroup);if(previous&&previous.key!==l.key&&previous.id!==x.id)warnings.push('Grupo de cobro '+x.chargeGroup+' en varios tramos: verifica condiciones del segundo paso.');groups.set(x.chargeGroup,{key:l.key,id:x.id});}
   }
  }
 }
 const rows=plan.nodes.map((row,i)=>{
  const previous=results[i-1],next=results[i];
  // No descargue/cargue implícito en una parada continua sin servicios. Con servicios
  // se supone manipulación de la carga completa; relevo siempre transfiere la carga.
  const handling=i===0||i===plan.nodes.length-1||row.details.length>0||op.mode==='relevo';
  const incomingKg=row.receivedKg??row.inputKg;
  const loading=next&&handling?row.outputKg*p.nodeCosts.loadingPerKg:0;
  const unloading=previous&&handling?incomingKg*p.nodeCosts.unloadingPerKg:0;
  const handleHours=(next&&handling?p.nodeCosts.loadingHours:0)+(previous&&handling?p.nodeCosts.unloadingHours:0);
  const wait=next&&op.mode==='continuo'&&i>0?row.hours:0;
  const vehicleTime= (next&&handling?next.count*p.nodeCosts.loadingHours*next.vehicle.costFactor:0)+
   (previous&&handling?previous.count*p.nodeCosts.unloadingHours*previous.vehicle.costFactor:0)+
   (next?next.count*(wait+p.nodeCosts.waitingHours)*next.vehicle.costFactor:0);
  const timeCost=vehicleTime*t.vehicleTimeCOPPerH;
  const coldTime=next&&next.preservation==='refrigerado'?next.count*(p.nodeCosts.waitingHours+(handling?p.nodeCosts.loadingHours:0)+wait)*(next.vehicle.coldFuelLh/3.785*t.dieselCOPPerGallon+next.vehicle.coldEquipmentCOPH):0;
  return {...row,loading,unloading,timeCost,coldTime,handlingHours:handleHours,cost:row.cost+loading+unloading+timeCost+coldTime};
 });
 // Compra por uso del máximo de empaques simultáneos; no cobrar otra vez en cada tramo.
 const maxUnits=op.mode==='relevo'?sum(plan.legs.map(l=>l.units)):Math.max(...plan.legs.map(l=>l.units));
 const purchase=op.packagingIncluded?0:maxUnits*(box.returnable?box.purchaseCOP/box.cycles:box.purchaseCOP);
 const washed=op.mode==='continuo'?returnedFinal:sum(results.map(l=>l.returnedUnits));
 const packageCost=purchase+washed*box.washingCOP+(op.packagingIncluded||!box.returnable?0:maxUnits*box.purchaseCOP*box.replacementPct/100);
 const returnTravelCost=sum(results.map(l=>l.returning.total)),returnHandlingCost=sum(results.map(l=>l.returnHandlingCost)),returnWashingCost=washed*box.washingCOP;
 const returnCost=returnTravelCost+returnHandlingCost+returnWashingCost;
 const returnDriveHours=sum(results.map(l=>l.back.durationMin/60)),returnHandlingHours=sum(results.map(l=>l.returnHandlingHours));
 const returnTolls=sum(results.map(l=>l.returning.tolls));
 const returnPending=results.filter(l=>(l.settings.tollMode??'auto')==='auto'&&(l.back.source!=='osrm'||!l.bt.entries.length||l.bt.missing.length||l.bt.review?.length)).length;
 const nodeCost=sum(rows.map(n=>n.cost)),transportCost=sum(results.map(l=>l.cost)),total=nodeCost+transportCost+packageCost;
 const transitLossKg=sum(results.map(l=>l.transitLoss));
 const addedKg=sum(rows.map(n=>n.addedKg)),lossKg=sum(rows.map(n=>n.lossKg+(n.rejectedKg??0)))+transitLossKg;
 const forwardHours=sum(results.map(l=>l.out.durationMin/60))+sum(rows.map(n=>n.hours+n.handlingHours))+results.length*p.nodeCosts.waitingHours;
 warnings.push('El regreso supone vehículos sin carga comercial, sin refrigeración, con los empaques vacíos recuperados. Cargue y descargue de empaques usan tarifas y tiempos editables; no se supone anidamiento ni ingreso por carga de retorno.');
 if(op.mode==='relevo')warnings.push('En relevo cada tramo utiliza su propio conjunto de empaques; se contabiliza su adquisición o uso y retorno a la base del tramo.');
 if(op.mode==='continuo'&&maxUnits>finalUnits)warnings.push('La carga pierde unidades de empaque en el recorrido; el retorno considera las unidades del último tramo. Los empaques liberados antes del destino no se recuperan automáticamente.');
 if(results.some(l=>l.transitLoss>0)&&op.rejectPct>0)warnings.push('La merma física declarada por tramo y el rechazo final deben corresponder a fenómenos distintos para evitar duplicidades.');
 return {product:effectiveProduct(op),initialKg:plan.dispatch.netKg,initialUnits:plan.dispatch.units,kgPerPackage:plan.dispatch.kgPerPackage,initialGrossKg:plan.dispatch.grossKg,initialVolumeM3:plan.dispatch.volumeM3,firstLegUnits:plan.legs[0].units,firstLegGrossKg:plan.legs[0].kg+plan.legs[0].units*box.tareKg,firstLegVolumeM3:plan.legs[0].units*box.lengthM*box.widthM*box.heightM,addedKg,lossKg,transitLossKg,acceptedKg:plan.acceptedKg,
  nodes:rows,legs:results,totalVehicles,returnedVehicles:totalVehicles,returnedUnits:op.mode==='continuo'?returnedFinal:sum(results.map(l=>l.returnedUnits)),packageCost,nodeCost,transportCost,total,
  perKg:plan.acceptedKg>0?total/plan.acceptedKg:null,forwardHours,returnTravelCost,returnHandlingCost,returnWashingCost,returnCost,returnDriveHours,returnHandlingHours,returnHours:returnDriveHours+returnHandlingHours,returnTolls,returnPending,returnVehicleKm:sum(results.map(l=>l.back.distanceKm*l.count)),returnLegs:(op.mode==='continuo'?[...results].reverse():results).map(l=>({key:l.key,from:l.to,to:l.from})),
  outboundKm:sum(results.map(l=>l.out.distanceKm)),returnKm:sum(results.map(l=>l.back.distanceKm)),warnings:[...new Set(warnings)]};
}
