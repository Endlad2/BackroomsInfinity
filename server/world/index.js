import http from 'node:http';
import fs from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {WebSocketServer} from 'ws';
import * as core from '../../game/core/index.js';
import {MAX_FRAME, VERSION, cleanName,cleanChat,levelValid,position,movementAllowed,quota,frame,readFrame} from '../../game/network/protocol.js';
import {loadMap} from './maps.js';

const hash = input => createHash('sha256').update(input).digest('hex');
const freshToken = () => randomBytes(32).toString('base64url');
const isToken = value => typeof value==='string' && /^[a-zA-Z0-9_-]{43}$/.test(value);
const own = (o,k) => typeof k==='string' && Object.hasOwn(o,k) ? o[k] : undefined;
const int = (value,min,max) => Number.isInteger(value) && value>=min && value<=max;
const exact = (input,max) => typeof input==='string' && input.length<=max ? input : '';
const levelKey = (level,id) => level+':'+id;
const rankMaterials = ({materials={}}) => Object.entries(materials).filter(([id])=>id!=='electricity').reduce((n,[,v])=>n+Math.max(0,Number.isFinite(v)?v:0),0);
const empty = () => ({v:VERSION,profiles:{},clans:{},invites:{},claimed:[]});
const now = () => Date.now();

export async function createWorld({path='./world-state/world.json',pathName='/world',origin,levelProvider=loadMap,maxClients=64,saveEvery=5000,maxProfiles=5000}={}) {
  const limits={clients:Math.max(2,Math.min(maxClients,128)),profiles:Math.max(2,maxProfiles)};
  let state=empty(), dirty=false, writes=Promise.resolve(), closed=false;
  const root=dirname(resolve(path));
  await fs.mkdir(root,{recursive:true,mode:0o700});
  try {
    const bytes=await fs.readFile(path,'utf8');
    state=JSON.parse(bytes);
    if(state?.v!==VERSION||!state.profiles||!state.clans||!state.invites||!Array.isArray(state.claimed))throw new Error('Unsupported World persistence schema');
  }catch(error){if(error.code!=='ENOENT')throw error;}
  const claimed=new Set(state.claimed), sessions=new Map(), live=new Set(), connections=new Map();
  const maps=new Map();
  const levelMaps=new Map(), mobs=new Map();
  function getMobs(level){
    if(!mobs.has(level)){
      const map=levelMaps.get(level);
      mobs.set(level,(map?.enemies??[]).slice(0,40).map(o=>({...o,hp:58,attackAt:0})));
    }
    return mobs.get(level);
  }
  const mapOf=level=>{
    if(!maps.has(level))maps.set(level,Promise.resolve(levelProvider(level)).then(map=>{levelMaps.set(level,map);return map;}));
    return maps.get(level);
  };
  if(!await mapOf(0))throw new Error('Missing World map index or level 0');
  const realm=http.createServer((req,res)=>{
    res.setHeader('content-type','application/json; charset=utf-8');
    if(req.url==='/health'&&req.method==='GET'){
      res.end(JSON.stringify({ok:true,version:VERSION,online:sessions.size}));
    }else{res.statusCode=404;res.end(JSON.stringify({error:'not-found'}));}
  });
  const wss=new WebSocketServer({noServer:true,maxPayload:MAX_FRAME,perMessageDeflate:false});
  realm.on('upgrade',(req,socket,head)=>{
    const ip=req.socket.remoteAddress??'';
    const maxOrigin=connections.get(ip)??0;
    if(req.url!==pathName || (origin && req.headers.origin!==origin) || live.size>=limits.clients || maxOrigin>=24){
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');return;
    }
    wss.handleUpgrade(req,socket,head,ws=>{
      connections.set(ip,maxOrigin+1);
      const client={ws,ip,budget:quota(48,1000),chatBudget:quota(5,10000),operationBudget:quota(10,1000),lastInput:0,ping:true,seq:Promise.resolve()};
      live.add(client);
      const helloTimeout=setTimeout(()=>{if(!client.profile)ws.close(1008,'hello required');},5000);
      ws.on('pong',()=>{client.ping=true;});
      ws.on('error',()=>ws.close());
      ws.on('message',(data,binary)=>{
        if(binary||!client.budget()){ws.close(1008,'rate limit or binary frame');return;}
        const msg=readFrame(data.toString('utf8'));
        if(!msg){ws.close(1003,'incompatible frame');return;}
        client.seq=client.seq.then(()=>handle(client,msg)).catch(()=>reply(client,'error',{message:'Сервер отклонил запрос.'}));
      });
      ws.on('close',()=>{
        clearTimeout(helloTimeout);live.delete(client);
        if(client.profile && sessions.get(client.profile.id)===client)sessions.delete(client.profile.id);
        const count=(connections.get(ip)??1)-1;
        if(count>0)connections.set(ip,count);else connections.delete(ip);
      });
    });
  });
  function persist(){
    if(!dirty)return writes;
    dirty=false;
    state.claimed=[...claimed];
    const json=JSON.stringify(state);
    writes=writes.catch(()=>{}).then(async()=>{
      const next=path+'.tmp';
      try {
        await fs.writeFile(next,json,{mode:0o600});await fs.rename(next,path);
      }catch(error){dirty=true;throw error;}
    });
    return writes;
  }
  function reply(client,type,data){
    if(client.ws.readyState!==1||client.ws.bufferedAmount>MAX_FRAME*8)return;
    const out=JSON.stringify(frame(type,data));if(out.length<=MAX_FRAME)client.ws.send(out);
  }
  function broadcast(level,type,data){for(const c of sessions.values())if(level===null||c.profile.game.level===level)reply(c,type,data);}
  function stateFor(client, full=false){
    const game=client.profile.game;
    const payload={id:client.profile.id,clan:client.profile.clan,level:game.level,position:game.position,selected:game.selected,visited:game.visited,health:game.health,water:game.water,stamina:game.stamina,materials:game.materials,hotbar:game.hotbar,inventory:game.inventory,playSeconds:game.playSeconds};
    if(full){
      payload.placed=game.placed.filter(p=>p.level===game.level).slice(0,50);
      payload.looted=[...claimed].filter(key=>key.startsWith(game.level+':')).slice(0,1200);
    }
    return payload;
  }
  function error(client,message){reply(client,'error',{message});}
  async function initial(client,d){
    if(!live.has(client))return;
    const token=d.token;
    let profile;
    if(token!==undefined && token!==null && token!==''){
      if(!isToken(token)){client.ws.close(1008,'invalid session'); return;}
      profile=own(state.profiles,hash(token));
      if(!profile){client.ws.close(1008,'unknown session');return;}
    }
    if(!profile){
      if(Object.keys(state.profiles).length>=limits.profiles){client.ws.close(1013,'profile limit');return;}
      const name=cleanName(d.name)||'Путник';
      const level=levelValid(d.level)?d.level:0;
      const map=await mapOf(level);
      if(!live.has(client))return;
      const newToken=freshToken(), game=core.createGame(name,level);
      profile={id:randomUUID(),name,created:now(),clan:null,game};
      state.profiles[hash(newToken)]=profile;
      if(map?.spawn)game.position=position({...map.spawn,pitch:0,yaw:0});
      client.token=newToken;dirty=true;
    }
    const previous=sessions.get(profile.id);
    if(previous && previous!==client)previous.ws.close(1000,'session moved');
    client.profile=profile;client.lastInput=now();
    sessions.set(profile.id,client);
    reply(client,'identity',{id:profile.id,token:client.token??token,level:profile.game.level,name:profile.name});
    reply(client,'start',{level:profile.game.level,spawn:profile.game.position});
    reply(client,'state',stateFor(client,true));clansFor(client);
  }
  function clansFor(client){
    const members=Object.values(state.profiles);
    const clans=Object.values(state.clans).filter(c=>c.id===client.profile.clan);
    const tables=Object.values(state.clans).map(c=>{
      const group=members.filter(m=>m.clan===c.id);
      return {id:c.id,name:c.name,resources:Math.floor(group.reduce((sum,m)=>sum+rankMaterials(m.game),0)),levels:new Set(group.flatMap(m=>m.game.visited)).size};
    });
    const rank = field=>[...tables].sort((a,b)=>b[field]-a[field]||a.name.localeCompare(b.name)).slice(0,20);
    const mine=clans.map(c=>({id:c.id,name:c.name,owner:c.owner,members:members.filter(m=>m.clan===c.id).map(m=>({id:m.id,name:m.name,role:m.id===c.owner?'owner':'member'})).slice(0,60)}));
    reply(client,'clans',{clans:mine,rankings:{resources:rank('resources'),levels:rank('levels')},ts:now()});
  }
  function clanAction(c,type,d){
    const p=c.profile, clan=own(state.clans,p.clan);
    if(type==='clan-create'){
      const name=cleanName(d.name);
      if(clan||!name||Object.values(state.clans).some(v=>v.name.toLowerCase()===name.toLowerCase())||Object.keys(state.clans).length>=1000)return false;
      const id=randomUUID();state.clans[id]={id,name,owner:p.id};p.clan=id;
    }else if(type==='clan-invite'){
      if(!clan||clan.owner!==p.id)return false;
      const t=now();
      for(const [key,record] of Object.entries(state.invites))if(record.expires<t||record.clan===clan.id)delete state.invites[key];
      const code=freshToken();state.invites[hash(code)]={clan:clan.id,expires:t+3600000};
      reply(c,'action',{type,invite:code,expires:t+3600000});
    }else if(type==='clan-join'){
      if(clan||!isToken(d.invite))return false;
      const key=hash(d.invite),invite=own(state.invites,key);
      if(!invite||invite.expires<now()||!own(state.clans,invite.clan)||Object.values(state.profiles).filter(m=>m.clan===invite.clan).length>=60)return false;
      p.clan=invite.clan;delete state.invites[key];
    }else if(type==='clan-leave'){
      if(!clan)return false;
      if(clan.owner===p.id){
        const replacement=Object.values(state.profiles).find(other=>other.id!==p.id&&other.clan===clan.id);
        if(replacement)clan.owner=replacement.id;
        else delete state.clans[clan.id];
      }
      p.clan=null;
    }else if(type==='clan-transfer'){
      if(!clan||clan.owner!==p.id||typeof d.member!=='string')return false;
      const next=Object.values(state.profiles).find(other=>other.id===d.member&&other.clan===clan.id);
      if(!next)return false;
      clan.owner=next.id;
    }else return false;
    dirty=true;clansFor(c);return true;
  }
  const near=(a,b,range=3.1)=>a&&b&&Math.hypot(a.x-b.x,a.z-b.z)<=range&&Math.abs(a.y-b.y)<3;
  function customHit(map,p){
    if(!map?.solids?.length)return false;
    const eye=p.y+0.9;
    return map.solids.some(o=>Math.abs(p.x-o.x)<o.w/2-.06&&Math.abs(p.z-o.z)<o.d/2-.06&&Math.abs(eye-o.y)<o.h/2-.03);
  }
  function clearPath(map,a,b){
    const steps=Math.max(2,Math.min(70,Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)*2)));
    for(let i=1;i<steps;i++){
      const n=i/steps;
      if(customHit(map,{x:a.x+(b.x-a.x)*n,y:a.y,z:a.z+(b.z-a.z)*n}))return false;
    }
    return true;
  }
  async function handle(c,f){
    if(!live.has(c)||closed)return;
    if(f.type==='hello'&&!c.profile){await initial(c,f.data);return;}
    if(!c.profile||sessions.get(c.profile.id)!==c){c.ws.close(1008,'invalid session');return;}
    const game=c.profile.game,d=f.data,level=game.level;
    if(f.type==='move'){
      const next=position(d), t=now();if(!next||t-c.lastInput<60)return;
      const map=await mapOf(level);
      if(game.position&&!movementAllowed(game.position,next,(t-c.lastInput)/1000))return;
      if(customHit(map,next))return;
      if(map?.bounds && (next.x<map.bounds.minX||next.x>map.bounds.maxX||next.z<map.bounds.minZ||next.z>map.bounds.maxZ))return;
      c.lastInput=t;game.position=next;dirty=true;return;
    }
    if(f.type==='chat'){
      const text=cleanChat(d.text);
      if(text&&c.chatBudget())broadcast(level,'chat',{id:c.profile.id,name:c.profile.name,text,ts:now()});
      return;
    }
    if(f.type==='clans'&&c.operationBudget()){clansFor(c);return;}
    if(f.type==='level'&&c.operationBudget()&&levelValid(d.level)){
      const map=await mapOf(level);
      if(!map?.exits?.some(x=>x.target===d.level&&near(game.position,x)))return error(c,'Нужно подойти к переходу на этот уровень.');
      const next=await mapOf(d.level);
      if(!next)return error(c,'Пакет этого уровня недоступен.');
      game.level=d.level;game.position=position({...next.spawn,pitch:0,yaw:0});
      if(!game.visited.includes(d.level))game.visited.push(d.level);
      dirty=true;reply(c,'start',{level:game.level,spawn:game.position});reply(c,'state',stateFor(c,true));return;
    }
    if(f.type!=='action'||!c.operationBudget())return;
    const type=exact(d.type,40),p=d.payload??{};
    if(!p||typeof p!=='object'||Array.isArray(p))return;
    if(type.startsWith('clan-')){
      if(!clanAction(c,type,p))error(c,'Не удалось выполнить действие клана.');
      return;
    }
    let accepted=false;
    if(type==='pickup'){
      const map=await mapOf(level), id=exact(p.id,160);
      const o=map?.loot?.find(obj=>obj.id===id);
      // The client supplies only the object ID. Award and amount come from the server map.
      if(o&&near(game.position,o)&&!claimed.has(levelKey(level,id))){
        accepted=core.pickup(game,id,o.item,o.amount??1);
        if(accepted){claimed.add(levelKey(level,id));broadcast(level,'action',{type:'picked-up',id,by:c.profile.id});}
      }
    }else if(type==='craft'){
      const bench=game.placed.some(o=>o.level===level&&core.items[o.item]?.place==='bench'&&near(game.position,o));
      accepted=core.craft(game,exact(p.id,50),{bench,count:int(p.count,1,16)?p.count:1,components:Array.isArray(p.components)?p.components:[]}).ok;
    }else if(type==='move-item'){
      const allowed=new Set(['inventory','hotbar']);
      function permitted(address){
        if(allowed.has(address?.area))return true;
        if(address?.area!=='chest')return false;
        return game.placed.some(o=>o.id===address.chest&&o.level===level&&core.items[o.item]?.place==='chest'&&near(game.position,o));
      }
      if(permitted(p.from)&&permitted(p.to))accepted=core.move(game,p.from,p.to,p.count);
    }else if(type==='use-item'){
      if(['inventory','hotbar'].includes(p.slot?.area))accepted=core.use(game,p.slot).ok;
    }else if(type==='disassemble'){
      if(['inventory','hotbar'].includes(p.slot?.area))accepted=core.disassemble(game,p.slot,int(p.count,1,16)?p.count:1);
    }else if(type==='select'){
      if(int(p.index,0,3)){game.selected=p.index;accepted=true;}
    }else if(type==='attack'&&game.health>0){
      const target=getMobs(level).find(e=>e.id===p.id&&e.hp>0);
      if(target&&game.position){
        const weapon=core.items[core.activeItem(game)?.id]?.weapon;
        if(near(game.position,target,weapon?.range??1.7)&&clearPath(levelMaps.get(level),game.position,target)){
          const strike=core.attack(game);
          accepted=strike.ok;
          if(accepted){
            target.hp=Math.max(0,target.hp-strike.damage);
            broadcast(level,'action',{type:'entity-hit',id:target.id,hp:target.hp,by:c.profile.id});
          }
        }
      }
    }else if(type==='place'){
      const pos=position({...p.position,pitch:0,yaw:p.position?.yaw??0});
      const map=await mapOf(level);
      const slot=p.slot;
      if(pos&&near(game.position,pos,4.5)&&['inventory','hotbar'].includes(slot?.area)){
        const floor=map?.floors?.find(o=>Math.abs(pos.x-o.x)<o.w/2&&Math.abs(pos.z-o.z)<o.d/2&&Math.abs(pos.y-(o.y+o.h/2))<.38);
        const deposit=map?.resources?.find(o=>near(pos,o,1.65));
        const loc={...pos,level,surface:!!floor,resource:deposit?.resource,blocked:customHit(map,pos)};
        const selected=core.readSlot(game,slot);
        const item=core.items[selected?.id];
        const radius=item?.radius??0;
        const others=Object.values(state.profiles).filter(q=>q.id!==c.profile.id);
        const occupied=others.some(q=>q.game.placed.some(x=>{
          if(x.level!==level||Math.abs(x.y-pos.y)>2)return false;
          const distance=Math.hypot(x.x-pos.x,x.z-pos.z);
          return distance<(radius+(x.radius??0)) || distance<2;
        }));
        if(!occupied){
          const result=core.place(game,slot,loc,{world:true,name:exact(p.name,48)});
          accepted=result.ok;
          if(accepted){
            const {slots,...publicRecord}=result.record;
            broadcast(level,'action',{type:'placed',owner:c.profile.id,record:publicRecord});
          }
        }
      }
    }else if(['rest','dismantle','set-enabled'].includes(type)){
      const id=exact(p.id,80), placed=game.placed.find(o=>o.level===level&&o.id===id);
      if(placed&&near(game.position,placed)){
        if(type==='rest')accepted=core.rest(game,id);
        if(type==='dismantle'){
          accepted=core.dismantle(game,id);
          if(accepted)broadcast(level,'action',{type:'dismantled',id});
        }
        if(type==='set-enabled')accepted=core.setPlacedEnabled(game,id,p.enabled);
      }
    }else if(type==='respawn'&&game.health<=0){
      const chosen=core.availableRespawns(game).find(x=>x.id===p.id);
      if(chosen){
        const map=await mapOf(chosen.level);
        if(map && core.respawn(game,chosen.id)){
          if(!game.position)game.position=position({...map.spawn,pitch:0,yaw:0});
          else game.position=position({...game.position,pitch:0,yaw:0});
          reply(c,'start',{level:game.level,spawn:game.position});
          accepted=true;
        }
      }
    }
    if(!accepted){error(c,'Действие недоступно или не прошло проверку сервера.');return;}
    dirty=true;reply(c,'action',{type,result:'ok'});reply(c,'state',stateFor(c,true));
  }
  const writeTick=setInterval(()=>{void persist().catch(e=>console.warn('World save failed:',e.code??e.message));},saveEvery);
  const motionTick=setInterval(()=>{
    const groups=new Map();
    for(const {profile} of sessions.values()){
      const {id,name,game}=profile;if(!game.position)continue;
      if(!groups.has(game.level))groups.set(game.level,[]);
      groups.get(game.level).push({id,name,level:game.level,...game.position});
    }
    for(const c of sessions.values())reply(c,'players',{players:groups.get(c.profile.game.level)??[]});
  },100);
  let simulationTicks=0;
  const simulation=setInterval(()=>{
    const tickNow=now();
    const groups=new Map();
    for(const c of sessions.values()){
      const game=c.profile.game;
      if(!groups.has(game.level))groups.set(game.level,[]);
      if(game.health>0&&game.position)groups.get(game.level).push(c);
    }
    for(const [level,players] of groups){
      const map=levelMaps.get(level), entities=getMobs(level);
      for(const enemy of entities){
        if(enemy.hp<=0)continue;
        let distance=12, victim;
        for(const c of players){
          const p=c.profile.game.position, d=Math.hypot(enemy.x-p.x,enemy.z-p.z);
          if(d<distance&&Math.abs(enemy.y-p.y)<3&&clearPath(map,{x:enemy.x,y:enemy.y-.85,z:enemy.z},p)){distance=d;victim=c;}
        }
        if(!victim)continue;
        const game=victim.profile.game;
        if(distance<1.45){
          if(tickNow>enemy.attackAt){core.damage(game,11);enemy.attackAt=tickNow+1250;reply(victim,'state',stateFor(victim));}
          continue;
        }
        const p=game.position;
        const next={x:enemy.x+(p.x-enemy.x)*.32/distance,y:enemy.y-.85,z:enemy.z+(p.z-enemy.z)*.32/distance};
        if(!customHit(map,next)){enemy.x=next.x;enemy.z=next.z;}
      }
      for(const c of players){
        const game=c.profile.game,p=game.position;
        for(const turret of game.placed.filter(o=>o.level===level&&core.items[o.item]?.turret)){
          const target=entities.find(e=>e.hp>0&&near(turret,e,core.items[turret.item].turret.range)&&clearPath(map,turret,e));
          if(target){
            const shot=core.turretShot(game,turret.id,{...target,hostile:true});
            if(shot.ok)target.hp=Math.max(0,target.hp-shot.damage);
          }
        }
        if(simulationTicks%5===0){
          core.tick(game,1,{sprinting:p.animation==='run',moving:tickNow-c.lastInput<300});
          const hazard=map?.hazards?.find(o=>Math.abs(p.x-o.x)<o.w/2&&Math.abs(p.z-o.z)<o.d/2&&Math.abs(p.y-o.y)<2);
          if(hazard)core.damage(game,Math.max(1,Math.min(12,hazard.severity??2)));
          reply(c,'state',stateFor(c));
        }
      }
      broadcast(level,'entities',{entities:entities.map(({id,x,y,z,hp})=>({id,x,y,z,hp}))});
    }
    if(groups.size)dirty=true;
    simulationTicks++;
  },200);
  const heartbeat=setInterval(()=>{
    for(const c of live){if(!c.ping)c.ws.terminate();else{c.ping=false;c.ws.ping();}}
  },25000);
  for(const time of [writeTick,motionTick,heartbeat,simulation])time.unref();
  return {
    listen:(port=8787,host='127.0.0.1')=>new Promise((resolve,reject)=>{
      realm.once('error',reject);realm.listen(port,host,()=>{realm.off('error',reject);resolve(realm.address());});
    }),
    close:async()=>{
      if(closed)return;closed=true;clearInterval(writeTick);clearInterval(motionTick);clearInterval(heartbeat);clearInterval(simulation);
      for(const c of live)c.ws.terminate();
      await new Promise(resolve=>wss.close(()=>resolve()));
      if(realm.listening)await new Promise(resolve=>realm.close(()=>resolve()));
      await persist();
    },
  };
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    const world=await createWorld({path:process.env.WORLD_STATE??'./world-state/world.json',origin:process.env.WORLD_ORIGIN||undefined});
    const addr=await world.listen(Number(process.env.WORLD_PORT??8787),process.env.WORLD_HOST??'127.0.0.1');
    console.log(`World listening on ${addr.address}:${addr.port}/world`);
    let stopped=false;const stop=async()=>{if(stopped)return;stopped=true;try{await world.close();}catch(e){console.error('World shutdown:',e.message);process.exitCode=1;}};
    process.once('SIGINT',stop);process.once('SIGTERM',stop);
  }catch(error){console.error('World startup:',error.message);process.exitCode=1;}
}
