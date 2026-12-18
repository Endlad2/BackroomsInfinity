// Optional: install Playwright separately, or point PLAYWRIGHT_MODULE at an existing setup.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs/promises');
(async () => {
  const b = await chromium.launch({...(process.env.CHROMIUM ? {executablePath:process.env.CHROMIUM} : {}), args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const p = await b.newPage({viewport:{width:840,height:500}});
  const levels=Array.from({length:31},(_,i)=>i);
  const out=process.env.QA_OUT || 'test-results/level-screens';
  await fs.mkdir(out,{recursive:true});
  await p.addInitScript(()=>{
    localStorage.setItem('bi:storage-intro','seen');
    localStorage.setItem('bi-settings',JSON.stringify({quality:'low',vhs:false,backend:'webgl',volume:0}));
  });
  const errors=[];
  p.on('pageerror', e=>errors.push(String(e)));
  const base=new URL(process.env.GAME_URL || 'http://127.0.0.1:4185/BackroomsInfinity/');
  base.searchParams.set('webgl','1');
  await p.goto(base.href); console.log('Page loaded:',await p.title());
  const button=(name)=>p.getByRole('button',{name,exact:true});
  const rows=[];
  for(const id of levels) {
    console.log('Trying',id); await p.locator('.bi-menu-link').first().click({timeout:25_000});
    await button('Одиночная игра').click();
    await button('Новое сохранение').click();
    await p.getByPlaceholder('Имя сохранения').fill('Browser QA '+id);
    await p.locator('select').selectOption(String(id));
    await button('Начать исследование').click();
    await p.waitForFunction(id=>document.documentElement.dataset.level===String(id)&&document.body.classList.contains('in-game'),id,{timeout:22_000});
    await p.waitForTimeout(125);
    console.log('Spawned',id); await p.locator('#world').focus(); await p.keyboard.press('e');
    await p.keyboard.down('w');
    await p.waitForTimeout(900);
    await p.keyboard.up('w');
    await p.keyboard.press('Space');
    await p.waitForTimeout(140);
    await p.screenshot({path:out+'/level-'+String(id).padStart(2,'0')+'.jpg',quality:81});
    await p.locator('.bi-hud-actions button').first().click({timeout:8_000});
    await button('Сохранить').click({timeout:5_000});
    await p.waitForFunction(id=>Object.keys(localStorage).some(k=>k.startsWith('backrooms-infinity:v1:save:')&&JSON.parse(localStorage[k]).level===id&&Math.hypot(JSON.parse(localStorage[k]).position?.x??0,JSON.parse(localStorage[k]).position?.z??0)>.2),id,{timeout:5_000});
    const result=await p.evaluate((id)=>{
      const s=Object.keys(localStorage).filter(k=>k.startsWith('backrooms-infinity:v1:save:')&&!k.endsWith(':backup')).map(k=>JSON.parse(localStorage[k])).find(x=>x.level===id);
      return {id,pos:s.position,looted:s.looted?.length??0,backend:document.documentElement.dataset.renderer};
    },id);
    if(Math.hypot(result.pos.x,result.pos.z)<.2) throw new Error('Movement not recorded on '+JSON.stringify(result));
    rows.push(result);
    console.log(JSON.stringify(result));
    await button('В главное меню').click();
  }
  await fs.writeFile(out+'/records.json',JSON.stringify({errors,rows},null,2));
  await b.close();
})().catch(err=>{console.error(err);process.exit(1)});
