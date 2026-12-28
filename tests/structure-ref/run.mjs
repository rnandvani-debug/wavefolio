import {extensions} from './setups.mjs';
import {readFileSync} from 'node:fs';
import {scan} from './engine.mjs';
import {context} from './context.mjs';
const raw=readFileSync(process.argv[2]||0,'utf8').replace(/^\uFEFF/,'');
for(let line of raw.split(/\r?\n/).filter(x=>x.trim())){
 try{
  let input=JSON.parse(line),s=scan(input);
  if(s.geometry){s.context=context(input.bars,s);s.extensions=extensions(input.bars,s);}
  console.log(JSON.stringify(s));
 }catch(e){process.exitCode=1;console.log(JSON.stringify({status:'rejected',reason:e.message}));}
}
