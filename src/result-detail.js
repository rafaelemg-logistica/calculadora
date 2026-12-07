// Presentation only. All amounts originate in calculateAgro; no cost equations are replaced.
export function nodeCostRows(n,params){
 const rows=n.details.map(s=>({name:s.name+(s.missing?' · sin tarifa estimable':''),inputKg:s.inputKg,outputKg:s.outputKg,hours:s.hours,cost:s.cost}));
 // Always display the four non-service components, including zero amounts.
 rows.push(
  {name:'Cargue del producto',inputKg:null,outputKg:n.loading>0?n.outputKg:null,hours:null,cost:n.loading},
  {name:'Descargue del producto',inputKg:n.unloading>0?(n.receivedKg??n.inputKg):null,outputKg:null,hours:null,cost:n.unloading},
  {name:'Tiempo del vehículo (cargue, descargue y espera)',hours:null,cost:n.timeCost},
  {name:'Refrigeración durante las operaciones y espera',hours:null,cost:n.coldTime}
 );
 return rows;
}
export function legCostRows(l){
 const labels={fuel:l.vehicle.energy==='Electricidad'?'Energía eléctrica':'Combustible',parts:l.vehicle.profileVersion===3?'Mantenimiento, desgaste e imprevistos':'Partes y mantenimiento',tires:'Llantas',supplies:'Insumos',time:'Tiempo de circulación',cold:'Refrigeración',tolls:'Peajes'};
 const rows=[];
 for(const [key,name] of Object.entries(labels)){
  rows.push({name,direction:'Ida',cost:l.outbound[key]});
  if(l.returning)rows.push({name:name+' · vuelta',direction:'Vuelta',cost:l.returning[key]});
 }
 rows.push({name:'Costo fijo del vehículo',direction:'Servicio',cost:l.fixed},{name:'Preparación del frío',direction:'Servicio',cost:l.coldPrep});
 return rows;
}
// Distribución por mayores residuos: conserva los conceptos originales y concilia pesos enteros.
// Los importes de cálculo no se modifican.
export function roundedCostRows(rows,total){
 const raw=rows.reduce((s,r)=>s+r.cost,0);
 if(!Number.isFinite(total)||rows.some(r=>!Number.isFinite(r.cost))||Math.abs(raw-total)>Math.max(1e-6,Math.abs(total)*1e-12))throw Error('El detalle no coincide con el costo calculado.');
 const displayed=rows.map(r=>({...r,displayCOP:Math.floor(r.cost)}));
 const remainder=Math.round(total)-displayed.reduce((s,r)=>s+r.displayCOP,0);
 const ranked=rows.map((r,i)=>({i,fraction:r.cost-Math.floor(r.cost)})).sort((a,b)=>b.fraction-a.fraction||a.i-b.i);
 if(remainder<0||remainder>ranked.length)throw Error('El detalle no coincide con el costo calculado.');
 for(let i=0;i<remainder;i++)displayed[ranked[i].i].displayCOP++;
 return displayed;
}
