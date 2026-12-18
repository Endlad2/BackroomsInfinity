const clamps=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
const solidKinds=new Set(['wall','floor','ceiling','prop','resource']);
const bound=(o)=>{
  const w=o.w??1,h=o.h??1,d=o.d??1;
  const angle=(o.rotationY??0)*Math.PI/180;
  const a=Math.abs(Math.cos(angle)),b=Math.abs(Math.sin(angle));
  const x=(a*w+b*d)/2,z=(b*w+a*d)/2;
  return {x1:o.x-x,x2:o.x+x,y1:o.y-h/2,y2:o.y+h/2,z1:o.z-z,z2:o.z+z,object:o};
};
export function buildCollision(objects){
  const grid=new Map(),cell=8;
  for(const o of objects){
    if(!(o.solid??solidKinds.has(o.kind)))continue;
    const b=bound(o);
    for(let x=Math.floor(b.x1/cell);x<=Math.floor(b.x2/cell);x++)for(let z=Math.floor(b.z1/cell);z<=Math.floor(b.z2/cell);z++){
      const k=x+':'+z;
      if(!grid.has(k))grid.set(k,[]);
      grid.get(k).push(b);
    }
  }
  return (x,z,r=.35)=>{
    const seen=new Set();
    for(let i=Math.floor((x-r)/cell);i<=Math.floor((x+r)/cell);i++)for(let j=Math.floor((z-r)/cell);j<=Math.floor((z+r)/cell);j++){
      for(const b of grid.get(i+':'+j)??[])if(x+r>b.x1&&x-r<b.x2&&z+r>b.z1&&z-r<b.z2)seen.add(b);
    }
    return [...seen];
  };
}
export function stepMotion(p,{dx=0,dz=0,jump=false,crouch=false},dt,collision){
  const radius=.28,height=crouch?1.12:1.75,skin=.018;
  const t=clamps(dt,0,.05);
  if(!crouch&&collision(p.x,p.z,radius).some(b=>b.y1>p.y+1.12&&b.y1<p.y+height-.01&&b.y2>p.y+skin)){
    crouch=true;
  }
  const h=crouch?1.12:1.75;
  let x=p.x,y=p.y,z=p.z,grounded=false,vy=p.vy??0;
  if(jump&&p.grounded&&!crouch)vy=4.8;
  vy=Math.max(-20,vy-13.6*t);
  for(const [axis,delta] of [['x',dx*t],['z',dz*t]]){
    const nx=x+(axis==='x'?delta:0),nz=z+(axis==='z'?delta:0);
    const blockers=collision(nx,nz,radius).filter(b=>b.y2>y+skin&&b.y1<y+h-.01);
    if(!blockers.length){x=nx;z=nz;}
    else if(p.grounded){
      const step=Math.max(...blockers.map(b=>b.y2));
      if(step-y<=.29&&step-y>=0&&!collision(nx,nz,radius).some(b=>b.y2>step+skin&&b.y1<step+h-.01)){
        x=nx;z=nz;y=step+skin;
      }
    }
  }
  const ny=y+vy*t, over=collision(x,z,radius);
  if(vy<=0){
    const tops=over.filter(b=>b.y2<=y+skin+.01&&b.y2>=ny-skin).map(b=>b.y2);
    if(tops.length){y=Math.max(...tops)+skin;vy=0;grounded=true;}else y=ny;
  }else{
    const bottoms=over.filter(b=>b.y1>=y+h-.025&&b.y1<=ny+h+skin).map(b=>b.y1);
    if(bottoms.length){y=Math.min(...bottoms)-h-skin;vy=0;}else y=ny;
  }
  return {x,y,z,vy,grounded,crouch};
}
export function targetObject(objects,pos,yaw,pitch,maxDist=3.0){
  const fx=-Math.sin(yaw)*Math.cos(pitch),fy=Math.sin(pitch),fz=-Math.cos(yaw)*Math.cos(pitch);
  let picked=null,score=0;
  for(const o of objects){
    const x=o.x-pos.x,y=o.y-pos.y,z=o.z-pos.z,d=Math.hypot(x,y,z);
    if(d>maxDist || d<.08)continue;
    const dot=(x*fx+y*fy+z*fz)/d;
    if(dot<.58&&d>1.25)continue;
    const s=dot+(.55-d/maxDist)*.65;
    if(!picked||s>score){picked=o;score=s;}
  }
  return picked;
}

/** Face an open aisle on arrival without changing map connectivity or spawn coordinates. */
export function spawnHeading(point, collision, preferred=0) {
  let best=preferred,score=-1;
  for(let i=0;i<8;i++){
    const angle=preferred+i*Math.PI/4;
    let sight=0;
    for(let d=.4;d<=12;d+=.3){
      const x=point.x-Math.sin(angle)*d,z=point.z-Math.cos(angle)*d;
      const walls=collision(x,z,.21);
      const hasFloor=walls.some(b=>b.object.kind==='floor'&&b.y2<=point.y+.7&&b.y2>=point.y-1.6);
      if(!hasFloor||walls.some(b=>b.y1<point.y+1.5&&b.y2>point.y+.5))break;
      sight=d;
    }
    const adjusted=sight-(i===0?0:.65);
    if(adjusted>score){score=adjusted;best=angle;}
  }
  return best;
}
