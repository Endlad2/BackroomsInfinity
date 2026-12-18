import {items, materials, recipes} from './definitions.js';
export * from './definitions.js';

export const SCHEMA_VERSION = 1, INVENTORY_SIZE=16, HOTBAR_SIZE=4, CHEST_SIZE=12;
export const MAX_BALANCE=1_000_000, ENERGY_CAPACITY=600;
const GAMES_DEFAULT_LEVEL=0, MAX_PLACED=2048;
const clamp=(x,low,high)=>Math.max(low,Math.min(high,x));
const num=(x,low,high)=>Number.isFinite(x)&&x>=low&&x<=high;
const validCount=(x)=>Number.isSafeInteger(x)&&x>=1&&x<=1000;
const rows=(n)=>Array(n).fill(null);
const clock=()=>Date.now();
const fallbackId=()=>{ const b=new Uint8Array(16); globalThis.crypto?.getRandomValues(b); if(!globalThis.crypto) b.set(Array.from({length:16},()=>Math.floor(Math.random()*256)));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128; const h=[...b].map(x=>x.toString(16).padStart(2,'0')).join(''); return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20); };
const uid=()=>globalThis.crypto?.randomUUID?.()??fallbackId();
const result=(ok,extra={})=>({ok,...extra});
const bad=(reason,extra={})=>result(false,{reason,...extra});
const currentSlot=(s)=>({area:'hotbar',index:s.selected});
const has=(record,id)=> typeof id==='string' && Object.hasOwn(record,id);
const cleanName=(x,max=48)=>typeof x==='string'?x.replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,max):'';
const stackCopy=(s)=>s.map(x=>x?{...x}:null);

export function createGame(name='Архив',level=GAMES_DEFAULT_LEVEL){
  level=Number(level);
  if(!Number.isInteger(level)||level<0||level>30) throw new RangeError('Уровень должен быть от 0 до 30');
  const stamped=clock();
  const state={schemaVersion:SCHEMA_VERSION,id:uid(),name:cleanName(name)||'Архив',level,startLevel:level,position:null,health:100,stamina:100,water:100,
    inventory:rows(INVENTORY_SIZE),hotbar:rows(HOTBAR_SIZE),selected:0,materials:Object.fromEntries(Object.keys(materials).map(k=>[k,0])), placed:[],looted:[],visited:[level],playSeconds:0,createdAt:stamped,updatedAt:stamped,combatUntil:0,achievements:[]};
  state.hotbar[0]={id:'baton',count:1};
  state.inventory[0]={id:'water',count:2};
  state.inventory[1]={id:'bandage',count:2};
  return state;
}
export function stash(s,address){
  if(!address||!Number.isInteger(address.index))return null;
  let slots;
  if(address.area==='inventory'||address.area==='hotbar')slots=s[address.area];
  if(address.area==='chest') slots=s.placed.find(p=>p.id===address.chest&&p.level===s.level&&items[p.item]?.place==='chest')?.slots;
  return Array.isArray(slots)&&address.index>=0&&address.index<slots.length?slots:null;
}
export function readSlot(s,a){return stash(s,a)?.[a.index]??null;}
function insert(slots,id,n){
  const limit=items[id].stack;
  for(let i=0;i<slots.length&&n;i++)if(slots[i]?.id===id){
    const count=Math.min(limit-slots[i].count,n);
    slots[i].count+=count;n-=count;
  }
  for(let i=0;i<slots.length&&n;i++)if(!slots[i]){
    const count=Math.min(limit,n);
    slots[i]={id,count};n-=count;
  }
  return !n;
}
export function addItem(s,id,n=1){
  if(!has(items,id)||!validCount(n))return false;
  const slots=stackCopy(s.inventory);
  if(!insert(slots,id,n))return false;
  s.inventory=slots;return true;
}
export function addMaterial(s,id,n=1){
  if(!has(materials,id)||id==='electricity'||!num(n,0.000001,MAX_BALANCE))return false;
  s.materials[id]=Math.min(MAX_BALANCE,s.materials[id]+n);return true;
}
export function pickup(s,worldId,id,n=1){
  if(typeof worldId!=='string'||!worldId||worldId.length>160)return false;
  const key=s.level+':'+worldId;
  if(s.looted.includes(key)||s.looted.length>=100_000)return false;
  const accepted=typeof id==='string'&&id.startsWith('material:')?addMaterial(s,id.slice(9),n):addItem(s,id,n);
  if(!accepted)return false;
  s.looted.push(key);return true;
}
export function move(s,from,to,n){
  const a=stash(s,from),b=stash(s,to), item=a?.[from.index];
  if(!a||!b||!item||(a===b&&from.index===to.index))return false;
  const next=b[to.index], amount=n??item.count;
  if(!validCount(amount)||amount>item.count)return false;
  if(next&&next.id!==item.id){
    if(amount!==item.count)return false;
    a[from.index]=next;b[to.index]=item;return true;
  }
  if((next?.count??0)+amount>items[item.id].stack)return false;
  b[to.index]={id:item.id,count:(next?.count??0)+amount};
  a[from.index]=amount===item.count?null:{id:item.id,count:item.count-amount};
  return true;
}
export function drop(s,slot=currentSlot(s),n=1){
  const slots=stash(s,slot),stack=slots?.[slot.index];
  if(!stack||!validCount(n)||stack.count<n)return null;
  slots[slot.index]=stack.count===n?null:{...stack,count:stack.count-n};
  return {id:stack.id,count:n};
}
function recovery(target,id,n){ for(const [k,v] of Object.entries(items[id].composition))target[k]=Math.min(MAX_BALANCE,target[k]+v*n); }
export function disassemble(s,slot,n=1){
  const item=readSlot(s,slot);
  if(!item||!Object.keys(items[item.id].composition).length||!drop(s,slot,n))return false;
  recovery(s.materials,item.id,n);return true;
}
export function craftCost(id,bench=false,count=1){
  const recipe=recipes.find(x=>x.id===id);
  if(!recipe||!validCount(count)||count>100)return null;
  return Object.fromEntries(Object.entries(recipe.cost).map(([k,v])=>[k,count*(bench&&recipe.discount?Math.max(1,Math.ceil(v*.8)):v)]));
}
export function craft(s,id,{components=[],bench=false,count=1,preview=false}={}){
  const recipe=recipes.find(x=>x.id===id), cost=craftCost(id,bench,count);
  if(!recipe||!cost||!Array.isArray(components)||components.length>20)return bad('unknown');
  const materialsAfter={...s.materials};
  const bag=stackCopy(s.inventory),bar=stackCopy(s.hotbar);
  const used=new Set();
  for(const selection of components){
    const slot=selection?.slot??selection;
    const array=slot?.area==='inventory'?bag:slot?.area==='hotbar'?bar:null;
    const item=array?.[slot.index], n=selection?.count??1;
    const key=slot?.area+':'+slot?.index;
    if(!item||!validCount(n)||n>item.count||used.has(key)||!Object.hasOwn(items,item.id))return bad('component',{cost});
    used.add(key);
    recovery(materialsAfter,item.id,n);
    array[slot.index]=n===item.count?null:{...item,count:item.count-n};
  }
  const missing={};
  for(const [key,n] of Object.entries(cost))if(materialsAfter[key]+1e-8<n) missing[key]=n-materialsAfter[key];
  if(Object.keys(missing).length)return bad('materials',{cost,missing});
  if(!insert(bag,recipe.id,recipe.n*count))return bad('full',{cost});
  for(const [key,n]of Object.entries(cost))materialsAfter[key]-=n;
  if(!preview){s.inventory=bag;s.hotbar=bar;s.materials=materialsAfter;}
  return result(true,{cost,id,count:recipe.n*count,materialsAfter});
}
export function activeItem(s){return readSlot(s,currentSlot(s));}
export function use(s,slot=currentSlot(s)){
  const stack=readSlot(s,slot),d=items[stack?.id];
  if(!d)return bad('empty');
  if(d.place)return result(true,{place:d.place,id:stack.id});
  if(d.weapon)return result(true,{attack:true,id:stack.id});
  if(d.light)return result(true,{light:true,id:stack.id});
  if(!d.heal&&!d.drink&&!d.rest)return bad('not_usable');
  if(!(d.heal&&s.health<100||d.drink&&s.water<100||d.rest&&s.stamina<100))return bad('full');
  drop(s,slot);s.health=Math.min(100,s.health+(d.heal??0));s.water=Math.min(100,s.water+(d.drink??0));s.stamina=Math.min(100,s.stamina+(d.rest??0));
  return result(true,{id:stack.id});
}
function costItem(s,id){
  for(const area of ['inventory','hotbar']){ const index=s[area].findIndex(x=>x?.id===id); if(index>=0)return !!drop(s,{area,index}); }
  return false;
}
export function attack(s,slot=currentSlot(s)){
  const id=readSlot(s,slot)?.id;
  const weapon=items[id]?.weapon??{damage:5,range:1.7,cooldown:.55};
  if((s.combatUntil??0)>s.playSeconds)return bad('cooldown');
  if(weapon.ammo&&!costItem(s,weapon.ammo))return bad('ammo');
  s.combatUntil=s.playSeconds+weapon.cooldown;
  return result(true,weapon);
}
export function damage(s,n){
  if(!num(n,0,1000))return s.health;
  const armor=items[activeItem(s)?.id]?.armor??0;
  s.health=Math.max(0,s.health-n*(1-armor));return s.health;
}
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const validLevel=(n)=>Number.isInteger(n)&&n>=0&&n<=30;
const point=(p)=>p&&num(p.x,-1e6,1e6)&&num(p.y,-1e6,1e6)&&num(p.z,-1e6,1e6);
export function outposts(s,level){return s.placed.filter(p=>(level==null||p.level===level)&&items[p.item]?.place==='outpost');}
export function placement(s,id,loc,{world=false}={}){
  const d=items[id];
  if(!d?.place||!point(loc)||!validLevel(loc.level))return bad('position');
  if(loc.level!==s.level||loc.blocked||loc.surface===false)return bad('blocked');
  if(s.placed.length>=MAX_PLACED)return bad('limit');
  if(!loc.surface)return bad('surface');
  if(d.drill&&loc.resource!==d.drill.material)return bad('resource');
  const available=outposts(s,loc.level);
  if(d.place==='outpost'){
    if(!world&&available.length)return bad('outpost_limit');
    if(available.some(p=>distance(p,loc)<p.radius+d.radius))return bad('outpost_overlap');
  }
  const inRange=available.find(p=>distance(p,loc)+(d.extent??1)/2<=p.radius&&Math.abs(loc.y-p.y)<=4);
  if(d.territory&&!inRange)return bad('territory');
  if(s.placed.some(p=>p.level===loc.level&&Math.abs(p.y-loc.y)<1.9&&distance(p,loc)<((items[p.item]?.extent??1)+(d.extent??1))*.5))return bad('occupied');
  return result(true,{outpost:inRange?.id,radius:d.radius});
}
export function place(s,slot,loc,opts={}){
  const stack=readSlot(s,slot);
  if(!stack)return bad('empty');
  const check=placement(s,stack.id,loc,opts);
  if(!check.ok)return check;
  const d=items[stack.id];
  if(!drop(s,slot))return bad('empty');
  const record={id:uid(),item:stack.id,level:loc.level,x:loc.x,y:loc.y,z:loc.z,yaw:num(loc.yaw,-1e4,1e4)?loc.yaw:0,resource:d.drill?.material??null, enabled:true,status:'ready'};
  if(d.radius){record.name=cleanName(opts.name)||'Аванпост';record.radius=d.radius;}
  if(check.outpost)record.outpost=check.outpost;
  if(d.place==='chest')record.slots=rows(CHEST_SIZE);
  s.placed.push(record);
  return result(true,{record});
}
export function setPlacedEnabled(s,id,enabled){
  const record=s.placed.find(p=>p.id===id&&p.level===s.level);
  if(!record||typeof enabled!=='boolean'||(!items[record.item].generation&&!items[record.item].drill&&!items[record.item].turret))return false;
  record.enabled=enabled;record.status=enabled?'ready':'off';return true;
}
export function dismantle(s,id){
  const n=s.placed.findIndex(p=>p.id===id&&p.level===s.level),p=s.placed[n];
  if(!p||p.slots?.some(Boolean)||s.placed.some(x=>x.outpost===id))return false;
  if(!addItem(s,p.item))return false;
  s.placed.splice(n,1);return true;
}
export function rest(s,id){
  if(!s.placed.some(p=>p.id===id&&p.level===s.level&&items[p.item]?.place==='bed'))return false;
  s.stamina=100;s.health=Math.min(100,s.health+35);return true;
}
export function turretShot(s,id,target,{clear=true}={}){
  const p=s.placed.find(r=>r.id===id&&r.level===s.level), t=items[p?.item]?.turret;
  if(!t||!p.enabled||!clear||!point(target)||target.hostile!==true||Math.hypot(p.x-target.x,p.y-target.y,p.z-target.z)>t.range)return bad('target');
  if((p.nextShot??0)>s.playSeconds)return bad('cooldown');
  if(s.materials.electricity<t.energy){p.status='power';return bad('power');}
  s.materials.electricity-=t.energy;p.nextShot=s.playSeconds+t.cooldown;p.status='working';
  return result(true,{damage:t.damage});
}
export function production(s){
  const output={electricity:0};
  for(const p of s.placed){
    const d=items[p.item];
    if(!p.enabled||!d)continue;
    if(d.generation)output.electricity+=d.generation;
    if(d.drill&&p.status==='working'){output.electricity-=d.drill.energy;output[d.drill.material]=(output[d.drill.material]??0)+d.drill.rate;}
  }
  return output;
}
export function tick(s,dt,{sprinting=false,moving=false}={}){
  if(!num(dt,0,120)||dt===0||s.health<=0)return;
  s.playSeconds+=dt;
  s.stamina=clamp(s.stamina+(sprinting&&moving?-18:9)*dt,0,100);
  s.water=clamp(s.water-.047*dt,0,100);
  if(s.water===0)damage(s,.5*dt);
  const generators=[],drills=[];
  for(const p of s.placed){
    const d=items[p.item];if(!d)continue;
    if(!p.enabled){p.status='off';continue;}
    if(d.generation){p.status='working';generators.push(d.generation);}
    if(d.drill)drills.push(p);
  }
  const generation=generators.reduce((a,b)=>a+b,0);
  // Fixed small slices prevent a long frame from starving a drill even when its generator can keep it powered.
  for(let left=dt;left>1e-8;){
    const step=Math.min(left,1);left-=step;
    s.materials.electricity=Math.min(ENERGY_CAPACITY,s.materials.electricity+generation*step);
    for(const p of drills){
      const d=items[p.item].drill;
      const need=d.energy*step;
      if(p.resource!==d.material){p.status='surface';continue;}
      if(s.materials.electricity+1e-8<need){p.status='power';continue;}
      p.status='working';
      s.materials.electricity=Math.max(0,s.materials.electricity-need);
      s.materials[d.material]=Math.min(MAX_BALANCE,s.materials[d.material]+d.rate*step);
    }
  }
}
export function enterLevel(s,level,position=null){
  if(!validLevel(level)||(position!==null&&!point(position)))return false;
  s.level=level;s.position=position;
  if(!s.visited.includes(level))s.visited.push(level);
  return true;
}
export function availableRespawns(s){
  const available=outposts(s).map(p=>({id:p.id,level:p.level,name:p.name,x:p.x,y:p.y,z:p.z,radius:p.radius}));
  return available.length?available:[{id:'start',level:s.startLevel,name:'Стартовая точка',x:null,y:null,z:null}];
}
export function respawn(s,id='start'){
  const dest=availableRespawns(s).find(p=>p.id===id);
  if(!dest)return null;
  enterLevel(s,dest.level,dest.id==='start'?null:{x:dest.x,y:dest.y,z:dest.z+1.4});
  s.health=100;s.stamina=100;s.water=Math.max(60,s.water);s.combatUntil=s.playSeconds;
  // Lose a small portion of loose materials; never lose equipment or territory.
  for(const k of Object.keys(materials))if(k!=='electricity')s.materials[k]*=.9;
  return dest;
}
