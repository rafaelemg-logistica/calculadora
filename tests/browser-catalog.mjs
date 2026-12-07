import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';import {chromium} from 'playwright';
import {catalogProducts,recommendations,catalogPackages} from '../src/catalog.js';
import {VEHICLES} from '../src/vehicle-model.js';
import {CATALOG_SOURCE_SHA256} from '../src/catalog-data.js';
const base='http://127.0.0.1:5174/calculadora/';
const server=spawn('python3',['-m','http.server','5174','--bind','127.0.0.1','--directory','dist'],{stdio:'ignore'});
let browser;
try{
 for(let i=0;i<50;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const version=await (await fetch(base+'release.json')).json();assert.equal(version.catalog_sha256,CATALOG_SOURCE_SHA256);assert.equal(version.test_fixture,false);
 browser=await chromium.launch({headless:true});const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://**',r=>r.abort());await page.route('https://router.project-osrm.org/**',r=>r.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({code:'Ok',routes:[{distance:100000,duration:7200,geometry:{coordinates:[[-74.483185,4.879413],[-74.483185,4.883413],[-74.483185,4.887413]]}}]})}));await page.route('**/calculadora/src/*.js*',r=>r.abort());
 await page.goto(base,{waitUntil:'domcontentloaded'});
 const product=page.locator('[data-op="product"]'),pkg=page.locator('[data-op="packagingId"]'),kg=page.locator('[data-op="packageKg"]'),qty=page.locator('[data-op="packageCount"]');
 await product.waitFor();assert.equal(await qty.inputValue(),'');
 assert.deepEqual(await product.locator('option').evaluateAll(els=>els.map(el=>el.value)),[...catalogProducts.map(p=>p.id),'generic']);
 for(const p of catalogProducts){
  await product.selectOption(p.id);
  for(const st of p.states){if(p.states.length>1)await page.locator('[data-op="ripeness"]').selectOption(st);
   const rs=recommendations(p.id,st);assert.equal(await pkg.inputValue(),rs[0].empaque_id);assert.equal(Number(await kg.inputValue()),rs[0].kg_sugerido);
   for(const r of rs){await pkg.selectOption(r.empaque_id);assert.equal(Number(await kg.inputValue()),r.kg_sugerido);await qty.fill('2');const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('calculadora-agrologistica-v1')));assert.equal(saved.quantity,2*r.kg_sugerido);}
   for(const box of catalogPackages.filter(b=>!rs.some(r=>r.empaque_id===b.id))){
    await pkg.selectOption(box.id);assert.equal(Number(await kg.inputValue()),box.capacityKg);assert.equal(Number(await kg.getAttribute('max')),box.capacityKg);
    assert.ok(await page.getByText('Este empaque no se recomienda para este producto; sin embargo, se realizará el cálculo como un escenario.',{exact:true}).isVisible());
    await qty.fill('2');const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('calculadora-agrologistica-v1')));assert.equal(saved.quantity,2*box.capacityKg);
   }
   assert.equal(await page.getByText(/Máximo de referencia:/).count(),0);assert.equal(await page.getByRole('link',{name:'Ficha técnica',exact:true}).count(),0);
   await page.locator('[data-suggest-package]').click();assert.equal(await pkg.inputValue(),rs[0].empaque_id);
  }
 }
 await product.selectOption('generic');assert.ok(await page.locator('[data-op="customProduct"]').isVisible());
 const p=catalogProducts[0];await product.selectOption(p.id);const r=recommendations(p.id,p.defaultState)[0];const edited=r.kg_sugerido/2;await kg.fill(String(edited));await qty.fill('3');await page.reload({waitUntil:'domcontentloaded'});await product.waitFor();assert.equal(Number(await kg.inputValue()),edited);assert.equal(await qty.inputValue(),'3');assert.deepEqual(errors,[]);
 // Real master: load a complete saved scenario (the geographic services are blocked).
 await page.evaluate(()=>{const key='calculadora-agrologistica-v1',op=JSON.parse(localStorage.getItem(key));op.nodes[0].name='Origen';op.nodes[0].lat=4;op.nodes[0].lng=-74;op.nodes[1].name='Destino';op.nodes[1].lat=4.2;op.nodes[1].lng=-74;op.packageCount=300;op.fleetMode='auto';localStorage.setItem(key,JSON.stringify(op));});
 await page.reload({waitUntil:'domcontentloaded'});await product.waitFor();
 await page.locator('#steps [data-step="3"]').click();
 await page.locator('[data-op="fleetMode"]').waitFor();
 assert.equal(await page.locator('[data-op="fleetMode"]').inputValue(),'auto');
 await page.waitForFunction(()=>document.querySelector('#fleet-suggestion')?.textContent.includes('Configuración recomendada'));
 assert.equal(await page.locator('[data-op="vehicleId"]').count(),0);
 assert.equal(await page.locator('[data-op="restrictVolume"]').isChecked(),false);
 await page.locator('[data-op="restrictVolume"]').check();assert.equal(await page.locator('[data-op="restrictVolume"]').isChecked(),true);await page.locator('[data-op="restrictVolume"]').uncheck();
 await page.locator('[data-op="fleetMode"]').selectOption('manual');
 const vehicles=page.locator('[data-op="vehicleId"]');
 await vehicles.waitFor();
 assert.equal(await vehicles.locator('option').count(),VEHICLES.length);
 assert.deepEqual(await vehicles.locator('option').evaluateAll(els=>els.map(e=>e.value)),VEHICLES.map(v=>v.id));
 assert.doesNotMatch(await vehicles.innerText(),/Electricidad|Foton|Nissan|Hilux/i);
 const manual=VEHICLES.find(v=>v.id==='C9000_D')??VEHICLES.reduce((a,b)=>b.payloadKg>a.payloadKg?b:a);await vehicles.selectOption(manual.id);
 assert.equal(await page.locator('[data-op="preservation"] option[value="refrigerado"]').count(),0);
 const cold=VEHICLES.find(v=>v.coldCapable);if(cold){await vehicles.selectOption(cold.id);await page.locator('[data-op="preservation"]').selectOption('refrigerado');await vehicles.selectOption(manual.id);assert.equal(await page.locator('[data-op="preservation"]').inputValue(),'ambiente');}
 await page.locator('.segment-editor details summary').click();await page.waitForFunction(()=>Array.from(document.querySelectorAll('[data-toll][data-id="guayabal"][data-field="rateCOP"]')).some(x=>Number(x.value)>0));
 await page.waitForFunction(()=>document.querySelector('#fleet-suggestion')?.textContent.includes('Configuración personalizada'));
 assert.ok(await page.getByText(/Se dispone de esta tarifa de peaje; sin embargo, se recomienda validar el valor según el tipo de vehículo/).first().isVisible());
 await page.locator('#next').click();
 await page.locator('#result-summary .metric-total').waitFor();
 assert.ok((await page.locator('#result-breakdown').innerText()).includes(manual.name));
 await page.locator('#steps [data-step="3"]').click();
 await page.locator('[data-op="fleetMode"]').selectOption('auto');
 await page.waitForFunction(()=>document.querySelector('#fleet-suggestion')?.textContent.includes('Configuración recomendada'));
 assert.deepEqual(errors,[]);
 console.log('Catálogo real y selección de flota: aprobado.');
}catch(e){if(browser){const page=browser.contexts()[0]?.pages()[0];if(page)console.error('Panel al fallar:',(await page.locator('#panel').innerText().catch(()=>'' )).slice(0,2000),'Error:',await page.locator('#error').innerText().catch(()=>''));}throw e;}finally{if(browser)await browser.close();server.kill();}
