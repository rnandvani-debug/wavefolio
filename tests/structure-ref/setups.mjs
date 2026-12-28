// Exploratory extensions. Inputs as in engine.scan. These never modify an existing strategy.
import {ordered,tail,mean,fit,at,observe} from './core.mjs';
const {min,max,abs}=Math;
export function extensions(bars,s){
 const b=bars.slice(0,-1),p=ordered(s.pivots),A=s.atr,E=s.tolerance,n=b.length,T=s.timeframe;
 let out=[];
 function add(kind,start,level,dir,evidence){
  if(!(level>0&&Number.isFinite(level)))return;
  out.push({kind,from:b[start].date,through:b.at(-1).date,level,dir,evidence,
   event:observe(bars,{m:0,q:level},dir,s.buffer)});
 }
 function range(i,j){
  const w=b.slice(i,j),high=max(...w.map(r=>r.h)),low=min(...w.map(r=>r.l));
  return {high,low,depth:1-low/high};
 }
 const h=p.filter(x=>x.kind==='H').at(-1),l=p.filter(x=>x.kind==='L').at(-1);
 for(let [x,d] of [[h,1],[l,-1]]){
  if(!x)continue;
  let trend=s.structure.join('/');
  let type=trend==='HH/HL'?1:trend==='LH/LL'?-1:0;
  add(!type?'swing boundary':type===d?'trend continuation boundary':'possible character change',x.i,x.p,d,{trend,known:x.known});
 }
 for(let k of (T==='D'?[25,40,60]:T==='W'?[5,8,12]:[3,6])){
  let i=n-k;
  if(i<k)continue;
  let z=range(i,n),prior=range(i-k,i),advance=b[i-1].c/b[i-k].c-1;
  if(z.depth<=.15&&advance>=.15&&abs(b[i].c-b[n-1].c)<=(z.high-z.low)*.5&&p.filter(x=>x.i>=i&&x.kind==="H"&&z.high-x.p<=E).length>=2)add('flat base candidate',i,z.high,1,{...z,advance,k});
  if(prior.depth<=.15&&z.depth<=.15&&z.low>prior.high&&z.high/prior.high<=1.2)
   add('stacked ranges',i-k,z.high,1,{prior,...z,k});
 }
 if(T==='D'||T==='W'){
  let k=T==='D'?15:3,span=T==='D'?40:8,i=n-k;
  if(i>=span){
   let z=range(i,n),gain=b[i-1].c/b[i-span].c-1;
   if(gain>=.9&&z.depth<=.25&&z.low>=b[i-1].c*.75)add('high tight flag candidate',i,max(z.high,b[i-1].h),1,{gain,...z});
  }
 }
 let w=tail(p,6);
 if(w.length===6&&w[0].kind==='H'){
  let legs=[0,2,4].map(i=>({depth:1-w[i+1].p/w[i].p,peak:w[i],low:w[i+1]}));
  let vs=b.slice(w[0].i).map(x=>x.v),v=vs.every(Number.isFinite)&&mean(vs)>0?mean(tail(vs,5))/mean(vs):null;
  if(legs.every((z,i)=>z.depth>0&&(!i||z.depth<legs[i-1].depth&&z.low.p>legs[i-1].low.p))&&w[4].p>=.95*max(...legs.map(z=>z.peak.p)))
    add('three contractions',w[0].i,w[4].p,1,{legs,dryRatio:v});
 }
 for(let handle of [false,true]){
  let seq=tail(p,handle?4:3);
  if(seq.length!==(handle?4:3)||seq[0].kind!=='H')continue;
  let [a,x,y,z]=seq,span=y.i-a.i,rim=max(a.p,y.p),depth=rim-x.p;
  if(span<({D:35,W:7,M:5})[T]||depth<2*A||depth/rim>.4||abs(a.p-y.p)>depth*.25)continue;
  if(z&&(z.p<x.p+depth/2||z.p>=y.p||z.i-y.i>span*.5))continue;
  let lows=b.slice(a.i,y.i+1).filter(r=>r.l<=x.p+depth*.25);
  if(lows.length<span*.15)continue;
  add(handle?'cup with handle candidate':'cup candidate',a.i,handle?y.p:rim,1,{seq,rim,depth,lowBars:lows.length});
 }
 for(let d of [1,-1]){
  let w=tail(p,8);
  if(w.length!==8||w.at(-1).i-w[0].i<16)continue;
  let v=w.filter(x=>x.kind===(d===1?'H':'L')),u=w.filter(x=>x.kind===(d===1?'L':'H'));
  let f=fit(v.slice(2).map(x=>x.i),v.slice(2).map(x=>x.p));
  if(d*(v[1].p-v[0].p)>E&&d*(u[0].p-u[1].p)>E&&
    d*(v[1].p-v[2].p)>E&&d*(u[2].p-u[1].p)>E&&
    d*(v[2].p-v[3].p)>E&&d*(u[3].p-u[2].p)>E&&d*(at(f,n)-u[3].p)>0){
    out.push({kind:'diamond candidate',dir:d,points:w,boundary:f,event:observe(bars,f,d,s.buffer)});
  }
 }
 return out;
}
