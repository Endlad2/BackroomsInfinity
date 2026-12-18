import { unzipSync, strFromU8 } from 'fflate';
import catalogData from '../../content/levels/catalog.json';

export const catalog = Object.freeze(catalogData.map(Object.freeze));
const root = import.meta.env?.BASE_URL ?? './';
const levels = 'levels/';
const MAX_PACKAGE = 12 * 1024 ** 2;
const MAX_INFLATED = 36 * 1024 ** 2;
const NAME = /^[a-z][a-z0-9_]{0,80}$/;
const ID = /^[a-zA-Z0-9_-]{1,120}$/;
const FILE = /^assets\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.[a-z0-9]+$/;
const QUALITY = new Set(['low', 'medium', 'high', 'ultra']);
const KINDS = new Set(['floor', 'wall', 'ceiling', 'prop', 'light', 'loot', 'exit', 'enemy', 'resource', 'hazard', 'base']);
const SVG_NS = '';
const MIME = Object.freeze({png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', webp:'image/webp', glb:'model/gltf-binary', wav:'audio/wav', ogg:'audio/ogg', mp3:'audio/mpeg'});
const events = new Map([['levelEnter', new Set(['showLevelNotice'])]]);

function demand(ok, why) { if (!ok) throw new Error(why); }
function elements(el, name) { return [...el.children].filter(x => x.localName === name); }
function one(el, name) { const found = elements(el, name); demand(found.length === 1, `Ожидался один узел <${name}>`); return found[0]; }
function attr(el,key) { return el.getAttribute(key); }
function number(el,key,fallback) {
  const v=attr(el,key);
  if (v === null && fallback !== undefined) return fallback;
  demand(v !== null && v.trim() !== '' && /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(v), `Некорректное число: ${key}`);
  const n=Number(v);
  demand(Number.isFinite(n) && Math.abs(n)<100_000, `Число вне диапазона: ${key}`);
  return n;
}
function color(el,key, fallback) {
  const v = attr(el,key) ?? fallback;
  demand(typeof v==='string' && /^#[0-9a-f]{6}$/i.test(v), `Некорректный цвет: ${key}`);
  return v;
}
async function bounded(response,max) {
  demand(response.ok,`HTTP ${response.status}`);
  demand(Number(response.headers.get('content-length') ?? 0)<=max,'Файл превышает лимит');
  if (!response.body) {
    const data=new Uint8Array(await response.arrayBuffer());
    demand(data.byteLength<=max,'Файл превышает лимит'); return data;
  }
  const chunks=[]; let size=0;
  const reader=response.body.getReader();
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if(done) break;
      size+=value.byteLength; demand(size<=max,'Файл превышает лимит');
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(()=>{}); reader.releaseLock(); }
  const data=new Uint8Array(size);
  let offset=0;
  for(const x of chunks) { data.set(x,offset); offset+=x.byteLength; }
  return data;
}
async function digest(bytes) {
  if (!globalThis.crypto?.subtle) throw new Error('Для проверки пакетов нужен защищённый контекст (HTTPS или localhost).');
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(x=>x.toString(16).padStart(2,'0')).join('');
}
function filename(name) { return name==='assets.json' || name==='level.xml' || FILE.test(name); }
function unpack(bytes) {
  demand(bytes.length<=MAX_PACKAGE,'ZIP превышает лимит');
  let size=0;
  const seen=new Set();
  return unzipSync(bytes,{filter(record) {
    const name=record.name;
    demand(filename(name) && !seen.has(name),'Небезопасный или повторяющийся путь в ZIP');
    seen.add(name);
    demand(seen.size<=256,'Слишком много файлов в ZIP');
    demand(Number.isSafeInteger(record.originalSize) && record.originalSize>=0,'Некорректный размер ZIP');
    size+=record.originalSize;
    demand(size<=MAX_INFLATED && record.originalSize<=MAX_PACKAGE,'Слишком большой распакованный ZIP');
    return true;
  }});
}
function descriptor(d, files) {
  demand(d && typeof d==='object' && !Array.isArray(d),'Некорректный описатель ассета');
  if(d.type==='file') demand(typeof d.path==='string' && FILE.test(d.path) && Object.hasOwn(files,d.path),'Файл ассета отсутствует');
  else if(d.type==='url') {
    const builtin = typeof d.url==='string' && d.url.startsWith('./') && FILE.test(d.url.slice(2));
    if (!builtin) {
      const url=new URL(d.url);
      demand(url.protocol==='https:' && !url.username && !url.password && !url.hash,'Разрешены только чистые HTTPS URL или опубликованные assets');
    }
    demand(typeof d.hash==='string' && /^[a-f0-9]{64}$/.test(d.hash) && Number.isSafeInteger(d.size) && d.size>0 && d.size<=MAX_PACKAGE,'Внешний ассет должен иметь размер и SHA-256');
  } else throw new Error('Неизвестный тип ассета');
}
function dictionary(raw,files) {
  demand(raw && typeof raw==='object' && !Array.isArray(raw),'Словарь ассетов отсутствует');
  for(const [key,value] of Object.entries(raw)) {
    demand(NAME.test(key) && value && typeof value==='object' && !Array.isArray(value),'Некорректное имя ассета');
    if(Object.hasOwn(value,'type')) descriptor(value,files);
    else {
      demand(value.low?.type==='file','Low-вариант должен быть в ZIP');
      for(const [q,d] of Object.entries(value)) { demand(QUALITY.has(q),'Неизвестное качество'); descriptor(d,files); }
    }
  }
  return raw;
}
function ref(el,key,assets) {
  const raw=attr(el,key); if(raw===null) return undefined;
  const name=/^%([a-z][a-z0-9_]{0,80})%$/.exec(raw)?.[1];
  demand(name && Object.hasOwn(assets,name),`Ассет не найден: ${raw}`);
  return name;
}
function referenceList(value) {
  return Object.values(value).flatMap(d=>Object.hasOwn(d,'type')?[d]:Object.values(d)).filter(d=>d.type==='file').map(d=>d.path);
}
function getAsset(assets,files,quality,key, assetCache) {
  const spec = Object.hasOwn(assets,key) ? assets[key] : undefined;
  demand(spec,`Неизвестный ассет ${key}`);
  const low=spec.type?spec:spec.low;
  const selected=spec.type?spec:(spec[quality] ?? low);
  const local=(d)=> {
    const bytes=files[d.path];
    const ext=d.path.split('.').at(-1);
    return new Blob([bytes],{type:MIME[ext]??'application/octet-stream'});
  };
  if(selected.type==='file') return Promise.resolve(local(selected));
  const remote=async()=>{
    const url = selected.url.startsWith('./') ? new URL(selected.url.slice(2), new URL(root,document.baseURI)) : new URL(selected.url);
    const ext=url.pathname.split('.').at(-1);
    try {
      let bytes=await assetCache?.get?.(selected.hash);
      if (!(bytes instanceof Uint8Array) || bytes.byteLength!==selected.size || await digest(bytes)!==selected.hash) {
        bytes=await bounded(await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(6000),redirect:'error'}),selected.size);
        demand(bytes.byteLength===selected.size && await digest(bytes)===selected.hash,'Контрольная сумма ассета не совпадает');
        try { await assetCache?.put?.(selected.hash,bytes); } catch { /* Optional cache. */ }
      }
      return new Blob([bytes], {type:MIME[ext]??'application/octet-stream'});
    } catch (e) { if (low.type==='file') return local(low); throw e; }
  };
  return remote();
}
export async function decodeLevel(bytes,id,quality='low',assetCache) {
  demand(Number.isInteger(id) && catalog[id]?.id===id,'Неизвестный уровень');
  demand(QUALITY.has(quality),'Неизвестное качество');
  const files=unpack(bytes);
  demand(Object.hasOwn(files,'level.xml') && Object.hasOwn(files,'assets.json'),'Отсутствует XML или манифест');
  const manifest=JSON.parse(strFromU8(files['assets.json']));
  demand(manifest.schemaVersion===1 && manifest.level===id && manifest.version===1 && Array.isArray(manifest.files),'Несовместимый манифест');
  const unique=new Set();
  await Promise.all(manifest.files.map(async ({path,size,hash,credit})=>{
    demand(typeof path==='string' && (path==='level.xml'||FILE.test(path)) && !unique.has(path) && Object.hasOwn(files,path),'Некорректный путь манифеста');
    unique.add(path);
    demand(credit && typeof credit.license==='string' && typeof credit.author==='string','Ассету не хватает атрибуции');
    demand(files[path].length===size && await digest(files[path])===hash,`Повреждён файл ${path}`);
  }));
  demand(Object.keys(files).length===unique.size+1 && unique.has('level.xml'),'В ZIP есть файлы вне манифеста');
  const xml=strFromU8(files['level.xml']);
  demand(!/<\s*!\s*(?:doctype|entity)\b/i.test(xml),'DTD / ENTITY запрещены');
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  const level=doc.documentElement;
  demand(level.localName==='level' && (level.namespaceURI??'')===SVG_NS && !doc.querySelector('parsererror'),'Некорректный XML');
  demand(number(level,'id')===id && number(level,'schemaVersion')===1 && number(level,'version')===1,'Несовместимый XML уровня');
  demand(level.firstElementChild?.localName==='assets','<assets> должен идти первым');
  const assets=dictionary(JSON.parse(one(level,'assets').textContent),files);
  const listedAssets=Object.keys(files).filter(k=>FILE.test(k));
  demand(referenceList(assets).length>0 && listedAssets.every(path=>referenceList(assets).includes(path)),'Файл ZIP не описан в словаре');
  const env=one(level,'environment');
  const spawnNode=elements(one(level,'spawns'),'spawn').find(e=>attr(e,'id')==='start');
  demand(spawnNode,'Нет стартовой точки');
  const spawn={x:number(spawnNode,'x'),y:number(spawnNode,'y'),z:number(spawnNode,'z')};
  if(attr(spawnNode,'yaw')!==null)spawn.yaw=number(spawnNode,'yaw');
  const forms=new Set(['box','cylinder','cone','sphere','plane','torus']);
  const surfaceStyles=new Set(['water','grass','glass','neon','metal','stone','sand','star']);
  const seen=new Set();
  function identifier(node) {
    const x=attr(node,'id'); demand(ID.test(x??'') && !seen.has(x),`Неверный или повторяющийся ID: ${x}`); seen.add(x); return x;
  }
  const chunkSize=number(level,'chunkSize'); demand(chunkSize>=4 && chunkSize<=64,'Некорректный размер чанка');
  const node=one(level,'chunks');
  const chunkNodes=elements(node,'chunk');
  demand(chunkNodes.length>=1&&chunkNodes.length<=1024,'Некорректное число чанков');
  const chunks=chunkNodes.map(chunk=>{
    const cx=number(chunk,'x'), cy=number(chunk,'y',0), cz=number(chunk,'z'); const cid=identifier(chunk);
    const objects=elements(one(chunk,'objects'),'object').map(obj=>{
      const id=identifier(obj), kind=attr(obj,'kind');
      demand(KINDS.has(kind),'Неизвестный вид объекта');
      const x=number(obj,'x'), y=number(obj,'y'), z=number(obj,'z');
      const w=number(obj,'w'), h=number(obj,'h'), d=number(obj,'d');
      demand(w>0 && h>0 && d>0 && Math.max(w,h,d)<=128,'Некорректная геометрия');
      demand(Math.abs(x)<=chunkSize/2+0.001 && Math.abs(z)<=chunkSize/2+0.001,'Центр объекта вне чанка');
      const target=kind==='exit'?number(obj,'target'):undefined;
      demand(target===undefined || Number.isInteger(target)&&catalog[target],'Переход ведёт в неизвестный уровень');
      const rawSolid=attr(obj,'solid');
      const severity=number(obj,'severity',0);
      demand(rawSolid===null || rawSolid==='true' || rawSolid==='false','Некорректный признак столкновения');
      const form=attr(obj,'form')??'box';
      const surfaceStyle=attr(obj,'surfaceStyle');
      const opacity=number(obj,'opacity',1), repeatX=number(obj,'repeatX',1), repeatY=number(obj,'repeatY',1);
      demand(forms.has(form)&&(!surfaceStyle||surfaceStyles.has(surfaceStyle)),'Неизвестный материал или форма');
      demand(opacity>=0&&opacity<=1&&repeatX>0&&repeatX<=64&&repeatY>0&&repeatY<=64,'Некорректные параметры материала');
      return {id,kind,x:cx+x,y:cy+y,z:cz+z,w,h,d,target,form,surfaceStyle,opacity,repeatX,repeatY,color:color(obj,'color','#ffffff'),
        solid:rawSolid===null ? undefined : rawSolid==='true',
        model:ref(obj,'model',assets),texture:ref(obj,'texture',assets),sound:ref(obj,'sound',assets),
        surface:attr(obj,'surface')??undefined,item:attr(obj,'item')??undefined,resource:attr(obj,'resource')??undefined,
        label:attr(obj,'label')??undefined,rotationX:number(obj,'rotationX',0),rotationY:number(obj,'rotationY',0),rotationZ:number(obj,'rotationZ',0),intensity:number(obj,'intensity',1),
        severity,damage:kind==='hazard'?severity:undefined,behavior:attr(obj,'behavior')??undefined,
        interactive:attr(obj,'interactive')==='true'};
    });
    demand(objects.length<=2048,'Слишком много объектов в чанке');
    return {id:cid,x:cx,y:cy,z:cz,objects};
  });
  const commands=elements(one(level,'scripts'),'script').map(s=>{
    const id=identifier(s),event=attr(s,'event'),action=attr(s,'action');
    demand(events.get(event)?.has(action),'Неизвестное событие уровня');
    return {id,event,action};
  });
  const entry=catalog[id];
  const promises = new Map();
  return {id,title:entry.title,description:entry.description,source:entry.source,chunkSize,
    sky:color(env,'sky','#303030'),fog:color(env,'fog','#303030'),fogNear:number(env,'fogNear'),fogFar:number(env,'fogFar'),
    ambient:number(env,'ambient'),ambientAsset:ref(env,'audio',assets),lightColor:color(env,'lightColor','#ffffff'),
    ambientColor:color(env,'ambientColor','#fff0d6'), exposure:number(env,'exposure',1),
    horizon:attr(env,'horizon')===null?null:color(env,'horizon','#889bbb'),
    zenith:attr(env,'zenith')===null?null:color(env,'zenith','#243348'),
    sunIntensity:number(env,'sunIntensity',0),sunColor:color(env,'sunColor','#fff2dd'),
    flashlight:attr(env,'flashlight')!=='false',
    spawn,chunks,assets,commands,
    assetBlob(key) { if (!promises.has(key)) promises.set(key,getAsset(assets,files,quality,key,assetCache)); return promises.get(key); },
  };
}

export async function loadLevel(id,quality='low',options={}) {
  try {
    demand(Number.isInteger(id)&&catalog[id]?.id===id,'Неизвестный уровень');
    const filename=`level-${String(id).padStart(2,'0')}.zip`;
    const pack=await bounded(await fetch(`${root}${levels}${filename}`,{signal:options.signal}), MAX_PACKAGE);
    return await decodeLevel(pack,id,quality,options.cache);
  } catch(e) { throw new Error(`Уровень ${id}: ${e.message}`,{cause:e}); }
}
