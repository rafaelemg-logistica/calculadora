import test from 'node:test';import assert from 'node:assert/strict';
import {CATALOG,CATALOG_SOURCE_SHA256} from '../src/catalog-data.js';
import {catalogPackages,catalogProducts,recommendations,suggestPackaging,mergePackages,initializeCatalogOperation} from '../src/catalog.js';
import {newOperation,effectivePackaging,dispatchFromPackages,PRODUCTS,migrateCatalogProduct} from '../src/agro-engine.js';
import {operationalParameters} from '../src/vehicle-model.js';
import {createHash} from 'node:crypto';import {readFileSync} from 'node:fs';
const make=()=>initializeCatalogOperation(newOperation(operationalParameters(newOperation().parameters)));
test('El módulo proviene del Excel exacto y todas sus filas se incorporan',()=>{
 const bytes=readFileSync(new URL('../data/26_01_12_Productos_Empaques.xlsx',import.meta.url));
 assert.equal(createHash('sha256').update(bytes).digest('hex'),CATALOG_SOURCE_SHA256);
 assert.equal(catalogProducts.length,CATALOG.Productos.length);assert.equal(catalogPackages.length,CATALOG.Empaques.length);
 const ids=new Set(catalogPackages.map(e=>e.id));assert.equal(ids.size,catalogPackages.length);
 for(const p of catalogProducts){assert.equal(PRODUCTS.filter(x=>x.id===p.id).length,1);for(const s of p.states){const rows=recommendations(p.id,s);assert.equal(rows.filter(r=>r.prioridad===1).length,1);assert.equal(new Set(rows.map(r=>r.prioridad)).size,rows.length);for(const r of rows){const box=catalogPackages.find(b=>b.id===r.empaque_id);assert.ok(box&&r.kg_sugerido<=r.kg_max_recomendado&&r.kg_max_recomendado<=box.capacityKg&&r.max_apilamiento<=box.maxStack);}}}
});
test('Sugerencia y alternativas de todas las filas, sin IDs ni cantidades hardcodeados',()=>{
 for(const p of catalogProducts)for(const state of p.states){const op=make();op.product=p.id;op.ripeness=state;const rows=recommendations(p.id,state);suggestPackaging(op);assert.equal(op.packagingId,rows[0].empaque_id);assert.equal(op.packageKg,rows[0].kg_sugerido);
 for(const r of rows){suggestPackaging(op,{chooseId:r.empaque_id});assert.equal(op.packageKg,r.kg_sugerido);assert.equal(effectivePackaging(op).capacityKg,r.kg_max_recomendado);op.packageCount=10;const d=dispatchFromPackages(op);assert.equal(d.netKg,10*r.kg_sugerido);assert.ok(Math.abs(d.grossKg-(d.netKg+10*d.box.tareKg))<1e-8);}}
});
test('Conserva cambios locales y actualiza valores no modificados',()=>{const op=make(),a=op.parameters.packaging.find(x=>x.id===op.packagingId);const old=a.tareKg;a.tareKg=old+0.123;const updated=mergePackages(structuredClone(op.parameters));assert.equal(updated.packaging.find(x=>x.id===a.id).tareKg,old+0.123);assert.equal(updated.packaging.filter(x=>catalogPackages.some(y=>x.id===y.id)).length,catalogPackages.length);});

test('Solo productos del maestro y Otro; no aparecen productos históricos',()=>{assert.deepEqual(PRODUCTS.map(p=>p.id),[...catalogProducts.map(p=>p.id),'generic']);});
test('Empaque no recomendado conserva capacidad nominal, tara y apilamiento',()=>{for(const p of catalogProducts)for(const state of p.states){const op=make();op.product=p.id;op.ripeness=state;const rs=recommendations(p.id,state);for(const box of catalogPackages.filter(b=>!rs.some(r=>r.empaque_id===b.id))){suggestPackaging(op,{chooseId:box.id});assert.equal(op.packageKg,box.capacityKg);assert.deepEqual(effectivePackaging(op),op.parameters.packaging.find(b=>b.id===box.id));op.packageCount=2;assert.equal(dispatchFromPackages(op).netKg,2*box.capacityKg);op.packageKg=box.capacityKg+.01;assert.throws(()=>dispatchFromPackages(op),/Peso neto por unidad/);}}});
test('Producto retirado se migra a Otro sin perder la operación',()=>{const op=make();op.product='mora';if(catalogProducts.some(p=>p.id==='mora'))op.product='producto_retirado';const original=op.product;op.packageKg=7;op.packageCount=3;const before=structuredClone(op);migrateCatalogProduct(op);assert.equal(op.product,'generic');assert.equal(op.customProduct,original==='mora'?'Mora de Castilla':original);assert.equal(op.packageKg,7);assert.equal(op.packageCount,3);assert.deepEqual(op.nodes,before.nodes);});
