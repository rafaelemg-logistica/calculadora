// Presentation only. All amounts originate in calculateAgro; no cost equations are replaced.
export function nodeCostRows(n,params){
 const rows=n.details.map(s=>({name:s.name,inputKg:s.inputKg,outputKg:s.outputKg,hours:s.hours,cost:s.cost}));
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
 const labels={fuel:'Combustible',parts:'Partes y mantenimiento',tires:'Llantas',supplies:'Insumos',time:'Tiempo de circulación',cold:'Refrigeración',tolls:'Peajes'};
 const rows=[];
 for(const [key,name] of Object.entries(labels)){
  rows.push({name,direction:'Ida',cost:l.outbound[key]});
  rows.push({name,direction:'Regreso',cost:l.returning[key]});
 }
 rows.push({name:'Cargue de empaques vacíos',direction:'Regreso',cost:l.returnLoading??0},{name:'Descargue de empaques vacíos',direction:'Regreso',cost:l.returnUnloading??0},{name:'Tiempo del vehículo en manejo de empaques',direction:'Regreso',cost:l.returnHandlingTime??0});
 rows.push({name:'Costo fijo del vehículo',direction:'Servicio',cost:l.fixed},{name:'Preparación del frío',direction:'Servicio',cost:l.coldPrep});
 return rows;
}
export function roundedCostRows(rows,total){
 const displayed=rows.map(r=>({...r,displayCOP:Math.round(r.cost)}));
 const delta=Math.round(total)-displayed.reduce((s,r)=>s+r.displayCOP,0);
 // Reconcile rounding only, not an operational expense. Never hide a real discrepancy.
 const raw=rows.reduce((s,r)=>s+r.cost,0);
 if(Math.abs(raw-total)>Math.max(1e-6,Math.abs(total)*1e-12))throw Error('El detalle no coincide con el costo calculado.');
 if(delta)displayed.push({cells:['Ajuste de redondeo (solo presentación)',...Array(Math.max(0,(rows[0]?.cells?.length??1)-1)).fill('—')],cost:0,displayCOP:delta});
 return displayed;
}
