import {newOperation,PRODUCTS,SERVICES,serviceById,newService,KEY,node,legKey,effectiveProduct,effectivePackaging,dispatchFromPackages,migrateDispatch,validateOperation,calculateAgro} from './agro-engine.js?v=9';
import {defaults,validateParameters} from './config.js?v=9';
import {nodeCostRows,roundedCostRows,legCostRows} from './result-detail.js?v=9';
import {hasPoint,fetchRoadAlternatives,fetchRoadLeg,lineFallback} from './routing.js';
import {searchLocations,reverseLocation,fallbackCoordinateLabel} from './geocode.js';
import {parseTollCatalog,matchTollsToRoute,tollSelection,tollVehicleKey,TOLL_CATALOG_VERSION} from './tolls.js?v=8';
const $=id=>document.getElementById(id),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(x,d=1)=>Number(x).toLocaleString('es-CO',{maximumFractionDigits:d}),cop=x=>x==null?'No disponible':'$ '+fmt(x,0);
let op=newOperation(),step=0,activeNode='origin',activeLeg=null,routes={},choices={},returnChoices={},mapView='both',catalog=[],sequence=0,placement=null,fitNeeded=true;
let map=null,layers=null,marks=null,tiles=null,mapLoading=null,alternativeTiles=false,result=null,advancedDraft=null;
try{const saved=JSON.parse(localStorage.getItem(KEY));if(saved?.nodes?.length>=2&&saved.parameters){validateParameters(saved.parameters);op=migrateDispatch(saved);op.parameters.nodeCosts={...defaults().parameters.nodeCosts,...op.parameters.nodeCosts};if(op.tollCatalogVersion!==TOLL_CATALOG_VERSION){for(const s of Object.values(op.legs??{})){delete s.tollOut;delete s.tollBack;}op.tollCatalogVersion=TOLL_CATALOG_VERSION;}}}catch{}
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
 const box=effectivePackaging(op);
 return '<h2>¿Qué producto vas a transportar?</h2><p>Elige el empaque, su peso y cuántas unidades vas a enviar.</p>'+
 select('Producto','product',op.product,PRODUCTS.map(x=>[x.id,x.name]))+
 (op.product==='generic'?'<label>Nombre del producto<input data-op="customProduct" value="'+esc(op.customProduct)+'" placeholder="Ej. papa, mora, plátano"></label>':'')+
 (op.product==='mango'?select('Madurez','ripeness',op.ripeness,[['verde','Verde maduro'],['pinton','Pintón'],['maduro','Maduro']]):'')+
 select('1. Tipo de empaque','packagingId',op.packagingId,op.parameters.packaging.map(x=>[x.id,x.name]))+
 '<div class="fields">'+
 number('2. Kilos de producto por empaque','packageKg',op.packageKg,.001,box.capacityKg)+
 number('3. ¿Cuántos empaques vas a enviar?','packageCount',op.packageCount,1,10000000,1)+'</div>'+
 '<small>Capacidad máxima de referencia: '+fmt(box.capacityKg,3)+' kg/unidad · Peso del empaque vacío: '+fmt(box.tareKg,3)+' kg/unidad. Se supone que todos llevan la misma cantidad de producto.</small>'+
 '<div class="note" id="dispatch-summary" aria-live="polite">'+dispatchSummary()+'</div>'+
 check('El precio del producto ya incluye el empaque','packagingIncluded',op.packagingIncluded)+
 '<div class="note">'+(op.product==='mango'?'Se recomienda empacar hasta 20 kg de mango verde o 10 kg de mango maduro por unidad. Para conservarlo, se recomienda una temperatura cercana a 13 °C y una humedad relativa de 85–90 %.':'Puedes ajustar el peso y tamaño del empaque en Parámetros avanzados.')+(op.product==='mango'?mangoReference('56–60'):'')+'</div>'+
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
 '<div class="fields">'+number('Valor ($)','svc:'+n.id+':'+j+':rate',s.rate)+
 select('¿Cómo se cobra?','svc:'+n.id+':'+j+':unit',s.unit,[['kg','Por kilo de producto'],['lot','Por toda la carga'],['kgDay','Por kilo al día']])+
 number('Costo adicional fijo ($)','svc:'+n.id+':'+j+':fixed',s.fixed)+number('Tiempo del servicio (horas)','svc:'+n.id+':'+j+':hours',s.hours)+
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
 remaining.sort((a,b)=>Number(b.suggest.includes(n.role))-Number(a.suggest.includes(n.role))).map(s=>option(s.id,(s.suggest.includes(n.role)?'★ ':'')+s.name,'')).join('')+'</select></label>'+
 '<small>★ Servicios recomendados. Solo se cobran los que agregues.</small>'+
 (n.services.length?n.services.map((s,j)=>serviceEditor(n,s,j)).join(''):'<p class="empty-services">No has agregado servicios en este lugar.</p>')+
 '</section><p class="plain-hint">El cargue y descargue se calculan cuando se necesitan. Los tiempos y tarifas de servicios son aproximaciones editables.</p>';
}
function transportPanel(){
 const pairs=routePairs(),pair=pairs.find(x=>x.key===activeLeg)??pairs[0];
 activeLeg=pair?.key??null;
 const s=pair?op.legs[pair.key]??{}:{};
 const v=op.parameters.vehicles.find(x=>x.id===op.vehicleId);
 return '<h2>¿Cómo vas a transportar el producto?</h2>'+
 '<section class="transport-general"><h3>Transporte de toda la ruta</h3>'+
 select('¿Usarás los mismos vehículos?','mode',op.mode,[['continuo','Sí, los mismos en toda la ruta'],['relevo','No, vehículos independientes por tramo']])+
 select(op.mode==='continuo'?'Tipo de vehículo':'Vehículo de referencia','vehicleId',op.vehicleId,op.parameters.vehicles.map(v=>[v.id,v.name+' · '+fmt(v.payloadKg,0)+' kg']))+
 '<small>'+esc(v?.name??'')+' · '+fmt(v?.payloadKg??0,0)+' kg de carga útil</small>'+
 select('¿Cómo se conserva el producto durante el viaje?','preservation',op.preservation,preserveOptions)+
 check('Recuperar los empaques que se pueden reutilizar','returnPackaging',op.returnPackaging)+
 (op.returnPackaging?number('Empaques que regresan (%)','returnShare',op.returnShare,0,100):'')+
 '<small>El regreso incluye cargue, descargue y lavado de los empaques recuperados cuando corresponda.</small>'+
 number('Producto rechazado al llegar (%)','rejectPct',op.rejectPct,0,100)+
 '<small>No incluyas aquí las pérdidas que ya registraste durante el viaje. Todos los vehículos regresan sin carga comercial, con o sin empaques vacíos. El costo incluye ida y regreso.</small></section>'+
 '<h3 class="segment-title">Transporte por tramo</h3><p>Elige el recorrido que quieres ajustar.</p>'+
 '<div class="segment-picker" role="group" aria-label="Elegir tramo">'+pairs.map(({a,b,key},i)=>'<button type="button" class="segment-choice" data-edit-leg="'+esc(key)+'" aria-pressed="'+(key===activeLeg)+'"><span class="segment-number">'+(i+1)+'</span><span class="choice-copy"><strong>'+esc(label(a))+' → '+esc(label(b))+'</strong><small>'+(routes[key]?.outbound?fmt(routes[key].outbound.distanceKm,1)+' km':'Sin distancia')+'</small></span>'+(key===activeLeg?'<span class="selected-check" aria-label="Seleccionado">✓</span>':'')+'</button>').join('')+'</div>'+
 (pair?'<section class="segment-editor"><div class="editor-heading"><span class="segment-number">'+(pairs.indexOf(pair)+1)+'</span><div><small>ESTÁS EDITANDO · TRAMO</small><h3>'+esc(label(pair.a))+' → '+esc(label(pair.b))+'</h3></div></div>'+
 (op.mode==='relevo'?select('Vehículo de este tramo','leg:'+pair.key+':vehicleId',s.vehicleId??op.vehicleId,op.parameters.vehicles.map(v=>[v.id,v.name])):'')+
 select('Conservación en este tramo','leg:'+pair.key+':preservation',s.preservation??'',[['','Igual a toda la ruta'],...preserveOptions])+
 number('Pérdida de producto durante el viaje (%)','leg:'+pair.key+':transitLossPct',s.transitLossPct??0,0,100)+
 select('Peajes','leg:'+pair.key+':tollMode',s.tollMode??'auto',[['auto','Según el mapa'],['manual','Ingresar el valor']])+
 ((s.tollMode??'auto')==='manual'?'<div class="fields">'+number('Peajes de ida ($ por vehículo)','leg:'+pair.key+':manualOut',s.manualOut??0)+number('Peajes de regreso ($ por vehículo)','leg:'+pair.key+':manualBack',s.manualBack??0)+'</div>':'<details><summary>Revisar peajes de este tramo</summary>'+tollEditor(pair.key)+'</details>')+'</section>':'');
}
function tollEditor(key){
 const row=routes[key];if(!row)return '<small>Ubica los lugares para consultar los peajes.</small>';
 const s=op.legs[key]??{},v=op.parameters.vehicles.find(v=>v.id===(op.mode==='continuo'?op.vehicleId:s.vehicleId??op.vehicleId));
 return '<button type="button" data-copy-return-category="'+esc(key)+'">Usar categorías de ida en el regreso</button><small>Solo copia categorías de estaciones comunes. Revisa los cobros y el sentido de regreso; no copia tarifas ajustadas ni exclusiones.</small><p class="plain-hint">Base Colombia 2026 V8. Elige la categoría de cada peaje. Solo se suman tarifas habilitadas en la base; las demás se muestran como referencia. Si conoces el costo real, puedes ingresarlo manualmente por tramo.</p>'+['outbound','returning'].map((direction,i)=>{
  const field=i?'tollBack':'tollOut',matches=matchTollsToRoute(row[direction],catalog,v?.tollCategory??'I');
  const sel=tollSelection(matches,s[field]??{},tollVehicleKey(v));
  return '<h3>Peajes '+(i?'regreso':'ida')+' · '+cop(sel.perTrip)+' por vehículo</h3>'+ (sel.entries.map(x=>{
   const data=' data-toll="'+esc(key)+'" data-direction="'+field+'" data-id="'+esc(x.id)+'"';
   const cats=(x.v8?Object.keys(x.tariffs).filter(c=>x.tariffs[c].visible&&!x.tariffs[c].retired):[...new Set([x.category,...Object.keys(x.rates??{}),...Object.keys(x.effectiveRates??{})])]).sort((a,b)=>a.localeCompare(b,'es',{numeric:true}));
   const options=cats.map(c=>option(c,c+(x.vehicleDescriptions?.[c]?' · '+x.vehicleDescriptions[c]:'')+(x.v8&&!x.tariffs[c].eligible?' · Solo referencia':''),x.categoryResolved?x.category:'')).join('');
   return '<div class="toll-edit"><label class="check"><input type="checkbox"'+data+' data-field="enabled" '+(x.enabled?'checked':'')+(x.v8&&!x.eligible?' disabled':'')+'>'+esc(x.name)+'</label>'+
   '<small>'+esc(x.department||'')+' · '+esc(x.v8?(x.layer==='ALERTA'?'Alerta · sin cobro automático':x.routeEnabled?'Categoría requerida':'Solo referencia · sin cobro automático'):(x.routeUse==='REVISIÓN MANUAL'?'Revisar antes de incluir':'Candidato preliminar'))+' · '+esc(x.chargeStatus||'')+'</small>'+
   (x.direction?'<small>Sentido: '+esc(x.direction)+'</small>':'')+
   '<label>Categoría en esta estación<select'+data+' data-field="category">'+(x.needsCategory?'<option value="" '+(!x.categoryResolved?'selected':'')+'>Elige la categoría según el vehículo</option>':'')+options+'</select></label>'+
   '<label>Tarifa por vehículo ($)<input type="number" min="0" step="1"'+data+' data-field="rateCOP" value="'+esc(x.rateCOP??'')+'" '+(x.v8&&!x.eligible?'readonly':'')+' placeholder="Sin tarifa de referencia"></label>'+
   '<small>'+esc(x.rateOrigin)+' · '+esc(x.tariffDate||x.reportedThrough||'Fecha sin confirmar')+'</small>'+
   (x.rule?'<p class="warn">'+esc(x.rule)+'</p>':'')+(x.restriction?'<p class="warn">'+esc(x.restriction)+'</p>':'')+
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
 const routeSelect=(key,options,selected,direction)=>options.length>1?'<select aria-label="Ruta alternativa de '+direction+'" '+(direction==='ida'?'data-route':'data-return-route')+'="'+esc(key)+'">'+options.map((r,j)=>option(String(j),'Ruta '+(j+1)+' · '+fmt(r.distanceKm)+' km · '+fmt(r.durationMin/60)+' h',String(selected))).join('')+'</select>':'<small>'+ (options[0]?fmt(options[0].distanceKm)+' km · '+fmt(options[0].durationMin/60)+' h'+(options[0].source==='estimate'?' · Aproximado':''):'Sin recorrido')+'</small>';
 $('route-options').innerHTML=routePairs().filter(x=>routes[x.key]).map(({a,b,key})=>'<div class="route-option"><span>Ida · '+esc(label(a))+' → '+esc(label(b))+'</span>'+routeSelect(key,choices[key]??[routes[key].outbound],(choices[key]??[]).indexOf(routes[key].outbound),'ida')+'</div><div class="route-option return-option"><span>Regreso · '+esc(label(b))+' → '+esc(label(a))+'</span>'+routeSelect(key,returnChoices[key]??[routes[key].returning],(returnChoices[key]??[]).indexOf(routes[key].returning),'regreso')+'</div>').join('');
 document.querySelectorAll('[data-map-view]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.mapView===mapView)));
}
function renderResult(){
 if(step!==4)return;
 const summary=$('result-summary'),breakdown=$('result-breakdown');
 if(!result){
  summary.innerHTML='<h2 id="result-title">Resumen del envío</h2><div class="result-card">No hay un cálculo válido. '+esc(validPoints()?$('error').textContent||'Revisa los parámetros.':'Ubica todos los lugares.')+'</div><button data-step="3">Volver a transporte</button>';
  breakdown.innerHTML='';return;
 }
 const r=result,metric=(title,value,primary=false)=>'<div class="metric'+(primary?' metric-total':'')+'"><small>'+esc(title)+'</small><strong>'+esc(value)+'</strong></div>';
 const tbl=(heads,rows)=>'<div class="table-scroll"><table><thead><tr>'+heads.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
 const costTable=(heads,rows,total,totalLabel)=>{
  const data=roundedCostRows(rows,total);
  return '<div class="table-scroll"><table class="cost-detail"><thead><tr>'+heads.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+data.map(x=>'<tr data-cost-cop="'+x.displayCOP+'">'+x.cells.map(c=>'<td>'+esc(c)+'</td>').join('')+'<td>'+cop(x.displayCOP)+'</td></tr>').join('')+'</tbody><tfoot><tr data-total-cop="'+Math.round(total)+'"><th scope="row" colspan="'+(heads.length-1)+'">'+esc(totalLabel)+'</th><td>'+cop(Math.round(total))+'</td></tr></tfoot></table></div>';
 };
 const tollTable=l=>'<h3>Peajes por estación</h3>'+(['auto',undefined].includes(l.settings?.tollMode)?tbl(['Estación','Sentido','Categoría','Tarifa por vehículo','Estado','Costo de todos los vehículos'],[['Ida',l.ot],['Regreso',l.bt]].flatMap(([dir,s])=>s.entries.map(x=>[x.name,dir,x.categoryResolved?x.category:'Por elegir',x.rateCOP===null?'Sin tarifa':cop(x.rateCOP),x.enabled?'Incluido (estimado)':x.v8&&!x.eligible?'Solo referencia / no habilitado':'No incluido',cop(x.enabled?(x.rateCOP??0)*l.count:0)])))+'<p class="detail-note">Peajes incluidos: '+cop(l.outbound.tolls+l.returning.tolls)+'. Revisa la categoría y el sentido de cobro en Transporte. La cercanía no certifica el paso real.</p>':'<p>Peajes ingresados manualmente: '+cop(l.outbound.tolls+l.returning.tolls)+'</p>');
 const generalRows=[
  {cells:['Servicios, cargue, descargue, espera y frío en los lugares'],cost:r.nodeCost},
  {cells:['Transporte de ida y regreso'],cost:r.transportCost},
  {cells:['Empaques y devolución'],cost:r.packageCost}
 ];
 summary.innerHTML='<div class="result-heading"><div><span class="eyebrow">RESULTADO DEL ENVÍO</span><h2 id="result-title">Resumen del envío</h2><p>'+esc(r.product)+' · '+fmt(r.initialUnits,0)+' empaques · '+esc(label(op.nodes[0]))+' → '+esc(label(op.nodes.at(-1)))+'</p></div><div class="node-tools"><button data-step="2">Editar servicios</button><button data-step="3">Editar transporte</button></div></div>'+
 '<div class="metrics">'+metric('Costo total del envío',cop(r.total),true)+metric('Costo por kilo recibido',cop(r.perKg))+metric('Producto recibido en buen estado',fmt(r.acceptedKg)+' kg')+metric('Vehículos de ida / regreso',r.totalVehicles+' / '+r.returnedVehicles)+metric('Producto enviado',fmt(r.initialKg,3)+' kg')+metric('Distancia de ida',fmt(r.outboundKm)+' km')+metric('Distancia de regreso',fmt(r.returnKm)+' km')+metric('Tiempo estimado del envío (ida)',fmt(r.forwardHours)+' h')+metric('Costo del regreso',cop(r.returnCost))+metric(op.mode==='relevo'?'Horas de regreso sumadas':'Tiempo de regreso',fmt(r.returnHours)+' h')+'</div>'+(r.returnPending?'<p class="return-alert">Regreso: '+r.returnPending+' tramo(s) con peajes por revisar o ruta aproximada. El costo puede estar incompleto. <button data-step="3">Revisar transporte</button></p>':'');
 breakdown.innerHTML='<div class="result-card"><h2>Distribución del costo total</h2>'+costTable(['Concepto','Costo'],generalRows,r.total,'Total del envío')+
 '<h3>Cantidades del envío</h3><p>Despacho configurado: '+fmt(r.initialUnits,0)+' empaques × '+fmt(r.kgPerPackage,3)+' kg = '+fmt(r.initialKg,3)+' kg netos. Peso total con empaques: '+fmt(r.initialGrossKg,3)+' kg; volumen exterior: '+fmt(r.initialVolumeM3,3)+' m³.</p><p>Primer tramo: '+fmt(r.firstLegUnits,0)+' empaques · '+fmt(r.firstLegGrossKg,3)+' kg brutos · '+fmt(r.firstLegVolumeM3,3)+' m³.</p><p>'+fmt(r.initialKg)+' kg iniciales + '+fmt(r.addedKg)+' kg agregados − '+fmt(r.lossKg)+' kg perdidos o rechazados = '+fmt(r.acceptedKg)+' kg recibidos en buen estado.</p><p>Ida: '+fmt(r.outboundKm)+' km · regreso: '+fmt(r.returnKm)+' km · tiempo del envío (sin regreso): '+fmt(r.forwardHours)+' h.</p></div>'+
 '<div class="result-card"><h2>Regreso de vehículos y empaques</h2><p>'+esc(op.mode==='continuo'?'Regreso de la misma flota por las paradas en orden inverso.':'Cada flota regresa a la base de su tramo. Los tiempos sumados no equivalen a la duración de una sola operación.')+' Sin carga comercial; sin refrigeración en regreso.</p><p><strong>'+cop(r.returnCost)+'</strong> · costo del regreso ya incluido en el envío. Circulación: '+cop(r.returnTravelCost)+'; manejo de empaques: '+cop(r.returnHandlingCost)+'; lavado: '+cop(r.returnWashingCost)+'. El lavado se registra en empaques, sin duplicar el total.</p><p>'+fmt(r.returnedUnits,0)+' empaques recuperados · '+fmt(r.returnVehicleKm)+' km-vehículo · '+fmt(r.returnDriveHours)+' h de conducción sumadas por tramo · '+fmt(r.returnHandlingHours)+' h de manejo de empaques.</p>'+tbl(['Regreso','Vehículos','Empaques vacíos','Peso vacío kg','Km','Horas de conducción','Peajes de flota','Costo sin lavado'],r.returnLegs.map(x=>{const l=r.legs.find(y=>y.key===x.key);return [label(byId(x.from))+' → '+label(byId(x.to)),l.count,l.returnedUnits,fmt(l.returnGrossKg),fmt(l.back.distanceKm),fmt(l.back.durationMin/60),cop(l.returning.tolls),cop(l.returnCost)];}))+'</div>'+
 '<div class="result-card"><h2>Costos por lugar</h2><p>El costo de cada lugar incluye los servicios elegidos y las operaciones necesarias para recibir, preparar o despachar la carga.</p>'+
 tbl(['Lugar','Recibido kg','Salida kg','Kg agregados','Kg descartados','Servicios','Costo total'],r.nodes.map(n=>[n.name||n.role,fmt(n.receivedKg??n.inputKg),fmt(n.outputKg),fmt(n.addedKg),fmt(n.lossKg+(n.rejectedKg??0)),n.details.map(s=>s.name).join(', ')||'Operaciones básicas',cop(n.cost)]))+
 r.nodes.map(n=>'<details class="node-cost-detail" data-node-cost="'+esc(n.id)+'"><summary>'+esc(n.name||n.role)+' · detalle de costos <strong>'+cop(n.cost)+'</strong></summary>'+
 costTable(['Concepto','Entrada kg','Salida kg','Horas','Costo'],nodeCostRows(n,op.parameters.nodeCosts).map(x=>({cells:[x.name,x.inputKg==null?'—':fmt(x.inputKg,3),x.outputKg==null?'—':fmt(x.outputKg,3),x.hours==null?'—':fmt(x.hours,2)],cost:x.cost})),n.cost,'Costo total del lugar')+
 '<p class="detail-note">El costo del vehículo durante las operaciones y esperas no es un cobro adicional al total: ya está incluido. Las horas de los servicios y las del vehículo pueden coincidir; no se deben sumar como duración del envío.</p></details>').join('')+'</div>'+
 '<div class="result-card"><h2>Costos por tramo</h2>'+tbl(['Tramo','Tipo de vehículo','Vehículos','Ida km','Regreso km','Kg perdidos','Peajes de todos los vehículos','Costo'],r.legs.map(l=>[label(byId(l.from))+' → '+label(byId(l.to)),l.vehicle.name,l.count,fmt(l.out.distanceKm),fmt(l.back.distanceKm),fmt(l.transitLoss),cop(l.outbound.tolls+l.returning.tolls),cop(l.cost)]))+
 r.legs.map(l=>'<details class="leg-cost-detail"><summary>'+esc(label(byId(l.from))+' → '+label(byId(l.to)))+' <strong>'+cop(l.cost)+'</strong></summary>'+
 costTable(['Componente','Sentido','Costo'],legCostRows(l).map(x=>({cells:[x.name,x.direction],cost:x.cost})),l.cost,'Costo total del tramo')+tollTable(l)+'</details>').join('')+'</div>'+
 '<div class="result-card"><h2>Condiciones del cálculo</h2><p>Puedes ajustar las condiciones de las vías. El cálculo toma como referencia SICE-TAC. Registra cada pérdida una sola vez. La transformación se cobra como servicio, sin cambiar el producto.</p>'+r.warnings.map(w=>'<p class="warn">'+esc(w)+'</p>').join('')+'</div>';
}
function recalc(){
 try{result=calculateAgro(op,routes,catalog);error();}catch(e){result=null;if(step===4)error(e.message);}
 renderResult();
}
function go(n){
 if(n>0){try{dispatchFromPackages(op);if(op.product==='generic'&&!op.customProduct.trim())throw Error('Indique el producto.');}catch(e){step=0;renderPanel();error(e.message);return;}}
 if(n>1&&!validPoints()){step=1;renderPanel();error('Ubica todos los lugares.');return;}
 if(n===4){try{validateOperation(op);calculateAgro(op,routes,catalog);}catch(e){error(e.message);return;}}
 step=n;error();renderPanel();draw();recalc();
 requestAnimationFrame(()=>{
  if(map){map.invalidateSize({pan:false,animate:false});fitMap();}
  if(step===4&&n===4){$('result-summary').focus({preventScroll:true});$('result-summary').scrollIntoView({block:'start',behavior:'instant'});}
 });
}
function fitMap(){
 if(!map)return;const pts=op.nodes.filter(hasPoint).map(n=>[n.lat,n.lng]);
 const all=Object.values(routes).flatMap(x=>[...(mapView!=='return'?x.outbound?.coordinates??[]:[]),...(mapView!=='out'?x.returning?.coordinates??[]:[])]);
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
 for(const {key,a,b} of routePairs()){
 const row=routes[key];if(!row)continue;
 if(mapView!=='return')(choices[key]??[]).forEach((r,i)=>{if(r===row.outbound)return;
 L.polyline(r.coordinates,{color:'#9ba7b8',weight:4,opacity:.8}).on('click',()=>choose(key,i)).addTo(layers);});
 if(mapView!=='return')L.polyline(row.outbound.coordinates,{color:step===3&&key!==activeLeg?'#c8b7a9':'#e77932',weight:step===3&&key===activeLeg?8:5,opacity:step===3&&key!==activeLeg ? .45 : 1,dashArray:row.outbound.source==='osrm'?null:'8 6'}).on('click',()=>{if(step===3){activeLeg=key;renderPanel();draw();}}).addTo(layers);
 if(mapView!=='out')L.polyline(row.returning.coordinates,{color:'#315e93',dashArray:row.returning.source==='estimate'?'3 8':'7 6',weight:mapView==='return'?6:3,opacity:1,className:'return-route'}).bindTooltip('Regreso · '+esc(label(b))+' → '+esc(label(a))+' · '+fmt(row.returning.distanceKm)+' km'+(row.returning.source==='estimate'?' · Aproximado':'')).addTo(layers);
 const v=op.parameters.vehicles.find(v=>v.id===(op.mode==='continuo'?op.vehicleId:op.legs[key]?.vehicleId??op.vehicleId));
 const s=op.legs[key]??{},points=new Map();
 for(const [dir,f] of [['outbound','tollOut'],['returning','tollBack']]){
  if(mapView==='out'&&dir==='returning'||mapView==='return'&&dir==='outbound')continue;
  const sel=tollSelection(matchTollsToRoute(row[dir],catalog,v?.tollCategory??'I'),s[f]??{},tollVehicleKey(v));
  for(const t of sel.entries){const p=points.get(t.id)??{t,labels:[],included:false};p.labels.push((dir==='outbound'?'Ida':'Regreso')+': '+(s.tollMode==='manual'?'valor manual del tramo':!t.enabled?'revisar / no incluido':t.rateCOP===null?'sin tarifa':cop(t.rateCOP)));p.included||=t.enabled;points.set(t.id,p);}
 }
 for(const {t,labels,included} of points.values())L.circleMarker([t.lat,t.lng],{radius:5,color:'#fff',weight:1,fillColor:included?'#b18c14':'#8491a5',fillOpacity:1}).bindTooltip(esc(t.name)+' · '+esc(labels.join(' · '))).addTo(layers);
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
 if(!choices[key]?.[i])return;legSettings(key).routeIndex=i;routes[key].outbound=choices[key][i];save();fitNeeded=true;draw();renderOptions();recalc();
 if(step===3)renderPanel();
}
function chooseReturn(key,i){
 if(!returnChoices[key]?.[i])return;legSettings(key).returnRouteIndex=i;routes[key].returning=returnChoices[key][i];save();fitNeeded=true;draw();renderOptions();recalc();if(step===3)renderPanel();
}
async function refresh(){
 const token=++sequence;routes={};choices={};returnChoices={};fitNeeded=true;
 const pairs=routePairs();
 for(const {a,b,key} of pairs){if(!hasPoint(a)||!hasPoint(b))continue;
 const t=op.parameters.transport;routes[key]={outbound:lineFallback(a,b,t),returning:lineFallback(b,a,t)};
 }
 draw();renderOptions();recalc();
 if(!validPoints()){status('Ubica todos los lugares para calcular la ruta.');return;}
 status('Buscando los recorridos por carretera…');
 const t=structuredClone(op.parameters.transport);
 const response=await Promise.all(pairs.map(async({a,b,key})=>{
 const [options,backOptions]=await Promise.all([fetchRoadAlternatives(a,b,t).catch(()=>[]),fetchRoadAlternatives(b,a,t).catch(()=>[])]);
 return {key,options:options.length?options:[lineFallback(a,b,t)],backOptions:backOptions.length?backOptions:[lineFallback(b,a,t)]};}));
 if(token!==sequence)return;
 for(const {key,options,backOptions} of response){choices[key]=options;returnChoices[key]=backOptions;
 const s=legSettings(key);const idx=Number.isInteger(s.routeIndex)&&options[s.routeIndex]?s.routeIndex:0;
 if(options[0].source==='osrm')s.routeIndex=idx;
 const bi=Number.isInteger(s.returnRouteIndex)&&backOptions[s.returnRouteIndex]?s.returnRouteIndex:0;
 if(backOptions[0].source==='osrm')s.returnRouteIndex=bi;
 routes[key]={outbound:options[idx],returning:backOptions[bi]};}
 save();fitNeeded=true;draw();renderOptions();recalc();
 status(Object.values(routes).every(x=>x.outbound.source==='osrm'&&x.returning.source==='osrm')?'Ruta actualizada.':'Al menos un tramo tiene distancia aproximada. Revisa los peajes.');
 if(step===3)renderPanel();
}
function invalidateAdjacent(id){
 for(const {a,b,key} of routePairs())if(a.id===id||b.id===id){
  const s=legSettings(key);s.routeIndex=0;s.returnRouteIndex=0;delete s.tollOut;delete s.tollBack;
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
 if(key.startsWith('svc:')){const [,id,j,k]=key.split(':');byId(id).services[+j][k]=value;}
 else if(key.startsWith('leg:')){const [,k,f]=key.split(':');const s=legSettings(k);if(value==='')delete s[f];else s[f]=value;}
 else{op[key]=value;if(key==='product')op.rejectPct=value==='mango'?2.3:0;}
 save();recalc();draw();updateDispatchSummary();
 if(['product','mode','packagingId','returnPackaging','ripeness','vehicleId'].includes(key)||key.endsWith(':tollMode')||key.endsWith(':vehicleId'))renderPanel();
}
function advancedFields(){
 const p=advancedDraft;const fields=(path,specs)=>'<div class="fields">'+specs.map(([k,n])=>'<label>'+esc(n)+'<input type="number" min="0" step="any" data-param="'+path+'.'+k+'" value="'+esc(path.split('.').reduce((x,y)=>x[y],p)[k])+'"></label>').join('')+'</div>';
 $('advanced-fields').innerHTML='<p>Puedes ajustar estos valores a los costos y condiciones de tu envío.</p>'+
 '<details open><summary>Operaciones y transporte</summary>'+fields('nodeCosts',[['loadingPerKg','Cargue COP/kg'],['unloadingPerKg','Descargue COP/kg'],['loadingHours','Horas de cargue'],['unloadingHours','Horas de descargue'],['waitingHours','Espera por salida (h)'],['returnLoadingPerKg','Cargue de empaque vacío ($/kg)'],['returnUnloadingPerKg','Descargue de empaque vacío ($/kg)'],['returnLoadingHours','Cargue de empaque vacío (h)'],['returnUnloadingHours','Descargue de empaque vacío (h)']])+fields('transport',[['dieselCOPPerGallon','ACPM COP/galón'],['serviceFixedCOP','Costo fijo por vehículo ($)'],['vehicleTimeCOPPerH','Tiempo COP/h'],['repairsCOPPerKm','Partes COP/km'],['tiresCOPPerKm','Llantas COP/km'],['lubricantsCOPPerKm','Insumos COP/km'],['routeMultiplier','Factor de combustible'],['refrigeratedPreCoolH','Preparación de frío (h)'],['fallbackDistanceMultiplier','Factor distancia aproximada'],['fallbackSpeedKmh','Velocidad aproximada (km/h)']])+fields('transport.baseFuelKmPerGallon',[['flat','Plano km/gal'],['rolling','Ondulado km/gal'],['mountain','Montaña km/gal']])+fields('transport.terrainMix',[['flat','Fracción plano'],['rolling','Fracción ondulado'],['mountain','Fracción montaña']])+'<small>Las tres proporciones deben sumar 1 (100 %).</small><label>Superficie vial<select data-param="transport.roadSurface">'+option('pavimentada','Pavimentada',p.transport.roadSurface)+option('afirmada','Afirmada',p.transport.roadSurface)+'</select></label>'+fields('transport.surfaceFuelFactor',[['pavimentada','Factor pavimentada'],['afirmada','Factor afirmada']])+'</details>'+
 p.packaging.map((x,i)=>'<details><summary>'+esc(x.name)+'</summary>'+fields('packaging.'+i,[['capacityKg','Kg por empaque'],['tareKg','Peso vacío (kg)'],['lengthM','Largo m'],['widthM','Ancho m'],['heightM','Alto m'],['maxStack','Apilamiento'],['purchaseCOP','Precio de compra ($)'],['cycles','Número de usos'],['washingCOP','Lavado COP'],['replacementPct','Reposición %']])+'</details>').join('')+
 p.vehicles.map((x,i)=>'<details><summary>'+esc(x.name)+'</summary>'+fields('vehicles.'+i,[['payloadKg','Carga útil kg'],['volumeM3','Volumen útil m³'],['lengthM','Largo m'],['widthM','Ancho m'],['heightM','Alto m'],['costFactor','Factor de costo'],['coldFuelLh','Frío L/h'],['coldEquipmentCOPH','Frío equipo COP/h']])+'<label>Categoría de peaje<select data-param="vehicles.'+i+'.tollCategory">'+['I','II','III','IV','V','VI','VII'].map(c=>option(c,c,x.tollCategory)).join('')+'</select></label></details>').join('')+
 '<details><summary>Fuentes</summary><p><a href="https://doi.org/10.21930/agrosavia.manual.7408041" target="_blank" rel="noopener">AGROSAVIA–RAP-E (2025), manual de mango</a> · páginas 48–62 y 63–75. Servicios específicos; empaques y conservación.</p><p><a href="https://sicetac.mintransporte.gov.co/" target="_blank" rel="noopener">SICE-TAC</a> · marco metodológico de costos. Los importes y los rendimientos son ajustables.</p></details>';
}
function setParam(path,value){const keys=path.split('.'),last=keys.pop(),target=keys.reduce((x,y)=>x[y],advancedDraft);target[last]=value;}
document.addEventListener('change',e=>{
 const el=e.target;if(el.matches('[data-op]'))applyField(el);
 else if(el.id==='service-picker'&&el.value){byId(activeNode).services.push(newService(el.value));save();renderPanel();recalc();}
 else if(el.matches('[data-route]'))choose(el.dataset.route,+el.value);
 else if(el.matches('[data-return-route]'))chooseReturn(el.dataset.returnRoute,+el.value);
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
 const b=e.target.closest('button');if(!b)return;
 const d=b.dataset;
 if(d.step!==undefined)go(+d.step);
 else if(d.mapView){mapView=d.mapView;fitNeeded=true;draw();renderOptions();}
 else if(d.copyReturnCategory){const key=d.copyReturnCategory,s=legSettings(key),row=routes[key],v=op.parameters.vehicles.find(v=>v.id===(op.mode==='continuo'?op.vehicleId:s.vehicleId??op.vehicleId)),vk=tollVehicleKey(v);if(row){const ida=tollSelection(matchTollsToRoute(row.outbound,catalog,v?.tollCategory??'I'),s.tollOut??{},vk);const back=matchTollsToRoute(row.returning,catalog,v?.tollCategory??'I');const overrides=s.tollBack??(s.tollBack={});for(const x of back){const src=ida.entries.find(y=>y.id===x.id&&y.categoryResolved);if(src&&(!x.v8||x.tariffs[src.category]?.visible&&!x.tariffs[src.category]?.retired)&&!(overrides[x.id]?.vehicleKey===vk&&overrides[x.id]?.category))overrides[x.id]={category:src.category,vehicleKey:vk};}save();recalc();renderPanel();draw();const details=document.querySelector('.segment-editor details');if(details)details.open=true;}}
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
$('reset').onclick=()=>{if(confirm('¿Crear una operación nueva? Se conservan los parámetros técnicos.')){op=newOperation(op.parameters);step=0;activeNode='origin';activeLeg=null;save();renderPanel();void refresh();}};
$('retry-map').onclick=()=>{if(map){baseTiles(false);fitMap();}else void ensureMap();void refresh();};
$('advanced-open').onclick=()=>{advancedDraft=structuredClone(op.parameters);$('advanced-error').textContent='';advancedFields();$('advanced').showModal();};
$('advanced-close').onclick=()=>$('advanced').close();
$('advanced-restore').onclick=()=>{advancedDraft=defaults().parameters;advancedFields();};
$('advanced-apply').onclick=()=>{
 try{validateParameters(advancedDraft);const candidate={...op,parameters:advancedDraft};if(op.packageKg!==null&&op.packageCount!==null)dispatchFromPackages(candidate);else if(op.packageKg!==null&&op.packageKg>effectivePackaging(candidate).capacityKg)throw Error('La capacidad del empaque es inferior al peso configurado.');const old=op.parameters.transport;op.parameters=structuredClone(advancedDraft);save();$('advanced').close();
 // No sustituir geometrías viales ni la alternativa elegida por editar tarifas.
 const changed=old.fallbackDistanceMultiplier!==op.parameters.transport.fallbackDistanceMultiplier||old.fallbackSpeedKmh!==op.parameters.transport.fallbackSpeedKmh;
 if(changed){for(const {a,b,key} of routePairs()){const r=routes[key];if(!r)continue;if(r.outbound.source==='estimate'){r.outbound=lineFallback(a,b,op.parameters.transport);choices[key]=[r.outbound];}if(r.returning.source==='estimate'){r.returning=lineFallback(b,a,op.parameters.transport);returnChoices[key]=[r.returning];}}}
 renderPanel();recalc();draw();status('Cambios aplicados. Se conservaron tu envío y la ruta.');}
 catch(e){$('advanced-error').textContent=e.message;}
};
save();renderPanel();void ensureMap();void refresh();
fetch(new URL('../assets/peajes-colombia-2026-v8.geojson?v=8',import.meta.url)).then(r=>{if(!r.ok)throw Error('Catálogo');return r.json();}).then(j=>{catalog=parseTollCatalog(j);draw();recalc();if(step===3)renderPanel();}).catch(()=>status('Catálogo de peajes no disponible; puede introducir valores manuales.'));
