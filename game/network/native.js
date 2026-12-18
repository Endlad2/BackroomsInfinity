import {PeerLobby} from './index.js';
import {lanHost,lanJoin,lanSend,lanSubscribe,lanClose} from '../../clients/native.js';

class Emitter {
  #handlers=new Map();
  on(event,handler){const list=this.#handlers.get(event)??[];list.push(handler);this.#handlers.set(event,list);return this;}
  emit(event,...args){for(const handler of [...(this.#handlers.get(event)??[])])handler(...args);}
}

class NativeConn extends Emitter {
  constructor(peer){super();this.peer=peer;this.metadata={version:1};this.open=true;}
  send(data) { if(this.open) void Promise.resolve(lanSend({peer:this.peer,data})).catch(e=>{if(this.open)this.emit('error',e);}); }
  close() {if(!this.open)return;this.open=false;this.emit('close');}
}

/** Same authoritative lobby protocol, the WebRTC data channel is replaced by local native QUIC. */
export class NativeLobby extends PeerLobby {
  constructor(){
    const config={};
    const peers=new Map();
    const createNativePeer=(requestedId)=>{
      const instance=new Emitter();
      let active=true;
      let unsubscribe;
      let joinTarget;
      const isHost=requestedId!==undefined;
      const closeAll=()=>{ for(const conn of peers.values())conn.close(); peers.clear(); };
      const subscribe=async()=>{
        unsubscribe=await lanSubscribe(event=>{
          if(!active)return;
          if(event.type==='connect' && isHost){
            if(typeof event.peer!=='string') return;
            const conn=new NativeConn(event.peer);
            peers.set(event.peer,conn);
            instance.emit('connection',conn);
          }else if(event.type==='message'){
            const conn=peers.get(event.peer);
            if(conn?.open&&typeof event.data==='string')conn.emit('data',event.data);
          }else if(event.type==='disconnect'){
            const conn=peers.get(event.peer);peers.delete(event.peer);conn?.close();
          }
        });
        if(!active)unsubscribe?.();
      };
      instance.connect=()=>{
        // PeerLobby attaches its 'open' handler synchronously after connect() returns.
        const virtual=new NativeConn('quic-host');
        virtual.open=false;
        virtual.close=function(){
          if(!active||!this.open)return;
          this.open=false;this.emit('close');
        };
        Promise.resolve().then(async()=>{
          await subscribe();
          if(!active)return;
          const link=await lanJoin({address:config.address,invitation:config.invitation});
          if(!active)return;
          joinTarget=String(link.peer);
          virtual.peer=joinTarget;
          virtual.open=true;
          peers.set(joinTarget,virtual);
          virtual.emit('open');
        }).catch(e=>virtual.emit('error',e));
        return virtual;
      };
      instance.destroy=()=>{
        if(!active)return;
        active=false;unsubscribe?.();closeAll();
        void Promise.resolve(lanClose()).catch(()=>null);
      };
      Promise.resolve().then(async()=>{
        if(isHost){
          await subscribe();
          if(!active)return;
          config.session=await lanHost({port:config.port});
        }
        if(active)instance.emit('open',requestedId??crypto.randomUUID());
      }).catch(e=>instance.emit('error',e));
      return instance;
    };
    super({createPeer:createNativePeer,acceptAssignedId:true});
    this.nativeConfig=config;
  }
  async host({name,level,password,port=0}={}){
    this.nativeConfig.port=port;
    await super.host({name,level,password});
    return this.nativeConfig.session;
  }
  async join({name,address,invitation,password}={}){
    this.nativeConfig.address=address;
    this.nativeConfig.invitation=invitation;
    await super.join({code:'000000',name,password});
  }
}
