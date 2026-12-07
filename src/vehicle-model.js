import {TRANSPORT_MASTER} from './transport-data.js';
import {mergePackages} from './catalog.js';
import {vehicleCapacity} from './mango-engine.js';
import {SERVICE_DEFAULTS} from './service-model.js';
import {energyCost,unknownTerrain,FACTORS} from './terrain.js';
// Catálogo Perfiles_operativos.csv / Parámetros Vehiculares V2 (06/12/2026).
// Capacidad operativa incluye empaques. No implica homologación ni dimensiones interiores.
// id, familia, referencia, ejes, PBV, carga kg, energético, grupo, consumo, unidad,
// inversión chasis COP, adecuación, vida meses, factor salario, SOAT, horas, km plan, otros fijos mes, clase peaje.
const rows=[
 ['MOTO_CAR','Motocarro · 0,5 t','Bajaj Maxima Cargo',2,null,450,'Gasolina','LIV',60,'km/gal',24230000,0,84,1,386900,176,24000,150000,'MOTO'],
 ['VAN_N400','Furgoneta · 0,7–0,8 t','Chevrolet N400 Cargo',2,1920,620,'Gasolina','LIV',35,'km/gal',90560000,0,120,1,888400,176,30000,200000,'LIG'],
 ['VAN_KANGOO','Furgoneta · 0,7–0,8 t','Renault Kangoo Express',2,1900,650,'Gasolina','LIV',35,'km/gal',80990000,0,120,1,888400,176,30000,200000,'LIG'],
 ['PICK_SR','Pickup · 0,4–0,6 t','Toyota Hilux SR',2,2800,504,'Gasolina','LIV',22,'km/gal',196500000,1500000,120,1,1110300,176,30000,200000,'LIG'],
 ['PICK_SRV','Pickup · 0,4–0,6 t','Toyota Hilux SRV',2,2910,389,'ACPM','LIV',29,'km/gal',259500000,1500000,120,1,946600,176,30000,200000,'LIG'],
 ['MINI_1600','Minicamión · 1,7 t','Foton Minitruck 1600',2,2795,1330,'Gasolina','LIV',28,'km/gal',73990000,12000000,120,1,888400,176,40000,250000,'MINI'],
 ['MINI_EW','Minicamión eléctrico · 1,3 t','Foton eWonder',2,2550,975,'Electricidad','LIV',23.3333333333,'kWh/100km',98990000,13000000,120,1,888400,176,40000,250000,'MINI'],
 ['L_FHRXL','Camión liviano · 2,9 t','Foton FHR XL',2,5000,2240,'ACPM','RIG',19.94,'L/100km',97990000,22000000,120,1.2,888400,176,48000,300000,'C2P'],
 ['L_FKR','Camión liviano · 3,5 t','Foton FKR',2,6000,2720,'ACPM','RIG',19.94,'L/100km',120990000,25000000,120,1.2,888400,176,48000,300000,'C2P'],
 ['L_FPR','Camión liviano · 5 t','Foton FPR',2,7870,4000,'ACPM','RIG',19.94,'L/100km',139990000,30000000,120,1.2,1282800,176,48000,300000,'C2X'],
 ['L_DPR','Camión liviano · 6 t','Dongfeng DPR',2,8800,4900,'ACPM','RIG',24.78,'L/100km',148990000,32000000,120,1.2,1282800,176,48000,300000,'C2X'],
 ['L_FQR','Camión liviano · 6 t','Foton FQR',2,9010,5010,'ACPM','RIG',24.78,'L/100km',148990000,35000000,120,1.2,1282800,176,48000,300000,'C2X'],
 ['S_C2','Camión rígido C2','Foton FRR XL Premium',2,15965,9825,'ACPM','RIG',24.78,'L/100km',194990000,45000000,120,1.5,1282800,176,60000,400000,'C2G'],
 ['S_C3','Camión rígido C3','Chevrolet FVZ Largo',3,26500,16222,'ACPM','RIG',46.31,'L/100km',441000000,0,120,1.5,1621900,176,60000,450000,'C34'],
 ['S_2S2','Articulado 2S2','Genérico 2 ejes + semi 2',4,32000,18000,'ACPM','T2',53.5,'L/100km',300000000,90000000,120,1.5,1621900,176,80000,500000,'C34'],
 ['S_2S3','Articulado 2S3','Genérico 2 ejes + semi 3',5,40500,24000,'ACPM','T2',53.5,'L/100km',300000000,110000000,120,1.5,1621900,176,80000,500000,'C5'],
 ['S_3S2','Articulado 3S2','Genérico 3 ejes + semi 2',5,48000,30000,'ACPM','T3',66.1,'L/100km',550000000,100000000,120,1.5,1621900,176,100000,600000,'C5'],
 ['S_3S3','Articulado 3S3','Genérico 3 ejes + semi 3',6,52000,34000,'ACPM','T3',66.1,'L/100km',550000000,120000000,120,1.5,1621900,176,100000,600000,'C6']
];
// Dimensiones útiles de escenario, no homologación. Vans: volumen publicado; platón: altura de borde conservadora.
export const BODIES={
 MOTO_CAR:[1.76,1.50,.36,null,'Bajaj folleto, platón; altura de borde'],
 VAN_N400:[0,0,0,3.1,'Chevrolet ficha 2027, volumen publicado; estiba no acreditada'],
 VAN_KANGOO:[0,0,0,3.3,'Renault Express, volumen publicado; estiba no acreditada'],
 PICK_SR:[1.525,1.54,.48,null,'Hilux doble cabina, referencia histórica de platón'],
 PICK_SRV:[1.525,1.54,.48,null,'Hilux doble cabina, referencia histórica de platón'],
 MINI_1600:[2.7,1.5,1.5,null,'Escenario furgón sobre largo carrozable 2.9 m'],
 MINI_EW:[2.5,1.45,1.5,null,'Escenario furgón, no homologado'],
 L_FHRXL:[3.8,1.9,1.9,null,'Escenario furgón'],L_FKR:[4.2,2,2,null,'Escenario furgón'],
 L_FPR:[4.8,2.1,2.1,null,'Escenario furgón'],L_DPR:[5,2.1,2.2,null,'Escenario furgón'],L_FQR:[5,2.1,2.2,null,'Escenario furgón'],
 S_C2:[5.8,2.3,2.4,null,'Escenario furgón'],S_C3:[7.2,2.35,2.45,null,'Escenario furgón'],
 S_2S2:[11.5,2.35,2.45,null,'Escenario semirremolque'],S_2S3:[12.5,2.35,2.45,null,'Escenario semirremolque'],
 S_3S2:[12.5,2.35,2.45,null,'Escenario semirremolque'],S_3S3:[12.5,2.35,2.45,null,'Escenario semirremolque']
};
// V0.7 Frio: CAMION, 4.8M equipo + 15M adecuación incremental; 2772 COP/h fijo, .25 gal/h.
// 300 kg y pérdida interior .10m por cara: hipótesis de planeación, no instalación certificada.
// Se limita a perfiles de camión liviano; no extrapolar a articulados ni van.
export const COLD_IDS=TRANSPORT_MASTER?TRANSPORT_MASTER.Vehiculos.filter(v=>v.activo&&v.grupo_terreno_id==='RIG'&&v.ejes===2&&v.clase_peaje!=='C2G').map(v=>v.vehiculo_id):['L_FHRXL','L_FKR','L_FPR','L_DPR','L_FQR'];
export function bodyDefaults(v){const [l,w,h,vol,source]=BODIES[v.id];return {...v,lengthM:l,widthM:w,heightM:h,volumeM3:vol??l*w*h,volumeUnverified:true,bodySource:source,coldCapable:COLD_IDS.includes(v.id),coldFuelLh:COLD_IDS.includes(v.id)? .25*3.785411784:0,coldEquipmentCOPH:COLD_IDS.includes(v.id)?2772:0,operatingTareKg:v.pbvKg===null?null:v.pbvKg-v.payloadKg,bodyVersion:4};}
export function configuredVehicle(v,preservation){if(preservation!=='refrigerado')return v;if(!v.coldCapable||!COLD_IDS.includes(v.id))throw Error('Sin escenario frigorífico compatible para este perfil.');const l=v.lengthM-.2,w=v.widthM-.2,h=v.heightM-.2,payloadKg=v.payloadKg-300;if(Math.min(l,w,h,payloadKg)<=0)throw Error('Carrocería refrigerada sin capacidad útil.');return {...v,lengthM:l,widthM:w,heightM:h,payloadKg,volumeM3:Math.min(v.volumeM3,l*w*h*(v.volumeFactor??1)),operatingTareKg:v.operatingTareKg+300,coldScenario:true};}
export function operationalCapacity(box,v){
 const weight=Math.floor(v.payloadKg/(box.capacityKg+box.tareKg)),vol=box.lengthM*box.widthM*box.heightM;
 const volume=v.volumeM3>0?Math.floor(v.volumeM3/vol):Infinity;
 if(v.lengthM>0&&v.widthM>0&&v.heightM>0&&v.volumeM3>0)return vehicleCapacity(box,v);
 return {unitsPerVehicle:Math.min(weight,volume)};
}

const LEGACY_VEHICLES=rows.map(([id,family,reference,axles,pbvKg,payloadKg,energy,terrainGroup,consumption,consumptionUnit,investmentCOP,bodyCOP,lifeMonths,salaryFactor,soatAnnual,hoursMonth,plannedKmYear,otherFixedMonth,tollClass])=>({
 id,family,reference,name:family+' · '+reference+' · '+energy,axles,pbvKg,payloadKg,energy,terrainGroup,consumption,consumptionUnit,investmentCOP,bodyCOP,lifeMonths,salaryFactor,soatAnnual,hoursMonth,plannedKmYear,otherFixedMonth,tollClass,
 tollCategory:({MOTO:'I',LIG:'I',MINI:'I',C2P:'III',C2X:'IV',C2G:'IV',C34:'V',C5:'VI',C6:'VII'})[tollClass],
 volumeM3:0,lengthM:0,widthM:0,heightM:0,volumeUnverified:true,costFactor:1,coldCapable:false,coldFuelLh:0,coldEquipmentCOPH:0,batteryKWh:id==='MINI_EW'?42:0,profileVersion:3,
 consumptionEvidence:id==='MOTO_CAR'||id==='MINI_1600'?'Supuesto':energy==='Electricidad'?'Catálogo nominal':terrainGroup==='LIV'?'Proxy UPME histórico':'UPME línea base 2024; proxy por configuración'
})).map(bodyDefaults);
const LEGACY_ECONOMY={salaryCOP:1750905,transportAidCOP:249095,laborProvision:.4,residual:.15,annualRate:.08,maintenanceFraction:.05,contingency:.075,movingShare:.8,gasolineCOPPerGallon:16331,electricCOPPerKWh:900,chargeEfficiency:.9,batteryReserve:.2};
export const MASTER_ACTIVE=Boolean(TRANSPORT_MASTER);
export const MASTER_VERSION=TRANSPORT_MASTER?TRANSPORT_MASTER.source_sha256+':'+TRANSPORT_MASTER.toll_sha256:null;
const E=TRANSPORT_MASTER?.Economia;
export const ECONOMY=E?{salaryCOP:E.SALARIO,transportAidCOP:E.AUXILIO,laborProvision:E.PROVISION,residual:E.RESIDUAL_VEH,annualRate:E.TASA_REAL,maintenanceFraction:E.MANT_VEH,contingency:E.IMPREVISTOS,movingShare:E.FRACC_MOV,gasolineCOPPerGallon:E.GASOLINA,gasolineExtraCOPPerGallon:E.GASOLINA_EXTRA,litersPerGallon:E.L_GAL,volumeFactor:E.FACT_VOL,electricCOPPerKWh:900,chargeEfficiency:.9,batteryReserve:.2}:LEGACY_ECONOMY;
function masterVehicles(m){
 const rend=new Map(m.Rendimiento.map(r=>[r.vehiculo_id,r])),util=new Map(m.Utilizacion.map(r=>[r.vehiculo_id,r]));
 return m.Vehiculos.filter(x=>x.activo).map(x=>{
  const r=rend.get(x.vehiculo_id),u=util.get(x.vehiculo_id),cold=COLD_IDS.includes(x.vehiculo_id);
  return {id:x.vehiculo_id,name:x.nombre+' · '+(x.energetico_id==='ACPM'?'ACPM':'Gasolina'),family:x.familia,reference:'',energy:x.energetico_id==='ACPM'?'ACPM':'Gasolina',energyPriceId:x.precio_energia_id,terrainGroup:x.grupo_terreno_id,axles:x.ejes,pbvKg:x.pbv_kg,payloadKg:x.carga_util_kg,operatingTareKg:x.pbv_kg===null?null:x.pbv_kg-x.carga_operativa_ref_kg,lengthM:x.largo_util_m,widthM:x.ancho_util_m,heightM:x.alto_util_m,volumeM3:x.largo_util_m*x.ancho_util_m*x.alto_util_m*E.FACT_VOL,volumeFactor:E.FACT_VOL,volumeUnverified:true,bodySource:'Dimensiones sugeridas · '+x.fuente_dimensiones_id,consumptionEvidence:r.evidencia+' · '+r.fuente_id,consumption:r.consumo_ref,consumptionUnit:r.unidad_consumo,investmentCOP:u.inversion_chasis_cop,bodyCOP:u.inversion_carroceria_cop,lifeMonths:u.vida_meses,salaryFactor:u.factor_salarial,soatAnnual:u.soat_anual_cop,hoursMonth:u.horas_utiles_mes,plannedKmYear:u.km_plan_anual,speedRef:u.velocidad_ref_kmh,otherFixedMonth:u.otros_fijos_mes_cop,tollClass:x.clase_peaje,tollCategory:({MOTO:'I',LIG:'I',MINI:'I',C2P:'III',C2X:'IV',C2G:'IV',C34:'V',C5:'VI',C6:'VII'})[x.clase_peaje]??'I',maxDistanceKm:x.distancia_max_km,allowsTolls:Boolean(x.permite_peajes),coldCapable:cold,coldFuelLh:cold?.25*E.L_GAL:0,coldEquipmentCOPH:cold?2772:0,costFactor:1,profileVersion:3,bodyVersion:4,batteryKWh:0,master:true};
 });
}
export const VEHICLES=TRANSPORT_MASTER?masterVehicles(TRANSPORT_MASTER):LEGACY_VEHICLES;
export function operationalParameters(old){
 if(MASTER_ACTIVE){
  const p=structuredClone(old);
  if(p.transportMasterVersion!==MASTER_VERSION||!p.vehicles?.every(v=>v.master)||p.vehicles.length!==VEHICLES.length||!VEHICLES.every(v=>p.vehicles.some(x=>x.id===v.id))){
   p.vehicles=structuredClone(VEHICLES);p.transport={...p.transport,economy:{...ECONOMY},dieselCOPPerGallon:E.ACPM,serviceFixedCOP:0};p.transportMasterVersion=MASTER_VERSION;
  }
  p.services??={...SERVICE_DEFAULTS};p.nodeCosts.handlingMode??='recursos';return mergePackages(p);
 }
 const p=old.vehicles?.every(v=>v.profileVersion===3)&&old.vehicles.length===18&&old.transport.economy?structuredClone(old):{...structuredClone(old),vehicles:structuredClone(VEHICLES),transport:{...old.transport,economy:{...ECONOMY},serviceFixedCOP:0}};
 p.vehicles=p.vehicles.map(v=>v.bodyVersion===4?v:{...bodyDefaults(v),...(v.volumeM3>0?{volumeM3:v.volumeM3,lengthM:v.lengthM,widthM:v.widthM,heightM:v.heightM,bodySource:'Configuración previa del usuario'}:{})});p.services??={...SERVICE_DEFAULTS};p.nodeCosts.handlingMode??='recursos';return mergePackages(p);
}
const legacyMap={LIV:'L_FKR',C2:'S_C2',C3:'S_C3',TRACTO:'S_3S2'};
const masterMap={MOTO_CAR:'V0400_G',VAN_N400:'V0500_G',VAN_KANGOO:'V0500_G',PICK_SR:'P0500_G',PICK_SRV:'P0300_D',MINI_1600:'M1000_G',L_FHRXL:'C1500_D',L_FKR:'C2500_D',L_FPR:'C4000_D',L_DPR:'C4500_D',L_FQR:'C5000_D',S_C2:'C9000_D',S_C3:'C16000_D',S_2S2:'A18000_D',S_2S3:'A24000_D',S_3S2:'A30000_D',S_3S3:'A34000_D'};
export function migrateOperational(op){op.parameters=operationalParameters(op.parameters);const ids=new Set(op.parameters.vehicles.map(v=>v.id));const map=id=>{if(ids.has(id))return id;let k=legacyMap[id]??id;if(MASTER_ACTIVE)k=masterMap[k]??k;return ids.has(k)?k:op.parameters.vehicles[0].id;};op.vehicleId=map(op.vehicleId);for(const l of Object.values(op.legs??{}))if(l.vehicleId)l.vehicleId=map(l.vehicleId);if(MASTER_ACTIVE)op.fleetMode??='auto';return op;}
const positive=(n)=>Number.isFinite(n)&&n>0;
export function validateProfile(v,e){
 for(const k of ['payloadKg','investmentCOP','lifeMonths','salaryFactor','hoursMonth','plannedKmYear','consumption'])if(!positive(v[k]))throw Error(v.name+' / parámetro inválido: '+k);
 for(const k of ['bodyCOP','soatAnnual','otherFixedMonth'])if(!Number.isFinite(v[k])||v[k]<0)throw Error(v.name+' / parámetro inválido: '+k);
 if(v.pbvKg!==null&&(!positive(v.pbvKg)||!Number.isFinite(v.operatingTareKg)||v.operatingTareKg<0||v.payloadKg+v.operatingTareKg>v.pbvKg+1e-6))throw Error('Carga útil y tara exceden PBV: '+v.name);
 if([v.lengthM,v.widthM,v.heightM].some(x=>x>0)&&![v.lengthM,v.widthM,v.heightM].every(x=>x>0))throw Error('Las tres dimensiones deben estar completas o ser cero.');
 if(v.lengthM>0&&(!(v.volumeM3>0)||v.volumeM3>v.lengthM*v.widthM*v.heightM+1e-6))throw Error('Volumen incompatible con dimensiones.');
 if(!FACTORS[v.terrainGroup]||!['Gasolina','ACPM','Electricidad'].includes(v.energy)||!['km/gal','L/100km','kWh/100km'].includes(v.consumptionUnit)||(v.energy==='Electricidad')!==(v.consumptionUnit==='kWh/100km'))throw Error('Energético incompatible');
 for(const k of ['salaryCOP','gasolineCOPPerGallon','electricCOPPerKWh','chargeEfficiency','movingShare'])if(!positive(e?.[k]))throw Error('Parámetro económico inválido: '+k);
 for(const k of ['transportAidCOP','laborProvision','residual','annualRate','maintenanceFraction','contingency','batteryReserve'])if(!Number.isFinite(e?.[k])||e[k]<0)throw Error('Parámetro económico inválido: '+k);
 if(e.residual>=1||e.batteryReserve>=1||e.movingShare>1||e.chargeEfficiency>1)throw Error('Fracción económica fuera de rango');
}
export function profileRates(v,t){
 const e=t.economy;validateProfile(v,e);const investment=v.investmentCOP+v.bodyCOP;
 const i=(1+e.annualRate)**(1/12)-1, residual=investment*e.residual,n=v.lifeMonths;
 const capital=i===0?(investment-residual)/n:(investment-residual/(1+i)**n)*i/(1-(1+i)**(-n));
 const salary=e.salaryCOP*v.salaryFactor;
 const labor=salary*(1+e.laborProvision)+(v.salaryFactor<=2?e.transportAidCOP:0);
 // V2 ya incluye otros fijos explícitos por perfil; no sumar además la reserva del 2%.
 const fixedMonth=capital+labor+v.soatAnnual/12+v.otherFixedMonth;
 const speed=v.speedRef??(v.terrainGroup==='LIV'?25:v.terrainGroup==='RIG'?35:40);
 const kmYear=Math.min(v.plannedKmYear,12*v.hoursMonth*e.movingShare*speed);
 const wear=investment*e.maintenanceFraction*(1+e.contingency)/kmYear;
 const consumption=v.consumptionUnit==='km/gal'?100/v.consumption:v.consumptionUnit==='L/100km'?v.consumption/(e.litersPerGallon??3.785411784):v.consumption/e.chargeEfficiency;
 const price=v.energy==='Gasolina'?(v.energyPriceId==='GASOLINA_EXTRA'?e.gasolineExtraCOPPerGallon:e.gasolineCOPPerGallon):v.energy==='ACPM'?t.dieselCOPPerGallon:e.electricCOPPerKWh;
 if(!positive(price))throw Error('Precio energético inválido');
 return {capital,labor,fixedMonth,fixedHour:fixedMonth/v.hoursMonth,wear,kmYear,consumption,price};
}
export function fixedHour(v,t){return v.profileVersion===3?profileRates(v,t).fixedHour:t.vehicleTimeCOPPerH*v.costFactor;}
export function operationalTravel(route,v,count,t,tolls,cold){
 if(cold&&!v.coldScenario)throw Error('Sin escenario frigorífico compatible.');
 const rates=profileRates(v,t),km=route.distanceKm,h=route.durationMin/60;
 const terrain=route.terrain&&Math.abs(route.terrain.totalKm-km)<1e-5?route.terrain:unknownTerrain(km);
 const energy=energyCost(terrain,v.terrainGroup,rates.consumption,rates.price);
 if(count>0&&v.energy==='Electricidad'&&energy.highCOP/rates.price*t.economy.chargeEfficiency>v.batteryKWh*(1-t.economy.batteryReserve))throw Error('Autonomía eléctrica insuficiente en escenario conservador; no se supone recarga en ruta.');
 if(count>0&&((v.maxDistanceKm!=null&&km>v.maxDistanceKm)||v.allowsTolls===false&&(tolls.perTrip>0||tolls.entries?.some(x=>x.enabled))||!v.master&&v.tollClass==='MOTO'&&(km>20||tolls.entries?.some(x=>x.enabled))))throw Error('Motocarro: perfil local de hasta 20 km; no se estima tránsito por estaciones de peaje.');
 const c={fuel:energy.baseCOP*count,parts:km*rates.wear*count,tires:0,supplies:0,time:h*rates.fixedHour*count,cold:v.coldScenario?h*((cold?v.coldFuelLh/(t.economy.litersPerGallon??3.785411784)*t.dieselCOPPerGallon:0)+v.coldEquipmentCOPH)*count:0,tolls:tolls.perTrip*count};
 return {...c,total:Object.values(c).reduce((a,b)=>a+b,0),energyLow:energy.lowCOP*count,energyHigh:energy.highCOP*count,coverage:energy.coverage,terrain,rates,batteryHighKWh:v.energy==='Electricidad'&&count>0?energy.highCOP/rates.price*t.economy.chargeEfficiency:0};
}
