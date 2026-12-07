// Exact knapsack on additive costs for moderate demand; compare actual joint handling costs separately.
export function selectFleet(candidates,demand,score,{limit=100000,capacityFirst=false}={}){
 if(!Number.isInteger(demand)||demand<0)throw Error('Demanda de empaques inválida');
 if(!candidates.length)throw Error('No hay vehículo compatible con el empaque, conservación y ruta.');
 const complete=candidates.filter(c=>!c.incomplete),pool=capacityFirst?candidates:complete.length?complete:candidates;
 if(!demand)return {groups:[],score:0,method:'sin carga',evaluated:0};
 let best=null,evaluated=0;
 const seen=new Set();
 function consider(counts){
  const key=counts.join(',');if(seen.has(key))return;seen.add(key);
  if(counts.reduce((s,n,i)=>s+n*pool[i].capacity,0)<demand)return;
  const groups=pool.flatMap((c,i)=>counts[i]>0?[{...c,count:counts[i]}]:[]);
  const cost=score(groups),n=counts.reduce((a,b)=>a+b,0);
  if(!Number.isFinite(cost))return;evaluated++;
  const payload=groups.reduce((s,g)=>s+g.count*(g.vehicle?.payloadKg??g.capacity),0);
  const incomplete=groups.some(g=>g.incomplete);
  const wins=capacityFirst?(n<best?.n||n===best?.n&&(payload<best.payload-1e-7||Math.abs(payload-best.payload)<=1e-7&&(Number(incomplete)<Number(best.incomplete)||incomplete===best.incomplete&&cost<best.score-1e-7))):(cost<best?.score-1e-7||Math.abs(cost-best?.score)<=1e-7&&n<best?.n);
  if(!best||wins)best={groups,score:cost,n,payload,incomplete};
 }
 for(let i=0;i<pool.length;i++){const a=pool.map(()=>0);a[i]=Math.ceil(demand/pool[i].capacity);consider(a);}
 // Two-profile alternatives, with limited search near full loads of either type.
 for(let i=0;i<pool.length;i++)for(let j=0;j<pool.length;j++)if(i!==j){
  const max=Math.ceil(demand/pool[i].capacity),ns=new Set([1,Math.max(0,max-1),Math.max(0,max-2),Math.max(0,max-3),Math.floor(max/2)]);
  if(max<=32)for(let n=0;n<=max;n++)ns.add(n);
  for(const n of ns){const a=pool.map(()=>0);a[i]=n;a[j]=Math.max(0,Math.ceil((demand-n*pool[i].capacity)/pool[j].capacity));consider(a);}
 }
 if(demand<=limit){
  const countPenalty=(demand+1)*Math.max(...pool.map(x=>x.vehicle?.payloadKg??x.capacity));
  // Min cost covering at least demand, with overshoot collapsed to terminal state.
  // Additional penalties sample lower-count solutions when handling is non-additive.
  for(const penalty of capacityFirst?[0]:[0,Math.min(...pool.map(c=>c.unitCost))*.25,Math.min(...pool.map(c=>c.unitCost))]){
   const dp=new Float64Array(demand+1);dp.fill(Infinity);dp[0]=0;const prev=new Int32Array(demand+1),pick=new Int16Array(demand+1);pick.fill(-1);
   for(let s=0;s<demand;s++)if(Number.isFinite(dp[s]))for(let i=0;i<pool.length;i++){const c=pool[i],next=Math.min(demand,s+c.capacity),cost=dp[s]+(capacityFirst?countPenalty+(c.vehicle?.payloadKg??c.capacity):c.unitCost+penalty);if(cost<dp[next]){dp[next]=cost;prev[next]=s;pick[next]=i;}}
   if(pick[demand]>=0){const a=pool.map(()=>0);for(let s=demand;s>0;s=prev[s])a[pick[s]]++;consider(a);}
  }
 }
 if(!best)throw Error('No se encontró configuración factible.');
 return {...best,evaluated,method:demand<=limit?'programación dinámica y comparación de configuraciones':'comparación homogénea y mixta acotada para gran demanda'};
}
