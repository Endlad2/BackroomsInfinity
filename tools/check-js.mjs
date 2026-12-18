import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const dirs=['game','server','clients','tools','tests'];
let errors=0;
function run(dir){
  let entries;try{entries=readdirSync(dir,{withFileTypes:true})}catch{return;}
  for(const e of entries){
    if(e.name==='node_modules'||e.name==='target'||e.name.startsWith('.'))continue;
    if(e.isDirectory())run(dir+'/'+e.name);
    else if(/\.(?:mjs|js)$/.test(e.name)){
      const r=spawnSync(process.execPath,['--check',dir+'/'+e.name],{stdio:'inherit'});
      if(r.status)errors++;
    }
  }
}
dirs.forEach(run);
if(errors)process.exitCode=1;
