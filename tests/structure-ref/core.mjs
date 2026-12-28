// Pure reference algorithms, no external dependencies
export const version='wf-chart-0.1.0';
export const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
export const tail=(a,k)=>a.slice(-k);
const {min,max,abs}=Math;
export function validate(bars){
 if(!Array.isArray(bars))throw Error('bars required');
 bars.forEach(({date,o,h,l,c,v,complete},i)=>{
  if(typeof date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||(i&&date<=bars[i-1].date))throw Error('date/order '+i);
  if(complete!==true||![o,h,l,c].every(Number.isFinite)||l<=0||l>min(o,c)||h<max(o,c)||(v!=null&&(!Number.isFinite(v)||v<0)))throw Error('incomplete or bad OHLCV '+i);
 });
}
export function atr(b,n=14){
 let v=null;
 let x=b.map(({h,l},i)=>max(h,b[i-1]?.c??h)-min(l,b[i-1]?.c??l));
 return x.map((r,i)=>i<n-1?null:v=i===n-1?mean(x.slice(0,n)):(v*(n-1)+r)/n);
}
export function pivots(b,k=3){
 const out=[];
 for(let i=k;i+k<b.length;i++){
  const w=b.slice(i-k,i+k+1),{h,l,date}=b[i];
  const hi=w.every((r,j)=>j<=k?r.h<=h:r.h<h),lo=w.every((r,j)=>j<=k?r.l>=l:r.l>l);
  if(hi!==lo)out.push({kind:hi?'H':'L',i,p:hi?h:l,date,known:b[i+k].date});
 }
 return out;
}
export function fit(x,y){
 let a=mean(x),b=mean(y),den=mean(x.map(v=>(v-a)**2));
 if(!den)return null;
 let m=mean(x.map((v,i)=>(v-a)*(y[i]-b)))/den;
 return {m,q:b-m*a};
}
export const at=(l,i)=>l.m*i+l.q;
export const ordered=p=>p.reduce((a,v)=>{
 let t=a.at(-1);
 if(t?.kind!==v.kind)a.push(v);
 else if((v.p-t.p)*(v.kind==='H'?1:-1)>0)a[a.length-1]=v;
 return a;
},[]);
export function label(ps,kind,e){
 let [x,y]=ps.filter(z=>z.kind===kind).slice(-2);
 return !y?null:abs(y.p-x.p)<=e?'equal '+kind:(y.p>x.p?'H':'L')+kind;
}
export function bestLine(b,ps,kind,e,log=false){
 let pts=tail(ps.filter(x=>x.kind===kind),10),sign=kind==='H'?1:-1,win=null;
 for(let j=1;j<pts.length;j++)for(let i=0;i<j;i++){
  let u=pts[i],v=pts[j],span=v.i-u.i;
  if(span<6)continue;
  let m=(v.p-u.p)/span,line={m,q:u.p-m*u.i};
  let hits=pts.slice(i).filter(x=>abs(at(line,x.i)-x.p)<=e);
  if(hits.length<2||b.length-1-hits.at(-1).i>40||(!log&&at(line,b.length)<=0))continue;
  let bad=false;
  for(let r=u.i;r<b.length;r++)if(sign*(b[r].c-at(line,r))>e){bad=true;break}
  if(bad)continue;
  let quality=hits.length*10+min(span,60)/60-(b.length-hits.at(-1).i)/20;
  if(!win||win.quality<quality)win={...line,kind,from:u.i,to:b.length-1,anchors:[u,v],hits,quality,grade:hits.length>=3?'tested':'tentative'};
 }
 return win;
}
export function zones(ps,e,last){
 let groups=[];
 for(let x of [...ps].sort((a,b)=>a.p-b.p)){
  let g=groups.at(-1);
  if(!g||x.p-g[0].p>2*e)groups.push([x]);else g.push(x);
 }
 return groups.map(g=>{
  let hits=g.sort((a,b)=>a.i-b.i).reduce((a,v)=>{if(!a.length||v.i-a.at(-1).i>=3)a.push(v);return a},[]);
  let center=(min(...g.map(x=>x.p))+max(...g.map(x=>x.p)))/2;
  return {center,low:max(0,center-e),high:center+e,hits,role:last>center+e?'support':last<center-e?'resistance':'inside'};
 }).filter(x=>x.hits.length>=2).sort((a,b)=>abs(a.center-last)-abs(b.center-last)).slice(0,6);
}
export function geometry(upper,lower,start,end,unit){
 const w0=at(upper,start)-at(lower,start),w1=at(upper,end)-at(lower,end);
 if(min(w0,w1)<unit||end-start<10)return null;
 const ratio=w1/w0,u=upper.m*(end-start)/unit,l=lower.m*(end-start)/unit;
 const flat=x=>abs(x)<=0.5;
 let kind;
 if(flat(u)&&flat(l)&&abs(ratio-1)<=.2)kind='rectangle';
 else if(ratio<=.75){
  if(flat(u)&&l>.5)kind='ascending triangle';
  else if(flat(l)&&u<-.5)kind='descending triangle';
  else if(u<-.5&&l>.5)kind='symmetrical triangle';
  else if(u>.5&&l>u)kind='rising wedge';
  else if(l<-.5&&u<l)kind='falling wedge';
 }else if(ratio>=1.25&&u>.5&&l<-.5)kind='broadening';
 else if(abs(ratio-1)<=.2&&u*l>0)kind=u>0?'rising channel':'falling channel';
 if(!kind)return null;
 return {kind,start,end,ratio,apex:u<l?(lower.q-upper.q)/(upper.m-lower.m):null,upper,lower,mid:{m:(upper.m+lower.m)/2,q:(upper.q+lower.q)/2}};
}
export function channel(b,base,unit,log=false){
 if(!base||base.hits.length<3)return null;
 let offset=0,hs=[];
 for(let i=base.from;i<b.length;i++){
  let d=(base.kind==='L'?b[i].h:b[i].l)-at(base,i);
  offset=base.kind==='L'?max(offset,d):min(offset,d);
 }
 if(abs(offset)<unit)return null;
 let parallel={m:base.m,q:base.q+offset};
 for(let i=base.from;i<b.length;i++){
  let price=base.kind==='L'?b[i].h:b[i].l;
  if(abs(price-at(parallel,i))<=.3*unit&&(!hs.length||i-hs.at(-1)>=3))hs.push(i);
 }
 if(hs.length<2||(!log&&min(at(parallel,base.from),at(parallel,b.length-1))<=0))return null;
 return {kind:'parallel channel',base,parallel,oppositeTouches:hs,mid:{m:base.m,q:base.q+offset/2}};
}
export function regression(b,n){
 let a=tail(b,n),start=b.length-a.length,x=a.map((_,i)=>i+start),y=a.map(r=>r.c),line=fit(x,y);
 let s=Math.sqrt(mean(y.map((v,i)=>(v-at(line,x[i]))**2)));
 return {kind:'regression reference',start,mid:line,upper:{...line,m:line.m,q:line.q+2*s},lower:{...line,q:line.q-2*s},sigma:s};
}
export function observe(b,line,dir,buffer,prior=null){
 if(![1,-1].includes(dir)||!(buffer>0)||b.length<2)throw Error('event inputs');
 const i=b.length-1,x=b[i],level=at(line,i),d=dir*(x.c-level),pre=dir*(b[i-1].c-at(line,i-1));
 if(!Number.isFinite(level)||level<=0)return {state:'expired'};
 const wick=dir*((dir===1?x.h:x.l)-level),probe=dir*((dir===1?x.l:x.h)-level);
 const hist=b.slice(-21,-1).map(z=>z.v).sort((a,b)=>a-b);
 const baseline=hist.length===20&&hist.every(Number.isFinite)?(hist[9]+hist[10])/2:0;
 const rv=baseline>0&&Number.isFinite(x.v)?x.v/baseline:null;
 let state='forming',breakIndex=prior?.breakIndex??null;
 if(prior&&['failed','expired'].includes(prior.state))return prior;
 if(breakIndex!==null){
  if(i<=breakIndex)throw Error('events must advance');
  if(i-breakIndex>10)state='expired';
  else if(d< -buffer)state='failed';
  else if(probe<=buffer&&wick>=-buffer)state=d>buffer?'held retest':'testing';
  else state='outside';
 }else if(d>buffer&&pre<=buffer){state=dir===1?'breakout':'breakdown';breakIndex=i}
 else if(d>buffer)state='already outside';
 else if(wick>buffer)state='wick attempt';
 else if(abs(d)<=2*buffer)state='near';
 return {state,breakIndex,date:x.date,level,dir,relativeVolume:rv,volumeExpansion:rv===null?null:rv>=1.5};
}
