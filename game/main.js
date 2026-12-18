import {Stage} from './render/scene.js';
import {controls,defaults} from './input/input.js';
import {catalog,loadLevel} from './levels/index.js';
import * as C from './core/index.js';
import {buildCollision,stepMotion,targetObject,spawnHeading} from './core/physics.js';
import {SaveStore} from './save/index.js';
import {createInterface} from './ui/interface.js';
import {PeerLobby,WorldClient} from './network/index.js';
import {NativeLobby} from './network/native.js';
import {isNative, chooseSaveDirectory, currentSaveDirectory, quitNative} from '../clients/native.js';

const canvas=document.querySelector('#world');
const store=new SaveStore(isNative()?{chooseDirectory:chooseSaveDirectory,currentDirectory:currentSaveDirectory}:{});
let options={quality:'medium',volume:.45,sensitivity:1,vhs:true,backend:'auto',binds:defaults};
try{options={...options,...JSON.parse(localStorage.getItem('bi-settings')??'{}')};}catch{}
const session={state:null,level:null,actor:null,objects:[],mobs:[],collision:()=>[],stage:null,bin:null,busy:false,play:false,
  aim:null,held:null,mapTime:0,net:null,netMode:null,remote:[],chat:[],yaw:0,pitch:0,jump:false,flashlight:true,placed:null,lastUi:0,lastNetwork:0,lastSaved:0,lastFocus:0};
let ambient=null,ambientUrl=null;
const clamp=(v,l,h)=>Math.max(l,Math.min(v,h));
const playing=()=>ui.overlay==='hud';
const itemName=(id)=>C.items[id]?.title??C.items[id]?.name??C.materials[id]?.name??id;
const display=(e)=>ui.notify(e instanceof Error?e.message:String(e));
const save=async()=>{
  if(!session.state||session.netMode)return;
  syncPosition();
  try{await store.save(session.state);}
  catch(e){display(e);}
};
function syncPosition(){
  if(!session.state||!session.actor||session.busy)return;
  const {x,y,z}=session.actor;session.state.position={x,y,z};
}
const getQuality=()=>['low','medium','high','ultra'].includes(options.quality)?options.quality:'medium';
const soundVolume=()=>clamp(Number(options.volume??.45)*Number(options.music??.55)/(Number(options.volume)>1?100:1),0,1);
async function startAmbient(level){
  const wanted=level.ambientAsset;
  if(ambient){ambient.pause();ambient.src='';ambient=null;}
  if(ambientUrl){URL.revokeObjectURL(ambientUrl);ambientUrl=null;}
  if(!wanted)return;
  try{
    const blob=await level.assetBlob(wanted);
    if(session.level!==level||!session.play)return;
    ambientUrl=URL.createObjectURL(blob);ambient=new Audio(ambientUrl);
    ambient.volume=soundVolume()*.65;ambient.loop=true;void ambient.play().catch(()=>{});
  }catch{}
}
const input=controls(canvas,{enabled:()=>session.play&&!session.busy&&playing()&&session.state?.health>0,
  onAction:action,onPause:()=>{if(session.play)pause()},settings:()=>options});
const ui=createInterface({
  root:document.querySelector('#ui'),catalog,store,initialSettings:options,lanAvailable:isNative(),onQuit:isNative()?quitNative:undefined,onInput:(a,active)=>input.mobile(a,active),
  onStart(state){return open(state);},
  async onExit(){
    await save();session.play=false;session.busy=false;session.level=null;session.state=null;
    input.release();ambient?.pause();
    if(ambientUrl){URL.revokeObjectURL(ambientUrl);ambientUrl=null;ambient=null;}
    closeNetwork();document.body.classList.remove('in-game');ui.home();
  },
  onResume(){if(session.play){ui.hud(session.state,hud());canvas.focus({preventScroll:true});void ambient?.play().catch(()=>{});}},
  onSettings(value){void changeSettings(value).catch(display);},
  onNetwork(config){return startNetwork(config);},
  onPlace(slot){beginPlacement(slot);},
  onAbortPlacement(){session.placed=null;},
  onUse(slot){useSlot(slot);},
  onSave:save, onState:()=>{if(!session.net)void save();},
  onWorldOperation:(type,payload)=>{if(session.netMode==='world')session.net?.action(type,payload);},
  onWorldClans:()=>session.net?.clans(),
  onRespawn(id){void revive(id).catch(display);},
});
ui.setSettings?.(options);
let needsStorageIntro=false;
try { needsStorageIntro=!localStorage.getItem('bi:storage-intro'); } catch {}
if(needsStorageIntro)ui.storage(ui.home,true);else ui.home();
store.restoreFolder().then(folder=>{
  if(folder&&needsStorageIntro&&ui.overlay==='storage'){
    try{localStorage.setItem('bi:storage-intro','seen');}catch{}
    ui.home();
  }
}).catch(()=>{});
document.getElementById('ui').addEventListener('bi:overlay',event=>{
  if(event.detail!=='hud')input.release();
  if(['pause','inventory'].includes(event.detail)&&!session.net)ambient?.pause();
});
canvas.addEventListener('webglcontextlost',event=>{
  event.preventDefault();if(session.play){pause();display('Графический контекст потерян. Сохраните игру и перезапустите вкладку.');}
});
function closeNetwork(){
  const network=session.net;session.net=null;session.netMode=null;session.remote=[];session.chat=[];
  network?.close();
}
async function startNetwork(config){
  if(!config?.mode)throw new Error('Выберите режим игры');
  closeNetwork();
  const mode=String(config.mode).toLowerCase();
  const world=mode==='world',lan=['lan','local','quic'].includes(mode);
  if(lan&&!isNative())throw new Error('Локальный QUIC доступен только в приложении');
  const net=world?new WorldClient():lan?new NativeLobby():new PeerLobby();
  session.net=net;session.netMode=world?'world':lan?'lan':'p2p';
  let snapshot={players:[],level:Number(config.level)||0,code:config.code}; net.lobbyState=snapshot;
  let worldState=null;
  net.addEventListener('lobby',e=>{if(session.net!==net)return;snapshot={...e.detail,...(net.invitationInfo??{})};net.lobbyState=snapshot;});
  net.addEventListener('chat',e=>{if(session.net!==net)return;session.chat.push(e.detail);if(session.chat.length>100)session.chat.shift();if(session.play) ui.notify(`${e.detail.name}: ${e.detail.text}`);});
  net.addEventListener('players',e=>{if(session.net===net)session.remote=e.detail??[];});
  net.addEventListener('start',e=>{
    if(session.net!==net)return;
    const desc=e.detail??{};
    if(world&&session.state){
      void enter(Number(desc.level)||0,desc.spawn??null).catch(display);
      return;
    }
    const state=C.createGame(config.name??'Исследователь',Number(desc.level)||0);
    if(world&&worldState)applyWorld(state,worldState);
    state.position=desc.spawn??state.position;
    void open(state).catch(display);
  });
  net.addEventListener('travel',e=>{if(session.net===net&&session.play)void enter(e.detail.level).catch(display);});
  const applyWorld=(target,patch)=>{
    for(const k of ['inventory','hotbar','materials','health','water','stamina','playSeconds','visited','clan']){
      if(patch[k]!==undefined)target[k]=patch[k];
    }
    if(Array.isArray(patch.placed)){
      target.placed=target.placed.filter(o=>o.level!==target.level).concat(patch.placed);
      if(session.level)rebuildCollision();
    }
  };
  if(world){
    net.addEventListener('entities',e=>{
      if(session.net!==net||!session.play||!Array.isArray(e.detail))return;
      for(const row of e.detail){
        let mob=session.mobs.find(o=>o.id===row.id);
        if(mob){Object.assign(mob,{x:row.x,y:row.y,z:row.z,hp:row.hp});}
      }
    });
    net.addEventListener('clans',e=>{if(session.net===net)ui.world?.(e.detail,net.id);});
    net.addEventListener('state',e=>{worldState=e.detail;if(session.net===net&&session.state){applyWorld(session.state,worldState);ui.refreshInventory?.(session.state);}});
  }else{
    net.addEventListener('action-request',e=>{
      const d=e.detail, s=session.state;
      const o=session.objects.find(o=>o.kind==='loot'&&o.id===d.payload?.id);
      const who=d.id===net.selfId?session.actor:net.players.get(d.id)?.pose;
      if(d.type!=='pickup'||!s||d.level!==s.level||!o||!who||Math.hypot(who.x-o.x,who.z-o.z)>3.4||getLoot().has(o.id))return;
      net.commitAction('pickup',{id:o.id,by:d.id,level:s.level});
    });
  }
  net.addEventListener('action',e=>{
    if(session.net!==net||!session.play||!session.state)return;
    const data=e.detail??{};
    const payload=data.payload??data;
    if(data.type==='clan-invite'){ui.worldInvite?.(data);return;}
    if((world?data.type==='picked-up':(data.type??data.action)==='pickup') && Number(payload.level??data.level??session.state.level)===session.state.level){
      const o=session.objects.find(o=>o.kind==='loot'&&o.id===payload.id);
      if(o){
        if(!world&&payload.by===net.selfId){
          if(C.pickup(session.state,o.id,o.item??'scrap',o.count??1))ui.notify(`Получено: ${itemName(o.item??'scrap')}`);
        }else{
          const loot=session.state.level+':'+o.id;
          if(!session.state.looted.includes(loot))session.state.looted.push(loot);
        }
        session.lastFocus=0;
      }
    }
  });
  net.addEventListener('error',e=>{if(session.net===net)display(e.detail?.message??'Ошибка подключения');});
  net.addEventListener('close',()=>{if(session.net!==net)return;session.remote=[];display('Сетевое соединение закрыто');if(session.play)pause();});
  if(world){
    const url=(config.url??'').trim();
    if(!url)throw new Error('Укажите адрес запущенного сервера World');
    const key='bi-world:'+url;
    let token=null;try{token=localStorage.getItem(key);}catch{}
    net.addEventListener('identity',e=>{try{localStorage.setItem(key,e.detail.token);}catch{}});
    await net.connect({url,name:config.name,token});
  }else if(config.role==='host'){
    const invitation=await net.host({...config,level:Number(config.level)||0});
    if(lan&&invitation&&session.net===net){
      const host=invitation.addresses?.[0];
      net.invitationInfo={address:host?(host.includes(':')?'['+host+']':host)+':'+invitation.port:undefined,invitation:invitation.invitation,code:undefined};
      net.lobbyState={...snapshot,...net.invitationInfo};
    }
  }else await net.join({...config,level:Number(config.level)||0});
  return world?null:net;
}
async function ensureStage(){
  if(session.stage)return;
  session.stage=await Stage.create(canvas,{quality:getQuality(),antialias:options.antialias,distance:options.distance,shadows:options.shadows,forceWebGL:options.backend==='webgl'||new URLSearchParams(location.search).has('webgl')});
  ui.setBackend(session.stage.backend);
  document.documentElement.dataset.renderer=session.stage.backend;
}
async function open(state){
  if(session.busy)return;
  if(!state||!Number.isInteger(Number(state.level)))throw new Error('Нет выбранного сохранения');
  session.state=state;
  await enter(Number(state.level),state.position);
}
const around=(o)=>o&&session.actor&&Math.hypot(o.x-session.actor.x,o.z-session.actor.z)<3.1;
function placedObjects(){
  return session.state.placed.filter(o=>o.level===session.state.level).map(p=>{
    const d=C.items[p.item];const flag=d?.place==='outpost',turret=!!d?.turret,bed=d?.place==='bed',wall=d?.place==='barrier';
    const height=flag?2.1:bed?.45:wall?2.4:turret?1.06:.92;
    return {id:'placed:'+p.id,record:p,kind:'placed',x:p.x,y:p.y+height/2,z:p.z,w:flag?.36:bed?1.1:wall?2.2:.88,h:height,d:bed?2.0:wall?.25:.86,yaw:p.yaw,color:flag?0xc7a13f:turret?0xa86139:bed?0x5c5145:0x75634a,solid:!flag};
  });
}
function positiveColor(value,good){return value&&good?0x53b487:0xbb4e40}
function rebuildCollision(){session.collision=buildCollision([...session.objects,...placedObjects()]);}
async function enter(id,locationOverride=null){
  session.busy=true;input.release();ui.notify(`Загружается уровень ${id}…`);
  try{
    await ensureStage();
    const level=await loadLevel(id,getQuality(),{cache:store.assetCache});
    await session.stage.prepare(level);
    session.level=level;session.objects=level.chunks.flatMap(c=>c.objects);
    session.mobs=session.objects.filter(o=>o.kind==='enemy').map(o=>({...o,hp:36,homeX:o.x,homeZ:o.z,hitAt:0,phase:(o.x*5+o.z)%6}));
    C.enterLevel(session.state,id,locationOverride);
    const origin=locationOverride??level.spawn;
    session.actor={x:origin.x,y:origin.y,z:origin.z,vy:0,grounded:false,crouch:false};
    session.jump=false;session.yaw=0;session.pitch=0;session.placed=null;session.flashlight=level.flashlight;
    session.lastFocus=0;rebuildCollision();
    session.yaw=!locationOverride&&Number.isFinite(level.spawn.yaw)?level.spawn.yaw:spawnHeading(origin,session.collision,session.yaw);
    session.play=true;document.body.classList.add('in-game');
    document.documentElement.dataset.level=String(id);
    ui.hud(session.state,hud());
    canvas.focus({preventScroll:true});
    void startAmbient(level);
    ui.notify(level.title);
  }finally{session.busy=false;}
}
async function changeSettings(v){
  const oldQuality=getQuality(),oldBackend=options.backend;
  options={...options,...v};
  try{localStorage.setItem('bi-settings',JSON.stringify(options));}catch{}
  session.stage?.renderSettings({...options,quality:getQuality()});
  document.documentElement.classList.toggle('no-vhs',options.vhs===false);
  if(ambient)ambient.volume=soundVolume()*.65;
  if(session.stage&&oldBackend!==options.backend)ui.notify('Графический режим изменится после перезапуска.');
  if(session.level&&oldQuality!==getQuality()&&!session.busy){
    // Update textures without teleporting the survivor or rebuilding the state.
    session.busy=true;
    try{const revised=await loadLevel(session.state.level,getQuality(),{cache:store.assetCache});await session.stage.prepare(revised);session.level=revised;session.lastFocus=0;}
    finally{session.busy=false;}
  }
}
function pause(){
  input.release();if(!session.netMode){ambient?.pause();void save();}
  ui.pause(session.state);
}
function getLoot(){
  if(!session.state)return new Set();
  const prefix=session.state.level+':';
  return new Set(session.state.looted.filter(k=>k.startsWith(prefix)).map(k=>k.slice(prefix.length)));
}
function eye(){
  const p=session.actor;return {x:p.x,y:p.y+(p.crouch?.94:1.55),z:p.z};
}
function lineClear(a,b){
  const n=Math.ceil(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)/.31);
  for(let i=1;i<n;i++){
    const t=i/n,x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t,z=a.z+(b.z-a.z)*t;
    if(session.collision(x,z,.025).some(q=>q.object.kind==='wall'&&y>q.y1&&y<q.y2))return false;
  }
  return true;
}
function target(){
  const gone=getLoot();
  const origin=eye(),all=[...session.objects.filter(o=>o.kind==='loot'&&!gone.has(o.id)||o.kind==='exit'||o.kind==='resource'),...placedObjects()];
  const selected=targetObject(all,origin,session.yaw,session.pitch,3.2);
  return selected&&lineClear(origin,selected)?selected:null;
}
function placementCandidate(){
  if(!session.placed)return null;
  const p=session.actor,dist=2.3,x=Math.round((p.x-Math.sin(session.yaw)*dist)*2)/2,z=Math.round((p.z-Math.cos(session.yaw)*dist)*2)/2;
  const beneath=session.collision(x,z,.21).filter(b=>b.y2<=p.y+.3&&b.y2>p.y-1&&b.object.kind==='floor').sort((a,b)=>b.y2-a.y2)[0];
  const resource=session.objects.filter(o=>o.kind==='resource'&&Math.hypot(o.x-x,o.z-z)<1.9).sort((a,b)=>Math.hypot(a.x-x,a.z-z)-Math.hypot(b.x-x,b.z-z))[0];
  const y=beneath?.y2??p.y;
  const blocked=!beneath||session.collision(x,z,.44).some(b=>b.y2>y+.06&&b.y1<y+1.6&&!['resource','floor'].includes(b.object.kind));
  const loc={level:session.state.level,x,y,z,surface:beneath?.object.surface??'floor',resource:resource?.resource,blocked,yaw:session.placed.yaw};
  const match=C.placement(session.state,session.placed.id,loc);
  return {loc,match};
}
const why={blocked:'Место занято или нет опоры',surface:'Нужна подходящая поверхность или залежь',outpost:'Нужен собственный аванпост',limit:'Достигнут лимит построек',nearby:'Слишком близко к постройке',empty:'Предмета больше нет',ingredients:'Не хватает материалов'};
function beginPlacement(addr){
  const slot=typeof addr==='number'?{area:'hotbar',index:addr}:addr;
  const stack=C.readSlot(session.state,slot);
  if(!stack||!C.items[stack.id]?.place)return;
  session.placed={slot,id:stack.id,yaw:0};
  ui.hud(session.state,hud());ui.notify('Наведите на пол. E — установить, R — повернуть.');
}
function placeHere(){
  const data=placementCandidate();if(!data)return;
  if(session.netMode==='world'){
    if(data.match.ok){session.net.action('place',{slot:session.placed.slot,position:data.loc});session.placed=null;}
    else ui.notify(why[data.match.reason]??'Здесь нельзя установить предмет');
    return;
  }
  const r=C.place(session.state,session.placed.slot,data.loc);
  if(r.ok){ui.notify(`Установлено: ${itemName(session.placed.id)}`);session.placed=null;rebuildCollision();void save();}
  else ui.notify(why[r.reason]??'Здесь нельзя установить предмет');
}
function useSlot(slot){
  if(!session.play||!session.state.health)return;
  const addr=typeof slot==='number'?{area:'hotbar',index:slot}:slot;
  const r=C.use(session.state,addr);
  if(r.place){beginPlacement(addr??{area:'hotbar',index:session.state.selected});}
  else if(r.attack)strike(C.attack(session.state,addr));
  else if(r.light!==undefined)session.flashlight=!session.flashlight;
  else if(r.ok){ui.notify('Предмет использован');void save();}
  else ui.notify('Предмет нельзя использовать сейчас');
}
function strike(weapon=C.attack(session.state)){
  if(!weapon?.ok)return;
  const from=eye(),o=targetObject(session.mobs.filter(x=>x.hp>0),from,session.yaw,session.pitch,weapon.range??2.3);
  if(o&&lineClear(from,o)){o.hp-=weapon.damage??12;if(o.hp<=0){C.addItem(session.state,'scrap');ui.notify('Сущность отступила');}}
}
async function interact(){
  if(session.placed){placeHere();return;}
  if(!session.aim)return;
  const o=session.aim;
  if(o.kind==='loot'){
    if(session.net){session.net.action('pickup',{id:o.id,level:session.state.level});return;}
    if(C.pickup(session.state,o.id,o.item??'scrap',o.count??1)){
      session.lastFocus=0;ui.notify(`Получено: ${itemName(o.item??'scrap')}`);
      session.net?.action?.('pickup',{id:o.id,level:session.state.level});
      void save();
    }else ui.notify('Предмет уже подобран или рюкзак заполнен');
  }else if(o.kind==='exit'){
    if(session.netMode==='world'){session.net.setLevel(o.target);return;}
    if(!session.netMode){await save();await enter(o.target);void save();}
    else if(session.net.isHost)session.net.travel(o.target);
    else ui.notify('Переход выбирает хост');
  }else if(o.kind==='resource'){
    const resource=C.materials[o.resource];
    if(!session.net&&resource&&C.pickup(session.state,o.id,'material:'+o.resource,2)){
      ui.notify(`Собрано: ${resource} ×2. Бур позволит продолжить добычу.`);void save();
    }else ui.notify(`Месторождение: ${resource??'ресурс'}. Для постоянной добычи нужен бур.`);
  }else if(o.record){
    const rec=o.record, kind=C.items[rec.item]?.place;
    if(kind==='bed'){if(session.netMode==='world'){session.net.action('rest',{id:rec.id});return;}C.rest(session.state,rec.id);ui.notify('Силы восстановлены');}
    else if(kind==='bench'||kind==='chest'){
      input.release();ui.inventory(session.state,kind==='chest'?rec.id:null);
    }else if(session.netMode==='world'){session.net.action('set-enabled',{id:rec.id,enabled:!rec.enabled});}
    else if(C.setPlacedEnabled(session.state,rec.id,!rec.enabled))ui.notify(rec.enabled?'Оборудование включено':'Оборудование выключено');
    else if(kind==='outpost')ui.notify(rec.name??'Аванпост');
  }
}
async function revive(id){
  if(session.netMode==='world'){session.net.action('respawn',{id});return;}
  const dest=C.respawn(session.state,id??C.availableRespawns(session.state)[0]?.id);
  if(dest){await enter(dest.level,session.state.position);void save();}
}
function action(a){
  if(!session.play||session.busy)return;
  if(a==='pause'){pause();return;}
  if(a==='inventory'){input.release();ui.inventory(session.state);return;}
  if(a==='jump'){session.jump=true;return;}
  if(a==='flashlight'){session.flashlight=!session.flashlight;return;}
  if(a==='attack'){
    if(session.placed)placeHere();
    else if(session.netMode==='world'){
      const hit=targetObject(session.mobs.filter(x=>x.hp>0),eye(),session.yaw,session.pitch,12);
      if(hit&&lineClear(eye(),hit))session.net.action('attack',{id:hit.id});
    }else strike();
    return;
  }
  if(a==='interact'){void interact().catch(display);return;}
  if(a==='rotate'&&session.placed){session.placed.yaw+=Math.PI/2;return;}
  if(/^slot[1-4]$/.test(a)){
    const index=Number(a.slice(-1))-1;session.state.selected=index;
    if(session.netMode==='world')session.net.action('select',{index});
  }
}
function prompt(){
  if(session.placed){const p=placementCandidate();return p?.match?.ok?'Установить: '+itemName(session.placed.id):why[p?.match?.reason]??'Точка недоступна';}
  const o=session.aim;
  if(!o)return '';
  if(o.kind==='loot')return 'Взять: '+itemName(o.item??'scrap');
  if(o.kind==='exit')return 'Перейти: '+(catalog[o.target]?.title??o.target);
  if(o.kind==='resource')return 'Осмотреть месторождение';
  return 'Использовать: '+itemName(o.record?.item??'объект');
}
function hud(){
  return {prompt:session.actor?prompt():'',levelTitle:session.level?.title,placement:session.placed?prompt():null,
    online:session.net?session.remote.length+1:0,netMode:session.netMode,outpost:C.availableRespawns(session.state).find(b=>b.level===session.state.level&&b.id!=='start')};
}
let prior=performance.now(), wasDead=false;
function frame(now){
  requestAnimationFrame(frame);
  const dt=clamp((now-prior)/1000,0,.044);prior=now;
  if(!session.play||session.busy||!session.actor||!session.level)return;
  const s=session.state,p=session.actor;
  const paused=!playing()&&!session.net;
  if(paused)return;
  const active=playing()&&s.health>0;
  let moving=false;
  if(active){
    const [lookX,lookY]=input.consumeLook(), sensitivity=Number(options.sensitivity)||1;
    session.yaw-=lookX*.00235*sensitivity;
    session.pitch=clamp(session.pitch+lookY*.00235*sensitivity*(options.invert?1:-1),-1.45,1.45);
    const v=(input.held.has('forward')?1:0)-(input.held.has('back')?1:0),h=(input.held.has('right')?1:0)-(input.held.has('left')?1:0);
    moving=Boolean(v||h);
    const crouch=input.held.has('crouch'),sprinting=input.held.has('sprint')&&s.stamina>4&&!crouch;
    const speed=(crouch?1.65:sprinting?5.0:3.05)/Math.max(1,Math.hypot(v,h));
    const dx=(-Math.sin(session.yaw)*v+Math.cos(session.yaw)*h)*speed;
    const dz=(-Math.cos(session.yaw)*v-Math.sin(session.yaw)*h)*speed;
    session.actor=stepMotion(p,{dx,dz,jump:session.jump,crouch},dt,session.collision);session.jump=false;
    if(session.netMode!=='world')C.tick(s,dt,{moving,sprinting});
    if(session.actor.y<-13)C.damage(s,100);
    session.aim=target();
  }else if(!paused&&session.netMode!=='world')C.tick(s,dt,{});
  if(!paused&&s.health>0){
    if(session.netMode!=='world')for(const m of session.mobs){
      if(m.hp<=0)continue;
      const d=Math.hypot(p.x-m.x,p.z-m.z), alerted=d<(moving?13:8)&&lineClear({x:m.x,y:m.y,z:m.z},eye());
      const x=alerted?p.x:m.homeX+Math.cos(s.playSeconds*.16+m.phase)*1.9;
      const z=alerted?p.z:m.homeZ+Math.sin(s.playSeconds*.16+m.phase)*1.9;
      const vx=x-m.x,vz=z-m.z,travel=Math.hypot(vx,vz);
      if(travel>(alerted?1.1:.25)){
        const step=dt*(alerted?2.3:.85)/travel;
        const nx=m.x+vx*step,nz=m.z+vz*step;
        if(!session.collision(nx,nz,.33).some(b=>b.object.kind==='wall'&&b.y2>m.y-.45&&b.y1<m.y+.45)){m.x=nx;m.z=nz;}
        m.yaw=Math.atan2(vx,vz);
      }
      if(session.netMode!=='world'&&alerted&&d<1.46&&s.playSeconds>m.hitAt){C.damage(s,13);m.hitAt=s.playSeconds+1.4;}
      const near=s.placed.find(o=>o.level===s.level&&C.items[o.item]?.turret&&Math.hypot(o.x-m.x,o.z-m.z)<12);
      if(near){
        const shot=C.turretShot(s,near.id,{...m,hostile:true},{clear:lineClear({...near,y:near.y+1},m)});
        if(shot.ok)m.hp-=shot.damage;
      }
    }
    for(const h of session.objects)if(session.netMode!=='world'&&h.kind==='hazard'&&Math.abs(p.x-h.x)<(h.w??1)/2&&Math.abs(p.z-h.z)<(h.d??1)/2)C.damage(s,dt*(h.damage??4));
  }
  if(s.health<=0&&!wasDead){
    wasDead=true;input.release();ui.notify('Сигнал потерян');void save();
    if(ui.death)ui.death(s,C.availableRespawns(s));else setTimeout(()=>{if(session.state===s&&s.health<=0)void revive().catch(display);},1700);
  }else if(s.health>0)wasDead=false;
  if(now-session.lastFocus>230){
    session.stage.focusChunks(session.actor,[...getLoot()]);session.lastFocus=now;
  }
  if(now-session.lastUi>135&&playing()){
    ui.update(s,hud());session.lastUi=now;
  }
  if(!paused&&now-session.lastSaved>12000){session.lastSaved=now;void save();}
  if(session.net&&now-session.lastNetwork>70&&active){
    session.lastNetwork=now;
    session.net.move({...session.actor,yaw:session.yaw,pitch:session.pitch,level:s.level,animation:moving?'walk':'idle'});
  }
  const building=placedObjects();
  if(session.placed&&active){
    const {loc,match}=placementCandidate();
    building.push({id:'ghost-preview',kind:'preview',x:loc.x,y:loc.y+.44,z:loc.z,w:.88,d:.88,h:.88,yaw:loc.yaw,color:positiveColor(loc,match.ok),ghost:true});
  }
  session.stage.sync([...session.mobs.filter(m=>m.hp>0),...building]);
  const self=session.net?.selfId??session.net?.id;
  session.stage.sync(session.remote.filter(o=>o.id!==self&&o.level===s.level).map(o=>({...o,kind:'player',y:o.y+.87,w:.55,h:1.74,d:.41,color:0x446051})), 'players');
  session.stage.frame(eye(),session.yaw,session.pitch,{flashlight:session.flashlight,bob:moving&&session.actor.grounded?Math.sin(s.playSeconds*13)*.025:0});
}
requestAnimationFrame(frame);
window.addEventListener('pagehide',()=>{void save();});
