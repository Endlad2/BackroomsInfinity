export const defaults = Object.freeze({forward:'KeyW',back:'KeyS',left:'KeyA',right:'KeyD',
  sprint:'ShiftLeft',crouch:'ControlLeft',jump:'Space',interact:'KeyE',inventory:'Tab',flashlight:'KeyF',attack:'Mouse0',rotate:'KeyR'});
const BLOCK_TAGS=new Set(['INPUT','SELECT','TEXTAREA','BUTTON']);
export function controls(canvas,{enabled,onAction,onPause,settings}){
  let dx=0,dy=0,touch=null,cleanup=[];
  const held=new Set(), binds=()=>({...defaults,...settings()?.binds});
  function action(a,yes){
    if(yes){if(!held.has(a)){held.add(a);onAction(a);}}
    else held.delete(a);
  }
  const listen=(target,type,fn,opts)=>{target.addEventListener(type,fn,opts);cleanup.push(()=>target.removeEventListener(type,fn,opts));};
  listen(window,'keydown',e=>{
    if(BLOCK_TAGS.has(e.target?.tagName)&&e.target!==canvas)return;
    if(e.code===(binds().pause??'Escape')){if(enabled()){e.preventDefault();onPause();}return;}
    if(!enabled())return;
    if(/^Digit[1-4]$/.test(e.code)){onAction('slot'+e.code.at(-1));return;}
    const a=Object.keys(binds()).find(x=>binds()[x]===e.code);
    if(a){e.preventDefault();if(!e.repeat)action(a,true);}
  });
  listen(window,'keyup',e=>{for(const a of Object.keys(binds()))if(binds()[a]===e.code)action(a,false);});
  listen(window,'blur',()=>held.clear());
  listen(document,'mousemove',e=>{if(enabled()&&document.pointerLockElement===canvas){dx+=e.movementX;dy+=e.movementY;}});
  listen(canvas,'pointerdown',e=>{
    if(!enabled())return;
    if(e.pointerType==='touch'||e.pointerType==='pen'){touch={id:e.pointerId,x:e.clientX,y:e.clientY};canvas.setPointerCapture?.(e.pointerId);}
    else if(e.button===0){
      if(document.pointerLockElement!==canvas){
        canvas.focus({preventScroll:true});
        try{canvas.requestPointerLock?.()?.catch(()=>{});}catch{}
      }else onAction('attack');
    }
  });
  listen(canvas,'pointermove',e=>{if(touch?.id===e.pointerId&&enabled()){const gain=Number(settings()?.touchSensitivity)||1;dx+=(e.clientX-touch.x)*gain;dy+=(e.clientY-touch.y)*gain;touch.x=e.clientX;touch.y=e.clientY;}});
  listen(canvas,'pointerup',e=>{if(touch?.id===e.pointerId)touch=null;});
  listen(canvas,'pointercancel',()=>{touch=null;});
  return {
    held,mobile:action,
    consumeLook(){const out=[dx,dy];dx=dy=0;return out;},
    release(){held.clear();touch=null;dx=dy=0;if(document.pointerLockElement===canvas)document.exitPointerLock();},
    destroy(){cleanup.forEach(fn=>fn());},
  };
}
