// V0.7: Procesos, Parametros, Bodegas y Frio, 05/12/2026.
export const SERVICE_DEFAULTS={salary:1750905,aid:249095,provision:.4,hours:176,electricity:1220.326,waterM3:10000,infraHour:6000,residual:.1,maintenance:.03};
// personas, preparación, kg/h lento/base/rápido, kW, L/kg, COP/kg, activo, vida años, horas/año, infra
export const PROCESS={
recepcion:[1,.1,250,500,900,.05,0,0,0,5,1000,1],seleccion:[2,.1,100,220,400,.1,0,.5,0,5,1000,1],clasificacion:[2,.1,150,300,500,.1,0,.5,0,5,1000,1],lavado:[2,.2,150,300,500,.8,2,5,0,5,1000,1],secado:[1,.15,150,350,600,.5,0,0,0,5,1000,1],desinfeccion:[1,.2,180,350,600,.2,.5,5,0,5,1000,1],encerado:[2,.2,100,200,400,.3,0,20,0,5,1000,1],empaque:[2,.1,150,300,500,.1,0,1,0,5,1000,1],consolidacion:[1,.15,200,500,800,.1,0,0,0,5,1000,1],transformacion:[2,.5,100,175,250,1.5,.6,10,4850000,5,1000,1],cargue:[2,.1,400,750,1200,0,0,0,0,5,1000,0],descargue:[2,.1,400,750,1200,0,0,0,0,5,1000,0]};
export const hasResource=id=>Object.hasOwn(PROCESS,id)||['almacenamiento','frio','preenfriamiento'].includes(id);
export function serviceCost(id,kg,{hours=24,scenario='base',events=1,parameters=SERVICE_DEFAULTS}={}){
 const p=parameters;if(!Number.isFinite(kg)||kg<0||!Number.isFinite(hours)||hours<0||!Number.isInteger(events)||events<1||!['lento','base','rapido'].includes(scenario))throw Error('Parámetros de servicio inválidos.');
 for(const k of Object.keys(SERVICE_DEFAULTS))if(!Number.isFinite(p[k])||p[k]<0)throw Error('Parámetro de servicio inválido: '+k);
 if(p.hours<=0||p.residual>=1)throw Error('Horas o residual inválidos.');
 const labor=(p.salary*(1+p.provision)+p.aid)/p.hours;
 if(!kg)return {fixed:0,variable:0,cost:0,hours:0};
 let fixed,variable,duration;
 if(PROCESS[id]){const [people,prep,slow,base,fast,kw,water,other,asset,life,yearHours,infra]=PROCESS[id];duration=prep*events+kg/({lento:slow,base,rapido:fast}[scenario]);const equip=asset*((1-p.residual)/life+p.maintenance)/yearHours;fixed=duration*(people*labor+infra*p.infraHour+equip);variable=(duration-prep*events)*kw*p.electricity+kg*(water*p.waterM3/1000+other);}
 else if(id==='almacenamiento'||id==='frio'){const cold=id==='frio',asset=cold?82110000:0,capacity=cold?3000:5000,kw=cold?2.5:.2;duration=hours;const days=hours/24,dayFixed=2000000/30+asset*((1-p.residual)/10+p.maintenance)/365+labor;fixed=dayFixed*kg/(capacity*.6)*days;variable=24*kw*p.electricity*kg/(capacity*.6)*days;}
 else if(id==='preenfriamiento'){const cycles=Math.ceil(kg/500);duration=3*cycles;fixed=cycles*(27050.682804068078-15342.96590909091+labor);variable=cycles*3*3.5*p.electricity;}
 else return null;
 return {fixed,variable,cost:fixed+variable,hours:duration};
}
export function newResourceService(s){return {...s,costMode:hasResource(s.id)?'recursos':'sin_tarifa',scenario:'base',holdVehicle:false};}
