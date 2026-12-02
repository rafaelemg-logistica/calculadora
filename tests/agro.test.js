import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {newOperation,node,newService,legKey,planOperation,calculateAgro,effectivePackaging,initialLoad,migrateOperation,SERVICES} from '../src/agro-engine.js';
const point=(n,lat,lng,name)=>Object.assign(n,{lat,lng,name});
const leg=(km,h)=>({source:'osrm',distanceKm:km,durationMin:h*60,coordinates:[[4,-74],[4.2,-74.1],[4.5,-74.2]]});
function model(n=2){
 const op=newOperation();op.kgPerPackage=20;op.packageCount=275;op.rejectPct=0;
 point(op.nodes[0],4,-74,'A');point(op.nodes[1],5,-73,'B');
 for(let i=0;i<n-2;i++)op.nodes.splice(-1,0,point(node('mid'+i,'intermedio'),4.2+i*.2,-73.8+i*.2,'M'+i));
 const routes=Object.fromEntries(op.nodes.slice(0,-1).map((a,i)=>[legKey(a,op.nodes[i+1]),{outbound:leg(100,2),returning:leg(110,2.2)}]));
 return {op,routes};
}
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,x+' != '+y);
test('Directo conserva balance y retorna toda la flota',()=>{
 const {op,routes}=model(),r=calculateAgro(op,routes);
 assert.equal(r.legs.length,1);assert.equal(r.acceptedKg,5500);
 assert.equal(r.totalVehicles,1);assert.equal(r.returnedVehicles,1);
 close(r.total,r.nodeCost+r.transportCost+r.packageCost);
});
test('Nodo intermedio modifica tramos y costo real; disposición continua una sola vez',()=>{
 const a=model(),b=model(3),x=calculateAgro(a.op,a.routes),y=calculateAgro(b.op,b.routes);
 assert.equal(y.legs.length,2);assert.equal(y.outboundKm,200);assert.equal(y.returnKm,220);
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
 assert.equal(r.totalVehicles,3);assert.equal(r.legs[0].count,3);assert.equal(r.legs[1].count,3);assert.equal(r.returnedVehicles,3);
});
test('Flotas independientes: disposición por tramo y empaques separados',()=>{
 const {op,routes}=model(3);op.mode='relevo';op.packagingIncluded=false;
 const r=calculateAgro(op,routes);
 assert.equal(r.totalVehicles,2);assert.equal(r.returnedVehicles,2);assert.equal(r.returnedUnits,550);
 assert.ok(r.legs.every(x=>x.fixed>0));
});
test('Mango maduro respeta 10 kg, producto genérico usa capacidad propia',()=>{
 const {op}=model();op.ripeness='maduro';assert.equal(effectivePackaging(op).capacityKg,10);
 op.product='generic';op.customProduct='Papa';assert.equal(effectivePackaging(op).capacityKg,20);
});
test('Peajes manuales por dirección y tramo se multiplican por flota',()=>{
 const {op,routes}=model(3);op.packageCount=700;op.legs['origin>mid0']={tollMode:'manual',manualOut:80000,manualBack:60000};
 const r=calculateAgro(op,routes);
 assert.equal(r.totalVehicles,3);assert.equal(r.legs[0].outbound.tolls,240000);assert.equal(r.legs[0].returning.tolls,180000);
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
 const ids=new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]));
 assert.match(html,/Calculadora Agrologística/);assert.match(html,/assets\/logo-rape.webp/);
 assert.match(html,/src\/agro-app.js/);assert.match(html,/id="advanced"/);
 for(const id of [...js.matchAll(/\$\('([a-zA-Z][\w-]+)'\)/g)].map(x=>x[1]))assert.ok(ids.has(id),'Falta '+id);
 const logo=readFileSync(new URL('../assets/logo-rape.webp',import.meta.url));
 assert.equal(logo.toString('ascii',0,4),'RIFF');assert.equal(logo.toString('ascii',8,12),'WEBP');
});

test('Despacho por unidades: peso neto, tara, peso bruto, volumen y empaques exactos',()=>{
 const {op,routes}=model();op.kgPerPackage=12;op.packageCount=100;
 const l=initialLoad(op),r=calculateAgro(op,routes);
 assert.equal(l.netKg,1200);assert.equal(l.tareKg,190);assert.equal(l.grossKg,1390);
 close(l.volumeM3,6);assert.equal(r.initialKg,1200);assert.equal(r.legs[0].units,100);
 assert.equal(r.legs[0].grossKg,1390);close(r.legs[0].volumeM3,6);
 assert.equal(r.returnedUnits,100);
});
test('Misma masa con distintos empaques conserva la ocupación real y puede modificar la flota',()=>{
 const {op,routes}=model();op.kgPerPackage=20;op.packageCount=250;
 const a=calculateAgro(op,routes);op.kgPerPackage=10;op.packageCount=500;
 const b=calculateAgro(op,routes);
 assert.equal(a.initialKg,b.initialKg);assert.equal(b.legs[0].units,500);
 assert.equal(b.legs[0].tareKg,950);assert.ok(b.totalVehicles>a.totalVehicles);
 assert.ok(b.total>a.total);
});
test('Validación de unidades enteras, límites por madurez y capacidad editable',()=>{
 const {op}=model();op.packageCount=1.5;assert.throws(()=>initialLoad(op),/entero/);
 op.packageCount=10;op.ripeness='maduro';assert.throws(()=>initialLoad(op),/Kg netos/);
 op.kgPerPackage=10;assert.equal(initialLoad(op).netKg,100);
 op.product='generic';op.customProduct='Papa';op.parameters.packaging[0].capacityKg=30;
 op.kgPerPackage=25;assert.equal(initialLoad(op).netKg,250);
 op.packageCount=null;assert.throws(()=>initialLoad(op),/Cantidad de empaques/);
});
test('Migración de operación histórica conserva masa, cajas, nodos y tarifas',()=>{
 const {op}=model(3);delete op.kgPerPackage;delete op.packageCount;op.quantity=123;
 const updated=migrateOperation(op);assert.equal(initialLoad(updated).netKg,123);
 assert.equal(updated.packageCount,7);assert.deepEqual(updated.nodes,op.nodes);
 assert.deepEqual(updated.parameters,op.parameters);assert.ok(!Object.hasOwn(updated,'quantity'));
});
test('Merma en tránsito conserva unidades físicas si no hay reacondicionamiento',()=>{
 const {op,routes}=model(3);op.kgPerPackage=10;op.packageCount=100;
 op.legs['origin>mid0']={transitLossPct:10};
 const r=calculateAgro(op,routes);assert.equal(r.legs[1].kg,900);assert.equal(r.legs[1].units,100);
 assert.equal(r.returnedUnits,100);
});
