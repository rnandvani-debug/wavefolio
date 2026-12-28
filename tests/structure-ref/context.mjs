// Additional research features. Input validated by scan. All price features are linear.
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
const last=a=>a.at(-1);
function ema(a,n){
 let v=null;
 return a.map((x,i)=>i<n-1?null:v=i===n-1?avg(a.slice(0,n)):v+(x-v)*2/(n+1));
}
function rsi(a){
 let g=0,l=0;
 return a.map((x,i)=>{
  if(!i)return null;
  let d=x-a[i-1],k=i<=14?1:13/14;
  g=k*g+Math.max(d,0)/14;l=k*l+Math.max(-d,0)/14;
  return i<14||g+l===0?null:100*g/(g+l);
 });
}
function relative(a,b,key){
 let w=b.slice(-21);
 if(w.length<21||w.some(x=>!Number.isFinite(x[key])||x[key]<=0))return null;
 return last(a)/a.at(-21)/(last(w)[key]/w[0][key])-1;
}
export function context(b,s){
 const a=b.map(x=>x.c),n=a.length-1, r=rsi(a),fast=ema(a,12),slow=ema(a,26),
 macd=fast.map((x,i)=>slow[i]==null?null:x-slow[i]),signal=ema(macd.slice(25),9);
 let divergences=[];
 for(let [name,series] of [['RSI',r],['MACD',macd],['volume',b.map(x=>x.v)]]){
  for(let kind of ['H','L']){
   let [x,y]=s.pivots.filter(x=>x.kind===kind).slice(-2);
   if(!y||![series[x.i],series[y.i]].every(Number.isFinite))continue;
   let dir=kind==='L'?1:-1;
   if(dir*(x.p-y.p)>s.tolerance&&dir*(series[y.i]-series[x.i])>0)
    divergences.push({name,dir,dates:[x.date,y.date],values:[series[x.i],series[y.i]],known:y.known});
  }
 }
 let width=[];
 for(let i=Math.max(19,n-120);i<=n;i++){
  let w=a.slice(i-19,i+1),m=avg(w);
  width.push(4*Math.sqrt(avg(w.map(x=>(x-m)**2)))/m);
 }
 let gaps=[];
 for(let i=Math.max(1,n-59);i<=n;i++){
  let x=b[i-1],y=b[i];
  if(y.l>x.h||y.h<x.l){
   let up=y.l>x.h,lo=up?x.h:y.h,hi=up?y.l:x.l;
   gaps.push({date:y.date,up,lo,hi,filled:b.slice(i+1).some(z=>up?z.l<=lo:z.h>=hi)});
  }
 }
 let [x,y]=s.pivots.slice(-2),fib=null;
 if(y&&x.kind!==y.kind)fib=[.236,.382,.5,.618,.786].map(ratio=>({ratio,price:y.p+ratio*(x.p-y.p),from:x.date,to:y.date}));
 let w=b.slice(-41,-1),vol=w.map(x=>x.v),high=Math.max(...w.map(x=>x.h)),low=Math.min(...w.map(x=>x.l));
 let buckets=null;
 if(vol.every(Number.isFinite)&&high>low&&vol.some(x=>x>0)){
  buckets=Array.from({length:12},(_,i)=>({low:low+i*(high-low)/12,high:low+(i+1)*(high-low)/12,volume:0}));
  for(let z of w)buckets[Math.min(11,Math.floor((z.c-low)*12/(high-low)))].volume+=z.v;
 }
 let hs=s.pivots.filter(x=>x.kind==='H').slice(-3),pullbacks=[];
 for(let h of hs){
  let l=s.pivots.find(x=>x.i>h.i);
  if(l?.kind!=='L')continue;
  pullbacks.push({peak:h.date,trough:l.date,depth:1-l.p/h.p});
 }
 let dry=vol.every(Number.isFinite)&&avg(vol)>0?avg(vol.slice(-10))/avg(vol):null;
 return {ema:Object.fromEntries([21,50,100,200].map(n=>[n,last(ema(a,n))])),rsi:last(r),macd:last(macd),macdSignal:last(signal)??null,
 divergences,gaps,fib,closeVolumeProxy:buckets,
 relative20:{market:relative(a,b,'market'),sector:relative(a,b,'sector')},
 momentum10:last(a)/a[n-10]-1,previousMomentum10:a[n-10]/a[n-20]-1,
 bandwidth:last(width),squeeze:width.length<121?null:width.slice(0,-1).filter(x=>x<=last(width)).length<=12,
 base:{from:w[0].date,to:last(w).date,high,low,rangeDepth:1-low/high,volume10overWindow:dry,pullbacks,
 contracting:pullbacks.length===3&&pullbacks.every((r,i)=>!i||r.depth<pullbacks[i-1].depth)}};
}
