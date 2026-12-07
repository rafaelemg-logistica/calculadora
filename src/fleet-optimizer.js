// Exact knapsack on additive costs for moderate demand; compare actual joint handling costs separately.
export function selectFleet(candidates,demand,score,{limit=100000}={}){
 if(!Number.isInteger(demand)||demand<0)throw Error('Demanda de empaques inválida');
 if(!candidates.length)throw Error('No hay vehículo compatible con el empaque, conservación y ruta.');
 const complete=candidates.filter(c=>!c.incomplete),pool=complete.length?complete:candidates;
 if(!demand)return {groups:[],score:0,method:'sin carga',evaluated:0};
 let best=null,evaluated=0;
 const seen=new Set();
 function consider(counts){
  const key=counts.join(',');if(seen.has(key))return;seen.add(key);
  if(counts.reduce((s,n,i)=>s+n*pool[i].capacity,0)<demand)return;
  const groups=pool.flatMap((c,i)=>counts[i]>0?[{...c,count:counts[i]}]:[]);
  const cost=score(groups),n=counts.reduce((a,b)=>a+b,0);
  if(!Number.isFinite(cost))return;evaluated++;
  if(!best||cost<best.score-1e-7||Math.abs(cost-best.score)<=1e-7&&n<best.n)best={groups,score:cost,n};
 }
 for(let i=0;i<pool.length;i++){const a=pool.map(()=>0);a[i]=Math.ceil(demand/pool[i].capacity);consider(a);}
 // Two-profile alternatives, with limited search near full loads of either type.
 for(let i=0;i<pool.length;i++)for(let j=0;j<pool.length;j++)if(i!==j){
  const max=Math.ceil(demand/pool[i].capacity),ns=new Set([1,Math.max(0,max-1),Math.max(0,max-2),Math.max(0,max-3),Math.floor(max/2)]);
  if(max<=32)for(let n=0;n<=max;n++)ns.add(n);
  for(const n of ns){const a=pool.map(()=>0);a[i]=n;a[j]=Math.max(0,Math.ceil((demand-n*pool[i].capacity)/pool[j].capacity));consider(a);}
 }
 if(demand<=limit){
  // Min cost covering at least demand, with overshoot collapsed to terminal state.
  // Additional penalties sample lower-count solutions when handling is non-additive.
  for(const penalty of [0,Math.min(...pool.map(c=>c.unitCost))*.25,Math.min(...pool.map(c=>c.unitCost))]){
   const dp=new Float64Array(demand+1);dp.fill(Infinity);dp[0]=0;const prev=new Int32Array(demand+1),pick=new Int16Array(demand+1);pick.fill(-1);
   for(let s=0;s<demand;s++)if(Number.isFinite(dp[s]))for(let i=0;i<pool.length;i++){const c=pool[i],next=Math.min(demand,s+c.capacity),cost=dp[s]+c.unitCost+penalty;if(cost<dp[next]){dp[next]=cost;prev[next]=s;pick[next]=i;}}
   if(pick[demand]>=0){const a=pool.map(()=>0);for(let s=demand;s>0;s=prev[s])a[pick[s]]++;consider(a);}
  }
 }
 if(!best)throw Error('No se encontró configuración factible.');
 return {...best,evaluated,method:demand<=limit?'programación dinámica y comparación de configuraciones':'comparación homogénea y mixta acotada para gran demanda'};
}

// Selección por carga bruta: menos vehículos, menor capacidad sobrante y costo solo como desempate.
// La estiba se informa por separado. No se favorece un vehículo más grande por tarifa faltante.
export function selectCapacityFleet(candidates,demandKg,score){
 if(!Number.isFinite(demandKg)||demandKg<0)throw Error('Peso de carga inválido');
 const pool=candidates.filter(c=>Number.isFinite(c.capacity)&&c.capacity>=1).map(c=>({...c,capacity:Math.floor(c.capacity)}));
 if(!pool.length)throw Error('No hay vehículo compatible con el peso, la conservación y la ruta.');
 const demand=Math.ceil(demandKg-1e-9);
 if(!demand)return {groups:[],score:0,method:'sin carga',evaluated:0};
 const max=Math.max(...pool.map(c=>c.capacity)),minCount=Math.ceil(demand/max);
 let best=null,evaluated=0;
 function consider(a){
  const count=a.reduce((s,n)=>s+n,0),capacity=a.reduce((s,n,i)=>s+n*pool[i].capacity,0);
  if(count!==minCount||capacity<demand)return;
  const groups=pool.flatMap((c,i)=>a[i]?[{...c,count:a[i]}]:[]),cost=score(groups),missing=groups.some(g=>g.incomplete);
  if(!Number.isFinite(cost))return;evaluated++;
  if(!best||capacity<best.capacity||capacity===best.capacity&&(Number(missing)<Number(best.missing)||missing===best.missing&&cost<best.score))best={groups,capacity,score:cost,missing};
 }
 // Un vehículo: el más pequeño que cubre la demanda; precio desempata únicamente entre iguales.
 for(let i=0;i<pool.length;i++){
  const a=pool.map(()=>0);a[i]=minCount;consider(a);
 }
 // Siempre existe una solución con el perfil máximo. Examinar además pares, incluido el remanente.
 for(let i=0;i<pool.length;i++)for(let j=0;j<pool.length;j++)if(i!==j){
  const ci=pool[i].capacity,cj=pool[j].capacity;
  if(ci<=cj)continue;
  const n=Math.max(0,Math.ceil((demand-minCount*cj)/(ci-cj)));
  if(n<=minCount){const a=pool.map(()=>0);a[i]=n;a[j]=minCount-n;consider(a);}
 }
 // Para capacidades estandarizadas, DP exacta de número mínimo de vehículos por suma de kg.
 const gcd=(a,b)=>b?gcd(b,a%b):a;
 const step=pool.reduce((s,c)=>gcd(s,c.capacity),0),target=Math.ceil(demand/step),upper=Math.min(Math.floor(minCount*max/step),target+Math.floor(max/step));
 if(minCount>1&&upper<=250000){
  const counts=new Int32Array(upper+1);counts.fill(2147483647);counts[0]=0;
  const costs=new Float64Array(upper+1);costs.fill(Infinity);costs[0]=0;
  const missing=new Uint8Array(upper+1);missing.fill(1);missing[0]=0;
  const picks=new Int16Array(upper+1);picks.fill(-1);
  for(let s=0;s<=upper;s++)if(counts[s]<minCount)for(let i=0;i<pool.length;i++){
   const c=pool[i],next=s+c.capacity/step;if(next>upper)continue;
   const n=counts[s]+1,m=missing[s]||Number(Boolean(c.incomplete)),cost=costs[s]+c.unitCost;
   if(n<counts[next]||n===counts[next]&&(m<missing[next]||m===missing[next]&&cost<costs[next])){counts[next]=n;missing[next]=m;costs[next]=cost;picks[next]=i;}
  }
  for(let s=target;s<=upper;s++)if(counts[s]===minCount){
   const a=pool.map(()=>0);for(let x=s;x>0;){const i=picks[x];if(i<0)throw Error('Reconstrucción de flota inválida');a[i]++;x-=pool[i].capacity/step;}consider(a);break;
  }
 }
 if(!best)throw Error('No se encontró configuración por capacidad.');
 return {...best,evaluated,method:'capacidad de carga: menor número de vehículos y menor capacidad sobrante'};
}
