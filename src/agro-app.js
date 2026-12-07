import {TRANSPORT_MASTER} from './transport-data.js';
import {catalogProduct,recommendations,relationFor,suggestPackaging,initializeCatalogOperation} from './catalog.js';
import {completeV8} from './toll-complement.js';
import {compileProfileMatrix,TOLL_REFERENCE_WARNING} from './profile-tolls.js';
import {newResourceService,hasResource} from './service-model.js';
import {operationalParameters,migrateOperational,profileRates,MASTER_ACTIVE} from './vehicle-model.js';
import {enrichRoute} from './terrain-provider.js';
import {newOperation,PRODUCTS,SERVICES,serviceById,newService,KEY,node,legKey,effectiveProduct,effectivePackaging,dispatchFromPackages,migrateDispatch,migrateCatalogProduct,validateOperation,calculateAgro} from './agro-engine.js?v=13';
import {defaults,validateParameters} from './config.js';
import {nodeCostRows,roundedCostRows,legCostRows} from './result-detail.js?v=12';
import {hasPoint,fetchRoadAlternatives,lineFallback} from './routing.js';
import {searchLocations,reverseLocation,fallbackCoordinateLabel,cleanPlaceDescription} from './geocode.js';
import {parseTollCatalog,matchTollsToRoute,tollSelection,tollVehicleKey,TOLL_CATALOG_VERSION,v8CategoryOptions} from './tolls.js?v=13';
const $=id=>document.getElementById(id),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(x,d=1)=>Number(x).toLocaleString('es-CO',{maximumFractionDigits:d}),cop=x=>x==null?'No disponible':'$ '+fmt(x,0);
let op=initializeCatalogOperation(migrateOperational(newOperation())),step=0,activeNode='origin',activeLeg=null,routes={},choices={},catalog=[],sequence=0,placement=null,fitNeeded=true;
let map=null,layers=null,marks=null,tiles=null,mapLoading=null,alternativeTiles=false,result=null,advancedDraft=null;
// Una operación de otra versión nunca debe impedir que la interfaz arranque.
let restoreNotice='',fleetError='';
try{
 const raw=localStorage.getItem(KEY);
 if(raw){
  try{
   const saved=JSON.parse(raw);
   if(!saved||!Array.isArray(saved.nodes)||saved.nodes.length<2||!saved.parameters)throw Error('Formato de operación no válido');
   const defaults=newOperation();
   const migrated=migrateOperational({...defaults,...migrateDispatch(migrateCatalogProduct({...saved})),legs:saved.legs??{}});
   validateParameters(migrated.parameters);
   if(!migrated.parameters.packaging.some(p=>p.id===migrated.packagingId)||!PRODUCTS.some(p=>p.id===migrated.product)||!migrated.nodes.every(n=>n&&typeof n.id==='string'&&Array.isArray(n.services)&&n.services.every(s=>s&&serviceById(s.id))))throw Error('Operación guardada incompatible');
   op=migrated;
   for(const n of op.nodes)n.name=cleanPlaceDescription(n.name);
   const p=catalogProduct(op.product);if(p&&!p.states.includes(op.ripeness))op.ripeness=p.defaultState;
   delete op.returnPackaging;delete op.returnShare;
   for(const leg of Object.values(op.legs)){delete leg.returnRouteIndex;delete leg.manualBack;if(op.cycleMode!=='dedicado')delete leg.tollBack;}
   if(op.tollCatalogVersion!==TOLL_CATALOG_VERSION){for(const s of Object.values(op.legs)){delete s.tollOut;delete s.tollBack;}op.tollCatalogVersion=TOLL_CATALOG_VERSION;}
  }catch(e){
   try{localStorage.setItem(KEY+'-respaldo-'+Date.now(),raw);}catch{}
   op=initializeCatalogOperation(migrateOperational(newOperation()));
   restoreNotice='La operación guardada no era compatible. Se abrió una operación nueva y se intentó conservar una copia local de la anterior.';
  }
 }
}catch{}

const save=()=>{op.tollCatalogVersion=TOLL_CATALOG_VERSION;try{op.quantity=dispatchFromPackages(op).netKg;}catch{op.quantity=null;}try{localStorage.setItem(KEY,JSON.stringify(op));}catch{}};
const color=n=>n.role==='origen'?'origin':n.role==='destino'?'dest':'mid';
const hex=n=>n.role==='origen'?'#0d8944':n.role==='destino'?'#86399b':'#09a4de';
const label=(n,i=op.nodes.indexOf(n))=>n.name|| (n.role==='origen'?'Origen':n.role==='destino'?'Destino':'Nodo '+i);
const byId=id=>op.nodes.find(n=>n.id===id);
const roleName=n=>n.role==='origen'?'Origen':n.role==='destino'?'Destino':'Parada intermedia';
const mangoReference=(pages='')=>'<a class="source-ref" href="https://doi.org/10.21930/agrosavia.manual.7408041" target="_blank" rel="noopener">García Muñoz et al. (2025)'+(pages?', pp. '+esc(pages):'')+' ↗</a>';
const routePairs=()=>op.nodes.slice(0,-1).map((a,i)=>({a,b:op.nodes[i+1],key:legKey(a,op.nodes[i+1])}));
const legSettings=k=>op.legs[k]??(op.legs[k]={});
const validPoints=()=>op.nodes.every(hasPoint);
function error(message=''){$('error').textContent=message;$('error').hidden=!message;}
function status(message){$('map-status').textContent=message;}
function option(value,name,selected){return '<option value="'+esc(value)+'" '+(value===selected?'selected':'')+'>'+esc(name)+'</option>';}
function number(label,id,value,min=0,max='',step='any'){return '<label>'+esc(label)+'<input type="number" data-op="'+esc(id)+'" min="'+min+'" '+(max!==''?'max="'+max+'" ':'')+'step="'+step+'" value="'+esc(value??'')+'" placeholder="Ingrese la cantidad"></label>';}
function select(label,id,value,options){return '<label>'+esc(label)+'<select data-op="'+esc(id)+'">'+options.map(([v,n])=>option(v,n,value)).join('')+'</select></label>';}
function check(label,id,value){return '<label class="check"><input type="checkbox" data-op="'+esc(id)+'" '+(value?'checked':'')+'>'+esc(label)+'</label>';}
const preserveOptions=[['ambiente','Ambiente ventilado'],['refrigerado','Refrigerado']];
function vehicleFor(key){return op.parameters.vehicles.find(v=>v.id===(op.mode==='continuo'?op.vehicleId:op.legs[key]?.vehicleId??op.vehicleId));}
function coldAvailable(key=null){
 if(!MASTER_ACTIVE)return true;
 if(op.fleetMode!=='manual')return op.parameters.vehicles.some(v=>v.coldCapable);
 return key?Boolean(vehicleFor(key)?.coldCapable):routePairs().every(({key})=>vehicleFor(key)?.coldCapable);
}
function preservationOptions(key=null){return preserveOptions.filter(([id])=>id!=='refrigerado'||coldAvailable(key));}
function normalizeCold(){
 if(!MASTER_ACTIVE||op.fleetMode!=='manual')return false;
 let changed=false;
 // A global cold choice cannot be imposed on incompatible vehicles.
 if(op.preservation==='refrigerado'&&!coldAvailable()){
  if(op.mode==='relevo')for(const {key} of routePairs()){const s=legSettings(key);if(s.preservation==null&&coldAvailable(key))s.preservation='refrigerado';}
  op.preservation='ambiente';changed=true;
 }
 for(const {key} of routePairs()){const s=op.legs[key];if(s?.preservation==='refrigerado'&&!coldAvailable(key)){s.preservation='ambiente';changed=true;}}
 return changed;
}
function dispatchSummary(){
 const box=effectivePackaging(op);
 try{
  const d=dispatchFromPackages(op);
  return '<strong>'+fmt(d.units,0)+' unidades · '+fmt(d.netKg,3)+' kg netos</strong><small>Peso con empaque: '+fmt(d.grossKg,3)+' kg · Espacio que ocupa: '+fmt(d.volumeM3,3)+' m³</small>';
 }catch(e){
  return '<strong>— kg netos</strong><small>'+esc(op.packageKg===null||op.packageCount===null?'Indique el peso por unidad y el número de empaques.':e.message)+'</small>';
 }
}
function updateDispatchSummary(){
 const el=$('dispatch-summary');if(el)el.innerHTML=dispatchSummary();
}
function productPanel(){
 const box=effectivePackaging(op),prod=catalogProduct(op.product),recs=recommendations(op.product,op.ripeness),rel=relationFor(op),suggested=recs[0];
 const byId=new Map(op.parameters.packaging.map(x=>[x.id,x]));
 const options=[...recs.filter(r=>byId.has(r.empaque_id)).map(r=>[r.empaque_id,byId.get(r.empaque_id).name+(r.prioridad===1?' · Sugerido':'')]),...op.parameters.packaging.filter(x=>!recs.some(r=>r.empaque_id===x.id)).map(x=>[x.id,x.name+(prod?' · No recomendado':'')])];
 const stateLabels={verde:'Verde maduro',pinton:'Pintón',maduro:'Maduro o pequeño',general:'General'};
 const safeLink=(u,title)=>typeof u==='string'&&/^https?:\/\//.test(u)?'<a href="'+esc(u)+'" target="_blank" rel="noopener">'+esc(title)+'</a>':'';
 return '<h2>¿Qué producto vas a transportar?</h2><p>Te sugerimos un empaque y su peso. Puedes cambiar los datos antes de indicar cuántas unidades enviarás.</p>'+
 select('Producto','product',op.product,PRODUCTS.map(x=>[x.id,x.name]))+
 (op.product==='generic'?'<label>Nombre del producto<input data-op="customProduct" value="'+esc(op.customProduct)+'" placeholder="Ej. papa, mora, plátano"></label>':'')+
 (prod?.states.length>1?select('Estado del producto','ripeness',prod.states.includes(op.ripeness)?op.ripeness:prod.defaultState,prod.states.map(s=>[s,stateLabels[s]??s])):'')+
 (suggested?'<div class="note"><strong>Empaque sugerido: '+esc(byId.get(suggested.empaque_id)?.name??'')+'</strong><small>'+esc(suggested.kg_sugerido)+' kg por unidad'+'</small><button type="button" data-suggest-package>Restablecer sugerencia</button></div>':'<div class="note">Producto aún sin recomendación técnica en el maestro; el empaque inicial es un escenario editable.</div>')+
 select('1. Tipo de empaque','packagingId',op.packagingId,options)+
 (prod&&!rel?'<div class="note" role="status">Este empaque no se recomienda para este producto; sin embargo, se realizará el cálculo como un escenario.</div>':'')+
 '<div class="fields">'+
 number('2. Kilos de producto por empaque','packageKg',op.packageKg,.001,box.capacityKg)+
 number('3. ¿Cuántos empaques vas a enviar?','packageCount',op.packageCount,1,10000000,1)+'</div>'+
 '<div class="note" id="dispatch-summary" aria-live="polite">'+dispatchSummary()+'</div>'+
 check('El precio del producto ya incluye el empaque','packagingIncluded',op.packagingIncluded)+
 (rel?'<small>'+safeLink(rel.fuente_url,'Recomendación técnica')+'</small>':'')+
 '<small>Indica la cantidad antes de preparar el producto en origen. Si agregas o retiras producto en el camino, se estima de nuevo el número de empaques.</small>';
}
function nodesPanel(){
 const endpoints=op.nodes[0]&&hasPoint(op.nodes[0])&&hasPoint(op.nodes.at(-1));
 return '<h2>¿De dónde sale y a dónde va el producto?</h2><p>Ubica el origen y el destino. Si necesitas hacer paradas, agrégalas en el orden del viaje.</p>'+
 op.nodes.map((n,i)=>'<article class="node-card"><div class="node-head"><span class="pin '+color(n)+'">'+(i+1)+'</span><strong>'+esc(n.role==='intermedio'?'Parada intermedia':n.role==='origen'?'Origen · producción':'Destino · recepción')+'</strong></div>'+
 '<label>Ubicación<div class="row"><input data-location="'+esc(n.id)+'" value="'+esc(n.name)+'" placeholder="Buscar municipio o lugar"><button data-search="'+esc(n.id)+'">Buscar</button><button data-place="'+esc(n.id)+'">En mapa</button></div></label>'+
 '<small>'+ (hasPoint(n)?fmt(n.lat,5)+'°, '+fmt(n.lng,5)+'°':'Seleccione una ubicación')+'</small><div class="search-results" data-matches="'+esc(n.id)+'"></div>'+
 (n.role==='intermedio'?'<div class="node-tools"><button data-move="'+esc(n.id)+'" data-direction="-1" '+(i===1?'disabled':'')+'>↑ Antes</button><button data-move="'+esc(n.id)+'" data-direction="1" '+(i===op.nodes.length-2?'disabled':'')+'>↓ Después</button><button data-remove="'+esc(n.id)+'">Eliminar</button></div>':'')+'</article>').join('')+
 '<button class="primary" id="add-node" '+(!endpoints||op.nodes.length>=12?'disabled':'')+'>＋ Agregar parada</button>'+
 '<p class="note">Puedes elegir un punto en el mapa o mover su marcador. Máximo 12 lugares.</p>';
}
function serviceEditor(n,s,j){
 const spec=serviceById(s.id);
 return '<div class="service"><div class="service-title"><strong>'+esc(spec?.name??s.id)+'</strong><div class="node-tools"><button data-service-move="'+esc(n.id)+'" data-index="'+j+'" data-direction="-1" '+(j===0?'disabled':'')+'>↑</button><button data-service-move="'+esc(n.id)+'" data-index="'+j+'" data-direction="1" '+(j===n.services.length-1?'disabled':'')+'>↓</button><button data-service-remove="'+esc(n.id)+'" data-index="'+j+'">×</button></div></div>'+
 '<small>'+esc(spec?.group)+' · '+(op.product==='mango'&&spec?.pages?mangoReference(spec.pages):'Valor de referencia')+'</small>'+
 '<div class="fields">'+select('Modelo de costo','svc:'+n.id+':'+j+':costMode',s.costMode??'manual',[...(hasResource(s.id)?[['recursos','Recursos y productividad V0.7']]:[['sin_tarifa','Sin tarifa: subtotal incompleto']]),['manual','Tarifa personalizada']])+((s.costMode??'manual')==='recursos'?select('Productividad','svc:'+n.id+':'+j+':scenario',s.scenario??'base',[['lento','Baja'],['base','Base'],['rapido','Alta']]):'')+((s.costMode??'manual')==='manual'?number('Valor ($)','svc:'+n.id+':'+j+':rate',s.rate)+
 select('¿Cómo se cobra?','svc:'+n.id+':'+j+':unit',s.unit,[['kg','Por kilo de producto'],['lot','Por toda la carga'],['kgDay','Por kilo al día']]):'')+
 number('Costo adicional fijo ($)','svc:'+n.id+':'+j+':fixed',s.fixed)+((s.costMode??'manual')!=='recursos'||['almacenamiento','frio'].includes(s.id)?number('Tiempo del servicio (horas)','svc:'+n.id+':'+j+':hours',s.hours):'<small>Tiempo calculado por productividad.</small>')+select('¿El vehículo permanece ocupado?','svc:'+n.id+':'+j+':holdVehicle',String(s.holdVehicle??true),[['false','No · producto en el nodo'],['true','Sí · vehículo en espera']])+
 number('Producto que se descarta (%)','svc:'+n.id+':'+j+':lossPct',s.lossPct,0,100)+
 (s.id==='consolidacion'?number('Kilos del mismo producto que se agregan','svc:'+n.id+':'+j+':addedKg',s.addedKg):'')+'</div>'+
 (s.id==='transformacion'?'<small>Se calcula el costo y la pérdida indicada, sin cambiar el tipo de producto ni de empaque.</small>':'')+'</div>';
}
function servicesPanel(){
 const n=byId(activeNode)??op.nodes[0];activeNode=n.id;
 const remaining=SERVICES.filter(s=>!n.services.some(x=>x.id===s.id));
 return '<h2>Servicios en cada parada</h2><p>Elige el lugar que quieres editar.</p>'+
 '<div class="node-picker" role="group" aria-label="Elegir lugar">'+op.nodes.map((x,i)=>
 '<button type="button" class="node-choice '+color(x)+'" data-edit-node="'+esc(x.id)+'" aria-pressed="'+(x.id===n.id)+'"><span class="pin '+color(x)+'">'+(i+1)+'</span><span class="choice-copy"><strong>'+esc(label(x))+'</strong><small>'+roleName(x)+' · '+x.services.length+(x.services.length===1?' servicio':' servicios')+'</small></span>'+(x.id===n.id?'<span class="selected-check" aria-label="Seleccionado">✓</span>':'')+'</button>').join('')+'</div>'+
 '<section class="node-editor '+color(n)+'" aria-label="Servicios del lugar seleccionado"><div class="editor-heading"><span class="pin '+color(n)+'">'+(op.nodes.indexOf(n)+1)+'</span><div><small>ESTÁS EDITANDO · '+roleName(n)+'</small><h3>'+esc(label(n))+'</h3></div></div>'+
 '<p class="editor-help">'+(n.role==='origen'?'Prepara el producto antes de enviarlo.':n.role==='destino'?'Recibe y conserva el producto.':'Agrega los servicios que necesitas en esta parada.')+'</p>'+
 '<label>Agregar servicio<select id="service-picker"><option value="">Elige un servicio</option>'+
 remaining.sort((a,b)=>Number(b.suggest.includes(n.role))-Number(a.suggest.includes(n.role))).map(s=>option(s.id,s.name,'')).join('')+'</select></label>'+
 '<small>Solo se cobran los servicios que agregues.</small>'+
 (n.services.length?n.services.map((s,j)=>serviceEditor(n,s,j)).join(''):'<p class="empty-services">No has agregado servicios en este lugar.</p>')+
 '</section><p class="plain-hint">El cargue y descargue se calculan cuando se necesitan. Los tiempos y tarifas de servicios son aproximaciones editables.</p>';
}
function fleetSummary(){
 if(!result)return '<small>'+esc(fleetError||'La recomendación se calculará cuando estén disponibles el envío y los recorridos.')+'</small>';
 const legs=op.mode==='continuo'?result.legs.slice(0,1):result.legs;
 return '<p><strong>'+(op.fleetMode==='manual'?'Configuración personalizada':'Configuración recomendada')+'</strong> · '+fmt(result.totalVehicles,0)+' vehículos</p>'+
 legs.map(l=>'<div class="note">'+(op.mode==='relevo'?'<strong>'+esc(label(byId(l.from))+' → '+label(byId(l.to)))+'</strong><br>':'')+
 (l.fleet??[]).map(g=>esc(g.count+' × '+g.name)+' · '+fmt(g.count*g.vehicle.payloadKg,0)+' kg útiles').join('<br>')+'<br><small>'+fmt(l.units,0)+' empaques del tramo · capacidad por peso: '+fmt(l.weightUnits??0,0)+' · capacidad por estiba: '+fmt(l.physicalUnits??0,0)+'</small>'+'</div>').join('')+
 '<small>'+(op.restrictVolume?'Restricción: peso, volumen y estiba.':'Restricción: solo peso bruto. La estiba es informativa.')+'</small>'+(!op.restrictVolume&&result.legs.some(l=>l.physicalUnits<l.units)?'<p class="warn">El número de empaques puede exceder el espacio disponible. Marca la restricción por volumen para ajustar la flota.</p>':'')+(result.incomplete?'<small>Presupuesto condicionado o incompleto; hay costos no estimables.</small>':'');
}
const tbl=(heads,rows)=>'<div class="table-scroll"><table><thead><tr>'+heads.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const tollCategoryLabel=x=>x.categoryResolved?x.category+(x.referenceOnly?' (ref.)':''):'No estimable';
function tollAmount(amount,coverage,missing=0){return coverage===false||missing>0?amount>0?cop(amount)+' (subtotal)':'No estimable':cop(amount);}
function autoTollSummary(key){
 const l=result?.legs.find(x=>x.key===key);if(!l)return '<small>Aún no hay recomendación calculable.</small>';
 return '<small>Las tarifas se aplican por configuración. Para ajustar una tarifa individual, cambia a vehículo personalizado.</small>'+
 tbl(['Estación','Vehículo','Categoría','Tarifa unitaria','Cantidad','Costo','Observación'],l.ot.entries.map(x=>[x.name,x.vehicleName??'',tollCategoryLabel(x),x.rateCOP===null?'Sin tarifa':cop(x.rateCOP),x.vehicleCount??l.count,x.enabled?x.rateCOP===null?'Sin estimar':cop(x.rateCOP*(x.vehicleCount??l.count)):'Excluido',x.observation??'']))+
 '<p>Peajes de ida: '+tollAmount(l.outbound.tolls,l.tollCoverage,l.ot.missing.length)+'</p>'+(l.tollCoverage===false?'<small>Sin geometría vial o catálogo disponible. Reintenta la ruta para estimar los peajes.</small>':!l.ot.entries.length?'<small>No se identificaron estaciones en esta ruta vial.</small>':'');
}
function updateFleetSuggestion(){if(!MASTER_ACTIVE||step!==3)return;const target=$('fleet-suggestion');if(target)target.innerHTML=fleetSummary();const tolls=$('fleet-tolls');if(tolls)tolls.innerHTML=autoTollSummary(activeLeg);}
function transportPanel(){
 const pairs=routePairs(),pair=pairs.find(x=>x.key===activeLeg)??pairs[0];
 activeLeg=pair?.key??null;
 const s=pair?op.legs[pair.key]??{}:{};
 const v=op.parameters.vehicles.find(x=>x.id===op.vehicleId);
 return '<h2>¿Cómo vas a transportar el producto?</h2>'+
 '<section class="transport-general"><h3>Transporte de toda la ruta</h3>'+
 select('¿Usarás los mismos vehículos?','mode',op.mode,[['continuo','Sí, los mismos en toda la ruta'],['relevo','No, vehículos independientes por tramo']])+(op.mode==='relevo'?select('Empaques entre tramos','reusePackaging',String(op.reusePackaging??false),[['true','Conservar empaques'],['false','Empaques independientes']]):'')+
 (MASTER_ACTIVE?select('Selección de vehículos','fleetMode',op.fleetMode??'auto',[['auto','Recomendar automáticamente'],['manual','Personalizar vehículo']]) +check('Restringir también por volumen y estiba','restrictVolume',op.restrictVolume===true)+'<div id="fleet-suggestion">'+fleetSummary()+'</div>':'')+
 (!MASTER_ACTIVE||op.fleetMode==='manual'?select(op.mode==='continuo'?'Tipo de vehículo':'Vehículo de referencia','vehicleId',op.vehicleId,op.parameters.vehicles.map(v=>[v.id,v.name+(!MASTER_ACTIVE?' · '+fmt(v.payloadKg,0)+' kg':'')]))+
 '<small>'+esc(v?.name??'')+' · '+fmt(v?.payloadKg??0,0)+' kg operativos estimados · carrocería de referencia.</small>':'')+
 select('Alcance del vehículo','cycleMode',op.cycleMode??'ida',[['ida','Solo entrega (ida)'],['dedicado','Vehículo dedicado (ida y vuelta vacío)']])+
 select('Modalidad económica','contractMode',op.contractMode??'propio',[['propio','Costo operativo propio'],['contratado','Contratación estimada con recargo']])+(op.contractMode==='contratado'?number('Recargo comercial (%)','commercialPct',op.commercialPct??0,0,100)+'<small>Sobre costos del vehículo, sin peajes ni servicios de terceros. No equivale a una cotización.</small>':'')+
 select('¿Cómo se conserva el producto durante el viaje?','preservation',op.preservation,preservationOptions())+
 number('Producto rechazado al llegar (%)','rejectPct',op.rejectPct,0,100)+
 '<small>Frío: escenario ilustrativo solo para camiones livianos compatibles; no certifica temperatura. No incluyas aquí las pérdidas que ya registraste durante el viaje.</small></section>'+
 '<h3 class="segment-title">Transporte por tramo</h3><p>Elige el recorrido que quieres ajustar.</p>'+
 '<div class="segment-picker" role="group" aria-label="Elegir tramo">'+pairs.map(({a,b,key},i)=>'<button type="button" class="segment-choice" data-edit-leg="'+esc(key)+'" aria-pressed="'+(key===activeLeg)+'"><span class="segment-number">'+(i+1)+'</span><span class="choice-copy"><strong>'+esc(label(a))+' → '+esc(label(b))+'</strong><small>'+(routes[key]?.outbound?fmt(routes[key].outbound.distanceKm,1)+' km':'Sin distancia')+'</small></span>'+(key===activeLeg?'<span class="selected-check" aria-label="Seleccionado">✓</span>':'')+'</button>').join('')+'</div>'+
 (pair?'<section class="segment-editor"><div class="editor-heading"><span class="segment-number">'+(pairs.indexOf(pair)+1)+'</span><div><small>ESTÁS EDITANDO · TRAMO</small><h3>'+esc(label(pair.a))+' → '+esc(label(pair.b))+'</h3></div></div>'+
 (op.mode==='relevo'&&(!MASTER_ACTIVE||op.fleetMode==='manual')?select('Vehículo de este tramo','leg:'+pair.key+':vehicleId',s.vehicleId??op.vehicleId,op.parameters.vehicles.map(v=>[v.id,v.name])):'')+
 select('Conservación en este tramo','leg:'+pair.key+':preservation',s.preservation??'',[['','Igual a toda la ruta'],...preservationOptions(pair.key)])+
 number('Pérdida de producto durante el viaje (%)','leg:'+pair.key+':transitLossPct',s.transitLossPct??0,0,100)+
 select('Peajes','leg:'+pair.key+':tollMode',s.tollMode??'auto',[['auto','Automáticos según la ruta'],['manual','Ingresar el valor total']])+
 ((s.tollMode??'auto')==='manual'?'<div class="fields">'+number('Peajes ($ por vehículo)','leg:'+pair.key+':manualOut',s.manualOut??0)+'</div>':'<details><summary>Detalle de peajes automáticos'+(MASTER_ACTIVE&&op.fleetMode!=='manual'?'':' (ajuste opcional)')+'</summary>'+(MASTER_ACTIVE&&op.fleetMode!=='manual'?'<div id="fleet-tolls">'+autoTollSummary(pair.key)+'</div>':tollEditor(pair.key))+'</details>')+'</section>':'');
}
function tollEditor(key){
 const row=routes[key];if(!row)return '<small>Ubica los lugares para consultar los peajes.</small>';
 const s=op.legs[key]??{},v=op.parameters.vehicles.find(v=>v.id===(op.mode==='continuo'?op.vehicleId:s.vehicleId??op.vehicleId));
 return '<p class="plain-hint">Base Colombia 2026. Los peajes encontrados se incluyen automáticamente con la tarifa de referencia del vehículo. La categoría y el presupuesto se asignan automáticamente. Los ajustes son opcionales. Una tarifa faltante no equivale a un peaje gratis.</p>'+['outbound'].map((direction,i)=>{
  const field='tollOut',matches=matchTollsToRoute(row[direction],catalog,v?.tollCategory??'I');
  const sel=tollSelection(matches,s[field]??{},tollVehicleKey(v));
  return '<h3>Peajes · '+tollAmount(sel.perTrip,row[direction].source==='osrm'&&catalog.length>0,sel.missing.length)+' por vehículo</h3>'+ (sel.entries.map(x=>{
   const data=' data-toll="'+esc(key)+'" data-direction="'+field+'" data-id="'+esc(x.id)+'"';
   const cats=(x.v8?v8CategoryOptions(x):[...new Set([x.category,...Object.keys(x.rates??{}),...Object.keys(x.effectiveRates??{})])]).sort((a,b)=>a.localeCompare(b,'es',{numeric:true}));
   const options=cats.map(c=>option(c,c+(x.vehicleDescriptions?.[c]?' · '+x.vehicleDescriptions[c]:'')+(x.v8&&!x.tariffs[c].eligible?' · Por confirmar':''),x.categoryResolved?x.category:'')).join('');
   return '<div class="toll-edit"><label class="check"><input type="checkbox"'+data+' data-field="enabled" '+(x.enabled?'checked':'')+'>'+esc(x.name)+'</label>'+
   '<small>'+esc(x.department||'')+' · '+esc(x.v8?(x.documentedNoCharge?'Sin cobro según la base':x.rateCOP===null?'Sin tarifa disponible':x.reserve?'Reserva de presupuesto':x.referenceOnly?'Tarifa de referencia':'Tarifa estimada'):(x.routeUse==='REVISIÓN MANUAL'?'Revisar antes de incluir':'Candidato preliminar'))+' · '+esc(x.chargeStatus||'')+'</small>'+
   (x.direction?'<small>Sentido: '+esc(x.direction)+'</small>':'')+
   '<label>Categoría en esta estación<select'+data+' data-field="category">'+(x.needsCategory?'<option value="" '+(!x.categoryResolved?'selected':'')+'>Sin categoría estimable</option>':'')+options+'</select></label>'+
   '<label>Tarifa por vehículo ($)<input type="number" min="0" step="1"'+data+' data-field="rateCOP" value="'+esc(x.rateCOP??'')+'" placeholder="Sin tarifa de referencia"></label>'+
   '<small>'+esc(x.rateOrigin)+' · '+esc(x.tariffDate||x.reportedThrough||'Fecha sin confirmar')+'</small>'+
   (x.observation?'<p class="warn toll-observation">'+esc(x.observation)+'</p>':'')+(x.rule?'<p class="warn">'+esc(x.rule)+'</p>':'')+(x.restriction?'<p class="warn">'+esc(x.restriction)+'</p>':'')+
   (x.tariffReason?'<small>'+esc(x.tariffReason)+'</small>':'')+(x.scope?'<small>'+esc(x.scope)+'</small>':'')+(x.tariffSource?'<small>Fuente: '+esc(x.tariffSource)+'</small>':'')+'</div>';
  }).join('')||'<small>No se encontraron peajes en el mapa. Puedes ingresar el valor si lo conoces.</small>');
 }).join('');
}
function renderPanel(){
 $('panel').innerHTML=step===0?productPanel():step===1?nodesPanel():step===2?servicesPanel():step===3?transportPanel():
 '<h2>Resumen del envío</h2><p>Puedes volver a cualquier paso para ajustar el cálculo.</p><div class="note">'+esc(effectiveProduct(op))+' · '+fmt(op.packageCount,0)+' empaques · '+fmt(op.quantity,3)+' kg · '+op.nodes.length+' nodos</div><div class="node-tools"><button data-step="2">Editar servicios</button><button data-step="3">Editar transporte</button></div>';
 $('prev').disabled=step===0;$('next').hidden=step===4;$('next').textContent=step===3?'Calcular →':'Continuar →';
 document.querySelectorAll('#steps button').forEach(b=>{b.classList.toggle('active',+b.dataset.step===step);b.setAttribute('aria-current',+b.dataset.step===step?'step':'false');});
 const showingResult=step===4;
 const mapCard=$('map-card'),target=showingResult?$('result-map-slot'):$('workspace');
 if(mapCard.parentElement!==target){target.appendChild(mapCard);fitNeeded=true;}
 $('workspace').hidden=showingResult;
 $('results').hidden=!showingResult;
 renderChain();renderOptions();renderResult();
}
function renderChain(){$('chain').innerHTML=op.nodes.map((n,i)=>(i?' <span>→</span> ':'')+'<button data-focus-node="'+esc(n.id)+'" class="'+color(n)+(step===2&&n.id===activeNode?' node-active':'')+'" aria-pressed="'+(step===2&&n.id===activeNode)+'">'+(i+1)+'. '+esc(label(n))+(n.services.length?' · '+n.services.length+' serv.':'')+'</button>').join('');}
function renderOptions(){
 $('route-options').innerHTML=routePairs().filter(x=>choices[x.key]?.length>1).map(({a,b,key},i)=>'<div class="route-option"><span>'+esc(label(a))+' → '+esc(label(b))+'</span><select aria-label="Ruta alternativa" data-route="'+esc(key)+'">'+choices[key].map((r,j)=>option(String(j),'Ruta '+(j+1)+' · '+fmt(r.distanceKm)+' km · '+fmt(r.durationMin/60)+' h',String(op.legs[key]?.routeIndex??0))).join('')+'</select></div>').join('');
}
function renderResult(){
 if(step!==4)return;
 const summary=$('result-summary'),breakdown=$('result-breakdown');
 if(!result){
  summary.innerHTML='<h2 id="result-title">Resumen del envío</h2><div class="result-card">No hay un cálculo válido. '+esc(validPoints()?$('error').textContent||'Revisa los parámetros.':'Ubica todos los lugares.')+'</div><button data-step="3">Volver a transporte</button>';
  breakdown.innerHTML='';return;
 }
 const r=result,metric=(title,value,primary=false)=>'<div class="metric'+(primary?' metric-total':'')+'"><small>'+esc(title)+'</small><strong>'+esc(value)+'</strong></div>';
 const costTable=(heads,rows,total,totalLabel)=>{
  const data=roundedCostRows(rows,total);
  return '<div class="table-scroll"><table class="cost-detail"><thead><tr>'+heads.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+data.map(x=>'<tr data-cost-cop="'+x.displayCOP+'">'+x.cells.map(c=>'<td>'+esc(c)+'</td>').join('')+'<td>'+esc(x.labelCOP??cop(x.displayCOP))+'</td></tr>').join('')+'</tbody><tfoot><tr data-total-cop="'+Math.round(total)+'"><th scope="row" colspan="'+(heads.length-1)+'">'+esc(totalLabel)+'</th><td>'+cop(Math.round(total))+'</td></tr></tfoot></table></div>';
 };
 const tollTable=l=>'<h3>Eventos de paso por peajes</h3>'+(['auto',undefined].includes(l.settings?.tollMode)?tbl(['Estación','Km aprox.','Categoría','Tarifa por vehículo','Estado','Costo de todos los vehículos'],l.ot.entries.map(x=>[x.name+(x.vehicleName?' · '+x.vehicleName+' × '+x.vehicleCount:''),fmt(x.position*l.out.distanceKm,1),tollCategoryLabel(x),x.rateCOP===null?'Sin tarifa':cop(x.rateCOP),(x.enabled?(x.rateCOP===null?'Sin valor estimable':x.documentedNoCharge&&x.rateCOP===0?'Sin cobro según base':'Incluido (estimado)'):(x.duplicateBoundary?'Paso incluido en tramo anterior':x.layer==='OCULTO'||x.retired?'Excluido según V8':'Excluido del presupuesto'))+(x.observation?' · '+x.observation:'')+(x.osmTollNode?' · Nodo OSM en ruta':''),x.enabled&&x.rateCOP===null?'Sin estimar':cop(x.enabled?x.rateCOP*(x.vehicleCount??l.count):0)]))+'<p class="detail-note">Peajes incluidos: '+tollAmount(l.outbound.tolls,l.tollCoverage,l.ot.missing.length)+'. Los importes faltantes no se suman. La cercanía no certifica el paso real.</p>':'<p>Peajes ingresados manualmente: '+cop(l.outbound.tolls)+'</p>');
 const tollTotal=r.legs.reduce((sum,l)=>sum+l.outbound.tolls+(l.returning?.tolls??0),0),tollMissing=r.legs.reduce((sum,l)=>sum+l.ot.missing.length+(l.bt?.missing.length??0),0),tollReview=r.legs.reduce((sum,l)=>sum+(l.ot.review?.length??0)+(l.bt?.review?.length??0),0);
 const generalRows=[
  {cells:['Servicios y manipulación en lugares'],cost:r.nodeCost-r.nodes.reduce((s,n)=>s+n.timeCost+n.coldTime,0)},
  {cells:['Tiempo fijo de los vehículos'],cost:r.legs.reduce((s,l)=>s+l.outbound.time+(l.returning?.time??0)+l.fixed,0)+r.nodes.reduce((s,n)=>s+n.timeCost,0)},
  {cells:['Energía y desgaste'],cost:r.legs.reduce((s,l)=>s+l.outbound.fuel+l.outbound.parts+l.outbound.tires+l.outbound.supplies+(l.returning?l.returning.fuel+l.returning.parts+l.returning.tires+l.returning.supplies:0),0)},
  {cells:['Conservación frigorífica'],cost:r.legs.reduce((s,l)=>s+l.outbound.cold+(l.returning?.cold??0)+l.coldPrep,0)+r.nodes.reduce((s,n)=>s+n.coldTime,0)},
  {cells:['Peajes'],cost:tollTotal,labelCOP:tollAmount(tollTotal,!r.legs.some(l=>l.tollCoverage===false||l.returnTollCoverage===false),tollMissing)},
  {cells:[r.packagingIncluded?'Empaques (incluidos en el precio del producto)':'Empaques'],cost:r.packageCost,...(r.packagingIncluded?{labelCOP:cop(r.packageReferenceCost)+' (referencia; no se suma)'}:{})},...(op.contractMode==='contratado'?[{cells:['Recargo comercial'],cost:r.commercialCost}]:[])
 ];
 const pending=r.legs.some(l=>l.out.terrainPending||l.back?.terrainPending);const quality=pending?'Caracterizando rutas; el presupuesto puede actualizarse automáticamente.':'Estimación con la información disponible.';
 summary.innerHTML='<div class="result-heading"><div><span class="eyebrow">RESULTADO DEL ENVÍO</span><h2 id="result-title">Resumen del envío</h2><p>'+esc(r.product)+' · '+fmt(r.initialUnits,0)+' empaques · '+esc(label(op.nodes[0]))+' → '+esc(label(op.nodes.at(-1)))+'</p></div><div class="node-tools"><button data-step="2">Editar servicios</button><button data-step="3">Editar transporte</button></div></div>'+
 '<p role="status" class="detail-note">'+esc(quality)+'</p><div class="metrics">'+metric(r.incomplete?'Subtotal del envío (incompleto)':'Costo total estimado del envío',cop(r.total),true)+metric(r.incomplete?'Subtotal por kilo recibido':'Costo por kilo recibido',cop(r.perKg))+metric('Producto recibido en buen estado',fmt(r.acceptedKg)+' kg')+metric('Vehículos requeridos',r.totalVehicles)+metric('Producto enviado',fmt(r.initialKg,3)+' kg')+metric('Distancia del recorrido',fmt(r.outboundKm)+' km')+metric('Tiempo estimado del envío',fmt(r.forwardHours)+' h')+metric('Peajes de todos los vehículos',tollAmount(tollTotal,!r.legs.some(l=>l.tollCoverage===false||l.returnTollCoverage===false),tollMissing))+(r.returnKm===undefined?'':metric('Distancia ciclo completo',fmt(r.outboundKm+r.returnKm)+' km')+metric('Costo vuelta sin carga',cop(r.returnCost))+metric('Tiempo ciclo completo',fmt(r.forwardHours+r.returnHours)+' h'))+'</div>'+((r.incomplete||tollMissing||tollReview)?'<p class="warn toll-observation">'+(tollMissing?fmt(tollMissing,0)+' tarifas sin valor estimable. ':'')+(r.incomplete?'Hay componentes sin valor estimable; se presenta un subtotal. ':'')+(tollReview?esc(TOLL_REFERENCE_WARNING)+' ':'')+'Presupuesto condicionado; la validación es recomendada, no bloquea el cálculo.</p>':'');
 breakdown.innerHTML='<div class="result-card"><h2>Distribución del costo calculado</h2>'+costTable(['Concepto','Costo'],generalRows,r.total,r.incomplete?'Subtotal incompleto':'Total del envío')+(r.packagingIncluded?'<p class="detail-note">El valor de referencia del empaque ya está incluido en el precio del producto y no se suma al costo logístico del envío.</p>':'')+
 '<h3>Cantidades del envío</h3><p>Despacho configurado: '+fmt(r.initialUnits,0)+' empaques × '+fmt(r.kgPerPackage,3)+' kg = '+fmt(r.initialKg,3)+' kg netos. Peso total con empaques: '+fmt(r.initialGrossKg,3)+' kg; volumen exterior: '+fmt(r.initialVolumeM3,3)+' m³.</p><p>Primer tramo: '+fmt(r.firstLegUnits,0)+' empaques · '+fmt(r.firstLegGrossKg,3)+' kg brutos · '+fmt(r.firstLegVolumeM3,3)+' m³.</p><p>'+fmt(r.initialKg)+' kg iniciales + '+fmt(r.addedKg)+' kg agregados − '+fmt(r.lossKg)+' kg perdidos o rechazados = '+fmt(r.acceptedKg)+' kg recibidos en buen estado.</p><p>Distancia: '+fmt(r.outboundKm)+' km · tiempo del envío: '+fmt(r.forwardHours)+' h.</p></div>'+
 '<div class="result-card"><h2>Costos por lugar</h2><p>El costo de cada lugar incluye los servicios elegidos y las operaciones necesarias para recibir, preparar o despachar la carga.</p>'+
 tbl(['Lugar','Recibido kg','Salida kg','Kg agregados','Kg descartados','Servicios','Costo total'],r.nodes.map(n=>[n.name||n.role,fmt(n.receivedKg??n.inputKg),fmt(n.outputKg),fmt(n.addedKg),fmt(n.lossKg+(n.rejectedKg??0)),n.details.map(s=>s.name+(s.missing?' (sin tarifa)':'')).join(', ')||'Operaciones básicas',cop(n.cost)]))+
 r.nodes.map(n=>'<details class="node-cost-detail" data-node-cost="'+esc(n.id)+'"><summary>'+esc(n.name||n.role)+' · detalle de costos <strong>'+cop(n.cost)+'</strong></summary>'+
 costTable(['Concepto','Entrada kg','Salida kg','Horas','Costo'],nodeCostRows(n,op.parameters.nodeCosts).map(x=>({cells:[x.name,x.inputKg==null?'—':fmt(x.inputKg,3),x.outputKg==null?'—':fmt(x.outputKg,3),x.hours==null?'—':fmt(x.hours,2)],cost:x.cost})),n.cost,n.details.some(s=>s.missing)?'Subtotal del lugar':'Costo total del lugar')+
 '<p class="detail-note">El costo del vehículo durante las operaciones y esperas no es un cobro adicional al total: ya está incluido. Las horas de los servicios y las del vehículo pueden coincidir; no se deben sumar como duración del envío.</p></details>').join('')+'</div>'+
 '<div class="result-card"><h2>Costos por tramo</h2>'+tbl(['Tramo','Tipo de vehículo','Vehículos','Distancia km','Kg perdidos','Peajes de todos los vehículos','Costo'],r.legs.map(l=>[label(byId(l.from))+' → '+label(byId(l.to)),l.fleet?l.fleet.map(g=>g.count+' × '+g.name).join(' + '):l.vehicle.name,l.count,fmt(l.out.distanceKm),fmt(l.transitLoss),tollAmount(l.outbound.tolls+(l.returning?.tolls??0),l.tollCoverage!==false&&l.returnTollCoverage!==false,l.ot.missing.length+(l.bt?.missing.length??0)),cop(l.cost)]))+
 r.legs.map(l=>'<details class="leg-cost-detail"><summary>'+esc(label(byId(l.from))+' → '+label(byId(l.to)))+' <strong>'+cop(l.cost)+'</strong></summary>'+
 costTable(['Componente','Costo'],legCostRows(l).map(x=>({cells:[x.name],cost:x.cost,...(x.name==='Peajes'?{labelCOP:tollAmount(x.cost,l.tollCoverage,l.ot.missing.length)}:x.name==='Peajes · vuelta'?{labelCOP:tollAmount(x.cost,l.returnTollCoverage,l.bt?.missing.length??0)}:{})})),l.cost,(l.incomplete||l.ot.missing.length||l.bt?.missing.length)?'Subtotal del tramo':'Costo del tramo')+(l.outbound.terrain?'<h3>Caracterización del terreno</h3>'+tbl(['Condición','km'],Object.entries(l.outbound.terrain.km).map(([k,d])=>[k,fmt(d,2)]))+'<p>Fuente geográfica: '+esc(l.outbound.terrain.method??'Consumo de referencia (sin caracterización disponible)')+'. Cobertura: '+fmt(l.outbound.coverage*100,1)+' %. Sensibilidad del combustible / energía: '+cop(l.outbound.energyLow)+' – '+cop(l.outbound.energyHigh)+'. Costo fijo '+(l.fleet?'medio por vehículo':'')+': '+cop(l.outbound.rates.fixedHour)+'/h; desgaste '+(l.fleet?'medio por vehículo':'')+': '+cop(l.outbound.rates.wear)+'/km.</p>':'')+tollTable(l)+(l.back?'<h3>Vuelta sin carga</h3><p>'+fmt(l.back.distanceKm,1)+' km · '+fmt(l.back.durationMin/60,2)+' h · peajes '+tollAmount(l.returning.tolls,l.returnTollCoverage,l.bt.missing.length)+'</p>'+tbl(['Estación','Categoría','Tarifa por vehículo','Observación'],l.bt.entries.filter(x=>x.enabled).map(x=>[x.name+(x.vehicleName?' · '+x.vehicleName+' × '+x.vehicleCount:''),tollCategoryLabel(x),x.rateCOP===null?'Sin tarifa':cop(x.rateCOP),x.observation??''])):'')+'</details>').join('')+'</div>'+
 '<div class="result-card"><h2>Condiciones del cálculo</h2><p>Modelo paramétrico propio inspirado en SICE-TAC; no es una tarifa oficial. Los perfiles vehiculares son escenarios, no homologaciones. Registra cada pérdida una sola vez. La transformación se cobra como servicio, sin cambiar el producto.</p>'+r.warnings.map(w=>'<p class="warn">'+esc(w)+'</p>').join('')+'</div>';
}
function recalc(){
 try{result=calculateAgro(op,routes,catalog);fleetError='';error();}catch(e){result=null;fleetError=e.message;if(step===4)error(e.message);}
 renderResult();updateFleetSuggestion();
}
function go(n){
 if(n>0){try{dispatchFromPackages(op);if(op.product==='generic'&&!op.customProduct.trim())throw Error('Indique el producto.');}catch(e){step=0;renderPanel();error(e.message);return;}}
 if(n>1&&!validPoints()){step=1;renderPanel();error('Ubica todos los lugares.');return;}
 if(n===4){try{validateOperation(op);calculateAgro(op,routes,catalog);}catch(e){error(e.message);return;}}
 step=n;error();renderPanel();recalc();draw();
 requestAnimationFrame(()=>{
  if(map){map.invalidateSize({pan:false,animate:false});fitMap();}
  if(step===4&&n===4){$('result-summary').focus({preventScroll:true});$('result-summary').scrollIntoView({block:'start',behavior:'instant'});}
 });
}
function fitMap(){
 if(!map)return;const pts=op.nodes.filter(hasPoint).map(n=>[n.lat,n.lng]);
 const all=Object.values(routes).flatMap(x=>[...(x.outbound?.coordinates??[]),...(x.returning?.coordinates??[])]);
 if(pts.length===0)map.setView([4.7,-74.3],7);else if(pts.length===1)map.setView(pts[0],10);
 else map.fitBounds(L.latLngBounds([...pts,...all]).pad(.10),{maxZoom:12,padding:[18,18]});
 fitNeeded=false;
}
function draw(){
 if(!map)return;
 marks.clearLayers();layers.clearLayers();
 op.nodes.forEach((n,i)=>{if(!hasPoint(n))return;
 const icon=L.divIcon({className:'',html:'<span class="map-pin'+(step===2&&n.id===activeNode?' editing-pin':'')+'" style="background:'+hex(n)+'">'+(i+1)+'</span>',iconSize:[32,32],iconAnchor:[16,16]});
 const m=L.marker([n.lat,n.lng],{icon,draggable:true}).bindTooltip(esc(label(n))).addTo(marks);
 m.on('dragend',()=>{const p=m.getLatLng();setPoint(n.id,p.lat,p.lng);});
 m.on('click',()=>{if(step===2){activeNode=n.id;renderPanel();draw();}});
 });
 for(const {key} of routePairs()){
 const row=routes[key];if(!row)continue;
 (choices[key]??[]).forEach((r,i)=>{if(r===row.outbound)return;
 L.polyline(r.coordinates,{color:'#9ba7b8',weight:4,opacity:.8}).on('click',()=>choose(key,i)).addTo(layers);});
 L.polyline(row.outbound.coordinates,{color:step===3&&key!==activeLeg?'#c8b7a9':'#e77932',weight:step===3&&key===activeLeg?8:5,opacity:step===3&&key!==activeLeg ? .45 : 1,dashArray:row.outbound.source==='osrm'?null:'8 6'}).on('click',()=>{if(step===3){activeLeg=key;renderPanel();draw();}}).addTo(layers);
 if(row.returning)L.polyline(row.returning.coordinates,{color:'#7482a2',weight:3,dashArray:'5 7',opacity:.8}).bindTooltip('Vuelta sin carga').addTo(layers);
 const terrainColors={plano:'#438e70',ondulado:'#b9a04c',montana:'#c88045',urbano:'#678ab6',afirmado:'#9d7558',desconocido:'#8d95a3'};
 if(step===4&&row.outbound.terrain?.segments?.length){for(const seg of row.outbound.terrain.segments)L.polyline(seg.coordinates,{color:terrainColors[seg.costClass]??'#8d95a3',weight:5,opacity:.95}).bindTooltip(esc(seg.costClass)+' · '+fmt(seg.km,2)+' km').addTo(layers);}
 const v=op.parameters.vehicles.find(v=>v.id===(op.mode==='continuo'?op.vehicleId:op.legs[key]?.vehicleId??op.vehicleId));
 const s=op.legs[key]??{},points=new Map();
 for(const [dir,f] of [['outbound','tollOut'],...(row.returning?[['returning','tollBack']]:[])]){
  const computed=MASTER_ACTIVE?result?.legs.find(l=>l.key===key):null;
  const sel=computed?(dir==='outbound'?computed.ot:computed.bt)??{entries:[]}:MASTER_ACTIVE&&op.fleetMode!=='manual'?{entries:[]}:tollSelection(matchTollsToRoute(row[dir],catalog,v?.tollCategory??'I'),s[f]??{},tollVehicleKey(v));
  for(const t of sel.entries){const p=points.get(t.id)??{t,labels:[],included:false};p.labels.push((t.vehicleName?t.vehicleName+' × '+t.vehicleCount+': ':'')+(s.tollMode==='manual'?'valor manual del tramo':!t.enabled?'no incluido':t.rateCOP===null?'sin tarifa':cop(t.rateCOP)));if(t.observation)p.labels.push(t.observation);p.included||=t.enabled&&t.rateCOP!==null;points.set(t.id,p);}
 }
 for(const {t,labels,included} of points.values())L.circleMarker([t.lat,t.lng],{radius:5,color:'#fff',weight:1,fillColor:t.observation?'#d18b29':included?'#b18c14':'#8491a5',fillOpacity:1}).bindTooltip(esc(t.name)+' · '+esc(labels.join(' · '))).addTo(layers);
 }
 if(fitNeeded)fitMap();
}
function baseTiles(alt=false){
 if(tiles)map.removeLayer(tiles);alternativeTiles=alt;let errors=0;
 tiles=L.tileLayer(alt?'https://basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png':'https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:alt?'© OpenStreetMap · CARTO':'© OpenStreetMap'}).addTo(map);
 tiles.on('tileerror',()=>{if(++errors===4){if(!alternativeTiles)baseTiles(true);else status('Mapa base no disponible; los cálculos conservan las rutas obtenidas.');}});
}
async function ensureMap(){
 if(map)return map;if(mapLoading)return mapLoading;
 mapLoading=(async()=>{
 for(const src of ['https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js','https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js']){
 if(window.L)break;
 await new Promise(resolve=>{const script=document.createElement('script');const timer=setTimeout(resolve,6000);script.onload=script.onerror=()=>{clearTimeout(timer);resolve();};script.src=src;document.head.append(script);});}
 if(!window.L){status('No se pudo cargar el mapa. Use la búsqueda o reintente.');return null;}
 map=L.map('map').setView([4.7,-74.3],7);baseTiles();layers=L.layerGroup().addTo(map);marks=L.layerGroup().addTo(map);
 map.on('click',e=>{if(placement){const id=placement;placement=null;setPoint(id,e.latlng.lat,e.latlng.lng);}});
 if(window.ResizeObserver)new ResizeObserver(()=>map.invalidateSize({pan:false,animate:false})).observe($('map'));
 draw();return map;})().finally(()=>mapLoading=null);
 return mapLoading;
}
function choose(key,i){
 if(!choices[key]?.[i])return;legSettings(key).routeIndex=i;routes[key].outbound=choices[key][i];save();fitNeeded=true;renderOptions();recalc();draw();
 if(step===3)renderPanel();
 void characterize(key,choices[key][i],sequence);
}
async function characterize(key,route,token){
 if(!route||route.source!=='osrm'||route.terrain)return;
 route.terrainPending=true;recalc();
 const terrain=await enrichRoute(route,()=>token===sequence&&(routes[key]?.outbound===route||routes[key]?.returning===route)).catch(()=>null);
 route.terrainPending=false;
 if(token!==sequence)return;if(!terrain){if((routes[key]?.outbound===route||routes[key]?.returning===route))recalc();return;}
 route.terrain=terrain;
 if((routes[key]?.outbound===route||routes[key]?.returning===route)){recalc();draw();}
}
async function refresh(){
 const token=++sequence;routes={};choices={};fitNeeded=true;
 const pairs=routePairs();
 for(const {a,b,key} of pairs){if(!hasPoint(a)||!hasPoint(b))continue;
 const t=op.parameters.transport;routes[key]={outbound:lineFallback(a,b,t),...(op.cycleMode==='dedicado'?{returning:lineFallback(b,a,t)}:{})};
 }
 renderOptions();recalc();draw();
 if(!validPoints()){status('Ubica todos los lugares para calcular la ruta.');return;}
 status('Buscando los recorridos por carretera…');
 const t=structuredClone(op.parameters.transport);
 const response=await Promise.all(pairs.map(async({a,b,key})=>{
 const [options,back]=await Promise.all([fetchRoadAlternatives(a,b,t).catch(()=>[]),op.cycleMode==='dedicado'?fetchRoadAlternatives(b,a,t).catch(()=>[]):Promise.resolve(null)]);
 return {key,options:options.length?options:[lineFallback(a,b,t)],returning:back===null?null:back[0]??lineFallback(b,a,t)};}));
 if(token!==sequence)return;
 for(const {key,options,returning} of response){choices[key]=options;
 const s=legSettings(key);const idx=Number.isInteger(s.routeIndex)&&options[s.routeIndex]?s.routeIndex:0;
 if(options[0].source==='osrm')s.routeIndex=idx;
 routes[key]={outbound:options[idx],...(returning?{returning}:{})};}
 save();fitNeeded=true;renderOptions();recalc();draw();
 status(Object.values(routes).every(x=>x.outbound.source==='osrm'&&(!x.returning||x.returning.source==='osrm'))?'Ruta actualizada · '+[...new Set(Object.values(routes).flatMap(x=>[x.outbound.provider??'OSRM',...(x.returning?[x.returning.provider??'OSRM']:[])]))].join(' / ')+'.':'No se obtuvo la ruta vial de todos los tramos; peajes no estimables en los tramos aproximados.');
 if(step===3)renderPanel();
 for(const {key} of pairs){void characterize(key,routes[key]?.outbound,token);void characterize(key,routes[key]?.returning,token);}
}
function invalidateAdjacent(id){
 for(const {a,b,key} of routePairs())if(a.id===id||b.id===id){
  const s=legSettings(key);s.routeIndex=0;delete s.tollOut;delete s.tollBack;
 }
}
async function setPoint(id,lat,lng,name=''){
 const n=byId(id);if(!n)return;
 n.lat=lat;n.lng=lng;n.name=name||fallbackCoordinateLabel(lat,lng);invalidateAdjacent(id);
 save();renderPanel();void refresh();
 if(name)return;const found=await reverseLocation(lat,lng);
 if(byId(id)===n&&n.lat===lat&&n.lng===lng){n.name=found;save();renderChain();if(step===1){const input=document.querySelector('[data-location="'+id+'"]');if(input&&document.activeElement!==input)input.value=found;}draw();}
}
async function search(id){
 const input=document.querySelector('[data-location="'+id+'"]'),box=document.querySelector('[data-matches="'+id+'"]');if(!input||!box)return;
 const q=input.value.trim();box.textContent='Buscando…';
 try{const places=await searchLocations(q);if(!box.isConnected||input.value.trim()!==q)return;
 box.innerHTML=places.map((p,i)=>'<button data-match="'+i+'">'+esc(p.name)+'<small>'+esc(p.description)+'</small></button>').join('')||'No se encontraron ubicaciones.';
 box.querySelectorAll('[data-match]').forEach(b=>b.onclick=()=>{const p=places[+b.dataset.match];void setPoint(id,p.lat,p.lng,p.name);});
 }catch(e){if(box.isConnected)box.textContent=e.message;}
}
function normalizeLegs(){
 const keys=new Set(routePairs().map(x=>x.key));for(const k of Object.keys(op.legs))if(!keys.has(k))delete op.legs[k];
}
function applyField(el){
 const key=el.dataset.op;if(!key)return;
 const value=el.type==='checkbox'?el.checked:el.type==='number'?(el.value.trim()===''?null:Number(el.value)):el.value;
 if(el.type==='number'&&!['packageKg','packageCount'].includes(key)&&(!Number.isFinite(value)||!el.checkValidity())){error('Revisa el valor ingresado.');return;}
 if(key.startsWith('svc:')){const [,id,j,k]=key.split(':');byId(id).services[+j][k]=k==='holdVehicle'?value==='true':value;if(k==='costMode')renderPanel();}
 else if(key.startsWith('leg:')){const [,k,f]=key.split(':');const s=legSettings(k);if(value==='')delete s[f];else s[f]=value;}
 else{if(key==='fleetMode'&&value==='manual'&&op.fleetMode!=='manual'&&result?.legs?.length){const preferred=l=>[...(l.fleet??[])].sort((a,b)=>b.count*b.capacity-a.count*a.capacity)[0]?.id;op.vehicleId=preferred(result.legs[0])??op.vehicleId;if(op.mode==='relevo')for(const l of result.legs)legSettings(l.key).vehicleId=preferred(l)??op.vehicleId;}op[key]=key==='reusePackaging'?value==='true':value;
  if(key==='product'){op.rejectPct=catalogProduct(value)?.rejectPct??0;suggestPackaging(op,{resetState:true});}
  else if(key==='ripeness')suggestPackaging(op);
  else if(key==='packagingId')suggestPackaging(op,{chooseId:value});
 }
 const coldChanged=normalizeCold();save();if(key==='cycleMode'){renderPanel();void refresh();return;}recalc();draw();updateDispatchSummary();
 if(['fleetMode','restrictVolume','preservation','contractMode','product','mode','packagingId','ripeness','vehicleId'].includes(key)||key.endsWith(':tollMode')||key.endsWith(':vehicleId')||key.endsWith(':preservation'))renderPanel();
 if(coldChanged)status('Se cambió a ambiente en los tramos con vehículos no compatibles con refrigeración.');
}
function advancedFields(){
 const p=advancedDraft;const fields=(path,specs)=>'<div class="fields">'+specs.map(([k,n])=>'<label>'+esc(n)+'<input type="number" min="0" step="any" data-param="'+path+'.'+k+'" value="'+esc(path.split('.').reduce((x,y)=>x[y],p)[k])+'"></label>').join('')+'</div>';
 $('advanced-fields').innerHTML='<p>Puedes ajustar estos valores a los costos y condiciones de tu envío.</p>'+
 '<details open><summary>Operaciones y transporte</summary><label>Modelo de cargue y descargue<select data-param="nodeCosts.handlingMode">'+option('recursos','Recursos V0.7',p.nodeCosts.handlingMode)+option('manual','Tarifas y tiempos personalizados',p.nodeCosts.handlingMode)+'</select></label><small>Editar un costo o tiempo personalizado activa el modo manual.</small>'+fields('nodeCosts',[['loadingPerKg','Cargue COP/kg'],['unloadingPerKg','Descargue COP/kg'],['loadingHours','Horas de cargue'],['unloadingHours','Horas de descargue'],['waitingHours','Espera por salida (h)']])+fields('transport',[['dieselCOPPerGallon','ACPM COP/galón'],['fallbackDistanceMultiplier','Factor distancia aproximada'],['fallbackSpeedKmh','Velocidad aproximada (km/h)']])+fields('transport.economy',[['gasolineCOPPerGallon','Gasolina COP/galón'],...(MASTER_ACTIVE?[['gasolineExtraCOPPerGallon','Gasolina extra COP/galón']]:[['electricCOPPerKWh','Electricidad COP/kWh']]),['salaryCOP','Salario base COP/mes'],['transportAidCOP','Auxilio COP/mes'],['laborProvision','Provisión laboral (fracción)'],['annualRate','Tasa real anual (fracción)'],['residual','Residual (fracción)'],['maintenanceFraction','Mantenimiento anual (fracción)'],['contingency','Imprevistos (fracción)'],['movingShare','Fracción horas en movimiento'],...(MASTER_ACTIVE?[]:[['chargeEfficiency','Eficiencia recarga'],['batteryReserve','Reserva batería']])])+'</details>'+
 p.packaging.map((x,i)=>'<details><summary>'+esc(x.name)+'</summary>'+fields('packaging.'+i,[['capacityKg','Kg por empaque'],['tareKg','Peso vacío (kg)'],['lengthM','Largo m'],['widthM','Ancho m'],['heightM','Alto m'],['maxStack','Apilamiento'],['purchaseCOP','Precio de compra ($)'],['cycles','Número de usos'],['washingCOP','Lavado por unidad ($; no se suma automáticamente)'],['replacementPct','Reposición %']])+'</details>').join('')+
 p.vehicles.map((x,i)=>'<details><summary>'+esc(x.name)+'</summary>'+fields('vehicles.'+i,[['payloadKg','Carga útil kg'],...(MASTER_ACTIVE?[]:[['volumeM3','Volumen útil m³ (0 si desconocido)']]),['lengthM','Largo m'],['widthM','Ancho m'],['heightM','Alto m'],['investmentCOP','Inversión vehículo COP'],['bodyCOP','Adecuación COP'],['lifeMonths','Vida meses'],['salaryFactor','Factor salario'],['soatAnnual','SOAT anual'],['hoursMonth','Horas productivas mes'],['plannedKmYear','Kilometraje anual plan'],['otherFixedMonth','Otros fijos mes'],['consumption','Consumo ('+x.consumptionUnit+')']])+'<small>'+esc(x.consumptionEvidence)+' · '+esc(x.bodySource??'')+'</small></details>').join('')+
 '<details><summary>Fuentes</summary>'+(MASTER_ACTIVE?'<p>Maestros vehicular V2.2 y peajes V8.1 · '+esc(TRANSPORT_MASTER.mode==='excel'?'lectura de Excel':'copia operativa verificada de los adjuntos')+'.</p>':'')+'<p><a href="https://doi.org/10.21930/agrosavia.manual.7408041" target="_blank" rel="noopener">AGROSAVIA–RAP-E (2025), manual de mango</a> · páginas 48–62 y 63–75. Servicios específicos; empaques y conservación.</p><p><a href="https://sicetac.mintransporte.gov.co/" target="_blank" rel="noopener">SICE-TAC</a> · marco metodológico de costos. Los importes y los rendimientos son ajustables.</p></details>';
}
function setParam(path,value){const keys=path.split('.'),last=keys.pop(),target=keys.reduce((x,y)=>x[y],advancedDraft);target[last]=value;if(MASTER_ACTIVE&&/^vehicles\.\d+\.(lengthM|widthM|heightM)$/.test(path))target.volumeM3=target.lengthM*target.widthM*target.heightM*(target.volumeFactor??1);if(/^nodeCosts\.(loadingPerKg|unloadingPerKg|loadingHours|unloadingHours)$/.test(path))advancedDraft.nodeCosts.handlingMode='manual';}
document.addEventListener('change',e=>{
 const el=e.target;if(el.matches('[data-op]'))applyField(el);
 else if(el.id==='service-picker'&&el.value){byId(activeNode).services.push(newResourceService(newService(el.value)));save();renderPanel();recalc();}
 else if(el.matches('[data-route]'))choose(el.dataset.route,+el.value);
 else if(el.matches('[data-toll]')){
  const s=legSettings(el.dataset.toll),d=el.dataset.direction,id=el.dataset.id,f=el.dataset.field;
  const value=el.type==='checkbox'?el.checked:el.type==='number'?(el.value.trim()===''?null:Number(el.value)):el.value;
  if(el.type==='number'&&value!==null&&(!Number.isFinite(value)||value<0)){error('Tarifa no válida.');return;}
  const v=op.parameters.vehicles.find(v=>v.id===(op.mode==='continuo'?op.vehicleId:s.vehicleId??op.vehicleId)),vk=tollVehicleKey(v);
  const o=s[d]??(s[d]={}),old=o[id]?.vehicleKey===vk?o[id]:{};
  o[id]={...old,vehicleKey:vk,[f]:value};
  if(f==='category'){delete o[id].rateCOP;delete o[id].enabled;}
  save();recalc();renderPanel();draw();
  const active=document.querySelector('.segment-editor details');if(active)active.open=true;
 }
 else if(el.matches('[data-param]'))setParam(el.dataset.param,el.type==='number'?(el.value.trim()===''?null:Number(el.value)):el.value);
});
document.addEventListener('click',e=>{
 if(e.target.closest('[data-suggest-package]')){suggestPackaging(op);save();renderPanel();recalc();draw();return;}
 const b=e.target.closest('button');if(!b)return;
 const d=b.dataset;
 if(d.step!==undefined)go(+d.step);
 else if(d.editNode){activeNode=d.editNode;renderPanel();draw();}
 else if(d.editLeg){activeLeg=d.editLeg;renderPanel();draw();}
 else if(b.id==='add-node'){const n=node('n'+Date.now().toString(36),'intermedio');op.nodes.splice(-1,0,n);normalizeLegs();placement=n.id;activeNode=n.id;save();renderPanel();void refresh();status('Elige la ubicación de la nueva parada en el mapa.');}
 else if(d.search)void search(d.search);
 else if(d.place){placement=d.place;status('Pulse el mapa para ubicar '+label(byId(placement))+'.');}
 else if(d.remove){op.nodes=op.nodes.filter(x=>x.id!==d.remove);normalizeLegs();save();renderPanel();void refresh();}
 else if(d.move){const i=op.nodes.findIndex(x=>x.id===d.move),j=i+Number(d.direction);if(j>0&&j<op.nodes.length-1){[op.nodes[i],op.nodes[j]]=[op.nodes[j],op.nodes[i]];normalizeLegs();save();renderPanel();void refresh();}}
 else if(d.focusNode){activeNode=d.focusNode;if(validPoints()&&op.quantity>0)go(2);else go(1);}
 else if(d.serviceRemove){byId(d.serviceRemove).services.splice(+d.index,1);save();renderPanel();recalc();}
 else if(d.serviceMove){const a=byId(d.serviceMove).services,i=+d.index,j=i+Number(d.direction);if(j>=0&&j<a.length){[a[i],a[j]]=[a[j],a[i]];save();renderPanel();recalc();}}

});
document.addEventListener('input',e=>{const el=e.target;if(['packageKg','packageCount'].includes(el.dataset.op)){op[el.dataset.op]=el.value.trim()===''?null:Number(el.value);save();updateDispatchSummary();return;}if(!el.matches('[data-location]'))return;const n=byId(el.dataset.location);if(!n||el.value===n.name)return;n.name=el.value;n.lat=null;n.lng=null;invalidateAdjacent(n.id);save();renderChain();void refresh();});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('[data-location]')){e.preventDefault();void search(e.target.dataset.location);}});
$('next').onclick=()=>go(step+1);$('prev').onclick=()=>go(step-1);
$('reset').onclick=()=>{if(confirm('¿Crear una operación nueva? Se conservan los parámetros técnicos.')){op=initializeCatalogOperation(migrateOperational(newOperation(op.parameters)));step=0;activeNode='origin';activeLeg=null;save();renderPanel();void refresh();}};
$('retry-map').onclick=()=>{if(map){baseTiles(false);fitMap();}else void ensureMap();void refresh();};
$('advanced-open').onclick=()=>{advancedDraft=structuredClone(op.parameters);$('advanced-error').textContent='';advancedFields();$('advanced').showModal();};
$('advanced-close').onclick=()=>$('advanced').close();
$('advanced-restore').onclick=()=>{advancedDraft=operationalParameters(defaults().parameters);advancedFields();};
$('advanced-apply').onclick=()=>{
 try{validateParameters(advancedDraft);const candidate={...op,parameters:advancedDraft};if(op.packageKg!==null&&op.packageCount!==null)dispatchFromPackages(candidate);else if(op.packageKg!==null&&op.packageKg>effectivePackaging(candidate).capacityKg)throw Error('La capacidad del empaque es inferior al peso configurado.');const old=op.parameters.transport;op.parameters=structuredClone(advancedDraft);save();$('advanced').close();
 // No sustituir geometrías viales ni la alternativa elegida por editar tarifas.
 const changed=old.fallbackDistanceMultiplier!==op.parameters.transport.fallbackDistanceMultiplier||old.fallbackSpeedKmh!==op.parameters.transport.fallbackSpeedKmh;
 if(changed){for(const {a,b,key} of routePairs()){const r=routes[key];if(!r)continue;if(r.outbound.source==='estimate'){r.outbound=lineFallback(a,b,op.parameters.transport);choices[key]=[r.outbound];}if(r.returning?.source==='estimate')r.returning=lineFallback(b,a,op.parameters.transport);}}
 renderPanel();recalc();draw();status('Cambios aplicados. Se conservaron tu envío y la ruta.');}
 catch(e){$('advanced-error').textContent=e.message;}
};
normalizeCold();save();renderPanel();if(restoreNotice)error(restoreNotice);void ensureMap();void refresh();
fetch(new URL(MASTER_ACTIVE?'../assets/peajes-maestro.geojson':'../assets/peajes-colombia-2026-v8.geojson?v=12',import.meta.url)).then(r=>{if(!r.ok)throw Error('Catálogo');return r.json();}).then(j=>{catalog=MASTER_ACTIVE?parseTollCatalog(j):compileProfileMatrix(parseTollCatalog(completeV8(j)));recalc();draw();if(step===3)renderPanel();}).catch(()=>status('Catálogo de peajes no disponible; el subtotal se marcará incompleto.'));
