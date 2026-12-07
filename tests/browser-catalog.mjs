import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';import {chromium} from 'playwright';
import {catalogProducts,recommendations,catalogPackages} from '../src/catalog.js';
import {CATALOG_SOURCE_SHA256} from '../src/catalog-data.js';
const base='http://127.0.0.1:5174/calculadora/';
const server=spawn('python3',['-m','http.server','5174','--bind','127.0.0.1','--directory','dist'],{stdio:'ignore'});
let browser;
try{
 for(let i=0;i<50;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
 const version=await (await fetch(base+'release.json')).json();assert.equal(version.catalog_sha256,CATALOG_SOURCE_SHA256);assert.equal(version.test_fixture,false);
 browser=await chromium.launch({headless:true});const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://**',r=>r.abort());await page.route('**/calculadora/src/*.js*',r=>r.abort());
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
 console.log('Catálogo real: productos, estados, alternativas, valores, cantidades y restauración aprobados.');
}finally{if(browser)await browser.close();server.kill();}
