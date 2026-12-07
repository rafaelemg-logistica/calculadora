import {CATALOG} from './catalog-data.js';
export const catalogProducts=CATALOG.Productos.map(p=>({id:p.producto_id,name:p.nombre,reference:p.referencia,source:p.fuente_url,states:p.estados.split('|'),defaultState:p.estado_default,rejectPct:p.rechazo_pct,notes:p.notas}));
export const catalogProduct=id=>catalogProducts.find(p=>p.id===id);
const costById=new Map(CATALOG.Costos_empaques.map(c=>[c.empaque_id,c]));
export const catalogPackages=CATALOG.Empaques.map(e=>{const c=costById.get(e.empaque_id);if(!c)throw Error('Empaque sin costos: '+e.empaque_id);return {id:e.empaque_id,name:e.nombre,capacityKg:e.capacidad_nominal_kg,tareKg:e.tara_kg,lengthM:e.largo_m,widthM:e.ancho_m,heightM:e.alto_m,maxStack:e.max_apilamiento,returnable:e.retornable,purchaseCOP:c.precio_COP,cycles:c.usos,washingCOP:c.lavado_COP,replacementPct:c.reposicion_pct,reference:e.fuente_url,priceSource:c.fuente_base_url,physicalEvidence:e.evidencia_fisica,priceEvidence:c.evidencia_precio,geometryModel:e.modelo_geometria,notes:e.notas};});
export function recommendations(product,state){const p=catalogProduct(product);if(!p)return [];const s=p.states.includes(state)?state:p.defaultState;return CATALOG.Producto_empaque.filter(r=>r.producto_id===product&&r.estado===s).sort((a,b)=>a.prioridad-b.prioridad);}
export function relationFor(op){return recommendations(op.product,op.ripeness).find(r=>r.empaque_id===op.packagingId);}
export function mergePackages(p){
 const old=Array.isArray(p.packaging)?p.packaging:[], current=new Map(catalogPackages.map(x=>[x.id,x]));
 // Preserve existing user changes; replace untouched legacy defaults and add new IDs.
 const fields=['capacityKg','tareKg','lengthM','widthM','heightM','maxStack','purchaseCOP','cycles','washingCOP','replacementPct','returnable'];
 const legacy={canastilla:{capacityKg:20,tareKg:1.9,lengthM:.6,widthM:.4,heightM:.25,maxStack:10,purchaseCOP:20208,cycles:100,washingCOP:500,replacementPct:.5,returnable:true},caja:{capacityKg:20,tareKg:1.1,lengthM:.6,widthM:.4,heightM:.25,maxStack:7,purchaseCOP:4500,cycles:1,washingCOP:0,replacementPct:0,returnable:false}};
 p.packaging=catalogPackages.map(fresh=>{const prior=old.find(x=>x.id===fresh.id);const baseline=p.packagingBaseline?.[fresh.id]??legacy[fresh.id]??fresh;const changed=prior?Object.fromEntries(fields.filter(k=>prior[k]!==undefined&&prior[k]!==baseline[k]).map(k=>[k,prior[k]])):{};return {...fresh,...changed};});
 for(const x of old)if(!current.has(x.id))p.packaging.push(x); // saved custom/removed references remain usable
 p.packagingBaseline=Object.fromEntries(catalogPackages.map(x=>[x.id,Object.fromEntries(fields.map(k=>[k,x[k]]))]));
 return p;
}
export function suggestPackaging(op,{resetState=false,chooseId=null}={}){
 const p=catalogProduct(op.product);if(resetState&&p)op.ripeness=p.defaultState;
 const recs=recommendations(op.product,op.ripeness),r=chooseId?recs.find(x=>x.empaque_id===chooseId):recs[0];
 const id=chooseId??r?.empaque_id??(op.parameters.packaging.some(x=>x.id==='canastilla')?'canastilla':op.parameters.packaging[0]?.id);
 const box=op.parameters.packaging.find(x=>x.id===id);if(!box)return op;
 op.packagingId=id;const limit=catalogLimits(op,box).capacityKg;op.packageKg=Math.min(limit,r?.kg_sugerido??limit);return op;
}
export function catalogLimits(op,box){const recs=recommendations(op.product,op.ripeness),r=recs.find(x=>x.empaque_id===box.id);
 if(!recs.length)return {...box};
 // Unlisted alternatives have no compatibility evidence. Do not infer larger safe loading.
 const ceiling=r?.kg_max_recomendado??Math.max(...recs.map(x=>x.kg_max_recomendado));
 return {...box,capacityKg:Math.min(box.capacityKg,ceiling),maxStack:Math.min(box.maxStack,r?.max_apilamiento??box.maxStack)};
}

// Selección inicial de la interfaz; las prioridades y el estado provienen del maestro.
export function initializeCatalogOperation(op){const p=catalogProduct(op.product)??catalogProducts[0];if(!p)throw Error('Catálogo sin productos');op.product=p.id;op.rejectPct=p.rejectPct;return suggestPackaging(op,{resetState:true});}
