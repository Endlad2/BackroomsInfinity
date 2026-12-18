import {createGame, items, materials, SCHEMA_VERSION, INVENTORY_SIZE, HOTBAR_SIZE, CHEST_SIZE, ENERGY_CAPACITY, MAX_BALANCE} from '../core/index.js';

const MAX_SAVE_BYTES=2*1024*1024, PREFIX='backrooms-infinity:v1:save:', PREFS='backrooms-infinity:v1:settings', META='backrooms-infinity:v1:achievements';
const MAX_ASSET_BYTES=12*1024*1024, CACHE_LIMIT_BYTES=120*1024*1024;
const ASSET_NAME=/^[a-f0-9]{64}\.bin$/;
const assetName=(hash)=>typeof hash==='string'&&ASSET_NAME.test(hash+'.bin')?hash+'.bin':null;
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const isRecord=(x)=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const number=(x,min,max)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
const int=(x,min,max)=>Number.isInteger(x)&&number(x,min,max);
const own=(x,k)=>typeof k==='string'&&Object.hasOwn(x,k);
const assert=(q,label)=>{if(!q)throw new Error('Сохранение повреждено: '+label);};
const matchesId=(id)=>typeof id==='string'&&UUID.test(id);
const validName=(x,max=48)=>typeof x==='string'&&x.trim().length>0&&x.length<=max&&!/[\x00-\x1f\x7f]/.test(x);
const copyPos=(v)=>{assert(isRecord(v)&&['x','y','z'].every(k=>number(v[k],-1e6,1e6)),'позиция');return {x:v.x,y:v.y,z:v.z};};
const sessionStats=['health','stamina','water'];
const placeKinds=new Set(['working','power','surface','off','ready']);

function slots(input,length){
  assert(Array.isArray(input)&&input.length===length,'размер рюкзака, панели или сундука');
  return Array.from(input,(slot)=>{
    if(slot===null)return null;
    assert(isRecord(slot)&&own(items,slot.id)&&int(slot.count,1,items[slot.id].stack),'предмет в слоте');
    return {id:slot.id,count:slot.count};
  });
}
function stringList(array,max,len){
  assert(Array.isArray(array)&&array.length<=max,'список');
  assert(array.every(x=>typeof x==='string'&&x.length>0&&x.length<=len),'значение списка');
  return [...new Set(array)];
}
function migrate(v){
  if(v.schemaVersion!==0)return v;
  const before=Array.isArray(v.inventory)?v.inventory:[];
  assert(before.length<=20,'старые слоты');
  return {...v,schemaVersion:SCHEMA_VERSION,startLevel:v.startLevel??v.level,inventory:Array.from({length:16},(_,i)=>before[i]??null),
    hotbar:v.hotbar??Array.from({length:4},(_,i)=>before[i+16]??null),selected:v.selected??0,placed:v.placed??[],looted:v.looted??[],
    visited:v.visited??[v.level],materials:v.materials??{},achievements:v.achievements??[],combatUntil:v.combatUntil??0};
}

export function validateSave(value){
  assert(isRecord(value),'формат');
  const v=migrate(value);
  assert(v.schemaVersion===SCHEMA_VERSION,'версия схемы не поддерживается');
  assert(matchesId(v.id)&&validName(v.name),'имя или UUID');
  assert(int(v.level,0,30)&&int(v.startLevel,0,30),'уровень');
  assert(sessionStats.every(k=>number(v[k],0,100)),'состояние персонажа');
  assert(int(v.selected,0,HOTBAR_SIZE-1),'номер активного слота');
  assert(number(v.playSeconds,0,1e10)&&int(v.createdAt,0,864e13)&&int(v.updatedAt,v.createdAt,864e13),'время');
  assert(isRecord(v.materials)&&Object.keys(v.materials).every(k=>own(materials,k)),'неизвестный материал');
  const balances={};
  for(const name of Object.keys(materials)){
    const n=v.materials[name]??0;
    assert(number(n,0,name==='electricity'?ENERGY_CAPACITY:MAX_BALANCE),'баланс материалов');
    balances[name]=n;
  }
  assert(Array.isArray(v.placed)&&v.placed.length<=2048,'список строений');
  const ids=new Set();
  const placed=v.placed.map((p)=>{
    assert(isRecord(p)&&matchesId(p.id)&&!ids.has(p.id)&&own(items,p.item)&&!!items[p.item].place&&int(p.level,0,30),'строение');
    const d=items[p.item]; ids.add(p.id);
    assert(number(p.yaw,-1e4,1e4)&&typeof p.enabled==='boolean'&&placeKinds.has(p.status),'состояние строения');
    const row={...copyPos(p),id:p.id,item:p.item,level:p.level,yaw:p.yaw,enabled:p.enabled,status:p.status,resource:null};
    if(d.radius){
      assert(validName(p.name)&&p.radius===d.radius,'аванпост');
      row.name=p.name;row.radius=d.radius;
    }
    if(d.place==='chest')row.slots=slots(p.slots,CHEST_SIZE);
    if(p.outpost!==undefined&&p.outpost!==null){assert(matchesId(p.outpost),'ссылка на аванпост');row.outpost=p.outpost;}
    if(d.drill){assert(p.resource===d.drill.material,'месторождение');row.resource=p.resource;}
    if(d.turret&&p.nextShot!==undefined){
      assert(number(p.nextShot,0,1e10),'таймер турели');row.nextShot=p.nextShot;
    }
    return row;
  });
  const bases=new Map();
  for(const p of placed)if(p.radius){assert(!bases.has(p.level),'несколько аванпостов на уровне');bases.set(p.level,p);}
  for(const p of placed){
    const base=bases.get(p.level);
    if(items[p.item].territory)assert(base?.id===p.outpost&&Math.hypot(base.x-p.x,base.z-p.z)+(items[p.item].extent??1)/2<=base.radius&&Math.abs(base.y-p.y)<=4,'территория строения');
    else if(p.outpost)assert(base?.id===p.outpost,'территория строения');
  }
  assert(Array.isArray(v.visited)&&v.visited.length<=31&&v.visited.every(x=>int(x,0,30)),'посещённые уровни');
  return {schemaVersion:SCHEMA_VERSION,id:v.id,name:v.name.trim(),level:v.level,startLevel:v.startLevel,
    position:v.position==null?null:copyPos(v.position),health:v.health,stamina:v.stamina,water:v.water,
    inventory:slots(v.inventory,INVENTORY_SIZE),hotbar:slots(v.hotbar,HOTBAR_SIZE),selected:v.selected,materials:balances,placed,
    looted:stringList(v.looted,100_000,164),visited:[...new Set([...v.visited,v.level])],playSeconds:v.playSeconds,
    createdAt:v.createdAt,updatedAt:v.updatedAt,combatUntil:number(v.combatUntil,0,1e10)?v.combatUntil:0,
    achievements:stringList(v.achievements??[],256,80)};
}
export function decodeSave(text){
  if(typeof text!=='string'||new TextEncoder().encode(text).length>MAX_SAVE_BYTES)throw new Error('Файл сохранения слишком большой или имеет неверный формат.');
  let value;
  try{value=JSON.parse(text);}catch{throw new Error('Не удалось прочитать JSON сохранения.');}
  return validateSave(value);
}
export function encodeSave(state){return JSON.stringify(validateSave(state));}

function localAccess(){
  try{return globalThis.localStorage??null;}catch{return null;}
}
function cloneFallback(newValues={}){
  return Object.fromEntries(Object.entries(newValues).filter(([k,v])=>k.length<=80&&['string','number','boolean'].includes(typeof v)));
}
function folderDB(mode,operation){
  if(!globalThis.indexedDB)return Promise.resolve(null);
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('backrooms-infinity-handles',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('prefs');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result;
      try{
        const tx=db.transaction('prefs',mode), query=operation(tx.objectStore('prefs'));
        tx.oncomplete=()=>{db.close();resolve(query.result??null);};
        tx.onerror=()=>{db.close();reject(tx.error);};
        tx.onabort=()=>{db.close();reject(tx.error);};
      }catch(err){db.close();reject(err);}
    };
  });
}
async function readFile(folder,name){
  const f=await (await folder.getFileHandle(name)).getFile();
  if(f.size>MAX_SAVE_BYTES)throw new Error('Сохранение превышает допустимый размер.');
  return await f.text();
}
async function writeFile(folder,name,text){
  const w=await (await folder.getFileHandle(name,{create:true})).createWritable();
  try{await w.write(text);await w.close();}
  catch(err){ try{await w.abort?.();}catch{} throw err; }
}
const missing=(e)=>e?.name==='NotFoundError';
const metadata=(s)=>({id:s.id,name:s.name,level:s.level,updatedAt:s.updatedAt});
export class SaveStore{
  constructor({storage=localAccess(), chooseDirectory=null,currentDirectory=null}={}){
    this.storage=storage; this.chooseDirectory=chooseDirectory;this.currentDirectory=currentDirectory;this.folder=null;
    this.mode='local';this.volatile=!storage;this.lastWarning='';this.memory=new Map();this.writes=Promise.resolve();this.cacheWrites=Promise.resolve();
    this.assetCache={get:hash=>this.getCachedAsset(hash),put:(hash,bytes)=>this.putCachedAsset(hash,bytes)};
  }
  async setFolder(handle,{remember=true}={}){
    if(!handle)return null;
    const get=(name)=>handle.getDirectoryHandle(name,{create:true});
    await Promise.all(['saves','assets-cache','levels'].map(get));
    this.folder=handle;this.mode='folder';
    if(remember)try{await folderDB('readwrite',s=>s.put(handle,'current'));}catch{}
    return handle;
  }
  async chooseFolder(){
    try{
      const handle=this.chooseDirectory?await this.chooseDirectory():await globalThis.showDirectoryPicker?.({id:'backrooms-infinity',mode:'readwrite'});
      return await this.setFolder(handle);
    }catch(error){if(error?.name==='AbortError'||error?.name==='NotAllowedError'){this.lastWarning='Папка не выбрана. Сохранения остаются в текущем хранилище.';return null;}throw error;}
  }
  async restoreFolder({request=false}={}){
    try{
      const handle=this.currentDirectory?await this.currentDirectory():await folderDB('readonly',s=>s.get('current'));
      if(!handle)return null;
      const options={mode:'readwrite'};
      if(handle.queryPermission&&await handle.queryPermission(options)!=='granted'){
        if(!request||!handle.requestPermission||await handle.requestPermission(options)!=='granted')return null;
      }
      return await this.setFolder(handle,{remember:false});
    }catch{this.lastWarning='Нет доступа к выбранной папке. Проверьте разрешение на запись.';return null;}
  }
  async _folder(){return this.folder?.getDirectoryHandle('saves',{create:true});}
  _get(key){return this.storage?this.storage.getItem(key):this.memory.get(key)??null;}
  _set(key,text){
    try{if(this.storage)this.storage.setItem(key,text);else this.memory.set(key,text);}
    catch{throw new Error('Хранилище переполнено или недоступно. Экспортируйте сохранения перед очисткой.');}
  }
  _delete(key){if(this.storage)this.storage.removeItem(key);else this.memory.delete(key);}
  async list(){
    const folder=await this._folder(),ids=new Set();
    if(folder){
      const it=folder.values?.()??folder.entries?.();
      if(!it)throw new Error('Не удалось открыть список сохранений.');
      for await(const entry of it){ const name=typeof entry==='string'?entry:entry.name??entry[0]; const id=name?.replace(/(?:\.bak)?\.json$/,'');if(id!==name&&matchesId(id))ids.add(id); }
    }else{
      const keys=this.storage?Array.from({length:this.storage.length},(_,i)=>this.storage.key(i)):[...this.memory.keys()];
      for(const key of keys){
        if(!key?.startsWith(PREFIX))continue;
        const id=key.slice(PREFIX.length).replace(/:backup$/,'');
        if(matchesId(id))ids.add(id);
      }
    }
    const result=[];
    for(const id of ids){try{const s=await this.load(id);if(s)result.push(metadata(s));}catch{this.lastWarning='Некоторые файлы сохранений повреждены.';}}
    return result.sort((a,b)=>b.updatedAt-a.updatedAt);
  }
  async load(id){
    if(!matchesId(id))return null;
    const folder=await this._folder();
    let error=null;
    const read=async(backup)=>(folder?await readFile(folder,id+(backup?'.bak':'')+'.json'):this._get(PREFIX+id+(backup?':backup':'')));
    for(const backup of [false,true]){
      try{
        const text=await read(backup);
        if(text===null)continue;
        const s=decodeSave(text);
        if(s.id!==id)throw new Error('UUID не совпадает с именем файла.');
        if(backup)this.lastWarning='Восстановлена резервная копия сохранения.';
        return s;
      }catch(err){if(!missing(err))error??=err;}
    }
    if(error)throw error;
    return null;
  }
  save(state){
    const snapshot=validateSave(state);
    snapshot.updatedAt=Math.max(snapshot.createdAt,Date.now());
    state.updatedAt=snapshot.updatedAt;
    const text=encodeSave(snapshot);
    if(new TextEncoder().encode(text).length>MAX_SAVE_BYTES)return Promise.reject(new Error('Файл сохранения слишком большой.'));
    const job=async()=>{
      const folder=await this._folder(),id=snapshot.id;
      let previous=null;
      try{
        previous=folder?await readFile(folder,id+'.json'):this._get(PREFIX+id);
        if(previous&&decodeSave(previous).id!==id)previous=null;
      }catch{previous=null;}
      if(folder){
        if(previous)await writeFile(folder,id+'.bak.json',previous);
        await writeFile(folder,id+'.json',text);
      }else{
        if(previous)this._set(PREFIX+id+':backup',previous);
        this._set(PREFIX+id,text);
      }
      return metadata(snapshot);
    };
    const pending=this.writes.then(job);
    this.writes=pending.catch(()=>{});
    return pending;
  }
  async remove(id){
    if(!matchesId(id))return false;
    await this.writes;
    const f=await this._folder();
    if(f){ for(const name of [id+'.json',id+'.bak.json'])try{await f.removeEntry(name);}catch(e){if(!missing(e))throw e;} }
    else{this._delete(PREFIX+id);this._delete(PREFIX+id+':backup');}
    return true;
  }
  export(state){return encodeSave(state);}
  async import(text){const state=decodeSave(text);await this.save(state);return state;}
  async create(name,level){const state=createGame(name,level);await this.save(state);return state;}
  async readSettings(){
    try{const x=this.folder?await readFile(this.folder,'settings.json'):this._get(PREFS); const value=x?JSON.parse(x):{};return isRecord(value)?value:{};}catch{return {};}
  }
  async writeSettings(value){
    const x=isRecord(value)?value:{};
    const safe=Object.fromEntries(Object.entries(x).filter(([k,v])=>k.length<=80&&v!==undefined&&(
      !isRecord(v)||['bindings','keys','controls','graphics','volume','volumes','audio','quality'].includes(k)
    )).map(([k,v])=>[k,isRecord(v)?cloneFallback(v):v]));
    const text=JSON.stringify(safe);
    if(text.length>32_000)throw new Error('Файл настроек слишком большой.');
    if(this.folder)await writeFile(this.folder,'settings.json',text);else this._set(PREFS,text);
  }
  async _cache(){return this.folder?.getDirectoryHandle('assets-cache',{create:true});}
  async getCachedAsset(hash){
    const name=assetName(hash);if(!name||!this.folder)return null;
    try{
      const folder=await this._cache();
      const f=await (await folder.getFileHandle(name)).getFile();
      return f.size>0&&f.size<=MAX_ASSET_BYTES?new Uint8Array(await f.arrayBuffer()):null;
    } catch {return null;}
  }
  async _cacheFiles(folder,skip){
    const out=[];
    const values=folder.values?.()??folder.entries?.()??[];
    for await(const entry of values){
      const name=entry?.name??entry?.[0];
      if(name===skip||!ASSET_NAME.test(name??''))continue;
      try{
        const f=await (await folder.getFileHandle(name)).getFile();
        out.push({name,size:f.size,t:f.lastModified??0});
      }catch{}
    }
    return out;
  }
  putCachedAsset(hash,bytes){
    const name=assetName(hash),handle=this.folder;
    if(!name||!handle||!(bytes instanceof Uint8Array)||!bytes.byteLength||bytes.byteLength>MAX_ASSET_BYTES)return Promise.resolve(false);
    const job=async()=>{
      if(handle!==this.folder)return false;
      const folder=await this._cache(),files=await this._cacheFiles(folder,name);
      let total=bytes.byteLength+files.reduce((sum,f)=>sum+f.size,0);
      for(const row of files.sort((a,b)=>a.t-b.t)){
        if(total<=CACHE_LIMIT_BYTES)break;
        await folder.removeEntry(row.name);total-=row.size;
      }
      await writeFile(folder,name,bytes);
      return true;
    };
    const pending=this.cacheWrites.then(job);
    this.cacheWrites=pending.catch(()=>{});
    return pending;
  }
  async cacheSize(){
    const folder=await this._cache();
    if(!folder)return 0;
    return (await this._cacheFiles(folder)).reduce((n,x)=>n+x.size,0);
  }
  async clearAssetCache(){
    await this.cacheWrites;
    const folder=await this._cache();
    if(!folder)return 0;
    let cleared=0;
    for(const f of await this._cacheFiles(folder)){await folder.removeEntry(f.name);cleared+=f.size;}
    return cleared;
  }
  async readAchievements(){
    try{const x=this.folder?await readFile(this.folder,'achievements.json'):this._get(META); return x?stringList(JSON.parse(x),256,80):[];}catch{return [];}
  }
  async writeAchievements(list){
    const text=JSON.stringify(stringList(list,256,80));
    if(this.folder)await writeFile(this.folder,'achievements.json',text);else this._set(META,text);
  }
}
