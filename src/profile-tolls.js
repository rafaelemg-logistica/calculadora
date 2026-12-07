// Homologación V8: réplica de las reglas de generar_peajes.py, aplicada al GeoJSON del repo.
const schemes={
 S7:{LIG:['I'],MINI:['I','III','IV'],C2P:['III','IV'],C2X:['III','IV'],C2G:['III','IV'],C34:['V'],C5:['VI'],C6:['VII']},
 S5:{LIG:['I'],MINI:['I','II'],C2P:['II'],C2X:['II'],C2G:['II'],C34:['III'],C5:['IV'],C6:['V']},
 KORAN:{LIG:['I'],MINI:['I','IIIP','IIIG'],C2P:['IIIP','IIIG'],C2X:['IIIP','IIIG'],C2G:['IIIP','IIIG'],C34:['IV'],C5:['V'],C6:['VI']},
 AMOLADERO:{LIG:['I'],MINI:['I','II-C2P','II-C2G'],C2P:['II-C2P','II-C2G'],C2X:['II-C2P','II-C2G'],C2G:['II-C2P','II-C2G'],C34:['III'],C5:['IV'],C6:['V']},
 TASAJERA:{LIG:['I'],MINI:['I','IIB','IIC'],C2P:['IIB','IIC'],C2X:['IIB','IIC'],C2G:['IIB','IIC'],C34:['III'],C5:['IV'],C6:['V']}
};
const direct7=['fuemia','mutata','guayabal','jalisco'],direct5=['corredor-portuario','betania','la-uribe'];
export function stationScheme(t){
 const keys=Object.keys(t.tariffs??{}),visible=keys.filter(k=>t.tariffs[k].visible&&!t.tariffs[k].retired);
 if(t.id==='el-koran')return 'KORAN';
 if(t.id==='departamental-amoladero')return 'AMOLADERO';
 if(['tasajera','laureano-gomez'].includes(t.id))return 'TASAJERA';
 if(direct7.includes(t.id))return 'S7';
 if(direct5.includes(t.id))return 'S5';
 if(['I','II','III','IV','V','VI','VII'].every(k=>visible.includes(k)))return 'S7';
 if(['I','II','III','IV','V'].every(k=>visible.includes(k))&&!keys.includes('VI')&&!keys.includes('VII'))return 'S5';
 return null;
}
// El maestro conserva la homologación original. Este respaldo solo usa tarifas
// positivas visibles de la misma estación; nunca crea tarifas ni descuentos.
export const TOLL_REFERENCE_WARNING='Se dispone de esta tarifa de peaje; sin embargo, se recomienda validar el valor según el tipo de vehículo.';
const uncertainClasses={LIG:['I'],MINI:['I','II','III','IV'],C2P:['II','III','IV'],C2X:['II','III','IV'],C2G:['II','III','IV'],C34:['III','IV','V'],C5:['IV','V','VI'],C6:['V','VI','VII']};
const regularCategory=k=>/^(I|II|III|IV|V|VI|VII|IIIP|IIIG|II-C2P|II-C2G|IIB|IIC|C3|C4_C5)$/.test(k);
function positiveRate(t,k){const r=t.tariffs?.[k];if(!r?.visible||r.retired)return null;return Number.isFinite(r.effective)?r.effective>0?r.effective:null:Number.isFinite(r.nominal)&&r.nominal>0?r.nominal:null;}
export function conditionalReference(t,cls,p){
 if(p.excluded||t.layer==='OCULTO'||t.retired||t.policy==='EXCLUIDO_V8'||t.rules?.some(r=>r.accion_predeterminada==='EXCLUIR_V8')||cls==='MOTO'||!uncertainClasses[cls]||p.rateCOP!==null)return p;
 const special=['pubenza','san-pedro-la-mesa-anapoima'].includes(t.id);
 // DEVISAB publica VIII para el importe superior; el proyecto de decreto usa VII.
 // Se conserva la clave del maestro como referencia, sin certificar equivalencia.
 const specialMap={...schemes.S7,C6:['VII','VIII']};
 const categories=p.categories?.length?p.categories:special?specialMap[cls]:uncertainClasses[cls];
 const available=keys=>[...new Set(keys)].map(category=>({category,rate:positiveRate(t,category)})).filter(x=>x.rate!==null).sort((a,b)=>b.rate-a.rate||a.category.localeCompare(b.category));
 let rates=available(categories),reserve=false;
 if(!rates.length){rates=available(Object.keys(t.tariffs??{}).filter(k=>regularCategory(k)||special&&k==='VIII'));reserve=true;}
 if(!rates.length)return p;
 const hi=rates[0];
 return {...p,category:hi.category,rateCOP:hi.rate,lowCOP:rates.at(-1).rate,categories,referenceOnly:true,reserve,reason:reserve?'Reserva de presupuesto: mayor tarifa ordinaria disponible de la estación, sin equivalencia vehicular acreditada':'Tarifa de referencia V8.1: equivalencia o cobro por confirmar',referenceSource:special?'https://www.devisabsas.com/peajes/':undefined};
}
export function profileTariff(t,cls){
 if(t.profileTariffs&&Object.hasOwn(t.profileTariffs,cls))return conditionalReference(t,cls,t.profileTariffs[cls]);
 if(t.layer==='OCULTO'||t.retired)return {excluded:true,category:'',rateCOP:null,lowCOP:null,reason:'Estación excluida según capa V8'};
 const scheme=stationScheme(t),categories=schemes[scheme]?.[cls];
 if(!categories)return {category:'',rateCOP:null,lowCOP:null,reason:cls==='MOTO'?'Perfil local sin categoría acreditada':'Esquema tarifario no identificable'};
 const valid=categories.map(category=>{const r=t.tariffs[category];const rate=r?.visible&&!r.retired?(Number.isFinite(r.effective)&&r.effective>=0?r.effective:Number.isFinite(r.nominal)&&r.nominal>0?r.nominal:null):null;return {category,rate};});
 if(valid.some(x=>x.rate===null))return {category:'',rateCOP:null,lowCOP:null,reason:'Falta una tarifa plausible en V8',scheme,categories};
 valid.sort((a,b)=>b.rate-a.rate);
 return {category:valid[0].category,rateCOP:valid[0].rate,lowCOP:valid.at(-1).rate,reason:'Presupuesto V8 condicionado al paso y sentido',scheme,categories};
}

export const TOLL_CLASSES=['MOTO','LIG','MINI','C2P','C2X','C2G','C34','C5','C6'];
export function compileProfileMatrix(stations){return stations.map(t=>({...t,profileTariffs:Object.fromEntries(TOLL_CLASSES.map(c=>[c,profileTariff(t,c)]))}));}
