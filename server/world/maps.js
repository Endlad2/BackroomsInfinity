import {readFile} from 'node:fs/promises';
const filename = new URL('../../content/levels/world-index.json', import.meta.url);
let worldIndex;
const SIZE=16000;
const value = (x,k) => Number.isFinite(x[k]) && Math.abs(x[k]) <= SIZE;
export async function loadMap(id){
  worldIndex ??= readFile(filename,'utf8').then(text=>JSON.parse(text));
  const map=(await worldIndex)[id];
  if(map?.id!==id||!Array.isArray(map.objects)||!map.spawn || !['x','y','z'].every(k=>value(map.spawn,k)))return null;
  const objects=map.objects.filter(o=>typeof o.id==='string'&&['x','y','z'].every(k=>value(o,k)));
  const solids=objects.filter(o=>o.solid===true&&o.kind!=='floor'&&o.kind!=='ceiling'&&['w','h','d'].every(k=>value(o,k)&&o[k]>0));
  const floors=objects.filter(o=>o.kind==='floor'&&value(o,'w')&&value(o,'d')&&o.w>0&&o.d>0);
  const bounds=floors.length?{
    minX:Math.min(...floors.map(o=>o.x-o.w/2)),maxX:Math.max(...floors.map(o=>o.x+o.w/2)),
    minZ:Math.min(...floors.map(o=>o.z-o.d/2)),maxZ:Math.max(...floors.map(o=>o.z+o.d/2)),
  }:null;
  return {spawn:map.spawn,bounds,solids,floors,enemies:objects.filter(o=>o.kind==='enemy'),hazards:objects.filter(o=>o.kind==='hazard'),exits:objects.filter(o=>o.kind==='exit'&&Number.isInteger(o.target)),loot:objects.filter(o=>o.kind==='loot'&&typeof o.item==='string'),resources:objects.filter(o=>o.kind==='resource')};
}
