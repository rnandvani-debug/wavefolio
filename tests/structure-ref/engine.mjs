import {mean,tail,fit,at,validate,pivots,atr,version,ordered,label,zones,bestLine,geometry,channel,regression,observe} from './core.mjs';
export * from './core.mjs';
const {min,max,abs}=Math;
export function reversals(ps,unit){
 const p=ordered(ps),out=[];
 for(let n of [3,5]){
  let w=p.slice(-n);
  if(w.length<n||w[n-1].i-w[0].i<8)continue;
  let top=w[0].kind==='H',s=top?1:-1,ends=[w[0],w.at(-1)];
  if(abs(ends[0].p-ends[1].p)>.75*unit)continue;
  let a=w.filter((_,i)=>!(i%2)),z=w.filter((_,i)=>i%2);
  if(min(...a.map(x=>s*x.p))-max(...z.map(x=>s*x.p))<unit)continue;
  let name;
  if(n===3)name=top?'double top':'double bottom';
  else if(s*(w[2].p-mean(ends.map(v=>v.p)))>=unit)name=top?'head and shoulders':'inverse head and shoulders';
  else if(max(...a.map(v=>v.p))-min(...a.map(v=>v.p))<=.75*unit)name=top?'triple top':'triple bottom';
  if(name)out.push({kind:name,points:w,dir:-s,neck:z.length===1?{m:0,q:z[0].p}:fit(z.map(x=>x.i),z.map(x=>x.p))});
 }
 return out;
}
export function bowl(b,unit,n=60){
 if(b.length<n)return null;
 let a=tail(b,n),y=a.map(r=>r.c),z=y.map((_,i)=>(2*i/(n-1)-1)**2),f=fit(z,y);
 if(abs(f.m)<2*unit||min(f.q,f.q+f.m)<=0)return null;
 let sse=mean(y.map((v,i)=>(v-at(f,z[i]))**2)),variance=mean(y.map(v=>(v-mean(y))**2));
 let r2=1-sse/variance;
 if(!(r2>=.78)||abs(mean(y.slice(0,4))-mean(tail(y,4)))>unit)return null;
 return {kind:f.m>0?'rounding bottom':'rounding top',r2,points:z.map((v,i)=>[a[i].date,at(f,v)])};
}
export function scan(input){
 const {symbol,timeframe,bars,scale='linear',radius=3,tick}=input;
 if(typeof symbol!=='string'||!symbol.trim()||!['D','W','M'].includes(timeframe)||!['linear','log'].includes(scale)||!Number.isInteger(radius)||radius<2||radius>12||!Number.isFinite(tick)||tick<=0)throw Error('check symbol/timeframe/scale/radius/tick');
 validate(bars);
 const n=bars.length-1,b=bars.slice(0,n),meta={symbol,timeframe,version,scale,radius,asOf:bars.at(-1)?.date??null,formedThrough:b.at(-1)?.date??null};
 if(n<30)return {...meta,status:'insufficient history'};
 const unit=atr(b).at(-1),last=b.at(-1).c;
 if(!unit)return {...meta,status:'no range'};
 const e=max(2*tick,.3*unit),buffer=max(tick,.15*unit);
 const all=pivots(b,radius),ps=all.filter(v=>v.i>=n-160);
 let op=scale==='log'?Math.log:x=>x,inv=scale==='log'?Math.exp:x=>x;
 let bb=b.map(x=>({...x,h:op(x.h),l:op(x.l),c:op(x.c)})),pp=ps.map(x=>({...x,p:op(x.p)}));
 let u=scale==='log'?unit/last:unit,eps=scale==='log'?e/last:e;
 let upper=bestLine(bb,pp,'H',eps,scale==='log'),lower=bestLine(bb,pp,'L',eps,scale==='log');
 let candidates=[];
 if(upper&&lower){
  const start=max(upper.from,lower.from);
  if([upper,lower].every(l=>l.hits.filter(h=>h.i>=start).length>=2)){
   let g=geometry(upper,lower,start,n-1,u);
   if(g&&(!g.apex||g.apex>n))candidates.push(g);
   if(g&&start>=10&&n-start<=30){
    let pole=bb[start].c-bb[start-10].c,direction=Math.sign(pole);
    if(abs(pole)>=4*u&&(g.kind==='symmetrical triangle'||(g.kind.endsWith('channel')&&direction*g.mid.m<0)||g.kind==='rectangle')){
     candidates.push({...g,kind:(direction>0?'bull ':'bear ')+(g.kind==='symmetrical triangle'?'pennant':'flag'),poleStart:start-10});
    }
   }
  }
 }
 let rails=[channel(bb,upper,u,scale==='log'),channel(bb,lower,u,scale==='log')].filter(Boolean);
 let refs=zones(ps,e,last),rs=reversals(ps,unit);
 const test=(l,d)=>{
  let val=inv(at(l,n)),prev=inv(at(l,n-1));
  return observe(bars,{m:val-prev,q:val-n*(val-prev)},d,buffer);
 };
 let events=[...[upper,lower].filter(Boolean).map(l=>({source:l.kind,...test(l,l.kind==='H'?1:-1)})),
 ...refs.filter(z=>z.role!=='inside').map(z=>({source:'zone '+z.center,...observe(bars,{m:0,q:z.role==='support'?z.low:z.high},z.role==='support'?-1:1,buffer)})),
 ...rs.map(x=>({source:x.kind,...observe(bars,x.neck,x.dir,buffer)}))];
 return {...meta,status:'research candidates only',atr:unit,buffer,tolerance:e,
 structure:[label(ps,'H',e),label(ps,'L',e)],pivots:ps,zones:refs,
 geometry:{scale,upper,lower,candidates,parallel:rails,regression:regression(bb,40)},
 reversals:rs,curve:bowl(b,unit),events};
}
