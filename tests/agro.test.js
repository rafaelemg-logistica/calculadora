import {catalogPackages} from '../src/catalog.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {nodeCostRows,legCostRows,roundedCostRows} from '../src/result-detail.js';
import {newOperation,node,newService,legKey,planOperation,calculateAgro,effectivePackaging,dispatchFromPackages,migrateDispatch,SERVICES} from '../src/agro-engine.js';
const point=(n,lat,lng,name)=>Object.assign(n,{lat,lng,name});
const leg=(km,h)=>({source:'osrm',distanceKm:km,durationMin:h*60,coordinates:[[4,-74],[4.2,-74.1],[4.5,-74.2]]});
function model(n=2){
 const op=newOperation();op.packageKg=20;op.packageCount=275;op.rejectPct=0;
 point(op.nodes[0],4,-74,'A');point(op.nodes[1],5,-73,'B');
 for(let i=0;i<n-2;i++)op.nodes.splice(-1,0,point(node('mid'+i,'intermedio'),4.2+i*.2,-73.8+i*.2,'M'+i));
 const routes=Object.fromEntries(op.nodes.slice(0,-1).map((a,i)=>[legKey(a,op.nodes[i+1]),{outbound:leg(100,2),returning:leg(110,2.2)}]));
 return {op,routes};
}
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,x+' != '+y);
test('Directo conserva balance y dimensiona la flota',()=>{
 const {op,routes}=model(),r=calculateAgro(op,routes);
 assert.equal(r.legs.length,1);assert.equal(r.acceptedKg,5500);
 assert.equal(r.totalVehicles,1);
 close(r.total,r.nodeCost+r.transportCost+r.packageCost);
});
test('Nodo intermedio modifica tramos y costo real; disposición continua una sola vez',()=>{
 const a=model(),b=model(3),x=calculateAgro(a.op,a.routes),y=calculateAgro(b.op,b.routes);
 assert.equal(y.legs.length,2);assert.equal(y.outboundKm,200);
 assert.equal(y.totalVehicles,1);assert.equal(y.legs[1].fixed,0);assert.ok(y.total>x.total);
});
test('Cambiar alternativa modifica costo de transporte, tiempo y distancia',()=>{
 const {op,routes}=model(3),a=calculateAgro(op,routes);
 routes['origin>mid0'].outbound=leg(145,3.2);
 const b=calculateAgro(op,routes);
 assert.equal(b.outboundKm-a.outboundKm,45);assert.ok(b.transportCost>a.transportCost);assert.ok(b.forwardHours>a.forwardHours);
});
test('Servicios en origen, intermedio y destino: costos y flujo secuencial',()=>{
 const {op,routes}=model(3);op.nodes[0].services=[{...newService('seleccion'),lossPct:10}];
 op.nodes[1].services=[{...newService('consolidacion'),addedKg:1500},newService('clasificacion')];
 op.nodes[2].services=[{...newService('frio'),hours:48}];op.rejectPct=2;
 op.legs['origin>mid0']={transitLossPct:1};
 const r=calculateAgro(op,routes);
 close(r.legs[0].kg,4950);close(r.legs[0].transitLoss,49.5);close(r.legs[1].kg,6400.5);
 close(r.acceptedKg,6400.5*.98);close(r.initialKg+r.addedKg-r.lossKg,r.acceptedKg);
 assert.equal(r.nodes[2].details[0].hours,48);
 close(r.nodes[2].details[0].cost,r.acceptedKg*5*2);
 assert.ok(r.nodeCost>0);
});
test('Consolidar exige flota de mayor capacidad en el modo continuo',()=>{
 const {op,routes}=model(3);op.nodes[1].services=[{...newService('consolidacion'),addedKg:10000}];
 const r=calculateAgro(op,routes);
 assert.equal(r.totalVehicles,3);assert.equal(r.legs[0].count,3);assert.equal(r.legs[1].count,3);
});
test('Flotas independientes: disposición por tramo y empaques separados',()=>{
 const {op,routes}=model(3);op.mode='relevo';op.packagingIncluded=false;
 const r=calculateAgro(op,routes);
 assert.equal(r.totalVehicles,2);
 assert.ok(r.legs.every(x=>x.fixed>0));
});
test('Mango maduro respeta 10 kg, producto genérico usa capacidad propia',()=>{
 const {op}=model();op.ripeness='maduro';assert.equal(effectivePackaging(op).capacityKg,20); // canastilla mediana no recomendada
 op.parameters.packaging.push(structuredClone(catalogPackages.find(x=>x.id==='canastilla_baja')));op.packagingId='canastilla_baja';assert.equal(effectivePackaging(op).capacityKg,10);
 op.product='generic';op.customProduct='Papa';assert.equal(effectivePackaging(op).capacityKg,20);
});
test('Peajes manuales por tramo se multiplican por flota',()=>{
 const {op,routes}=model(3);op.packageCount=700;op.legs['origin>mid0']={tollMode:'manual',manualOut:80000,manualBack:60000};
 const r=calculateAgro(op,routes);
 assert.equal(r.totalVehicles,3);assert.equal(r.legs[0].outbound.tolls,240000);
});
test('Parámetros cambian costos sin modificar nodos o rutas',()=>{
 const {op,routes}=model(3),before=structuredClone(op.nodes),routeSnapshot=structuredClone(routes),a=calculateAgro(op,routes);
 op.parameters.nodeCosts.loadingPerKg+=10;const b=calculateAgro(op,routes);
 close(b.total-a.total,55000);assert.deepEqual(op.nodes,before);assert.deepEqual(routes,routeSnapshot);
});
test('Rutas sin geometría vial se señalan; no aparecen peajes inferidos',()=>{
 const {op,routes}=model();routes['origin>destination'].outbound.source='estimate';
 const r=calculateAgro(op,routes);assert.equal(r.legs[0].outbound.tolls,0);assert.ok(r.warnings.some(x=>x.includes('aproximada')));
});
test('Parámetros inválidos no producen totales falsos',()=>{
 const {op,routes}=model();op.nodes[0].services=[{...newService('seleccion'),lossPct:110}];
 assert.throws(()=>calculateAgro(op,routes),/rango/);
 op.nodes[0].services=[];op.nodes[1].lat=null;assert.throws(()=>calculateAgro(op,routes),/Ubique/);
});
test('Catálogo contempla servicios de cadena y manual de mango',()=>{
 for(const id of ['consolidacion','transformacion','comercio','almacenamiento','seleccion','clasificacion','preenfriamiento','lavado','secado','desinfeccion','encerado','exhibicion'])assert.ok(SERVICES.some(x=>x.id===id));
});
test('Pantalla pública usa logo adjunto y módulo general; todos los controles estáticos existen',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const js=readFileSync(new URL('../src/agro-app.js',import.meta.url),'utf8');
 const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g),...js.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]));
 assert.match(html,/Calculadora Agrologística/);assert.match(html,/assets\/logo-rape.webp/);
 assert.match(html,/src\/agro-app.js/);assert.match(html,/id="advanced"/);
 for(const id of [...js.matchAll(/\$\('([a-zA-Z][\w-]+)'\)/g)].map(x=>x[1]))assert.ok(ids.has(id),'Falta '+id);
 const logo=readFileSync(new URL('../assets/logo-rape.webp',import.meta.url));
 assert.equal(logo.toString('ascii',0,4),'RIFF');assert.equal(logo.toString('ascii',8,12),'WEBP');
});

test('Despacho por unidades conserva el número real de empaques y calcula tara y volumen',()=>{
 const {op,routes}=model();op.packageKg=12.5;op.packageCount=275;op.quantity=999;
 const d=dispatchFromPackages(op),r=calculateAgro(op,routes);
 close(d.netKg,3437.5);assert.equal(r.initialUnits,275);assert.equal(r.legs[0].units,275);
 close(r.initialGrossKg,3437.5+275*1.9);close(r.initialVolumeM3,275*.6*.4*.25);
});
test('Peso unitario y número de unidades son entradas obligatorias y válidas',()=>{
 const {op,routes}=model();op.packageKg=21;assert.throws(()=>calculateAgro(op,routes),/Peso neto por unidad/);
 op.packageKg=15;op.packageCount=1.5;assert.throws(()=>calculateAgro(op,routes),/entero/);
 op.packageCount=0;assert.throws(()=>calculateAgro(op,routes),/rango/);
 op.packageCount=2;op.ripeness='maduro';op.parameters.packaging.push(structuredClone(catalogPackages.find(x=>x.id==='canastilla_baja')));op.packagingId='canastilla_baja';assert.throws(()=>calculateAgro(op,routes),/Peso neto por unidad/);
});
test('Migración de operaciones antiguas conserva masa y número de empaques estimado',()=>{
 const {op}=model();delete op.packageKg;delete op.packageCount;op.quantity=5501;
 const nodes=structuredClone(op.nodes);migrateDispatch(op);
 assert.equal(op.packageCount,276);close(dispatchFromPackages(op).netKg,5501);assert.deepEqual(op.nodes,nodes);
});
test('Capacidad por peso y volumen usa unidades físicas aunque estén parcialmente llenas',()=>{
 const {op,routes}=model();op.product='generic';op.customProduct='Papa';op.packageKg=5;op.packageCount=600;
 const r=calculateAgro(op,routes);assert.equal(r.legs[0].units,600);assert.ok(r.totalVehicles>1);
 close(r.initialKg,3000);
});
test('Editar capacidad de catálogo no cambia el peso efectivo declarado',()=>{
 const {op,routes}=model();op.packageKg=12;op.packageCount=100;
 const before=calculateAgro(op,routes);op.parameters.packaging[0].capacityKg=18;
 const after=calculateAgro(op,routes);close(before.initialKg,after.initialKg);assert.equal(after.initialUnits,100);
 op.parameters.packaging[0].capacityKg=11;assert.throws(()=>calculateAgro(op,routes),/Peso neto por unidad/);
});

test('Servicios y transporte son pasos separados y no hay exportación JSON pública',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const js=readFileSync(new URL('../src/agro-app.js',import.meta.url),'utf8');
 assert.match(html,/data-step="2">3\. Servicios/);assert.match(html,/data-step="3">4\. Transporte/);
 assert.match(html,/data-step="4">5\. Resultado/);
 const services=js.slice(js.indexOf('function servicesPanel()'),js.indexOf('function transportPanel()'));
 const transport=js.slice(js.indexOf('function transportPanel()'),js.indexOf('function tollEditor('));
 assert.match(services,/data-edit-node/);assert.doesNotMatch(services,/Organización del transporte|tollMode/);
 assert.match(transport,/data-edit-leg/);assert.doesNotMatch(transport,/service-picker/);
 assert.doesNotMatch(js,/Exportar análisis JSON|calculadora-agrologistica\.json/);
 assert.doesNotMatch(html,/Conecta lugares, define los servicios/);
});

test('Detalle de lugar desagrega servicios, cargue, descargue, tiempo y frío sin cambiar total',()=>{
 const {op,routes}=model(3);op.packageCount=1000;op.preservation='refrigerado';
 op.nodes[0].services=[newService('consolidacion'),newService('empaque')];
 const r=calculateAgro(op,routes),origin=r.nodes[0];
 close(origin.details[0].cost,300000);close(origin.details[1].cost,400000);
 assert.ok(origin.cost>700000);assert.ok(origin.loading>0);assert.ok(origin.timeCost>0);assert.ok(origin.coldTime>0);
 for(const n of r.nodes){const rows=nodeCostRows(n,op.parameters.nodeCosts);close(rows.reduce((a,x)=>a+x.cost,0),n.cost);assert.equal(rows.length,n.details.length+4);}
 for(const l of r.legs)close(legCostRows(l).reduce((a,x)=>a+x.cost,0),l.cost);
});
test('Detalle incluye operaciones básicas aunque no se seleccione ningún servicio',()=>{
 const {op,routes}=model();const r=calculateAgro(op,routes);
 for(const n of r.nodes){assert.equal(n.details.length,0);assert.equal(nodeCostRows(n).length,4);close(nodeCostRows(n).reduce((a,x)=>a+x.cost,0),n.cost);}
});
test('Pesos redondeados en pantalla concilian y no encubren diferencias reales',()=>{
 const rows=[{cells:['A','—'],cost:1.4},{cells:['B','—'],cost:1.4}];
 const display=roundedCostRows(rows,2.8);
 assert.equal(display.reduce((a,x)=>a+x.displayCOP,0),3);
 assert.deepEqual(display.map(x=>x.cells[0]),['A','B']);
 assert.deepEqual(display.map(x=>x.displayCOP),[2,1]);
 assert.deepEqual(display.map(x=>x.cost),[1.4,1.4]);
 const info=roundedCostRows([{cells:['Servicio'],cost:1.6},{cells:['Empaque incluido'],cost:0,labelCOP:'$ 300 (referencia; no se suma)'},{cells:['Transporte'],cost:1.6}],3.2);
 assert.equal(info.length,3);assert.equal(info[1].displayCOP,0);assert.equal(info.reduce((s,r)=>s+r.displayCOP,0),3);
 assert.throws(()=>roundedCostRows(rows,4),/no coincide/);
});

test('Peajes nacionales por sentido se multiplican por flota y cambios de categoría no arrastran ajustes',()=>{
 const {op,routes}=model();const r=routes['origin>destination'];
 const station={id:'v5',name:'Estación',v5:true,routeUse:'CANDIDATO PRELIMINAR',lat:4.2,lng:-74.1,rates:{IV:20000,V:30000},effectiveRates:{},vehicleDescriptions:{}};
 op.legs['origin>destination']={tollOut:{v5:{enabled:true,rateCOP:22000,vehicleKey:'C2:IV'}}};
 const a=calculateAgro(op,routes,[station]);
 assert.equal(a.legs[0].outbound.tolls,22000*a.legs[0].count);
 op.parameters.vehicles.find(v=>v.id==='C2').tollCategory='V';
 const b=calculateAgro(op,routes,[station]);assert.equal(b.legs[0].outbound.tolls,30000*b.legs[0].count);
});

test('Envío solo hasta destino: ignora rutas, peajes y recuperación de regreso anteriores',()=>{
 const {op,routes}=model(3);op.returnShare=100;op.returnPackaging=true;
 op.legs['origin>mid0']={tollMode:'manual',manualOut:1000,manualBack:999999};
 const original=calculateAgro(op,routes);
 for(const route of Object.values(routes))delete route.returning;
 op.returnShare=0;op.returnPackaging=false;op.legs['origin>mid0'].manualBack=0;
 const r=calculateAgro(op,routes);close(r.total,original.total);
 assert.equal(r.legs[0].outbound.tolls,1000);assert.equal(r.packageCost,0);
 for(const l of r.legs){assert.equal(l.returning,undefined);close(l.cost,l.outbound.total+l.fixed+l.coldPrep);close(legCostRows(l).reduce((x,y)=>x+y.cost,0),l.cost);}
 assert.equal(r.returnKm,undefined);assert.equal(r.returnCost,undefined);
});
test('Se mantiene adquisición o uso de empaques sin lavado por recuperación',()=>{
 const {op,routes}=model();op.packagingIncluded=false;
 const p=op.parameters.packaging.find(x=>x.id===op.packagingId);
 const r=calculateAgro(op,routes);
 close(r.packageCost,275*(p.purchaseCOP/p.cycles+p.purchaseCOP*p.replacementPct/100));
});

test('V8 suma automáticamente peajes de cada vehículo al costo del envío sin selección previa',()=>{
 const {op,routes}=model();op.packageCount=700;
 const station={id:'v8-auto',name:'Peaje de prueba',v5:true,v8:true,layer:'ALERTA',routeEnabled:false,lat:4.2,lng:-74.1,tariffs:{IV:{nominal:32000,visible:true,eligible:false,retired:false}},vehicleDescriptions:{}};
 const a=calculateAgro(op,routes,[station]),b=calculateAgro(op,routes);
 assert.equal(a.legs[0].outbound.tolls,32000*a.legs[0].count);
 close(a.total-b.total,a.legs[0].outbound.tolls);
 assert.ok(a.warnings.some(w=>w.includes('Se debe confirmar valor, sentido u otro')));
});

test('Empaque incluido conserva valor informativo sin duplicar costo logístico',()=>{for(const mode of ['continuo','relevo'])for(const id of ['canastilla','caja']){const {op,routes}=model(3);op.mode=mode;op.packagingId=id;op.packagingIncluded=true;const included=calculateAgro(op,routes);assert.equal(included.packageCost,0);assert.equal(included.packagingIncluded,true);assert.ok(included.packageReferenceCost>0);op.packagingIncluded=false;const separate=calculateAgro(op,routes);close(separate.packageCost,included.packageReferenceCost);close(separate.packageReferenceCost,included.packageReferenceCost);close(separate.total,included.total+included.packageReferenceCost);assert.equal(separate.packagingIncluded,false);}});
