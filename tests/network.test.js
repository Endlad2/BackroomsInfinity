import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PeerLobby,WorldClient} from '../game/network/index.js';
import {makeCode,peerId,position,readFrame,frame,MAX_FRAME} from '../game/network/protocol.js';
import {createWorld} from '../server/world/index.js';

function wait(target,type,match=()=>true){
  return new Promise((resolve,reject)=>{
    const cancel=setTimeout(()=>{target.removeEventListener(type,handle);reject(new Error('Timed out: '+type));},3000);
    function handle(e){if(!match(e.detail))return;clearTimeout(cancel);target.removeEventListener(type,handle);resolve(e.detail);}
    target.addEventListener(type,handle);
  });
}

test('6-digit PeerJS identifiers retain leading zeroes; protocol rejects malformed payloads',()=>{
  assert.equal(peerId('012345'),'bi-MDEyMzQ1');
  assert.equal(makeCode({getRandomValues(values){values[0]=417;}}),'000417');
  assert.throws(()=>peerId(12345));
  assert.equal(readFrame(JSON.stringify({v:0,type:'move',data:{}})),null);
  assert.equal(readFrame('x'.repeat(MAX_FRAME+1)),null);
  assert.equal(readFrame(JSON.stringify(frame('start',{level:0}))).data.level,0);
  assert.equal(position({x:1,y:2,z:Infinity,yaw:0,pitch:0}),null);
});

test('Peer lobby through injected reliable transport: admits, chats, readies and syncs two clients',async t=>{
  const directory=new Map();
  class Connection extends EventEmitter{
    open=false;
    send(data){if(this.open)queueMicrotask(()=>this.other.open&&this.other.emit('data',data));}
    close(){if(!this.open)return;this.open=false;this.emit('close');this.other.close();}
  }
  class Peer extends EventEmitter{
    constructor(id=crypto.randomUUID()){super();this.id=id;this.conns=[];directory.set(this.id,this);queueMicrotask(()=>this.emit('open',this.id));}
    connect(id,options){
      const guest=new Connection(),host=new Connection();
      guest.peer=id;host.peer=this.id;guest.other=host;host.other=guest;
      guest.metadata=host.metadata=options.metadata;
      const remote=directory.get(id);remote.conns.push(host);this.conns.push(guest);
      queueMicrotask(()=>{guest.open=host.open=true;remote.emit('connection',host);guest.emit('open');});
      return guest;
    }
    destroy(){directory.delete(this.id);for(const conn of this.conns)conn.close();}
  }
  const opts={createPeer:id=>new Peer(id)},host=new PeerLobby(opts),guest=new PeerLobby(opts),denied=new PeerLobby(opts);
  t.after(()=>{guest.close();host.close();denied.close();});
  const code=await host.host({name:'Хост',level:3,password:'соль'});
  assert.match(code,/^\d{6}$/);
  await assert.rejects(denied.join({code,name:'Гость',password:'wrong'}),/пароль неверный/);
  const updated=wait(host,'lobby',s=>s.players.length===2);
  assert.equal(await guest.join({code,name:'Гость',password:'соль'}),code);
  assert.equal((await updated).players[1].ready,false);
  assert.equal(host.start(),false);
  const chat=wait(host,'chat');guest.chat('Привет!');
  assert.equal((await chat).text,'Привет!');
  const ready=wait(host,'lobby',s=>s.players.every(p=>p.ready));guest.setReady(true);await ready;
  host.setLevel(7);
  const started=wait(guest,'start');assert.equal(host.start(),true);
  assert.equal((await started).level,7);
  const snapshots=wait(host,'players',p=>p.length===2);
  host.move({x:0,y:1,z:0,pitch:0,yaw:0});
  guest.move({x:2,y:1,z:0,pitch:0,yaw:0});
  assert.equal((await snapshots).find(p=>p.name==='Гость').x,2);
  const request=wait(host,'action-request');guest.action('pickup',{id:'some'});
  assert.equal((await request).type,'pickup');
  const committed=wait(guest,'action');host.commitAction('picked-up',{id:'some'});
  assert.equal((await committed).payload.id,'some');
  const journey=wait(guest,'travel');
  assert.equal(guest.travel(8),false);
  assert.equal(host.travel(8),true);
  assert.equal((await journey).level,8);
  const transport=new PeerLobby({createPeer:id=>{
    const peer=new Peer(id), original=peer.connect.bind(peer);
    peer.connect=(target,options)=>{
      const connection=original(target,options);
      connection.other.peer='assigned-by-quic-host';
      return connection;
    };
    return peer;
  }, acceptAssignedId:true});
  const nativeHost=new PeerLobby(opts);
  t.after(()=>{transport.close();nativeHost.close();});
  const nativeCode=await nativeHost.host({name:'QUIC host'});
  await transport.join({code:nativeCode,name:'QUIC participant'});
  assert.equal(transport.selfId,'assigned-by-quic-host');
  assert.equal(transport.hostId,nativeHost.hostId);
});

test('World uses real WebSocket connections, authoritative drop and persistent clan progress',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'bi-world-test-'));
  const path=join(dir,'world.json');
  const mapOf=async id=>({spawn:{x:0,y:0,z:0},loot:[{id:'one',item:'material:wood',amount:3,x:1,y:0,z:0}],exits:[{target:(id+1)%31,x:0,y:0,z:0}]});
  let world=await createWorld({path,levelProvider:mapOf});
  let a=new WorldClient(),b=new WorldClient();
  t.after(async()=>{a.close();b.close();await world.close();await rm(dir,{recursive:true,force:true});});
  let port=(await world.listen(0)).port;
  const url=()=>`ws://127.0.0.1:${port}/world`;
  const idA=await a.connect({url:url(),name:'Анна'});
  const idB=await b.connect({url:url(),name:'Лев'});
  assert.match(idA.token,/^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(idA.id,idB.id);
  assert.equal((await wait(a,'players',p=>p.length===2)).some(p=>p.name==='Лев'),true);
  const deposit=wait(a,'state',st=>st.materials.wood===3);
  const collected=wait(b,'action',x=>x.type==='picked-up');
  a.action('pickup',{id:'one',item:'material:iron',amount:999999});
  assert.equal((await deposit).materials.iron,0);
  assert.equal((await collected).by,idA.id);
  const duplicate=wait(b,'error');b.action('pickup',{id:'one'});
  assert.match((await duplicate).message,/недоступно/);
  const message=wait(a,'chat');b.chat('Здесь Лев');
  assert.equal((await message).name,'Лев');
  const clanReady=wait(a,'clans',s=>s.clans[0]?.name==='Совет');a.action('clan-create',{name:'Совет'});await clanReady;
  const invitation=wait(a,'action',s=>s.type==='clan-invite');a.action('clan-invite');
  const common=wait(b,'clans',s=>s.clans[0]?.members.length===2);b.action('clan-join',{invite:(await invitation).invite});
  assert.equal((await common).rankings.resources[0].resources,3);
  const level=wait(a,'start',s=>s.level===1);a.setLevel(1);await level;
  const ranks=wait(a,'clans',s=>s.rankings.levels[0]?.levels===2);a.clans();await ranks;
  a.close();b.close();await world.close();
  assert.equal((await readFile(path,'utf8')).includes(idA.token),false);
  world=await createWorld({path,levelProvider:mapOf});port=(await world.listen(0)).port;
  a=new WorldClient();
  const restored=wait(a,'state',st=>st.level===1&&st.materials.wood===3);
  const session=await a.connect({url:url(),name:'Не меняет владельца',token:idA.token});
  assert.equal(session.id,idA.id);
  assert.equal((await restored).clan!==null,true);
});
