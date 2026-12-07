import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {chromium} from 'playwright';
const siteDir=process.env.AGRO_SITE_DIR??'.',sitePrefix=process.env.AGRO_SITE_PREFIX??'/';
const baseURL='http://127.0.0.1:5173'+sitePrefix;
const server=spawn('python3',['-m','http.server','5173','--bind','127.0.0.1','--directory',siteDir],{stdio:'ignore'});
let browser;
try{
 for(let i=0;i<50;i++){
  try{if((await fetch(baseURL)).ok)break;}catch{}
  await new Promise(r=>setTimeout(r,100));
 }
 browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 async function auditLayout(stage){
  for(const width of [320,390,768,1024,1440]){
   await page.setViewportSize({width,height:900});
   await page.waitForTimeout(90);
   const layout=await page.evaluate(()=>({
    overflow:document.documentElement.scrollWidth>innerWidth+2,
    mapWidth:document.querySelector('#map').getBoundingClientRect().width,
    mapHeight:document.querySelector('#map').getBoundingClientRect().height,
    active:document.querySelectorAll('#steps button.active').length,
    logo:document.querySelector('header img').naturalWidth,
    resultRects:document.querySelector('#results').hidden?null:(()=>{
     const rect=id=>{const r=document.querySelector(id).getBoundingClientRect();return {top:r.top,right:r.right,bottom:r.bottom,left:r.left};};
     return {summary:rect('#result-summary'),map:rect('#result-map-slot'),detail:rect('#result-breakdown'),total:rect('.metric-total')};
    })()
   }));
   assert.equal(layout.overflow,false,stage+' horizontal overflow at '+width);
   assert.ok(layout.mapWidth>200&&layout.mapHeight>250,stage+' map geometry at '+width);
   assert.equal(layout.active,1);
   assert.ok(layout.logo>0);
   if(stage==='Resultado'){
    const {summary,map,detail,total}=layout.resultRects;
    if(width>900){
     assert.ok(summary.right<map.left,'Métricas a la izquierda del mapa '+width);
     assert.ok(Math.abs(summary.top-map.top)<3,'Mapa y resumen alineados '+width);
    }else assert.ok(summary.bottom<=map.top,'En pantalla pequeña, cifras primero '+width);
    assert.ok(detail.top>=Math.max(summary.bottom,map.bottom),'Desglose debajo del resumen y mapa '+width);
    assert.ok(total.top<summary.bottom&&total.left>=summary.left,'Costo total visible dentro del resumen');
   }
  }
  await page.setViewportSize({width:1440,height:1000});
 }
 const cors={'access-control-allow-origin':'*'};
 const json=(route,value)=>route.fulfill({status:200,contentType:'application/json',headers:cors,body:JSON.stringify(value)});
 await page.route('https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/**',async route=>{
  const filename=new URL(route.request().url()).pathname.split('/dist/')[1];
  if(filename==='leaflet.js'||filename==='leaflet.css'){
   await route.fulfill({status:200,contentType:filename.endsWith('.js')?'application/javascript':'text/css',body:await readFile('node_modules/leaflet/dist/'+filename),headers:cors});
  }else await route.abort();
 });
 const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAAIABQABh6FO1AAAAABJRU5ErkJggg==','base64');
 await page.route('https://tile.openstreetmap.org/**',route=>route.fulfill({status:200,contentType:'image/png',body:pixel}));
 await page.route('https://basemaps.cartocdn.com/**',route=>route.fulfill({status:200,contentType:'image/png',body:pixel}));
 const places={Origen:[4,-74.8],Destino:[5.5,-73.4],Acopio:[4.7,-74.2],Bodega:[5.1,-74]};
 await page.route('https://nominatim.openstreetmap.org/**',async route=>{
  const u=new URL(route.request().url());
  if(u.pathname.includes('reverse'))return json(route,{address:{town:'Municipio',state:'Tolima'}});
  const q=u.searchParams.get('q'),p=places[q];
  return json(route,p?[{lat:String(p[0]),lon:String(p[1]),address:{town:q,state:'Colombia'},display_name:q+', Colombia'}]:[]);
 });
 await page.route('https://geoportal.dane.gov.co/**',route=>json(route,{type:'FeatureCollection',features:[]}));
 await page.route('https://overpass-api.de/**',route=>json(route,{elements:[]}));
 await page.route('https://api.opentopodata.org/**',route=>json(route,{status:'ERROR'}));
 await page.route('https://router.project-osrm.org/**',route=>{
  const u=new URL(route.request().url()),parts=u.pathname.split('/').at(-1).split(';').map(p=>p.split(',').map(Number));
  const [a,b]=parts,d=Math.hypot(a[0]-b[0],a[1]-b[1])*110000;
  // Controlled route fixture passes through the real V5 Guayabal station.
  const guayabal=[-74.483185,4.883413];
  const make=(factor,bend)=>({distance:d*factor,duration:d*factor/14,geometry:{coordinates:[a,guayabal,[(a[0]+b[0])/2+bend,(a[1]+b[1])/2],b]}});
  return json(route,{code:'Ok',routes:[make(1.15,.02),make(1.45,.12)]});
 });
 // Simulate a stale cache / blocked former module URLs. Main V4 must use the isolated release.
 if(sitePrefix!=='/')await page.route('**'+sitePrefix+'src/*.js*',route=>route.abort());
 await page.goto(baseURL);
 await page.locator('#map.leaflet-container').waitFor();
 assert.equal(await page.title(),'Calculadora Agrologística · RAP-E Región Central');
 await page.waitForFunction(()=>document.querySelector('header img').naturalWidth>0);
 await auditLayout('Producto');
 assert.equal(await page.locator('#steps button').count(),5);
 assert.equal(await page.locator('[data-op="packageCount"]').inputValue(),'');
 assert.equal(await page.locator('[data-op="packagingId"]').inputValue(),'canastilla');
 assert.equal(await page.locator('[data-op="packageKg"]').inputValue(),'20');
 await page.locator('[data-op="product"]').selectOption('papa');
 assert.equal(await page.locator('[data-op="packagingId"]').inputValue(),'saco_25');
 assert.equal(await page.locator('[data-op="packageKg"]').inputValue(),'25');
 await page.locator('[data-op="packagingId"]').selectOption('saco_50');
 assert.equal(await page.locator('[data-op="packageKg"]').inputValue(),'50');
 await page.locator('[data-op="product"]').selectOption('platano');
 assert.equal(await page.locator('[data-op="packageKg"]').inputValue(),'20');
 await page.locator('[data-op="product"]').selectOption('mango');
 await page.locator('[data-op="ripeness"]').selectOption('maduro');
 assert.equal(await page.locator('[data-op="packagingId"]').inputValue(),'canastilla_baja');
 assert.equal(await page.locator('[data-op="packageKg"]').inputValue(),'10');
 await page.locator('[data-op="ripeness"]').selectOption('verde');
 assert.equal(await page.locator('[data-op="packagingId"]').inputValue(),'canastilla');
 await page.locator('[data-op="packageKg"]').fill('20');
 await page.locator('[data-op="packageCount"]').fill('275');
 assert.match(await page.locator('#dispatch-summary').innerText(),/5\.500|5500/);
 await page.locator('[data-op="packageCount"]').fill('275.5');
 await page.locator('#next').click();
 assert.match(await page.locator('#error').innerText(),/entero/);
 await page.locator('[data-op="packageCount"]').fill('275');
 await page.locator('#next').click();
 async function locate(id,name){
  await page.locator('[data-location="'+id+'"]').fill(name);
  await page.locator('[data-search="'+id+'"]').click();
  await page.locator('[data-matches="'+id+'"] button').first().click();
 }
 async function saved(){return page.evaluate(()=>JSON.parse(localStorage.getItem('calculadora-agrologistica-v1')));}
 await locate('origin','Origen');await locate('destination','Destino');
 await page.locator('#route-options select').first().waitFor();
 await page.locator('#add-node').click();
 const mid=(await saved()).nodes[1].id;
 await locate(mid,'Acopio');
 await page.waitForFunction(()=>document.querySelectorAll('#route-options select').length===2);
 assert.equal(await page.locator('.leaflet-marker-icon').count(),3);
 await page.locator('#add-node').click();
 const extra=(await saved()).nodes[2].id;
 await locate(extra,'Bodega');
 await page.waitForFunction(()=>document.querySelectorAll('#route-options select').length===3);
 await page.locator('[data-move="'+extra+'"][data-direction="-1"]').click();
 assert.equal((await saved()).nodes[1].id,extra);
 await page.locator('[data-remove="'+extra+'"]').click();
 await page.waitForFunction(()=>document.querySelectorAll('#route-options select').length===2);
 assert.equal((await saved()).nodes.length,3);
 await auditLayout('Ruta');
 await page.locator('#next').click();
 await page.locator('[data-edit-node="'+mid+'"]').click();
 assert.match(await page.locator('.editor-heading').innerText(),/Acopio/);
 assert.equal(await page.locator('[data-edit-node="'+mid+'"]').getAttribute('aria-pressed'),'true');
 assert.equal(await page.locator('.editing-pin').count(),1);
 assert.equal(await page.locator('[data-op="mode"]').count(),0);
 await page.locator('#service-picker').selectOption('consolidacion');
 await page.locator('[data-op="svc:'+mid+':0:addedKg"]').fill('1000');
 await page.locator('[data-op="svc:'+mid+':0:addedKg"]').press('Tab');
 await page.locator('[data-edit-node="origin"]').click();
 assert.match(await page.locator('.editor-heading').innerText(),/Origen/);
 await page.locator('#service-picker').selectOption('seleccion');
 await page.locator('[data-edit-node="destination"]').click();
 assert.match(await page.locator('.editor-heading').innerText(),/Destino/);
 await page.locator('#service-picker').selectOption('frio');
 await auditLayout('Servicios');
 await page.locator('#next').click();
 assert.equal(await page.locator('#service-picker').count(),0);
 await page.locator('[data-edit-leg="origin>'+mid+'"]').click();
 assert.match(await page.locator('.editor-heading').innerText(),/Origen.*Acopio/);
 await page.locator('.segment-editor details summary').click();
 const tollSelector='[data-toll="origin>'+mid+'"][data-direction="tollOut"][data-id="guayabal"]';
 await page.locator(tollSelector+'[data-field="category"]').waitFor();
 assert.equal(await page.locator(tollSelector+'[data-field="enabled"]').isChecked(),true);
 assert.equal(await page.locator(tollSelector+'[data-field="rateCOP"]').inputValue(),'32100');
 await page.locator('#next').click();
 assert.match(await page.locator('#result-summary').innerText(),/Peajes de todos los vehículos/);
 const autoDetail=page.locator('.leg-cost-detail').first();
 await autoDetail.locator('summary').click();
 assert.match(await autoDetail.innerText(),/Guayabal/);
 assert.match(await autoDetail.innerText(),/32\.100|32100/);
 assert.match(await autoDetail.innerText(),/Se dispone de esta tarifa de peaje; sin embargo, se recomienda validar el valor según el tipo de vehículo/);
 await page.locator('#steps [data-step="3"]').click();
 await page.locator('[data-edit-leg="origin>'+mid+'"]').click();
 await page.locator('.segment-editor details summary').click();
 assert.match(await page.locator('.segment-editor').innerText(),/Se dispone de esta tarifa de peaje; sin embargo, se recomienda validar el valor según el tipo de vehículo/);
 await page.locator(tollSelector+'[data-field="category"]').selectOption('III');
 assert.equal(await page.locator(tollSelector+'[data-field="rateCOP"]').inputValue(),'23100');
 assert.equal(await page.locator(tollSelector+'[data-field="enabled"]').isChecked(),true);
 await page.locator(tollSelector+'[data-field="rateCOP"]').fill('24000');
 await page.locator(tollSelector+'[data-field="rateCOP"]').press('Tab');
 assert.equal((await saved()).legs['origin>'+mid].tollOut.guayabal.rateCOP,24000);
 await page.locator('[data-op="leg:origin>'+mid+':tollMode"]').selectOption('manual');
 assert.equal(await page.locator('[data-edit-leg="origin>'+mid+'"]').getAttribute('aria-pressed'),'true');
 await page.locator('[data-op="leg:origin>'+mid+':manualOut"]').fill('12000');
 await auditLayout('Transporte');
 await page.locator('#next').click();
 assert.equal(await page.locator('#export').count(),0);
 assert.equal(await page.locator('[data-return-route],[data-map-view],.return-route').count(),0);
 assert.doesNotMatch(await page.locator('#results').innerText(),/regreso|devolución|retorno/i);
 await page.locator('#results .metric strong').first().waitFor();
 async function auditResult(){
  await page.waitForFunction(()=>Math.abs(document.querySelector('#result-summary').getBoundingClientRect().top-16)<70);
  const info=await page.evaluate(()=>{
   const summary=document.querySelector('#result-summary'),map=document.querySelector('#map-card'),detail=document.querySelector('#result-breakdown');
   const order=summary.compareDocumentPosition(map)&Node.DOCUMENT_POSITION_FOLLOWING && map.compareDocumentPosition(detail)&Node.DOCUMENT_POSITION_FOLLOWING;
   const tables=[...detail.querySelectorAll('.cost-detail')].map(t=>({sum:[...t.querySelectorAll('[data-cost-cop]')].reduce((a,r)=>a+Number(r.dataset.costCop),0),total:Number(t.querySelector('[data-total-cop]').dataset.totalCop)}));
   return {order:!!order,tables,nodes:detail.querySelectorAll('.node-cost-detail').length,mapCount:document.querySelectorAll('#map').length};
  });
  assert.ok(info.order);assert.equal(info.nodes,3);assert.equal(info.mapCount,1);
  assert.equal(info.tables.length,6);
  for(const t of info.tables)assert.equal(t.sum,t.total);
  assert.equal(await page.locator('#result-breakdown .cost-detail tbody tr').filter({hasText:/Ajuste de redondeo/i}).count(),0);
  assert.doesNotMatch(await page.locator('#result-summary').innerText(),/Presupuesto condicionado; la validación es recomendada/);
 }
 await auditResult();
 const includedPackage=page.locator('#result-breakdown .cost-detail').first().locator('tbody tr').filter({hasText:'Empaques (incluidos en el precio del producto)'});
 assert.equal(await includedPackage.getAttribute('data-cost-cop'),'0');
 assert.match(await includedPackage.innerText(),/\$\s*[1-9][\d.]* \(referencia; no se suma\)/);
 const originDetail=page.locator('[data-node-cost="origin"]');
 await originDetail.locator('summary').click();
 assert.match(await originDetail.innerText(),/Cargue del producto/);
 assert.match(await originDetail.innerText(),/Tiempo del vehículo/);
 await page.locator('#steps [data-step="3"]').click();
 await page.locator('#next').click();
 await auditResult();
 const initial=await page.locator('#results .metric strong').first().innerText();
 await page.locator('[data-route="origin>'+mid+'"]').selectOption('1');
 const alternative=await page.locator('#results .metric strong').first().innerText();
 assert.notEqual(initial,alternative);
 const snapshot=await saved();
 await page.locator('#advanced-open').click();
 await page.setViewportSize({width:390,height:844});
 assert.ok(await page.locator('#advanced').isVisible());
 assert.ok(await page.locator('#advanced-apply').isVisible());
 await page.setViewportSize({width:1440,height:1000});
 await page.locator('[data-param="nodeCosts.loadingPerKg"]').fill('50');
 await page.locator('#advanced-apply').click();
 const changed=await page.locator('#results .metric strong').first().innerText();
 assert.notEqual(alternative,changed);
 const final=await saved();
 assert.deepEqual(final.nodes,snapshot.nodes);
 assert.equal(final.legs['origin>'+mid].routeIndex,1);
 assert.equal(final.parameters.nodeCosts.loadingPerKg,50);
 assert.equal(final.packageKg,20);assert.equal(final.packageCount,275);assert.equal(final.quantity,5500);
 assert.equal(final.nodes[1].services[0].addedKg,1000);
 assert.match(await page.locator('#results').innerText(),/6\.500|6500/);
 await auditLayout('Resultado');
 await page.setViewportSize({width:390,height:844});
 await page.locator('#steps [data-step="3"]').click();
 await page.locator('#next').click();
 await auditResult();
 await page.setViewportSize({width:390,height:844});
 await page.waitForTimeout(150);
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+2);
 assert.equal(overflow,false,'Desbordamiento horizontal en celular');
 assert.deepEqual(errors,[]);
 // A corrupt saved operation must not leave the application blank or block selectors.
 const recovery=await browser.newPage();
 await recovery.addInitScript(()=>localStorage.setItem('calculadora-agrologistica-v1','{invalid JSON'));
 await recovery.route('https://**',route=>route.abort());
 if(sitePrefix!=='/')await recovery.route('**'+sitePrefix+'src/*.js*',route=>route.abort());
 await recovery.goto(baseURL,{waitUntil:'domcontentloaded'});
 await recovery.locator('[data-op="product"]').selectOption('generic');
 await recovery.locator('[data-op="customProduct"]').fill('Mora de Castilla');
 await recovery.locator('[data-op="packageKg"]').fill('10');
 await recovery.locator('[data-op="packageCount"]').fill('10');
 assert.equal(await recovery.locator('[data-op="product"]').inputValue(),'generic');
 assert.ok(await recovery.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('calculadora-agrologistica-v1-respaldo-'))));
 await recovery.close();
 console.log('Chromium: logo, nodos, reordenamiento, servicios, alternativas, costos, parámetros y vista móvil aprobados.');
}finally{
 if(browser)await browser.close();
 server.kill();
}
