import * as T from 'three/webgpu';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';

const block = new T.BoxGeometry(1,1,1);
const dim = (v, fallback) => Number.isFinite(v) && v > 0 ? Math.min(v,300) : fallback;
// Small interactive props are built from reusable meshes instead of debug cubes.
const cylinder=new T.CylinderGeometry(.28,.28,1,16), packet=new T.BoxGeometry(.78,.32,.6);
const bottleShape=new T.LatheGeometry([
  [0,-.5],[.21,-.5],[.28,-.43],[.29,-.29],[.29,.19],
  [.26,.29],[.18,.36],[.12,.4],[.12,.48],[0,.48],
].map(([x,y])=>new T.Vector2(x,y)),18);
const pickupMats={
  water:new T.MeshStandardMaterial({color:0x74ac9c,roughness:.31,metalness:.12}),
  cap:new T.MeshStandardMaterial({color:0xd9d8bd,roughness:.63}),
  label:new T.MeshStandardMaterial({color:0xd9c38b,roughness:.87}),
  medicine:new T.MeshStandardMaterial({color:0xe9e0ca,roughness:.81}),
  ink:new T.MeshStandardMaterial({color:0x9a5640,roughness:.75}),
  metal:new T.MeshStandardMaterial({color:0x7f7271,roughness:.58,metalness:.56}),
  wood:new T.MeshStandardMaterial({color:0x7e5131,roughness:.84}),
};
function pickupProp(item){
  const g=new T.Group();
  const part=(geometry,material,x,y,z,sx,sy,sz,turn=0)=>{
    const mesh=new T.Mesh(geometry,pickupMats[material]);
    mesh.position.set(x,y,z);mesh.scale.set(sx,sy,sz);mesh.rotation.z=turn;
    g.add(mesh);
  };
  if(item==='water'){
    part(bottleShape,'water',0,0,0,1,1,1);
    part(cylinder,'cap',0,.46,0,.49,.11,.49);
    part(cylinder,'label',0,-.08,0,1.055,.27,1.055);
    part(block,'ink',0,-.04,.297,.22,.025,.014);
    part(block,'ink',0,-.094,.297,.15,.022,.014);
  }else if(item==='bandage'){
    part(packet,'medicine',0,-.26,0,1,1,1);
    part(block,'ink',0,-.091,0,.12,.02,.38);
    part(block,'ink',0,-.09,0,.36,.025,.12);
  }else if(item==='planks'){
    part(block,'wood',0,-.37,.11,.96,.16,.28,.10);
    part(block,'wood',0,-.20,-.13,.91,.16,.28,-.13);
  }else{
    part(cylinder,'metal',-.11,-.20,0,.5,.75,.5,.66);
    part(block,'metal',.12,-.22,0,.37,.11,.68,-.5);
    part(block,'ink',.10,-.10,.14,.53,.10,.10,.3);
  }
  return g;
}
const colors = {floor:0x70694f,wall:0x989067,ceiling:0x81796a,prop:0x776a51,loot:0xdec581,exit:0x3f997c,enemy:0x412d26,resource:0x776c52,light:0xffe6ae};
const image = (blob) => new Promise((ok,fail)=>{
  const el = new Image(); const url = URL.createObjectURL(blob);
  el.onload=()=>{URL.revokeObjectURL(url);ok(el)};
  el.onerror=()=>{URL.revokeObjectURL(url);fail(new Error('Текстура повреждена'))};
  el.src=url;
});
function grain(kind) {
  const size=128, canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const g=canvas.getContext('2d'), data=g.createImageData(size,size);
  let seed=812321;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
  for(let y=0;y<size;y++) for(let x=0;x<size;x++){
    let shade=218+Math.floor(random()*33);
    if(kind==='wall') shade-=((x%64===0||x%64===1)?25:0)+Math.floor(Math.sin(x*.48)*6);
    if(kind==='ceiling'&&(x>124||y>124))shade-=110;
    if(kind==='floor')shade-=Math.floor((Math.sin(x*.8)*Math.cos(y*.6)+1)*8);
    const i=(y*size+x)*4;
    data.data.set([shade,shade,shade,255],i);
  }
  g.putImageData(data,0,0);
  const texture=new T.CanvasTexture(canvas);
  texture.wrapS=texture.wrapT=T.RepeatWrapping;
  texture.colorSpace=T.SRGBColorSpace;
  return texture;
}
export class Stage {
  static async create(canvas,options={}) {
    let gpu=!options.forceWebGL && Boolean(navigator.gpu);
    async function renderer(forceWebGL){
      const r=new T.WebGPURenderer({canvas,antialias:options.antialias!==false,forceWebGL,powerPreference:'high-performance'});
      await r.init();
      return r;
    }
    let r;
    try{r=await renderer(!gpu);}
    catch(error){if(!gpu)throw error; r=await renderer(true); gpu=false;}
    return new Stage(canvas,r,r.backend?.isWebGPUBackend?'WebGPU':'WebGL 2',options);
  }
  constructor(canvas,renderer,backend,options){
    this.canvas=canvas; this.renderer=renderer;this.backend=backend;this.options=options;
    this.scene=new T.Scene();
    this.camera=new T.PerspectiveCamera(73,1,0.07,170);
    this.camera.rotation.order='YXZ';
    this.scene.add(this.camera);
    this.light=new T.SpotLight(0xffedcd,15,28,0.48,.5,1.3);
    this.light.position.set(0,.01,0);
    this.light.shadow.mapSize.set(512,512);
    this.light.shadow.bias=-.001;
    this.light.target.position.set(0,0,-12);
    this.camera.add(this.light,this.light.target);
    this.dummy=new T.Object3D();
    this.group=new T.Group();
    this.scene.add(this.group);
    this.low={wall:grain('wall'),floor:grain('floor'),ceiling:grain('ceiling')};
    this.maps=new Map();this.models=new Map();this.materials=new Map();this.chunks=new Map();this.dynamic=new Map();this.playerMeshes=new Map();this.loaded=null;
    this.groundTex=grain('floor');
    this.extents=new T.Vector3();
    this.renderSettings(options);
    this.resize();
    this.observe=new ResizeObserver(()=>this.resize());
    this.observe.observe(canvas);
  }
  resize(){
    const w=Math.max(1,this.canvas.clientWidth),h=Math.max(1,this.canvas.clientHeight);
    this.renderer.setSize(w,h,false);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();
  }
  renderSettings(opts){
    this.options=opts;
    const shadows=opts.shadows===true && opts.quality!=='low';
    if(this.renderer.shadowMap)this.renderer.shadowMap.enabled=shadows;
    this.light.castShadow=shadows;
    if(this.loaded){
      const distance=Math.max(22,Math.min(160,Number(opts.distance)||82));
      const far=Math.min(distance,Number(this.loaded.fogFar)||85);
      this.scene.fog.near=Math.min(Number(this.loaded.fogNear)||17,far*.6);
      this.scene.fog.far=far;
      this.camera.far=distance+12;
      this.camera.updateProjectionMatrix();
    }
    const preset=opts.quality??'medium';
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,preset==='low'?1:preset==='ultra'?1.75:1.35));
    this.resize();
  }
  async prepare(level){
    // Load only assets actually referenced by this level; low never requests larger variants.
    this.loaded=level;
    this.clearWorld();
    this.scene.background=new T.Color(level.sky??level.fog??0x28251c);
    const fogEnd=Number(level.fogFar)||85;
    this.scene.fog=new T.Fog(level.fog??level.sky??0x28251c,Number(level.fogNear)||17,fogEnd);
    this.camera.far=Math.max(85,fogEnd+40);this.camera.updateProjectionMatrix();
    this.hemi=new T.HemisphereLight(level.ambientColor??0xffefd0,0x353326,Number(level.ambient??1.25) || 0.24);
    this.group.add(this.hemi);
    this.group.add(new T.AmbientLight(0xf0f0d7,.38));
    const keySets={texture:new Set(),model:new Set()};
    for(const c of level.chunks) for(const o of c.objects) for(const k of Object.keys(keySets)) if(o[k])keySets[k].add(o[k]);
    if(typeof level.assetBlob==='function') await Promise.all([
      ...[...keySets.texture].map(async k=>{
        try{
          const source=await image(await level.assetBlob(k));
          const tex=new T.Texture(source);tex.colorSpace=T.SRGBColorSpace;
          tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.anisotropy=4;tex.needsUpdate=true;
          this.maps.set(k,tex);
        }catch(e){console.warn('Материал: использована базовая текстура',k,e.message);}
      }),
      ...[...keySets.model].map(async k=>{
        try{
          const source=await (await level.assetBlob(k)).arrayBuffer();
          const gltf=await new GLTFLoader().parseAsync(source,'');
          const size=new T.Box3().setFromObject(gltf.scene); const center=size.getCenter(new T.Vector3());
          gltf.scene.position.sub(center);
          this.models.set(k,{scene:gltf.scene,size:size.getSize(new T.Vector3()),clips:gltf.animations});
        }catch(e){console.warn('Модель: использована базовая геометрия',k,e.message);}
      }),
    ]);
    this.group.visible=true;
    this.renderSettings(this.options);
    this.focusChunks(level.spawn,[]);
  }
  clearWorld(){
    this.group.clear();this.chunks.clear();this.dynamic.clear();this.playerMeshes.clear();
    for(const tex of this.maps.values())tex.dispose();
    for(const m of this.materials.values())m.dispose();
    for(const asset of this.models.values()) asset.scene.traverse(o=>{
      o.geometry?.dispose(); (Array.isArray(o.material)?o.material:[o.material]).filter(Boolean).forEach(m=>{ for(const v of Object.values(m))if(v?.isTexture)v.dispose();m.dispose(); });
    });
    this.maps.clear();this.models.clear();this.materials.clear();
  }
  material(o){
    const c=o.color??colors[o.kind]??0x8d8170;
    const key=`${o.kind}|${c}|${o.texture??''}`;
    if(this.materials.has(key))return this.materials.get(key);
    const map=this.maps.get(o.texture)??this.low[o.kind];
    const m=new T.MeshStandardMaterial({color:c,...(map?{map}:{}),roughness:.83,metalness:o.kind==='resource'?.22:0,
      ...(o.kind==='light'?{emissive:0xffdba6,emissiveIntensity:2.2}:o.kind==='exit'?{emissive:0x1b6843,emissiveIntensity:.7}:{})});
    this.materials.set(key,m);return m;
  }
  shape(o){
    const x=dim(o.w,1),y=dim(o.h,1),z=dim(o.d,1);
    const source=this.models.get(o.model);
    let mesh;
    if(source){
      mesh=new T.Group();const instance=clone(source.scene);
      mesh.add(instance);
      mesh.scale.set(x/Math.max(.05,source.size.x),y/Math.max(.05,source.size.y),z/Math.max(.05,source.size.z));
      if(source.clips?.length&&(o.kind==='enemy'||o.kind==='player')){
        mesh.mixer=new T.AnimationMixer(instance);mesh.mixer.clipAction(source.clips[0]).play();
      }
    }else if(o.kind==='loot'){
      mesh=pickupProp(o.item);
      mesh.scale.set(x,y,z);
    }else{
      mesh=new T.Mesh(block,this.material(o));mesh.scale.set(x,y,z);
    }
    mesh.position.set(o.x,o.y,o.z);mesh.rotation.y=(Number(o.rotationY??o.yaw)||0)*(o.rotationY!=null?Math.PI/180:1);
    mesh.userData.objectId=o.id;
    mesh.traverse(child=>{
      if(!child.isMesh)return;
      child.castShadow=!['floor','ceiling','light','preview','wall'].includes(o.kind);
      child.receiveShadow=o.kind!=='light';
    });
    return mesh;
  }
  focusChunks(pos, looted){
    if(!this.loaded)return;
    const radius=Math.min(this.options.quality==='low'?35:62,Math.max(28,(Number(this.options.distance)||82)*.76)), chunkSize=this.loaded.chunkSize??32;
    const gone=new Set(looted);
    const shown=[];
    for(const c of this.loaded.chunks){
      const cx=Number(c.x)||0,cz=Number(c.z)||0;
      const isNear=Math.hypot(pos.x-cx,pos.z-cz) <= radius+chunkSize*.75;
      const existing=this.chunks.get(c.id);
      if(!isNear){if(existing)existing.group.visible=false;continue;}
      shown.push(c);
      if(existing){existing.group.visible=true;
        for(const [id,m] of existing.loot)m.visible=!gone.has(id);
        continue;
      }
      const group=new T.Group(), loot=new Map();
      for(const o of c.objects){
        if(o.kind==='enemy'||o.kind==='spawn'||o.kind==='base')continue;
        if(o.kind==='light'){
          const m=this.shape(o);group.add(m);
          continue;
        }
        const m=this.shape(o);group.add(m);
        if(o.kind==='loot'){loot.set(String(o.id),m);m.visible=!gone.has(String(o.id))}
      }
      this.chunks.set(c.id,{group,loot});this.group.add(group);
    }
    if(!this.fillLights) this.fillLights=[];
    const nearest=shown.flatMap(c=>c.objects).filter(o=>o.kind==='light').sort((a,b)=>Math.hypot(a.x-pos.x,a.z-pos.z)-Math.hypot(b.x-pos.x,b.z-pos.z)).slice(0,4);
    while(this.fillLights.length<4){
      const light=new T.PointLight(0xffd8a1,0,14,1.5);
      this.fillLights.push(light);
    }
    for(let i=0;i<4;i++){const light=this.fillLights[i],p=nearest[i];
      if(light.parent!==this.group)this.group.add(light);
      if(p){light.position.set(p.x,p.y-.1,p.z);light.color.set(p.color??0xffd8a1);light.intensity=p.intensity??8;}
      else light.intensity=0;
    }
  }
  sync(objects,keySet='dynamic'){
    const cache=keySet==='players'?this.playerMeshes:this.dynamic;
    const alive=new Set();
    for(const o of objects){
      const id=String(o.id);alive.add(id);
      let m=cache.get(id);if(!m){m=this.shape(o);cache.set(id,m);this.group.add(m);}
      if(keySet==='players')m.position.lerp(this.extents.set(o.x,o.y,o.z),.22);else m.position.set(o.x,o.y,o.z);
      m.rotation.y=Number(o.yaw)||0;
      if(m.mixer)m.mixer.update(1/60);
    }
    for(const [id,m] of cache)if(!alive.has(id)){this.group.remove(m);cache.delete(id);}
  }
  frame(eye,yaw,pitch,{flashlight=true,bob=0}={}){
    this.camera.position.set(eye.x,eye.y+bob,eye.z);
    this.camera.rotation.set(pitch,yaw,bob*.025,'YXZ');
    this.light.intensity=flashlight?17:0;
    this.renderer.render(this.scene,this.camera);
  }
}
