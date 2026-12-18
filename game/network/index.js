import peerPackage from 'peerjs';
import {MAX_FRAME, VERSION, cleanName, cleanChat, levelValid, position, movementAllowed, quota, frame, readFrame, peerId, makeCode, emit} from './protocol.js';

const timeout=12000;
const Peer = peerPackage.Peer ?? peerPackage;
const roomLimit=8;
const wsLocation = location => location?.protocol === 'https:';
const failText = value => value instanceof Error ? value.message : String(value);
function validatePassword(password) {
  if (typeof password !== 'string' || password.length > 72) throw new Error('Пароль лобби слишком длинный.');
  return password;
}
function makePeer(id, options) {
  return id === undefined ? new Peer(options) : new Peer(id,options);
}
export function signalingOptions(value){
  const u=new URL(value);
  const local=['127.0.0.1','localhost','[::1]'].includes(u.hostname);
  const secure=u.protocol==='https:'||u.protocol==='wss:';
  if(u.username||u.password||u.search||u.hash||(!secure&&(!local||!['http:','ws:'].includes(u.protocol))))throw new Error('Для signaling нужен HTTPS-адрес.');
  return {host:u.hostname,port:Number(u.port)||(secure?443:80),path:u.pathname,secure};
}

export class PeerLobby extends EventTarget {
  constructor(options={}) {
    super();
    const {createPeer=makePeer,signalUrl,acceptAssignedId=false,...peerOptions}=options;
    this.acceptAssignedId=acceptAssignedId;
    const endpoint=signalUrl??import.meta.env?.VITE_PEERJS_SIGNAL_URL;
    this.createPeer=createPeer; this.peerOptions={...(endpoint?signalingOptions(endpoint):{}), ...peerOptions};
    this.peers=new Map(); this.players=new Map();
    this.level=0; this.hostId=''; this.selfId=''; this.code=''; this.isHost=false; this.started=false;
    this.lastMove=0;
  }
  async host({name,level=0,password=''}={}) {
    if(this.peer) throw new Error('Сначала выйди из текущего лобби.');
    this.name=cleanName(name)||'Хост'; this.level=levelValid(level)?level:0; this.password=validatePassword(password); this.isHost=true;
    for(let i=0;i<5;i++){
      this.code=makeCode();
      try {
        this.selfId=this.hostId=await this.#openPeer(peerId(this.code));
        this.players.set(this.selfId,{id:this.selfId,name:this.name,ready:true,level:this.level});
        this.peer.on('connection',conn=>this.#incoming(conn));
        this.#lobby();
        this.tick=setInterval(()=>this.#snapshot(),100);
        return this.code;
      } catch(error) {
        this.#disposePeer();
        if (error?.type !== 'unavailable-id') throw error;
      }
    }
    throw new Error('Не удалось подобрать свободный код. Попробуй ещё раз.');
  }
  async join({code,name,password=''}={}) {
    if(this.peer) throw new Error('Сначала выйди из текущего лобби.');
    this.hostId=peerId(code); this.code=code; this.name=cleanName(name)||'Участник'; this.password=validatePassword(password); this.isHost=false;
    try {
      this.selfId=await this.#openPeer();
      const host=this.peer.connect(this.hostId,{reliable:true,serialization:'raw',metadata:{version:VERSION}});
      this.hostConnection=host;
      return await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(new Error('Хост не отвечает. Проверь код и доступность signaling/ICE.')),timeout);
        const done=(cb,arg)=>{clearTimeout(timer);cb(arg);};
        host.on('open',()=>this.#send(host,'join',{name:this.name,password:this.password}));
        host.on('error',e=>done(reject,new Error(failText(e))));
        host.on('close',()=>{done(reject,new Error('Связь с хостом закрыта.'));if(this.hostConnection===host)this.close();});
        host.on('data',raw=>{
          const f=readFrame(raw);
          if(!f) return;
          if(f.type==='denied') done(reject,new Error(f.data.message));
          if(f.type==='lobby' && Array.isArray(f.data.players)){
            const id=this.acceptAssignedId?f.data.selfId:this.selfId;
            if(typeof id==='string' && id.length<=128 && f.data.players.some(p=>p?.id===id)){
              if(this.acceptAssignedId){this.selfId=id;this.hostId=f.data.hostId;}
              done(resolve,this.code);
            }
          }
          this.#receive(f);
        });
      });
    } catch(error) { this.close(); throw error; }
  }
  #openPeer(id) {
    return new Promise((resolve,reject)=>{
      const instance=this.peer=this.createPeer(id,this.peerOptions);
      let opened=false;
      const timer=setTimeout(()=>reject(new Error('Тайм-аут подключения к PeerJS.')),timeout);
      instance.on('open',id=>{opened=true;clearTimeout(timer);resolve(id);});
      instance.on('error',e=>{
        clearTimeout(timer);
        if (!opened) reject(e);
        else emit(this,'error',{message:failText(e)});
      });
      instance.on('disconnected',()=>emit(this,'error',{message:'Соединение с signaling потеряно.'}));
    });
  }
  #incoming(conn) {
    if(this.peers.size>=roomLimit || conn.metadata?.version!==VERSION) { conn.close();return; }
    const slot={conn,paced:quota(64,1000),chats:quota(5,10000)};
    this.peers.set(conn.peer,slot);
    const timer=setTimeout(()=>{if(!this.players.has(conn.peer))conn.close();},5000);
    conn.on('data',raw=>{
      if (!slot.paced()) { conn.close(); return; }
      const f=readFrame(raw);
      if(!f)return;
      const old=this.players.get(conn.peer);
      if(!old){
        if(f.type!=='join') return;
        clearTimeout(timer);
        if(this.started || this.players.size>=roomLimit || f.data.password!==this.password) {
          this.#send(conn,'denied',{message:this.started?'Игра уже началась.':'Лобби заполнено или пароль неверный.'});
          setTimeout(()=>conn.close(),250); return;
        }
        this.players.set(conn.peer,{id:conn.peer,name:cleanName(f.data.name)||'Участник',ready:false,level:this.level});
        this.#broadcastLobby();
        return;
      }
      this.#hostInput(conn.peer,f,slot);
    });
    conn.on('close',()=>{
      clearTimeout(timer);this.peers.delete(conn.peer);
      if(this.players.delete(conn.peer))this.#broadcastLobby();
    });
    conn.on('error',()=>conn.close());
  }
  #send(conn,type,data) {
    if(conn?.open) {
      try {const encoded=JSON.stringify(frame(type,data));if(encoded.length<=MAX_FRAME)conn.send(encoded);}
      catch {emit(this,'error',{message:'Не удалось отправить сообщение в лобби.'});}
    }
  }
  #broadcast(type,data) { for(const [id,p] of this.peers)if(this.players.has(id))this.#send(p.conn,type,data); }
  #lobby() {
    const state={code:this.code,level:this.level,hostId:this.hostId,selfId:this.selfId,started:this.started,players:[...this.players.values()].map(({id,name,ready})=>({id,name,ready}))};
    emit(this,'lobby',state); return state;
  }
  #broadcastLobby(){const lobby=this.#lobby(); for(const [id,p] of this.peers)if(this.players.has(id)) this.#send(p.conn,'lobby',{...lobby,selfId:id});}
  #snapshot(){
    if(!this.started)return;
    const players=[...this.players.values()].filter(p=>p.pose).map(p=>({id:p.id,name:p.name,level:p.level,...p.pose}));
    emit(this,'players',players);
    this.#broadcast('players',{players,level:this.level});
  }
  #receive(f) {
    if(f.type==='lobby' && levelValid(f.data.level) && Array.isArray(f.data.players)){
      this.level=f.data.level; emit(this,'lobby',f.data);
    }else if(f.type==='start' && levelValid(f.data.level)){
      this.started=true;this.level=f.data.level;emit(this,'start',{level:this.level});
    }else if(f.type==='travel' && this.started && levelValid(f.data.level)){
      this.level=f.data.level;emit(this,'travel',{level:this.level});
    }else if(f.type==='players' && Array.isArray(f.data.players)){
      emit(this,'players',f.data.players);
    }else if(f.type==='chat' || f.type==='action' || f.type==='error')emit(this,f.type,f.data);
  }
  #hostInput(id,f,peerSlot){
    const player=this.players.get(id);
    if(!player)return;
    const d=f.data;
    if(f.type==='ready' && !this.started){player.ready=d.ready===true;this.#broadcastLobby();return;}
    if(f.type==='chat'){
      if(peerSlot && !peerSlot.chats())return;
      const text=cleanChat(d.text);if(!text)return;
      const info={id,name:player.name,text,ts:Date.now()};
      emit(this,'chat',info);this.#broadcast('chat',info);return;
    }
    if(!this.started)return;
    if(f.type==='move'){
      const pose=position(d);
      if(!pose)return;
      const now=performance.now();
      if(player.pose && !movementAllowed(player.pose,pose,(now-player.lastPose)/1000))return;
      player.pose=pose;player.lastPose=now;return;
    }
    if(f.type==='action') {
      // Only a host-side game handler can commit a shared gameplay operation.
      const op=String(d.type??'');
      if(!/^[a-z][a-z-]{0,24}$/.test(op) || peerSlot?.actions?.()===false)return;
      if(peerSlot && !peerSlot.actions)peerSlot.actions=quota(12,1000);
      emit(this,'action-request',{id,type:op,payload:d.payload,level:this.level});
    }
  }
  #input(type,data){if(this.isHost)this.#hostInput(this.selfId,frame(type,data));else this.#send(this.hostConnection,type,data);}
  setReady(value){this.#input('ready',{ready:value===true});}
  chat(text){this.#input('chat',{text});}
  setLevel(level){if(!this.isHost||this.started||!levelValid(level))return false; this.level=level;this.#broadcastLobby();return true;}
  start(){
    if(!this.isHost||this.started||[...this.players.values()].some(p=>!p.ready))return false;
    this.started=true;for(const p of this.players.values())p.level=this.level;
    const data={level:this.level};emit(this,'start',data);this.#broadcast('start',data);this.#broadcastLobby();return true;
  }
  travel(level){
    if (!this.isHost||!this.started||!levelValid(level)||this.level===level)return false;
    this.level=level;
    for(const p of this.players.values()){
      p.level=level;delete p.pose;delete p.lastPose;
    }
    const data={level};
    emit(this,'travel',data);this.#broadcast('travel',data);this.#broadcastLobby();
    return true;
  }
  move(data){
    const now=performance.now();
    const pose=position(data);
    if(!pose || now-this.lastMove<60)return;
    this.lastMove=now;this.#input('move',pose);
  }
  action(type,payload={}){this.#input('action',{type,payload});}
  commitAction(type,payload={}){
    if (!this.isHost||!this.started) return false;
    const data={type,payload,level:this.level};
    emit(this,'action',data);this.#broadcast('action',data);return true;
  }
  #disposePeer(){const instance=this.peer;this.peer=null;instance?.destroy();}
  close(){
    const active=this.peer!==null&&this.peer!==undefined;
    clearInterval(this.tick);
    const host=this.hostConnection;this.hostConnection=null;host?.close();
    for(const slot of this.peers.values())slot.conn.close();
    this.peers.clear();this.players.clear();this.#disposePeer();this.started=false;
    if(active)emit(this,'close',{});
  }
}

export class WorldClient extends EventTarget {
  #pending;
  constructor(){super();this.lastMove=0;this.level=0;}
  async connect({url,name,token,level=0}={}) {
    if(this.socket)throw new Error('Сначала отключись от текущего сервера.');
    let address;
    try{address=new URL(url);}catch{throw new Error('Укажи URL World сервера.');}
    const loopback=['localhost','127.0.0.1','[::1]'].includes(address.hostname);
    if(address.username||address.password||address.hash || (address.protocol!=='wss:' && (address.protocol!=='ws:' || (!loopback && wsLocation(globalThis.location)))))throw new Error('Для опубликованной игры World требует адрес wss://.');
    this.level=levelValid(level)?level:0;
    try {
      return await new Promise((resolve,reject)=>{
        const socket=this.socket=new WebSocket(address);
        const timer=setTimeout(()=>{this.close();reject(new Error('World не отвечает.'));},timeout);
        const done=(cb,arg)=>{clearTimeout(timer);cb(arg);};
        this.#pending=timer;
        socket.addEventListener('open',()=>this.#send('hello',{name,token,level:this.level}));
        socket.addEventListener('error',()=>{done(reject,new Error('Подключение к World не удалось.'));emit(this,'error',{message:'Ошибка подключения World.'});});
        socket.addEventListener('close',()=>{
          done(reject,new Error('World отключён.'));
          if(this.socket===socket){this.socket=null;emit(this,'close',{});}
        });
        socket.addEventListener('message',e=>{
          const f=readFrame(e.data);if(!f)return;
          if(f.type==='identity'){this.id=f.data.id;this.level=f.data.level;done(resolve,f.data);emit(this,'identity',f.data);}
          else if(f.type==='start'){this.level=f.data.level;emit(this,'start',f.data);}
          else if(f.type==='players')emit(this,'players',f.data.players);
          else if(f.type==='entities')emit(this,'entities',f.data.entities);
          else if(['chat','action','state','clans','error'].includes(f.type))emit(this,f.type,f.data);
        });
      });
    }catch(error){this.close();throw error;}
  }
  #send(type,data){
    if(this.socket?.readyState!==1)return;
    const msg=JSON.stringify(frame(type,data));if(msg.length<=MAX_FRAME)this.socket.send(msg);
  }
  chat(text){this.#send('chat',{text});}
  move(data){
    const now=performance.now(), pose=position(data);
    if(!pose||now-this.lastMove<85)return;
    this.lastMove=now;this.#send('move',pose);
  }
  setLevel(level){if(levelValid(level))this.#send('level',{level});}
  action(type,payload={}){this.#send('action',{type,payload});}
  clans(){this.#send('clans',{});}
  close(){clearTimeout(this.#pending);const s=this.socket;this.socket=null;s?.close();if(s)emit(this,'close',{});}
}
