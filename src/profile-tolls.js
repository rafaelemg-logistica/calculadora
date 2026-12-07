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
export function profileTariff(t,cls){
 if(t.profileTariffs&&Object.hasOwn(t.profileTariffs,cls))return t.profileTariffs[cls];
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
