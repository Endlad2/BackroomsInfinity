import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
const names = execFileSync('git',['log','--format=%aN'],{encoding:'utf8'}).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
writeFileSync('public/contributors.json',JSON.stringify({contributors:[...new Set(names)].map(name=>({name}))},null,2)+'\n');
