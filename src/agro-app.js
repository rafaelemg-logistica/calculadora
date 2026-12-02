import {newOperation,PRODUCTS,SERVICES,serviceById,newService,KEY,node,legKey,effectiveProduct,effectivePackaging,dispatchFromPackages,migrateDispatch,validateOperation,calculateAgro} from './agro-engine.js?v=2';
import {defaults,validateParameters} from './config.js';
import {hasPoint,fetchRoadAlternatives,fetchRoadLeg,lineFallback} from './routing.js';
import {searchLocations,reverseLocation,fallbackCoordinateLabel} from './geocode.js';
import {parseTollCatalog,matchTollsToRoute,tollSelection} from './tolls.js';
const $=id=>document.getElementById(id),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(x,d=1)=>Number(x).toLocaleString('es-CO',{maximumFractionDigits:d}),cop=x=>x==null?'No definido':'$ '+fmt(x,0);
let op=newOperation(),step=0,activeNode='origin',routes={},choices={},catalog=[],sequence=0,placement=null,fitNeeded=true;
let map=null,layers=null,marks=null,tiles=null,mapLoading=null,alternativeTiles=false,result=null,advancedDraft=null;
try{const saved=JSON.parse(localStorage.getItem(KEY));if(saved?.nodes?.length>=2&&saved.parameters){validateParameters(saved.parameters);op=migrateDispatch(saved);}}catch{}
const save=()=>{try{op.quantity=dispatchFromPackages(op).netKg;}catch{op.quantity=null;}try{localStorage.setItem(KEY,JSON.stringify(op));}catch{}};
const color=n=>n.role==='origen'?'origin':n.role==='destino'?'dest':'mid';
const hex=n=>n.role==='origen'?'#0d8944':n.role==='destino'?'#86399b':'#09a4de';
const label=(n,i=op.nodes.indexOf(n))=>n.name|| (n.role==='origen'?'Origen':n.role==='destino'?'Destino':'Nodo '+i);
const byId=id=>op.nodes.find(n=>n.id===id);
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
  return '<strong>'+fmt(d.units,0)+' unidades · '+fmt(d.netKg,3)+' kg netos</strong><small>Peso bruto con tara: '+fmt(d.grossKg,3)+' kg · Volumen exterior: '+fmt(d.volumeM3,3)+' m³</small>';
 }catch(e){
  return '<strong>— kg netos</strong><small>'+esc(op.packageKg===null||op.packageCount===null?'Indique el peso por unidad y el número de empaques.':e.message)+'</small>';
 }
}
function updateDispatchSummary(){
 const el=$('dispatch-summary');if(el)el.innerHTML=dispatchSummary();
}
function productPanel(){
 const box=effectivePackaging(op);
 return '<h2>¿Qué producto vas a transportar?</h2><p>Configure el despacho a partir de la unidad de empaque. El peso total se calcula automáticamente.</p>'+
 select('Producto','product',op.product,PRODUCTS.map(x=>[x.id,x.name]))+
 (op.product==='generic'?'<label>Nombre del producto<input data-op="customProduct" value="'+esc(op.customProduct)+'" placeholder="Ej. papa, mora, plátano"></label>':'')+
 (op.product==='mango'?select('Madurez','ripeness',op.ripeness,[['verde','Verde maduro'],['pinton','Pintón'],['maduro','Maduro']]):'')+
 select('1. Unidad de empaque','packagingId',op.packagingId,op.parameters.packaging.map(x=>[x.id,x.name]))+
 '<div class="fields">'+
 number('2. Peso neto por unidad (kg)','packageKg',op.packageKg,.001,box.capacityKg)+
 number('3. Número de unidades de empaque','packageCount',op.packageCount,1,10000000,1)+'</div>'+
 '<small>Capacidad de referencia: '+fmt(box.capacityKg,3)+' kg/unidad · Tara: '+fmt(box.tareKg,3)+' kg/unidad. Todos los empaques se consideran del mismo peso neto.</small>'+
 '<div class="note" id="dispatch-summary" aria-live="polite">'+dispatchSummary()+'</div>'+
 check('El costo de adquisición del empaque está incluido en el producto','packagingIncluded',op.packagingIncluded)+
 '<div class="note">'+(op.product==='mango'?'Manual AGROSAVIA–RAP-E: hasta 20 kg para mango verde y 10 kg para mango maduro. Almacenamiento recomendado cerca de 13 °C, humedad 85–90 %.':'Para otros productos ajuste la capacidad, la tara y las condiciones de conservación en Parámetros avanzados.')+'</div>'+
 '<small>La cantidad inicial corresponde al producto disponible antes de los servicios en origen. Si hay selección, descarte o consolidación, las unidades posteriores se estiman con el peso neto por empaque indicado.</small>';
}
function nodesPanel(){
 const endpoints=op.nodes[0]&&hasPoint(op.nodes[0])&&hasPoint(op.nodes.at(-1));
 return '<h2>Construye la ruta</h2><p>Ubica origen y destino. Después agrega paradas y ordena los nodos. La ruta se recalcula pasando por todos ellos.</p>'+
 op.nodes.map((n,i)=>'<article class="node-card"><div class="node-head"><span class="pin '+color(n)+'">'+(i+1)+'</span><strong>'+esc(n.role==='intermedio'?'Nodo de servicios':n.role==='origen'?'Origen · producción':'Destino · recepción')+'</strong></div>'+
 '<label>Ubicación<div class="row"><input data-location="'+esc(n.id)+'" value="'+esc(n.name)+'" placeholder="Buscar municipio o lugar"><button data-search="'+esc(n.id)+'">Buscar</button><button data-place="'+esc(n.id)+'">En mapa</button></div></label>'+
 '<small>'+ (hasPoint(n)?fmt(n.lat,5)+'°, '+fmt(n.lng,5)+'°':'Seleccione una ubicación')+'</small><div class="search-results" data-matches="'+esc(n.id)+'"></div>'+
 (n.role==='intermedio'?'<div class="node-tools"><button data-move="'+esc(n.id)+'" data-direction="-1" '+(i===1?'disabled':'')+'>↑ Antes</button><button data-move="'+esc(n.id)+'" data-direction="1" '+(i===op.nodes.length-2?'disabled':'')+'>↓ Después</button><button data-remove="'+esc(n.id)+'">Eliminar</button></div>':'')+'</article>').join('')+
 '<button class="primary" id="add-node" '+(!endpoints||op.nodes.length>=12?'disabled':'')+'>＋ Agregar nodo de servicios</button>'+
 '<p class="note">Cada parada tiene una ubicación propia. Seleccione «En mapa» o arrastre su marcador. Máximo 12 nodos.</p>';
}
function serviceEditor(n,s,j){
 const spec=serviceById(s.id);
 return '<div class="service"><div class="service-title"><strong>'+esc(spec?.name??s.id)+'</strong><div class="node-tools"><button data-service-move="'+esc(n.id)+'" data-index="'+j+'" data-direction="-1" '+(j===0?'disabled':'')+'>↑</button><button data-service-move="'+esc(n.id)+'" data-index="'+j+'" data-direction="1" '+(j===n.services.length-1?'disabled':'')+'>↓</button><button data-service-remove="'+esc(n.id)+'" data-index="'+j+'">×</button></div></div>'+
 '<small>'+esc(spec?.group)+' · '+(op.product==='mango'&&spec?.pages?'AGROSAVIA–RAP-E pp. '+esc(spec.pages):'Estimación de servicio')+'</small>'+
 '<div class="fields">'+number('Tarifa (COP)','svc:'+n.id+':'+j+':rate',s.rate)+
 select('Base de cobro','svc:'+n.id+':'+j+':unit',s.unit,[['kg','Por kg recibido'],['lot','Por lote'],['kgDay','Por kg/día']])+
 number('Costo fijo adicional (COP)','svc:'+n.id+':'+j+':fixed',s.fixed)+number('Duración (horas)','svc:'+n.id+':'+j+':hours',s.hours)+
 number('Descarte del servicio (%)','svc:'+n.id+':'+j+':lossPct',s.lossPct,0,100)+
 (s.id==='consolidacion'?number('Kg adicionales del mismo producto','svc:'+n.id+':'+j+':addedKg',s.addedKg):'')+'</div>'+
 (s.id==='transformacion'?'<small>Costeo del servicio y descarte declarado; no convierte automáticamente el producto ni el empaque.</small>':'')+'</div>';
}
function servicesPanel(){
 const n=byId(activeNode)??op.nodes[0];activeNode=n.id;
 const remaining=SERVICES.filter(s=>!n.services.some(x=>x.id===s.id));
 return '<h2>Servicios de cada nodo</h2><p>Elija una parada y agregue servicios en el orden de ejecución. Cargue y descargue se calculan automáticamente cuando corresponda.</p>'+
 '<label>Nodo de trabajo<select data-active-node>'+op.nodes.map((x,i)=>option(x.id,(i+1)+'. '+label(x),n.id)).join('')+'</select></label>'+
 '<div class="note">'+(n.role==='origen'?'Origen: alistamiento del producto.':n.role==='destino'?'Destino: recepción, inspección y conservación.':'Nodo intermedio: consolidación, transformación, comercio y almacenamiento.')+'</div>'+
 '<label>Agregar servicio<select id="service-picker"><option value="">Seleccione un servicio</option>'+
 remaining.sort((a,b)=>Number(b.suggest.includes(n.role))-Number(a.suggest.includes(n.role))).map(s=>option(s.id,(s.suggest.includes(n.role)?'★ ':'')+s.name,'')).join('')+'</select></label>'+
 '<small>★ Servicio sugerido para este tipo de nodo; ninguno se cobra sin seleccionarlo.</small>'+
 n.services.map((s,j)=>serviceEditor(n,s,j)).join('')+
 '<details open><summary>Transporte y logística inversa</summary>'+
 select('Organización del transporte','mode',op.mode,[['continuo','Flota continua · recorre todos los nodos'],['relevo','Flotas independientes · cada tramo retorna a su base']])+
 select('Vehículo de referencia','vehicleId',op.vehicleId,op.parameters.vehicles.map(v=>[v.id,v.name+' · '+fmt(v.payloadKg,0)+' kg']))+
 select('Conservación de referencia','preservation',op.preservation,preserveOptions)+
 number('Rechazo en destino (%)','rejectPct',op.rejectPct,0,100)+'<small>Solo deterioro no registrado como merma física de un tramo.</small>'+check('Recuperar empaques retornables','returnPackaging',op.returnPackaging)+
 (op.returnPackaging?number('Recuperación de empaques (%)','returnShare',op.returnShare,0,100):'')+
 '<small>La totalidad de los vehículos retorna. Los costos generalizados incluyen ida y regreso.</small></details>'+
 routePairs().map(({a,b,key},i)=>{const s=op.legs[key]??{};return '<details><summary>Tramo '+(i+1)+' · '+esc(label(a))+' → '+esc(label(b))+'</summary>'+
 (op.mode==='relevo'?select('Vehículo del tramo','leg:'+key+':vehicleId',s.vehicleId??op.vehicleId,op.parameters.vehicles.map(v=>[v.id,v.name])):'')+
 select('Conservación del tramo','leg:'+key+':preservation',s.preservation??'', [['','Heredar configuración'],...preserveOptions])+
 number('Merma física durante el tramo (%)','leg:'+key+':transitLossPct',s.transitLossPct??0,0,100)+
 select('Peajes','leg:'+key+':tollMode',s.tollMode??'auto',[['auto','Sugeridos por ruta'],['manual','Importe manual']])+
 ((s.tollMode??'auto')==='manual'?'<div class="fields">'+number('Ida COP/vehículo','leg:'+key+':manualOut',s.manualOut??0)+number('Regreso COP/vehículo','leg:'+key+':manualBack',s.manualBack??0)+'</div>':tollEditor(key))+'</details>';}).join('')+
 '<p class="note">Los tiempos y tarifas de servicios son aproximaciones editables, no precios publicados por el manual.</p>';
}
function tollEditor(key){
 const row=routes[key];if(!row)return '<small>Ubique los nodos para consultar los peajes.</small>';
 const s=op.legs[key]??{},v=op.parameters.vehicles.find(v=>v.id===(op.mode==='continuo'?op.vehicleId:s.vehicleId??op.vehicleId));
 return ['outbound','returning'].map((direction,i)=>{
  const field=i?'tollBack':'tollOut',matches=matchTollsToRoute(row[direction],catalog,v?.tollCategory??'I');
  const sel=tollSelection(matches,s[field]??{});
  return '<h3>Peajes '+(i?'regreso':'ida')+' · '+cop(sel.perTrip)+'</h3>'+ (sel.entries.map(x=>
  '<div class="toll-edit"><label class="check"><input type="checkbox" data-toll="'+esc(key)+'" data-direction="'+field+'" data-id="'+esc(x.id)+'" data-field="enabled" '+(x.enabled?'checked':'')+'>'+esc(x.name)+'</label><label>Tarifa COP · categoría '+esc(x.category)+'<input type="number" min="0" step="100" data-toll="'+esc(key)+'" data-direction="'+field+'" data-id="'+esc(x.id)+'" data-field="rateCOP" value="'+esc(x.rateCOP??'')+'" placeholder="Sin tarifa de referencia"></label></div>').join('')||'<small>Sin coincidencias confirmadas; revise el importe manual si corresponde.</small>');
 }).join('');
}
function renderPanel(){
 $('panel').innerHTML=step===0?productPanel():step===1?nodesPanel():step===2?servicesPanel():
 '<h2>Resumen de la operación</h2><p>Los resultados se actualizan al cambiar la ruta, los servicios o los parámetros técnicos.</p><div class="note">'+esc(effectiveProduct(op))+' · '+fmt(op.packageCount,0)+' empaques · '+fmt(op.quantity,3)+' kg · '+op.nodes.length+' nodos</div><button id="export">Exportar análisis JSON</button><button data-step="2">Editar servicios</button>';
 $('prev').disabled=step===0;$('next').hidden=step===3;$('next').textContent=step===2?'Calcular →':'Continuar →';
 document.querySelectorAll('#steps button').forEach(b=>{b.classList.toggle('active',+b.dataset.step===step);b.setAttribute('aria-current',+b.dataset.step===step?'step':'false');});
 $('results').hidden=step!==3;renderChain();renderOptions();renderResult();
}
function renderChain(){$('chain').innerHTML=op.nodes.map((n,i)=>(i?' <span>→</span> ':'')+'<button data-focus-node="'+esc(n.id)+'" class="'+color(n)+'">'+(i+1)+'. '+esc(label(n))+(n.services.length?' · '+n.services.length+' serv.':'')+'</button>').join('');}
function renderOptions(){
 $('route-options').innerHTML=routePairs().filter(x=>choices[x.key]?.length>1).map(({a,b,key},i)=>'<div class="route-option"><span>'+esc(label(a))+' → '+esc(label(b))+'</span><select aria-label="Ruta alternativa" data-route="'+esc(key)+'">'+choices[key].map((r,j)=>option(String(j),'Ruta '+(j+1)+' · '+fmt(r.distanceKm)+' km · '+fmt(r.durationMin/60)+' h',String(op.legs[key]?.routeIndex??0))).join('')+'</select></div>').join('');
}
function renderResult(){
 if(step!==3)return;
 if(!result){$('results').innerHTML='<div class="result-card">No hay un cálculo válido. '+esc(validPoints()?'Revise los parámetros.':'Ubique todos los nodos.')+'</div>';return;}
 const r=result,metric=(title,value)=>'<div class="metric"><small>'+title+'</small><strong>'+value+'</strong></div>';
 const tbl=(heads,rows)=>'<table><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 $('results').innerHTML='<div class="metrics">'+metric('Costo logístico total',cop(r.total))+metric('Costo por kg aceptado',cop(r.perKg))+metric('Producto aceptado',fmt(r.acceptedKg)+' kg')+metric('Flota ida / regreso',r.totalVehicles+' / '+r.returnedVehicles)+'</div>'+
 '<div class="result-card"><h2>Balance de la operación</h2><p>Despacho configurado: '+fmt(r.initialUnits,0)+' empaques × '+fmt(r.kgPerPackage,3)+' kg = '+fmt(r.initialKg,3)+' kg netos. Tara incluida en el peso bruto: '+fmt(r.initialGrossKg,3)+' kg; volumen exterior: '+fmt(r.initialVolumeM3,3)+' m³.</p><p>Primer tramo: '+fmt(r.firstLegUnits,0)+' empaques · '+fmt(r.firstLegGrossKg,3)+' kg brutos · '+fmt(r.firstLegVolumeM3,3)+' m³.</p><p>'+fmt(r.initialKg)+' kg iniciales + '+fmt(r.addedKg)+' kg consolidados − '+fmt(r.lossKg)+' kg de descarte/rechazo = '+fmt(r.acceptedKg)+' kg aceptados.</p><p>Ida: '+fmt(r.outboundKm)+' km · regreso: '+fmt(r.returnKm)+' km · tiempo del lote (sin retorno): '+fmt(r.forwardHours)+' h.</p>'+
 tbl(['Concepto','COP'],[['Servicios, manipulación y tiempo vehicular en nodos',cop(r.nodeCost)],['Transporte ida y retorno',cop(r.transportCost)],['Empaques y recuperación',cop(r.packageCost)],['Total',cop(r.total)]])+'</div>'+
 '<div class="result-card"><h2>Costos por nodo</h2>'+tbl(['Nodo','Recibido kg','Salida kg','Adición kg','Descarte kg','Servicios / manipulación','Costo'],r.nodes.map(n=>[n.name||n.role,fmt(n.receivedKg??n.inputKg),fmt(n.outputKg),fmt(n.addedKg),fmt(n.lossKg+(n.rejectedKg??0)),n.details.map(s=>s.name).join(', ')||'Operaciones básicas',cop(n.cost)]))+
 r.nodes.filter(n=>n.details.length).map(n=>'<details><summary>'+esc(n.name||n.role)+' · detalle de servicios</summary>'+tbl(['Servicio','Entrada kg','Salida kg','Horas','Costo'],n.details.map(s=>[s.name,fmt(s.inputKg),fmt(s.outputKg),fmt(s.hours),cop(s.cost)]))+'</details>').join('')+'</div>'+
 '<div class="result-card"><h2>Costos por tramo</h2>'+tbl(['Tramo','Vehículo','Flota','Ida km','Regreso km','Merma kg','Peajes flota','Costo'],r.legs.map(l=>[label(byId(l.from))+' → '+label(byId(l.to)),l.vehicle.name,l.count,fmt(l.out.distanceKm),fmt(l.back.distanceKm),fmt(l.transitLoss),cop(l.outbound.tolls+l.returning.tolls),cop(l.cost)]))+
 r.legs.map(l=>'<details><summary>'+esc(label(byId(l.from))+' → '+label(byId(l.to)))+'</summary>'+tbl(['Componente','Ida','Regreso'],Object.entries({fuel:'Combustible',parts:'Partes y mantenimiento',tires:'Llantas',supplies:'Insumos',time:'Tiempo de circulación',cold:'Refrigeración',tolls:'Peajes'}).map(([k,n])=>[n,cop(l.outbound[k]),cop(l.returning[k])]).concat([['Disposición y preparación de frío',cop(l.fixed+l.coldPrep),'—']]))+'</details>').join('')+'</div>'+
 '<div class="result-card"><h2>Condiciones del cálculo</h2><p>Perfil vial editable, no inferido automáticamente. SICE-TAC es referencia metodológica. La merma física por tramo es independiente del rechazo comercial final; no contabilice el mismo deterioro dos veces. Los servicios de transformación no modifican la naturaleza del producto.</p>'+r.warnings.map(w=>'<p class="warn">'+esc(w)+'</p>').join('')+'</div>';
}
function recalc(){
 try{result=calculateAgro(op,routes,catalog);error();}catch(e){result=null;if(step===3)error(e.message);}
 renderResult();
}
function go(n){
 if(n>0){try{dispatchFromPackages(op);if(op.product==='generic'&&!op.customProduct.trim())throw Error('Indique el producto.');}catch(e){step=0;renderPanel();error(e.message);return;}}
 if(n>1&&!validPoints()){step=1;renderPanel();error('Ubique todos los nodos.');return;}
 if(n===3){try{validateOperation(op);calculateAgro(op,routes,catalog);}catch(e){error(e.message);return;}}
 step=n;error();renderPanel();recalc();if(map)requestAnimationFrame(()=>{map.invalidateSize();fitMap();});
}
function fitMap(){
 if(!map)return;const pts=op.nodes.filter(hasPoint).map(n=>[n.lat,n.lng]);
 const all=Object.values(routes).flatMap(x=>x.outbound?.coordinates??[]);
 if(pts.length===0)map.setView([4.7,-74.3],7);else if(pts.length===1)map.setView(pts[0],10);
 else map.fitBounds(L.latLngBounds([...pts,...all]).pad(.10),{maxZoom:12,padding:[18,18]});
 fitNeeded=false;
}
function draw(){
 if(!map)return;
 marks.clearLayers();layers.clearLayers();
 op.nodes.forEach((n,i)=>{if(!hasPoint(n))return;
 const icon=L.divIcon({className:'',html:'<span class="map-pin" style="background:'+hex(n)+'">'+(i+1)+'</span>',iconSize:[32,32],iconAnchor:[16,16]});
 const m=L.marker([n.lat,n.lng],{icon,draggable:true}).bindTooltip(esc(label(n))).addTo(marks);
 m.on('dragend',()=>{const p=m.getLatLng();setPoint(n.id,p.lat,p.lng);});
 m.on('click',()=>{if(step===2){activeNode=n.id;renderPanel();}});
 });
 for(const {key} of routePairs()){
 const row=routes[key];if(!row)continue;
 (choices[key]??[]).forEach((r,i)=>{if(r===row.outbound)return;
 L.polyline(r.coordinates,{color:'#9ba7b8',weight:4,opacity:.8}).on('click',()=>choose(key,i)).addTo(layers);});
 L.polyline(row.returning.coordinates,{color:'#a2a8b2',dashArray:'5 7',weight:4}).addTo(layers);
 L.polyline(row.outbound.coordinates,{color:'#e77932',weight:6,dashArray:row.outbound.source==='osrm'?null:'8 6'}).addTo(layers);
 const v=op.parameters.vehicles.find(v=>v.id===(op.mode==='continuo'?op.vehicleId:op.legs[key]?.vehicleId??op.vehicleId));
 for(const t of matchTollsToRoute(row.outbound,catalog,v?.tollCategory??'I'))L.circleMarker([t.lat,t.lng],{radius:5,color:'#fff',weight:1,fillColor:'#b18c14',fillOpacity:1}).bindTooltip(esc(t.name)+' · peaje sugerido').addTo(layers);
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
 if(step===2)renderPanel();
}
async function refresh(){
 const token=++sequence;routes={};choices={};fitNeeded=true;
 const pairs=routePairs();
 for(const {a,b,key} of pairs){if(!hasPoint(a)||!hasPoint(b))continue;
 const t=op.parameters.transport;routes[key]={outbound:lineFallback(a,b,t),returning:lineFallback(b,a,t)};
 }
 draw();renderOptions();recalc();
 if(!validPoints()){status('Ubique todos los nodos para conectar la ruta.');return;}
 status('Consultando cada tramo de la red vial…');
 const t=structuredClone(op.parameters.transport);
 const response=await Promise.all(pairs.map(async({a,b,key})=>{
 let options,returning;
 try{[options,returning]=await Promise.all([fetchRoadAlternatives(a,b,t),fetchRoadLeg(b,a,t)]);}catch{options=[];returning=null;}
 return {key,options:options.length?options:[lineFallback(a,b,t)],returning:returning??lineFallback(b,a,t)};}));
 if(token!==sequence)return;
 for(const {key,options,returning} of response){choices[key]=options;
 const s=legSettings(key);const idx=Number.isInteger(s.routeIndex)&&options[s.routeIndex]?s.routeIndex:0;
 if(options[0].source==='osrm')s.routeIndex=idx;
 routes[key]={outbound:options[idx],returning};}
 save();fitNeeded=true;draw();renderOptions();recalc();
 status(Object.values(routes).every(x=>x.outbound.source==='osrm'&&x.returning.source==='osrm')?'Ruta vial actualizada en todos los tramos.':'Algún tramo es aproximado; revise distancia y peajes.');
 if(step===2)renderPanel();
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
 if(el.type==='number'&&!['packageKg','packageCount'].includes(key)&&(!Number.isFinite(value)||!el.checkValidity())){error('Revise el valor numérico.');return;}
 if(key.startsWith('svc:')){const [,id,j,k]=key.split(':');byId(id).services[+j][k]=value;}
 else if(key.startsWith('leg:')){const [,k,f]=key.split(':');const s=legSettings(k);if(value==='')delete s[f];else s[f]=value;}
 else{op[key]=value;if(key==='product')op.rejectPct=value==='mango'?2.3:0;}
 save();recalc();draw();updateDispatchSummary();
 if(['product','mode','packagingId','returnPackaging','ripeness','vehicleId'].includes(key)||key.endsWith(':tollMode')||key.endsWith(':vehicleId'))renderPanel();
}
function advancedFields(){
 const p=advancedDraft;const fields=(path,specs)=>'<div class="fields">'+specs.map(([k,n])=>'<label>'+esc(n)+'<input type="number" min="0" step="any" data-param="'+path+'.'+k+'" value="'+esc(path.split('.').reduce((x,y)=>x[y],p)[k])+'"></label>').join('')+'</div>';
 $('advanced-fields').innerHTML='<p>Los valores son referencias del modelo. El manual de mango describe operaciones y condiciones técnicas, no tarifas de servicios.</p>'+
 '<details open><summary>Operaciones y transporte</summary>'+fields('nodeCosts',[['loadingPerKg','Cargue COP/kg'],['unloadingPerKg','Descargue COP/kg'],['loadingHours','Horas de cargue'],['unloadingHours','Horas de descargue'],['waitingHours','Espera por salida (h)']])+fields('transport',[['dieselCOPPerGallon','ACPM COP/galón'],['serviceFixedCOP','Disposición COP/vehículo'],['vehicleTimeCOPPerH','Tiempo COP/h'],['repairsCOPPerKm','Partes COP/km'],['tiresCOPPerKm','Llantas COP/km'],['lubricantsCOPPerKm','Insumos COP/km'],['routeMultiplier','Factor de combustible'],['refrigeratedPreCoolH','Preparación de frío (h)'],['fallbackDistanceMultiplier','Factor distancia aproximada'],['fallbackSpeedKmh','Velocidad aproximada (km/h)']])+fields('transport.baseFuelKmPerGallon',[['flat','Plano km/gal'],['rolling','Ondulado km/gal'],['mountain','Montaña km/gal']])+fields('transport.terrainMix',[['flat','Fracción plano'],['rolling','Fracción ondulado'],['mountain','Fracción montaña']])+'<small>Las tres fracciones suman 1.</small><label>Superficie vial<select data-param="transport.roadSurface">'+option('pavimentada','Pavimentada',p.transport.roadSurface)+option('afirmada','Afirmada',p.transport.roadSurface)+'</select></label>'+fields('transport.surfaceFuelFactor',[['pavimentada','Factor pavimentada'],['afirmada','Factor afirmada']])+'</details>'+
 p.packaging.map((x,i)=>'<details><summary>'+esc(x.name)+'</summary>'+fields('packaging.'+i,[['capacityKg','Kg por empaque'],['tareKg','Tara kg'],['lengthM','Largo m'],['widthM','Ancho m'],['heightM','Alto m'],['maxStack','Apilamiento'],['purchaseCOP','Adquisición COP'],['cycles','Ciclos'],['washingCOP','Lavado COP'],['replacementPct','Reposición %']])+'</details>').join('')+
 p.vehicles.map((x,i)=>'<details><summary>'+esc(x.name)+'</summary>'+fields('vehicles.'+i,[['payloadKg','Carga útil kg'],['volumeM3','Volumen útil m³'],['lengthM','Largo m'],['widthM','Ancho m'],['heightM','Alto m'],['costFactor','Factor de costo'],['coldFuelLh','Frío L/h'],['coldEquipmentCOPH','Frío equipo COP/h']])+'<label>Categoría de peaje<select data-param="vehicles.'+i+'.tollCategory">'+['I','II','III','IV','V','VI','VII'].map(c=>option(c,c,x.tollCategory)).join('')+'</select></label></details>').join('')+
 '<details><summary>Fuentes</summary><p><a href="https://doi.org/10.21930/agrosavia.manual.7408041" target="_blank" rel="noopener">AGROSAVIA–RAP-E (2025), manual de mango</a> · páginas 48–62 y 63–75. Servicios específicos; empaques y conservación.</p><p><a href="https://sicetac.mintransporte.gov.co/" target="_blank" rel="noopener">SICE-TAC</a> · marco metodológico de costos. Los importes y los rendimientos son ajustables.</p></details>';
}
function setParam(path,value){const keys=path.split('.'),last=keys.pop(),target=keys.reduce((x,y)=>x[y],advancedDraft);target[last]=value;}
document.addEventListener('change',e=>{
 const el=e.target;if(el.matches('[data-op]'))applyField(el);
 else if(el.matches('[data-active-node]')){activeNode=el.value;renderPanel();}
 else if(el.id==='service-picker'&&el.value){byId(activeNode).services.push(newService(el.value));save();renderPanel();recalc();}
 else if(el.matches('[data-route]'))choose(el.dataset.route,+el.value);
 else if(el.matches('[data-toll]')){
  const s=legSettings(el.dataset.toll),d=el.dataset.direction,id=el.dataset.id,f=el.dataset.field;
  const value=el.type==='checkbox'?el.checked:el.value.trim()===''?null:Number(el.value);
  if(el.type==='number'&&value!==null&&(!Number.isFinite(value)||value<0)){error('Tarifa no válida.');return;}
  const o=s[d]??(s[d]={});o[id]={...o[id],[f]:value};save();recalc();renderPanel();
 }
 else if(el.matches('[data-param]'))setParam(el.dataset.param,el.type==='number'?(el.value.trim()===''?null:Number(el.value)):el.value);
});
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 const d=b.dataset;
 if(d.step!==undefined)go(+d.step);
 else if(b.id==='add-node'){const n=node('n'+Date.now().toString(36),'intermedio');op.nodes.splice(-1,0,n);normalizeLegs();placement=n.id;activeNode=n.id;save();renderPanel();void refresh();status('Seleccione la ubicación del nuevo nodo en el mapa.');}
 else if(d.search)void search(d.search);
 else if(d.place){placement=d.place;status('Pulse el mapa para ubicar '+label(byId(placement))+'.');}
 else if(d.remove){op.nodes=op.nodes.filter(x=>x.id!==d.remove);normalizeLegs();save();renderPanel();void refresh();}
 else if(d.move){const i=op.nodes.findIndex(x=>x.id===d.move),j=i+Number(d.direction);if(j>0&&j<op.nodes.length-1){[op.nodes[i],op.nodes[j]]=[op.nodes[j],op.nodes[i]];normalizeLegs();save();renderPanel();void refresh();}}
 else if(d.focusNode){activeNode=d.focusNode;if(validPoints()&&op.quantity>0)go(2);else go(1);}
 else if(d.serviceRemove){byId(d.serviceRemove).services.splice(+d.index,1);save();renderPanel();recalc();}
 else if(d.serviceMove){const a=byId(d.serviceMove).services,i=+d.index,j=i+Number(d.direction);if(j>=0&&j<a.length){[a[i],a[j]]=[a[j],a[i]];save();renderPanel();recalc();}}
 else if(b.id==='export'&&result){const url=URL.createObjectURL(new Blob([JSON.stringify({operation:op,routes,result},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='calculadora-agrologistica.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),4000);}
});
document.addEventListener('input',e=>{const el=e.target;if(['packageKg','packageCount'].includes(el.dataset.op)){op[el.dataset.op]=el.value.trim()===''?null:Number(el.value);save();updateDispatchSummary();return;}if(!el.matches('[data-location]'))return;const n=byId(el.dataset.location);if(!n||el.value===n.name)return;n.name=el.value;n.lat=null;n.lng=null;invalidateAdjacent(n.id);save();renderChain();void refresh();});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('[data-location]')){e.preventDefault();void search(e.target.dataset.location);}});
$('next').onclick=()=>go(step+1);$('prev').onclick=()=>go(step-1);
$('reset').onclick=()=>{if(confirm('¿Crear una operación nueva? Se conservan los parámetros técnicos.')){op=newOperation(op.parameters);step=0;activeNode='origin';save();renderPanel();void refresh();}};
$('retry-map').onclick=()=>{if(map){baseTiles(false);fitMap();}else void ensureMap();};
$('advanced-open').onclick=()=>{advancedDraft=structuredClone(op.parameters);$('advanced-error').textContent='';advancedFields();$('advanced').showModal();};
$('advanced-close').onclick=()=>$('advanced').close();
$('advanced-restore').onclick=()=>{advancedDraft=defaults().parameters;advancedFields();};
$('advanced-apply').onclick=()=>{
 try{validateParameters(advancedDraft);const candidate={...op,parameters:advancedDraft};if(op.packageKg!==null&&op.packageCount!==null)dispatchFromPackages(candidate);else if(op.packageKg!==null&&op.packageKg>effectivePackaging(candidate).capacityKg)throw Error('La capacidad del empaque es inferior al peso configurado.');const old=op.parameters.transport;op.parameters=structuredClone(advancedDraft);save();$('advanced').close();
 // No sustituir geometrías viales ni la alternativa elegida por editar tarifas.
 const changed=old.fallbackDistanceMultiplier!==op.parameters.transport.fallbackDistanceMultiplier||old.fallbackSpeedKmh!==op.parameters.transport.fallbackSpeedKmh;
 if(changed){for(const {a,b,key} of routePairs()){const r=routes[key];if(!r)continue;if(r.outbound.source==='estimate'){r.outbound=lineFallback(a,b,op.parameters.transport);choices[key]=[r.outbound];}if(r.returning.source==='estimate')r.returning=lineFallback(b,a,op.parameters.transport);}}
 renderPanel();recalc();draw();status('Parámetros aplicados; se conservó la operación y la selección de ruta.');}
 catch(e){$('advanced-error').textContent=e.message;}
};
save();renderPanel();void ensureMap();void refresh();
fetch(new URL('../assets/peajes-region-central.geojson',import.meta.url)).then(r=>{if(!r.ok)throw Error('Catálogo');return r.json();}).then(j=>{catalog=parseTollCatalog(j);draw();recalc();if(step===2)renderPanel();}).catch(()=>status('Catálogo de peajes no disponible; puede introducir valores manuales.'));
