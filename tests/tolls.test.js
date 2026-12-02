import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseTollCatalog,matchTollsToRoute,tollSelection,overridesForLeg,distanceToSegmentM} from '../src/tolls.js';

const catalog={
 type:'FeatureCollection',features:[
  {type:'Feature',geometry:{type:'Point',coordinates:[-74.10,4.60]},
   properties:{id:'T1',name:'Prueba centro',sector:'Sector demostrativo',operator:'INVIAS',
     direction:'Ambos sentidos',rate_I:12000,rate_IV:18000,rate_VI:0}},
  {type:'Feature',geometry:{type:'Point',coordinates:[-77,5]},
   properties:{id:'T2',name:'Lejos',rate_IV:10000}}
 ]
};
const road={source:'osrm',coordinates:[[4.5,-74.2],[4.6,-74.1],[4.7,-74.0]]};

test('Catálogo geográfico parsea tarifas por categoría y localización',()=>{
 const tolls=parseTollCatalog(catalog);
 assert.equal(tolls.length,2);
 assert.equal(tolls[0].rates.IV,18000);
 assert.equal(tolls[0].rates.VI,null);
});
test('Detecta solamente estaciones próximas a la geometría vial',()=>{
 const tolls=parseTollCatalog(catalog);
 const matched=matchTollsToRoute(road,tolls,'IV');
 assert.equal(matched.length,1);
 assert.equal(matched[0].name,'Prueba centro');
 assert.equal(matched[0].rateCOP,18000);
 assert.ok(matched[0].distanceM<=160);
});
test('Nunca atribuye peajes automáticamente a una contingencia estimada',()=>{
 const tolls=parseTollCatalog(catalog);
 assert.deepEqual(matchTollsToRoute({...road,source:'estimate'},tolls,'IV'),[]);
 assert.equal(matchTollsToRoute({source:'osrm',coordinates:[[4.5,-74.2],[4.7,-74.0]]},tolls,'IV').length,1);
});
test('La ausencia de tarifa positiva no significa cobro cero confirmado',()=>{
 const tolls=parseTollCatalog(catalog);
 const matched=matchTollsToRoute(road,tolls,'VI');
 const selection=tollSelection(matched);
 assert.equal(selection.perTrip,0);
 assert.deepEqual(selection.missing,['Prueba centro']);
});
test('Se puede modificar la tarifa o excluir la estación del cálculo',()=>{
 const selected=matchTollsToRoute(road,parseTollCatalog(catalog),'IV');
 assert.equal(tollSelection(selected).perTrip,18000);
 assert.equal(tollSelection(selected,{T1:{rateCOP:25000}}).perTrip,25000);
 assert.equal(tollSelection(selected,{T1:{enabled:false}}).perTrip,0);
});
test('La distancia es métrica y se proyecta sobre el segmento',()=>{
 const measurement=distanceToSegmentM([4.6,-74.1],[4.5,-74.2],[4.7,-74]);
 assert.ok(measurement.distanceM<1);
});
test('Se incorpora la base regional de 58 estaciones sin duplicados',()=>{
 const json=JSON.parse(readFileSync(new URL('../assets/peajes-region-central.geojson',import.meta.url)));
 const parsed=parseTollCatalog(json);
 assert.equal(parsed.length,58);
 assert.equal(new Set(parsed.map(x=>x.id)).size,58);
});

test('Sobrescrituras independientes por tramo',()=>{
 const tolls=matchTollsToRoute(road,parseTollCatalog(catalog),'IV');
 const control={'0:T1':{enabled:false},'1:T1':{rateCOP:12500}};
 const a=tollSelection(tolls,overridesForLeg(tolls,control,0));
 const b=tollSelection(tolls,overridesForLeg(tolls,control,1));
 assert.equal(a.perTrip,0);
 assert.equal(b.perTrip,12500);
});

const national=JSON.parse(readFileSync(new URL('../assets/peajes-colombia-2026-v5.geojson',import.meta.url)));
const nationalCatalog=parseTollCatalog(national);
const through=t=>({source:'osrm',coordinates:[[t.lat-.001,t.lng],[t.lat,t.lng],[t.lat+.001,t.lng]]});
test('V5 conserva 207 IDs, 196 coordenadas, 95 candidatos, 91 manuales y 21 excluidos',()=>{
 assert.equal(national.features.length,207);assert.equal(new Set(national.features.map(f=>f.properties.id)).size,207);
 assert.equal(nationalCatalog.length,196);
 for(const [status,count] of [['CANDIDATO PRELIMINAR',95],['REVISIÓN MANUAL',91],['EXCLUIR',21]])assert.equal(national.features.filter(f=>f.properties.routeUse===status).length,count);
});
test('Candidatos V5 se suman como estimación; aforos y estaciones excluidas nunca se cobran',()=>{
 const t=nationalCatalog.find(x=>x.id==='aburra'),x=nationalCatalog.find(x=>x.id==='ani-220-ancon-sur');
 assert.equal(tollSelection(matchTollsToRoute(through(t),[t],'IV')).perTrip,31700);
 assert.deepEqual(matchTollsToRoute(through(x),[x],'IV'),[]);
});
test('Papiros y Turbaco: cobra efectivo cero o 15900 según categoría, solo al activar revisión manual',()=>{
 for(const id of ['papiros','turbaco']){
  const t=nationalCatalog.find(x=>x.id===id),key='C2:II';
  const m=matchTollsToRoute(through(t),[t],'II');
  assert.equal(m[0].rateCOP,0);assert.equal(tollSelection(m,{},key).entries[0].enabled,false);
  const s=tollSelection(m,{[id]:{enabled:true,vehicleKey:key}},key);
  assert.equal(s.entries[0].rateCOP,0);assert.equal(s.missing.length,0);
 }
 const t=nationalCatalog.find(x=>x.id==='turbaco'),m=matchTollsToRoute(through(t),[t],'IV');
 assert.equal(tollSelection(m,{turbaco:{enabled:true,vehicleKey:'C2:IV'}},'C2:IV').perTrip,15900);
});
test('Categorías propias de estación exigen elección; no hereda tarifa de otro vehículo',()=>{
 const amoladero=national.features.find(f=>f.properties.id==='departamental-amoladero');assert.equal(amoladero.geometry,null);assert.equal(amoladero.properties.rates['II-C2P'],11100);
 const t=nationalCatalog.find(x=>x.id==='guayabal');
 assert.ok(t);const m=matchTollsToRoute(through(t),[t],'IV');
 assert.equal(tollSelection(m,{},'C2:IV').entries[0].categoryResolved,false);
 const o={[t.id]:{category:'III',enabled:true,vehicleKey:'C2:IV'}};
 assert.equal(tollSelection(m,o,'C2:IV').entries[0].rateCOP,t.rates['III']);
 assert.equal(tollSelection(m,o,'TRACTO:VI').entries[0].enabled,false);
});
test('Reglas de cobro conjunto se muestran sin asumir descuentos',()=>{
 const a=nationalCatalog.find(x=>x.id==='ramal'),b=nationalCatalog.find(x=>x.id==='mondonedo')??nationalCatalog.find(x=>x.chargeGroup===a.chargeGroup&&x.id!==a.id);
 const matches=[...matchTollsToRoute(through(a),[a],'IV'),...matchTollsToRoute(through(b),[b],'IV')];
 const s=tollSelection(matches);assert.equal(s.groups.length,1);assert.equal(s.perTrip,0);
});

const v8=JSON.parse(readFileSync(new URL('../assets/peajes-colombia-2026-v8.geojson',import.meta.url)));
const v8catalog=parseTollCatalog(v8);
test('V8: integridad de 1819 tarifas, 196 estaciones y 189 coordenadas heredadas',()=>{
 assert.equal(v8.features.length,196);assert.equal(v8catalog.length,189);
 assert.equal(v8.features.reduce((n,f)=>n+Object.keys(f.properties.tariffs).length,0),1819);
 assert.equal(v8.features.filter(f=>f.properties.routeEnabled).length,65);
 assert.equal(v8.features.flatMap(f=>Object.values(f.properties.tariffs)).filter(t=>t.eligible).length,409);
 assert.equal(v8.features.flatMap(f=>Object.values(f.properties.tariffs)).filter(t=>t.retired).length,4);
});
test('V8 incluye tarifas de referencia automáticamente y permite corregir categoría',()=>{
 const t=v8catalog.find(x=>x.id==='guayabal'),key='C2:IV',m=matchTollsToRoute(through(t),[t],'IV');
 assert.equal(tollSelection(m,{},key).perTrip,32100);
 assert.equal(tollSelection(m,{guayabal:{category:'III',vehicleKey:key}},key).perTrip,23100);
 assert.equal(tollSelection(m,{guayabal:{category:'III',vehicleKey:'C2:III'}},key).perTrip,32100);
 assert.equal(tollSelection(m,{guayabal:{enabled:false,vehicleKey:key}},key).perTrip,0);
 assert.equal(tollSelection(matchTollsToRoute(through(t),[t],'II'),{},'LIV:II').perTrip,23100);
 const p=v8catalog.find(x=>x.id==='pubenza'),pm=matchTollsToRoute(through(p),[p],'VII');
 assert.equal(tollSelection(pm,{},'TRACTO:VII').entries[0].rateCOP,null);
 assert.equal(tollSelection(pm,{},'TRACTO:VII').missing.length,1);
});
test('V8 incluye alertas y permite ingresar una tarifa faltante',()=>{
 const x=v8catalog.find(x=>x.id==='cocorna'),m=matchTollsToRoute(through(x),[x],'IV'),s=tollSelection(m,{},'C2:IV');
 assert.equal(s.perTrip,31800);assert.equal(s.entries[0].observation,'Se debe confirmar valor, sentido u otro');
 const p=v8catalog.find(x=>x.id==='pubenza'),pm=matchTollsToRoute(through(p),[p],'VII');
 assert.equal(tollSelection(pm,{pubenza:{rateCOP:50000,vehicleKey:'TRACTO:VII'}},'TRACTO:VII').perTrip,50000);
});
test('V8 efectivo cero prevalece y aforos, desmontados y suspendidos se muestran sin cobrar nominal histórico',()=>{
 const t=v8catalog.find(x=>x.id==='turbaco');
 assert.equal(tollSelection(matchTollsToRoute(through(t),[t],'IV'),{},'C2:IV').perTrip,15900);
 assert.equal(tollSelection(matchTollsToRoute(through(t),[t],'II'),{},'LIV:II').entries[0].rateCOP,0);
 for(const id of ['ani-220-ancon-sur','bazurto-manga','ani-180-chaparral']){
  const x=v8catalog.find(y=>y.id===id),m=matchTollsToRoute(through(x),[x],'IV'),s=tollSelection(m,{},'C2:IV');
  assert.equal(m.length,1);assert.equal(s.perTrip,0);assert.equal(s.entries[0].documentedNoCharge,true);
  assert.equal(s.entries[0].observation,'Se debe confirmar valor, sentido u otro');
 }
});
test('V8 permite proximidad hasta 300 m, marca distancia superior a 160 m y no infiere peajes de una recta estimada',()=>{
 const x=v8catalog.find(y=>y.id==='guayabal'),route={source:'osrm',coordinates:[[x.lat-.002,x.lng+.002],[x.lat+.002,x.lng+.002]]};
 const m=matchTollsToRoute(route,[x],'IV');assert.equal(m.length,1);assert.ok(m[0].distanceM>160);assert.ok(tollSelection(m,{},'C2:IV').entries[0].needsConfirmation);
 assert.deepEqual(matchTollsToRoute({...route,source:'estimate'},[x],'IV'),[]);
});
