export const VERSION = 1;
export const MAX_FRAME = 24 * 1024;
export const levelValid = value => Number.isInteger(value) && value >= 0 && value <= 30;
export const cleanName = value => String(value ?? '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 28);
export const cleanChat = value => String(value ?? '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 240);
export function peerId(code) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new Error('Введи ровно шесть цифр.');
  return 'bi-' + btoa(code);
}
export function makeCode(random = crypto) {
  // Reject the incomplete upper range to avoid modulo bias.
  const value = new Uint32Array(1);
  do random.getRandomValues(value); while (value[0] >= 4294000000);
  return String(value[0] % 1000000).padStart(6, '0');
}
export const frame = (type, data) => ({v: VERSION, type, data});
export function readFrame(input) {
  if (typeof input !== 'string' || input.length > MAX_FRAME) return null;
  try {
    const f = JSON.parse(input);
    return f && f.v === VERSION && typeof f.type === 'string' && f.type.length <= 32
      && f.data !== null && typeof f.data === 'object' && !Array.isArray(f.data) ? f : null;
  } catch { return null; }
}
export function position(value) {
  if (!value || !['x','y','z','yaw','pitch'].every(k => Number.isFinite(value[k]))) return null;
  if (Math.abs(value.x) > 16000 || Math.abs(value.z) > 16000 || Math.abs(value.y) > 2500) return null;
  return {x:value.x,y:value.y,z:value.z,yaw: (value.yaw % (2*Math.PI)),pitch:Math.max(-1.58,Math.min(1.58,value.pitch)),animation:['idle','walk','run','crouch','jump'].includes(value.animation) ? value.animation : 'idle'};
}
export function movementAllowed(previous, next, dt) {
  return Math.hypot(previous.x-next.x,previous.y-next.y,previous.z-next.z) <= 3.5 + 13*Math.min(0.7,Math.max(0,dt));
}
export function quota(limit, windowMs) {
  let start=0, calls=0;
  return (now=Date.now()) => {
    if (now-start >= windowMs || now < start) { start=now; calls=0; }
    return ++calls <= limit;
  };
}
export function emit(target,type,detail) {
  target.dispatchEvent(new CustomEvent(type,{detail}));
}
