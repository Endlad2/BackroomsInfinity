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
const forms = {box:block, cylinder:new T.CylinderGeometry(.5,.5,1,18),
  cone:new T.ConeGeometry(.5,1,16),sphere:new T.SphereGeometry(.5,14,9),
  plane:new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),torus:new T.TorusGeometry(.38,.12,8,24)};
function waveMap() {
  const size=96,canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const g=canvas.getContext('2d'),img=g.createImageData(size,size);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=x/size*Math.PI*2,v=y/size*Math.PI*2;
    const dx=Math.cos(u*2+v*3)*.52+Math.sin(u*4-v)*.18;
    const dy=Math.cos(u*2+v*3)*.36+Math.sin(v*3+u)*.30;
    img.data.set([128+67*dx,128+67*dy,240,255],(y*size+x)*4);
  }
  g.putImageData(img,0,0);
  const texture=new T.CanvasTexture(canvas);
  texture.wrapS=texture.wrapT=T.RepeatWrapping;
  texture.repeat.set(10,10);
  return texture;
}
function makeSky(horizon,zenith){
  const sphere=new T.SphereGeometry(1,28,12);
  const v=sphere.attributes.position, rgb=[];
  const h=new T.Color(horizon),z=new T.Color(zenith),weight=new T.Color();
  for(let i=0;i<v.count;i++){
    const t=Math.max(0, v.getY(i));
    weight.copy(h).lerp(z,Math.pow(t,.63));rgb.push(weight.r,weight.g,weight.b);
  }
  sphere.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  const mesh=new T.Mesh(sphere,new T.MeshBasicMaterial({side:T.BackSide,vertexColors:true,
    depthWrite:false,fog:false,toneMapped:false}));
  mesh.renderOrder=-1000;mesh.frustumCulled=false;
  return mesh;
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
    this.waterNormal=waveMap();
    this.repeatMaps=new Map();this.skyMesh=null;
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
    this.renderer.toneMapping=T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure=Math.min(2.5,Math.max(.15,level.exposure??1));
    if(level.horizon&&level.zenith){
      this.skyMesh=makeSky(level.horizon,level.zenith);
      this.group.add(this.skyMesh);
    }
    const fogEnd=Number(level.fogFar)||85;
    this.scene.fog=new T.Fog(level.fog??level.sky??0x28251c,Number(level.fogNear)||17,fogEnd);
    this.camera.far=Math.max(85,fogEnd+40);this.camera.updateProjectionMatrix();
    this.hemi=new T.HemisphereLight(level.ambientColor??0xffefd0,0x353326,Number(level.ambient??1.25) || 0.24);
    this.group.add(this.hemi);
    this.group.add(new T.AmbientLight(level.ambientColor??0xf0f0d7,level.zenith?.24:.30));
    if(level.sunIntensity>0){
      const sun=new T.DirectionalLight(level.sunColor,Math.min(4,level.sunIntensity));
      sun.position.set(-18,37,-12);this.group.add(sun);
    }
    this.light.color.set(level.zenith?0xeaf0ff:0xffe6c6);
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
    if(this.skyMesh){this.skyMesh.geometry.dispose();this.skyMesh.material.dispose();this.skyMesh=null;}
    for(const c of this.chunks.values())c.group.traverse(o=>{if(o.isInstancedMesh)o.dispose();});
    this.group.clear();this.chunks.clear();this.dynamic.clear();this.playerMeshes.clear();
    for(const tex of this.repeatMaps.values())tex.dispose();
    this.repeatMaps.clear();
    for(const tex of this.maps.values())tex.dispose();
    for(const m of this.materials.values())m.dispose();
    for(const asset of this.models.values()) asset.scene.traverse(o=>{
      o.geometry?.dispose(); (Array.isArray(o.material)?o.material:[o.material]).filter(Boolean).forEach(m=>{ for(const v of Object.values(m))if(v?.isTexture)v.dispose();m.dispose(); });
    });
    this.maps.clear();this.models.clear();this.materials.clear();
  }
  material(o){
    const c=o.color??colors[o.kind]??0x8d8170;
    const style=o.surfaceStyle;
    const opacity=o.opacity??1;
    const rx=o.repeatX??1, ry=o.repeatY??1;
    const key=`${o.kind}|${c}|${o.texture??''}|${style??''}|${opacity}|${rx}|${ry}`;
    if(this.materials.has(key))return this.materials.get(key);
    let map=style==='water'||style==='glass'?null:this.maps.get(o.texture)??this.low[o.kind];
    if(map&&(rx!==1||ry!==1)){
      const opt=`${map.uuid}|${rx}|${ry}`;
      if(!this.repeatMaps.has(opt)){
        const tex=map.clone(); tex.repeat.set(rx,ry);tex.needsUpdate=true;this.repeatMaps.set(opt,tex);
      }
      map=this.repeatMaps.get(opt);
    }
    let spec={color:c,...(map?{map}:{}),roughness:.85,metalness:o.kind==='resource'?.22:0,
      ...(o.kind==='light'?{emissive:c,emissiveIntensity:2.3}:o.kind==='exit'?{emissive:0x155053,emissiveIntensity:.7}:{})};
    if(style==='water') Object.assign(spec,{normalMap:this.waterNormal,normalScale:new T.Vector2(.34,.34),roughness:.23,metalness:.18});
    if(style==='metal')Object.assign(spec,{roughness:.37,metalness:.54});
    if(style==='glass')Object.assign(spec,{roughness:.18,metalness:.20});
    if(style==='stone'||style==='sand')Object.assign(spec,{roughness:.97,metalness:0});
    if(style==='neon'||style==='star')Object.assign(spec,{emissive:c,emissiveIntensity:style==='star'?1.1:1.75});
    if(opacity<1||style==='glass')Object.assign(spec,{opacity:opacity<1?opacity:.47,transparent:true,depthWrite:false,side:T.DoubleSide});
    if(o.form==='plane')spec.side=T.DoubleSide;
    const m=new T.MeshStandardMaterial(spec);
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
      mesh=new T.Mesh(forms[o.form]??block,this.material(o));mesh.scale.set(x,y,z);
    }
    mesh.position.set(o.x,o.y,o.z);
    const deg=Math.PI/180;
    mesh.rotation.set((o.rotationX??0)*deg,(Number(o.rotationY??o.yaw)||0)*(o.rotationY!=null?deg:1),(o.rotationZ??0)*deg,'YXZ');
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
      const group=new T.Group(), loot=new Map(), batches=new Map();
      for(const o of c.objects){
        if(o.kind==='enemy'||o.kind==='spawn'||o.kind==='base')continue;
        const material=this.material(o);
        if(o.kind==='loot'||o.model||material.transparent){
          const m=this.shape(o);group.add(m);
          if(o.kind==='loot'){loot.set(String(o.id),m);m.visible=!gone.has(String(o.id));}
          continue;
        }
        const geom=forms[o.form]??block;
        const castShadow=!['floor','ceiling','light','wall'].includes(o.kind);
        const key=`${geom.uuid}:${material.uuid}:${castShadow}`;
        if(!batches.has(key))batches.set(key,{geom,material,castShadow,rows:[]});
        batches.get(key).rows.push(o);
      }
      for(const {geom,material,castShadow,rows} of batches.values()){
        if(rows.length===1){group.add(this.shape(rows[0]));continue;}
        const mesh=new T.InstancedMesh(geom,material,rows.length);
        const deg=Math.PI/180;
        for(let i=0;i<rows.length;i++){
          const o=rows[i],d=this.dummy;
          d.position.set(o.x,o.y,o.z);
          d.rotation.set((o.rotationX??0)*deg,(o.rotationY??0)*deg,(o.rotationZ??0)*deg,'YXZ');
          d.scale.set(dim(o.w,1),dim(o.h,1),dim(o.d,1));
          d.updateMatrix();
          mesh.setMatrixAt(i,d.matrix);
        }
        mesh.instanceMatrix.needsUpdate=true;
        mesh.castShadow=castShadow;mesh.receiveShadow=rows[0].kind!=='light';
        mesh.computeBoundingSphere();group.add(mesh);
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
      if(p){light.position.set(p.x,p.y-.1,p.z);light.color.set(p.color??0xffd8a1);light.intensity=(p.intensity??1)*3.3;}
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
    if(this.skyMesh){
      this.skyMesh.position.copy(this.camera.position);
      this.skyMesh.scale.setScalar(this.camera.far*.89);
    }
    const t=performance.now()/1000;
    this.waterNormal.offset.set((t*.012)%1,(t*.008)%1);
    this.camera.rotation.set(pitch,yaw,bob*.025,'YXZ');
    this.light.intensity=flashlight?17:0;
    this.renderer.render(this.scene,this.camera);
  }
}
