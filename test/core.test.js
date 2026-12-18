import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../game/core/index.js';
import {SaveStore, validateSave, decodeSave, encodeSave} from '../game/save/index.js';

const loc=(s,x=0,z=0)=>({level:s.level,x,y:0,z,surface:'floor'});
const slot=(i,area='inventory')=>({area,index:i});
function add(s,id){assert(C.addItem(s,id));return slot(s.inventory.findIndex(x=>x?.id===id));}
function placed(s,id,p,opts){
  const r=C.place(s,add(s,id),p,opts);
  assert(r.ok,`place ${id}: ${r.reason}`);return r.record;
}

test('backpack and hotbar are independent fixed areas; no duplication on full bag',()=>{
  const s=C.createGame('Новая игра',30);
  assert.equal(s.inventory.length,16);
  assert.equal(s.hotbar.length,4);
  assert(C.move(s,slot(0),slot(1,'hotbar'),1));
  assert.equal(s.inventory[0].count,1);
  assert.deepEqual(s.hotbar[1],{id:'water',count:1});
  s.inventory.fill(null);
  for(let n=0;n<16;n++)assert(C.addItem(s,'baton'));
  assert.equal(C.pickup(s,'unique','water'),false);
  assert.equal(s.looted.length,0);
  assert.equal(C.pickup(s,'unique','material:iron',5),true);
  assert.equal(s.materials.iron,5);
  assert.equal(C.pickup(s,'unique','material:iron',5),false);
  assert.equal(s.materials.iron,5);
});

test('explicit ingredient choice and crafting are atomic even when full',()=>{
  const s=C.createGame();
  const planks=add(s,'planks');
  s.materials.wood=2;
  const before=JSON.stringify(s);
  assert.deepEqual(C.craft(s,'baton').missing,{wood:3});
  assert.equal(JSON.stringify(s),before);
  assert(C.craft(s,'baton',{components:[planks],preview:true}).ok);
  assert.equal(JSON.stringify(s),before);
  assert(C.craft(s,'baton',{components:[planks]}).ok);
  assert.equal(s.materials.wood,0);
  assert(!s.inventory.some(x=>x?.id==='planks'));
  s.inventory=Array.from({length:16},()=>({id:'spear',count:1}));
  s.materials.wood=10;
  assert.equal(C.craft(s,'baton').reason,'full');
  assert.equal(s.materials.wood,10);
});

test('workbench discounts cannot create resource-positive dismantling loops',()=>{
  for(const r of C.recipes){
    const costs=C.craftCost(r.id,true);
    for(const [key,n] of Object.entries(C.items[r.id].composition))assert((costs[key]??0)>=n*r.n, r.id+' '+key);
  }
  assert.equal(C.craftCost('bench',true).wood,12);
  assert.equal(C.craftCost('outpost1',true).wood,12);
});

test('linked furniture, chest and 1 outpost/level; placement declines without mutation',()=>{
  const s=C.createGame();
  const bench=add(s,'bench');
  assert.equal(C.place(s,bench,loc(s,4)).reason,'territory');
  assert.equal(s.inventory[bench.index].id,'bench');
  const flag=placed(s,'outpost1',loc(s),{name:'Северная'});
  assert.equal(C.placement(s,'outpost2',loc(s,30)).reason,'outpost_limit');
  assert.equal(C.placement(s,'bench',loc(s,0)).reason,'occupied');
  const p=placed(s,'chest',loc(s,5));
  assert.equal(p.outpost,flag.id);
  assert.equal(p.slots.length,12);
  const to={area:'chest',index:0,chest:p.id};
  assert(C.move(s,slot(0),to,1));
  assert.equal(p.slots[0].id,'water');
  assert.equal(C.dismantle(s,p.id),false);
  assert.equal(C.dismantle(s,flag.id),false);
  const bed=placed(s,'bed',loc(s,0,4));s.health=40;assert(C.rest(s,bed.id));assert.equal(s.health,75);
  C.enterLevel(s,4);
  assert.equal(C.move(s,to,slot(2)),false);
  const flag2=placed(s,'outpost1',loc(s),{name:'Вторая'});
  assert.equal(C.availableRespawns(s)[1].id,flag2.id);
  assert.equal(C.respawn(s,flag.id).level,0);
  assert.equal(s.health,100);
});

test('power-bounded drilling on unloaded levels and per-shot defense',()=>{
  const s=C.createGame();
  placed(s,'outpost1',loc(s));
  placed(s,'generator_mk2',loc(s,3));
  assert.equal(C.placement(s,'drill_gold',{...loc(s,6),resource:'stone'}).reason,'resource');
  const d=placed(s,'drill_gold',{...loc(s,6),resource:'gold'});
  const t=placed(s,'turret',loc(s,0,5));
  C.enterLevel(s,6);const garden=placed(s,'drill_iron',{...loc(s,8),resource:'iron'});
  C.tick(s,10); assert(s.materials.gold>3);assert(s.materials.iron>5);
  assert.equal(d.status,'working');assert.equal(garden.status,'working');
  C.enterLevel(s,0);const before=s.materials.electricity;
  assert.equal(C.turretShot(s,t.id,{x:2,y:0,z:5,hostile:true},{clear:false}).ok,false);
  assert.equal(C.turretShot(s,t.id,{x:2,y:0,z:5,hostile:true}).damage,26);
  assert.equal(s.materials.electricity,before-4);
  assert.equal(C.turretShot(s,t.id,{x:2,y:0,z:5,hostile:true}).reason,'cooldown');
  const generator=s.placed.find(x=>x.item==='generator_mk2');
  assert(C.setPlacedEnabled(s,generator.id,false));
  s.materials.electricity=0;C.tick(s,1);
  assert.equal(garden.status,'power');assert.equal(s.materials.electricity,0);
  assert(C.setPlacedEnabled(s,generator.id,true));C.tick(s,2);
  assert.equal(garden.status,'working');
});

test('schema validation rejects forged inventory, currency or records and reads legacy layout',()=>{
  const s=C.createGame('Тест');
  assert.equal(decodeSave(encodeSave(s)).id,s.id);
  assert.throws(()=>validateSave({...s,materials:{electricity:-1}}),/баланс/);
  assert.throws(()=>validateSave({...s,hotbar:[{id:'__proto__',count:1},null,null,null]}),/предмет/);
  assert.throws(()=>validateSave({...s,position:{x:1,y:2,z:Infinity}}),/позиция/);
  assert.throws(()=>decodeSave('{'),/JSON/);
  assert.throws(()=>decodeSave(' '.repeat(2*1024*1024+1)),/слишком/);
  const v0={...s,schemaVersion:0,inventory:[...s.inventory,...s.hotbar],hotbar:undefined};
  assert.equal(validateSave(v0).hotbar[0].id,'baton');
});

test('serialized local persistence recovers last valid backup and rejects unrelated IDs',async()=>{
  const mem=new Map();
  const storage={get length(){return mem.size;},key:i=>[...mem.keys()][i],getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v),removeItem:k=>mem.delete(k)};
  const s=C.createGame('Архив',5),db=new SaveStore({storage});
  await db.save(s);s.materials.wood=39;await db.save(s);
  const second=new SaveStore({storage});
  assert.equal((await second.list())[0].id,s.id);
  assert.equal((await second.load(s.id)).materials.wood,39);
  const key=[...mem.keys()].find(k=>k.endsWith(s.id));mem.set(key,'{"invalid"');
  assert.equal((await second.load(s.id)).materials.wood,0);
  assert.match(second.lastWarning,/резервная/);
  assert.equal(await second.load('../../etc/passwd'),null);
  await second.writeSettings({keys:{jump:'Space'},quality:'low'});assert.equal((await second.readSettings()).keys.jump,'Space');
  await second.remove(s.id);assert.equal((await second.list()).length,0);
});

test('user-selected folder paths, export/restart and rejected folder format',async()=>{
  const tree=new Map();
  const notFound=()=>Object.assign(new Error('missing'),{name:'NotFoundError'});
  function dir(path){
    return {getDirectoryHandle:async(name)=>dir(path+name+'/'),
      async getFileHandle(name,{create=false}={}){
        const p=path+name;if(!tree.has(p)&&!create)throw notFound();
        return {async getFile(){const s=tree.get(p);return {size:s.length,text:async()=>s,arrayBuffer:async()=>Uint8Array.from(s).buffer};},async createWritable(){let s;return {write:async data=>{s=data;},close:async()=>tree.set(p,s)};}};
      },
      async *values(){for(const key of tree.keys()){if(key.startsWith(path))yield {name:key.slice(path.length),kind:'file'};}},
      removeEntry:async name=>tree.delete(path+name)};
  }
  const folder=dir('selected/');
  const db=new SaveStore({storage:null,chooseDirectory:async()=>folder,currentDirectory:async()=>folder});
  assert.equal(await db.chooseFolder(),folder);
  const save=await db.create('Папка',8);
  assert(tree.has('selected/saves/'+save.id+'.json'));
  const other=new SaveStore({storage:null,currentDirectory:async()=>folder});
  assert.equal(await other.restoreFolder(),folder);
  assert.equal((await other.list())[0].level,8);
  const hash='a'.repeat(64), bytes=new Uint8Array([5,12,17]);
  assert.equal(await db.assetCache.put(hash,bytes),true);
  assert.deepEqual(await other.assetCache.get(hash),bytes);
  assert.equal(await db.cacheSize(),3);
  assert.equal(await db.assetCache.put('../../save.json',bytes),false);
  assert.equal(await new SaveStore({storage:null}).assetCache.put(hash,bytes),false);
  assert.equal(await db.clearAssetCache(),3);
  assert.equal(await db.assetCache.get(hash),null);
  assert.equal((await db.list()).length,1);
  await other.remove(save.id);
  assert.equal((await other.import(db.export(save))).name,'Папка');
});
