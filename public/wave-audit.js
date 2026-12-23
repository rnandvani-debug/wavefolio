/* Pure diagnostics for a selected count. Indices refer to completed bars only.
   Prices and coverage are integer price units (e.g. paise), consistently scaled. */
(function(root){
"use strict";
function check(test,why){if(!test)throw new Error(why)}
const pos=x=>Number.isSafeInteger(x)&&x>0&&x<1e11;
function similarity(a,b){
 if(!pos(a)||!pos(b))return null;
 return {ratio:Math.min(a,b)/Math.max(a,b),pass:3*Math.min(a,b)>=Math.max(a,b)};
}
function startTest(formed,returned){
 if(formed==null||returned==null)return 'Unknown';
 check(pos(formed)&&pos(returned),'Use positive, whole intervals for the starting-point test.');
 return returned<formed?'Faster':returned===formed?'Equal time':'Slower';
}
function inspect({kind='ABC',points,minimum=0,coverage,formed,returned}){
 const labels={ABC:['0','A','B','C'],Impulse:['0','1','2','3','4','5'],WXY:['0','W','X','Y'],WXYXZ:['0','W','X','Y','X','Z']}[kind];
 check(Array.isArray(labels)&&Array.isArray(points)&&points.length===labels.length,'Check the number of pivots.');
 check(Number.isInteger(minimum)&&minimum>=0,'Minimum must be a whole number of intervals.');
 const legs=[];
 for(let i=0;i<points.length;i++){
  const {bar,price}=points[i];
  check(pos(price)&&Number.isSafeInteger(bar)&&bar>=0,'Enter positive prices and whole bar indices.');
  if(!i)continue;
  const a=points[i-1],d=bar-a.bar,move=price-a.price;
  check(d>0,'Same-bar or reversed pivots need finer data. Do not assume their order.');
  check(move!==0&&(!legs.length||Math.sign(move)!==Math.sign(legs.at(-1).move)),'Use alternating highs and lows without flat legs.');
  const span=coverage?.[i-1]??null;
  check(span===null||(pos(span)&&span>=Math.abs(move)),'Coverage cannot be smaller than the endpoint move.');
  legs.push({name:labels[i-1]+'→'+labels[i],duration:d,inclusive:d+1,move,priceSpan:span,short:d<=4,below:d<minimum&&labels[i]!=='X'});
 }
 const pairs=legs.slice(1).map((b,i)=>{
  const a=legs[i],time=similarity(a.duration,b.duration),price=similarity(a.priceSpan,b.priceSpan),proxy=similarity(Math.abs(a.move),Math.abs(b.move));
  return {pair:a.name+' / '+b.name,time,price,proxy,shorter:a.duration===b.duration?null:(time.pass?null:a.duration<b.duration?a.name:b.name),
    candidate:time.pass||price?.pass===true?true:price===null?null:false,
    strict:!time.pass?false:price?.pass??null};
 });
 const [a,b,c,d]=legs,tests=[];
 function add(label,pass,evidence){tests.push({label,pass,evidence})}
 for(let i=2;i<legs.length;i++)add('No three equal durations',!(legs[i].duration===legs[i-1].duration&&legs[i].duration===legs[i-2].duration),legs.slice(i-2,i+1).map(l=>l.duration).join(' / '));
 if(kind==='ABC'){
  const A=Math.abs(a.move),B=Math.abs(b.move),C=Math.abs(c.move);
  add('Flat or zigzag timing',b.duration>=a.duration,'B '+b.duration+' vs A '+a.duration);
  add('C at least 38.2% of A',C*1000>=382*A,(100*C/A).toFixed(1)+'%');
  add('B retracement',null,(100*B/A).toFixed(2)+'% · '+(b.duration<a.duration?'Review other structures or unfinished B':B*100<A?'Below zigzag range':B*1000===618*A?'Boundary · inspect both':B*1000<618*A?'Zigzag range':'Flat range'));
  if(B*1000<=618*A)add('Zigzag C beyond A',Math.sign(a.move)*(points[3].price-points[1].price)>0,'Zigzag only');
 }else if(kind==='Impulse'){
  add('Course timing · 2 longer than 1',b.duration>a.duration,b.duration+' vs '+a.duration);
  add('Course timing · 4 longer than 3',d.duration>c.duration,d.duration+' vs '+c.duration);
  add('3 is not the shortest motive leg',Math.abs(c.move)>=Math.min(Math.abs(a.move),Math.abs(legs[4].move)),'Compare 1, 3 and 5');
 }else for(let i=1;i<legs.length;i+=2)add('X connector timing',legs[i].duration<=Math.min(legs[i-1].duration,legs[i+1].duration),legs.slice(i-1,i+2).map(l=>l.duration).join(' / '));
 return {legs,pairs,tests,pointZero:startTest(formed,returned),span:points.at(-1).bar-points[0].bar,screen:!legs.some(l=>l.below)};
}
// Bars start immediately AFTER C, without omissions. This is a monitor, not a trade signal.
function confirmABC(points,bars,mode='close'){
 const {legs}=inspect({kind:'ABC',points});
 check(['close','extreme'].includes(mode)&&Array.isArray(bars),'Invalid confirmation mode or bars.');
 const [o,,b,c]=points,n=legs[2].duration,tally=bars.slice(0,n),down=c.price<b.price,width=b.bar-o.bar;
 let line=null,full=null;
 tally.forEach(({bar,high,low,close},i)=>{
  check(bar===c.bar+i+1&&[high,low,close].every(pos)&&low<=close&&close<=high,'Check chronological bars and high, low, close values.');
  const edge=down?high:low,mark=mode==='close'?close:edge;
  const diff=(mark-o.price)*width-(b.price-o.price)*(bar-o.bar);
  check(Number.isSafeInteger(diff),'Use a smaller integer price scale.');
  if(line===null&&(down?diff>0:diff<0))line=bar;
  if(full===null&&(down?edge>=b.price:edge<=b.price))full=bar;
 });
 const status=at=>({at,state:at!==null?'Met':tally.length<n?'Pending':'Expired'});
 return {mode,deadline:c.bar+n,line:status(line),full:status(full),remaining:n-tally.length};
}
const api={inspect,similarity,confirmABC,startTest};
if(typeof module==='object'&&module.exports)module.exports=api;else root.WaveAudit=api;
})(globalThis);
