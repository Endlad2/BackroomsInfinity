import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildCollision,stepMotion,targetObject,spawnHeading} from '../game/core/physics.js';
test('ground, jump, wall collision',()=>{
  const col=buildCollision([{kind:'floor',x:0,y:-.10,z:0,w:8,h:.2,d:8},{kind:'wall',x:0,y:1.3,z:-1,w:6,h:2.6,d:.2}]);
  let p={x:0,y:.02,z:0,grounded:true,vy:0};
  for(let f=0;f<80;f++)p=stepMotion(p,{dz:-3},1/60,col);
  assert.ok(p.z>-.7&&p.z<-.4); assert.ok(p.grounded);
  p=stepMotion(p,{jump:true},1/60,col);
  assert.ok(p.y>.05&&!p.grounded);
  for(let f=0;f<100;f++)p=stepMotion(p,{},1/60,col);
  assert.ok(p.grounded); assert.ok(Math.abs(p.y-.018)<.002);
});
test('face an interactable instead of selecting behind',()=>{
  const a={x:.4,y:1,z:-2},b={x:0,y:1,z:2};
  assert.equal(targetObject([a,b],{x:0,y:1,z:0},0,0),a);
});

test('spawn turns toward a walkable corridor instead of a wall',()=>{
  const col=buildCollision([{kind:'floor',x:0,y:-.10,z:1,w:6,h:.2,d:12},{kind:'wall',x:0,y:1.3,z:-.65,w:6,h:2.6,d:.2}]);
  const yaw=spawnHeading({x:0,y:.02,z:0},col,0);
  assert.ok(Math.cos(yaw)<0, 'must face toward the clear half of the hall');
});
