// Estaciones del maestro Peajes_Colombia_2026_V8(1).csv que no tienen filas tarifarias.
// No se crean coordenadas ni tarifas para registros que no las tienen.
const rows=[
 ['proyecto-el-tigre','El Tigre (propuesto)','ANTIOQUIA',null,null,'OCULTO','Proyectado'],
 ['supia','Supía','CALDAS',5.391597876,-75.599995129,'OCULTO','Histórico trasladado'],
 ['la-nevera-no-operativo','La Nevera No Operativo','CASANARE',5.524910589,-72.206138266,'OCULTO','Histórico/no operativo'],
 ['tunia-siniestrada','Tunia Siniestrada','CAUCA',2.701690113,-76.536811321,'OCULTO','Histórico/no operativo'],
 ['departamental-la-balsa','La Balsa','CUNDINAMARCA',5.32704,-73.75082,'ALERTA','Operación programada y respaldada por ICCU'],
 ['departamental-pacho','Pacho','CUNDINAMARCA',5.08889,-74.08121,'ALERTA','Operación programada y respaldada por ICCU'],
 ['uribia','Uribia','LA GUAJIRA',11.606513783,-72.321876241,'OCULTO','Antigua caseta; cobro no acreditado'],
 ['el-placer-2','EL PLACER 2','NARIÑO',1.087284102,-77.408655204,'OCULTO','Histórico/no operativo'],
 ['ani-216-el-contadero','El Contadero','NARIÑO',.93351,-77.5132,'OCULTO','Histórico/no operativo'],
 ['mocoa','Mocoa','PUTUMAYO',null,null,'OCULTO','Proyectado'],
 ['urcusique','Urcusique','PUTUMAYO',null,null,'OCULTO','Proyectado']
];
export const V8_EXTRA=rows.map(([id,name,department,lat,lng,layer,chargeStatus])=>({type:'Feature',geometry:lat===null?null:{type:'Point',coordinates:[lng,lat]},properties:{id,name,department,layer,chargeStatus,routeEnabled:false,tariffs:{},rates:{},notes:'Maestro V8: sin fila tarifaria. No equivale a cobro cero.'}}));
export function completeV8(value){const ids=new Set(value.features.map(x=>x.properties?.id));return {...value,features:[...value.features,...V8_EXTRA.filter(x=>!ids.has(x.properties.id))]};}
