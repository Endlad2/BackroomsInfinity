import './style.css';
import * as core from '../core/index.js';

const h = (tag, cls, content) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (content != null) node.textContent = content;
  return node;
};
const btn = (label, action, cls='bi-button') => {
  const node = h('button', cls, label);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
};
const section = (caption, className = '') => {
  const el = h('section', className);
  el.append(h('h3', '', caption));
  return el;
};

const defaults = Object.freeze({
  quality:'medium', backend:'auto', sensitivity:1, touchSensitivity:1, volume:0.65,
  music:0.55, effects:0.72, entities:0.75, vhs:true, shadows:true,
  antialias:true, distance:80, invert:false, bindings:{
    forward:'KeyW', backward:'KeyS', left:'KeyA', right:'KeyD', sprint:'ShiftLeft',
    crouch:'ControlLeft', jump:'Space', interact:'KeyE', inventory:'Tab',
    pause:'Escape', flashlight:'KeyF', attack:'Mouse0', rotate:'KeyR',
  },
});
const actions = {forward:'Вперёд',backward:'Назад',left:'Влево',right:'Вправо',sprint:'Бег',crouch:'Присесть',jump:'Прыжок',interact:'Взаимодействие',inventory:'Рюкзак',pause:'Пауза',flashlight:'Фонарь',attack:'Атака',rotate:'Поворот предмета'};
const materialNames = {wood:'Дерево',stone:'Камень',iron:'Железо',copper:'Медь',electricity:'Электричество',fiber:'Волокно',electronics:'Электроника'};
const levelName = x => x?.title || x?.name || '';
const levelNumber = n => String(n ?? 0).padStart(2,'0');
const prettyKey = key => (key ?? '').replace(/^Key/,'').replace(/^Digit/,'').replace('ShiftLeft','Shift').replace('ControlLeft','Ctrl').replace('Mouse0','ЛКМ').replace('Space','Пробел');
const plainLabel = (record,id) => (typeof record === 'string'?record:null) || record?.name || record?.title || record?.label || materialNames[id] || id;
const publicFile = path => new URL(path,new URL(import.meta.env?.BASE_URL??'./',document.baseURI));
const sizes = v => (Number(v)||0).toLocaleString('ru-RU',{maximumFractionDigits:1});

function readSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('bi:interface-settings') || '{}');
    return {...defaults,...saved,bindings:{...defaults.bindings,...saved?.bindings}};
  } catch { return {...defaults,bindings:{...defaults.bindings}}; }
}

export function createInterface(opts = {}) {
  const {root = document.getElementById('ui'), catalog = [], store,
    onStart, onExit, onResume, onSettings, onNetwork, onPlace, onAbortPlacement,
    onUse, onSave, onSelect, onInput, onTouch, onRespawn, onState, onQuit, onTouchLook, onSuspend, onWorldOperation, onWorldClans} = opts;
  if (!root) throw new Error('Не найден контейнер интерфейса #ui');
  let state = null, ctx = {}, overlay = 'home', backend = '—', settings = readSettings();
  let activeNetwork, detachLobby, selectedSlot, activeChest = null;
  let notification, settingsBack, captureCleanup, route = 0;
  let audioUnlocked=false,menuAudio,menuTimer,menuTrack=0;
  const beds=['fluorescent','mechanical','drip'];
  const menuScreens=new Set(['home','quit','play','storage','saves','new','network','role','networkForm','credits']);
  function playMenuAudio(advance=false) {
    if(!audioUnlocked||!(menuScreens.has(overlay)||overlay==='settings'&&!state)) {
      menuAudio?.pause();clearTimeout(menuTimer);menuTimer=undefined;return;
    }
    const vol=Math.max(0,Math.min(1,Number(settings.volume)*Number(settings.music)*.46));
    if(!vol){menuAudio?.pause();return;}
    if(advance||!menuAudio) {
      if(advance)menuTrack=(menuTrack+1)%beds.length;
      menuAudio?.pause();
      menuAudio=new Audio(publicFile(`assets/audio/${beds[menuTrack]}.ogg`));
      menuAudio.loop=true;
    }
    menuAudio.volume=vol;
    void menuAudio.play().catch(()=>{});
    if(!menuTimer)menuTimer=setTimeout(()=>{menuTimer=undefined;playMenuAudio(true);},12000);
  }
  let modal, hudView, networkMode, lobbyRender, clanState, clanInvite;
  root.classList.add('bi');
  root.addEventListener('pointerdown',()=>{audioUnlocked=true;playMenuAudio();},{once:true});
  const shell = h('div','bi-shell');
  const plates = h('div','bi-plates');
  for(const name of ['archive_wallpaper','damp_concrete','pool_ceramic']){
    const plate=h('div','bi-plate');
    plate.style.setProperty('--plate',`url(${publicFile('assets/textures/'+name+'-medium.jpg').href})`);
    plates.append(plate);
  }
  shell.append(plates);
  const noise = h('div','bi-noise');
  noise.setAttribute('aria-hidden','true');
  const layer = h('div','bi-layer');
  const alerts = h('output','bi-toast');
  alerts.setAttribute('role','status');
  root.replaceChildren(shell,noise,layer,alerts);

  function notify(message) {
    alerts.textContent = String(message ?? '');
    alerts.classList.add('visible');
    clearTimeout(notification);
    notification = setTimeout(()=>alerts.classList.remove('visible'),2700);
  }
  function show(next) {
    if (captureCleanup) captureCleanup();
    route++;
    overlay = next;
    root.dataset.overlay = next;
    playMenuAudio();
    shell.hidden = next === 'hud';
    layer.replaceChildren();
    hudView = null;
    if(next==='pause'||next==='inventory'||next==='death')onSuspend?.(next);
    root.dispatchEvent(new CustomEvent('bi:overlay',{detail:next,bubbles:true}));
  }
  function brand(note='АРХИВ НЕНАЙДЕННЫХ МЕСТ') {
    const a = h('div','bi-brand');
    a.append(h('span','bi-brand-index','B / I'),h('span','bi-brand-rule'),h('span','bi-brand-note',note));
    return a;
  }
  function panel(title, tag, back, wide=false) {
    modal = h('article', wide ? 'bi-panel bi-wide':'bi-panel');
    modal.setAttribute('aria-labelledby','bi-screen-heading');
    const head=h('header','bi-panel-head');
    const strip=h('div','bi-panel-strip');
    if(back)strip.append(btn('‹ Назад',back,'bi-back'));
    else strip.append(h('span','bi-panel-origin','ПОЛЕВОЙ АРХИВ'));
    if(tag)strip.append(h('p','bi-kicker',tag));
    const label=h('h2','bi-heading',title);label.id='bi-screen-heading';
    head.append(strip,label);
    modal.append(head);
    layer.append(modal);
    return modal;
  }
  function bodyText(cls, text) {
    return h('p',cls,text);
  }
  function field(label, el, desc) {
    const row = h('label','bi-field');
    row.append(h('span','bi-field-label',label),el);
    if (desc) row.append(h('small','bi-muted',desc));
    return row;
  }
  function textInput(value='', placeholder='', maxLength=64) {
    const input = h('input','bi-input');
    input.type='text'; input.value=value; input.placeholder=placeholder; input.maxLength=maxLength;
    return input;
  }
  function select(entries, value) {
    const el=h('select','bi-input');
    for (const [k,v] of entries) {const option=h('option','',v); option.value=k; el.append(option);}
    el.value=String(value);
    return el;
  }
  function pickLevel(value=0) {
    return select(catalog.map(l=>[l.id,`Ур. ${levelNumber(l.id)} — ${levelName(l)}`]),value);
  }
  function changeSettings(update) {
    const bindings=update.bindings??update.binds;
    settings={...settings,...update,bindings:{...settings.bindings,...bindings}};
    if(bindings?.back && !bindings.backward)settings.bindings.backward=bindings.back;
    delete settings.bindings.back;
    settings.binds={...settings.bindings,back:settings.bindings.backward};
    try { localStorage.setItem('bi:interface-settings',JSON.stringify(settings)); } catch {}
    root.classList.toggle('bi-no-vhs',!settings.vhs);
    playMenuAudio();
    onSettings?.(settings);
  }
  function rows(container, ...nodes) {
    const wrap=h('div','bi-row');
    wrap.append(...nodes);
    container.append(wrap);
    return wrap;
  }
  function clearLobby() {
    detachLobby?.();
    detachLobby=null;
    activeNetwork?.close?.();
    activeNetwork=null;networkMode=null;clanState=null;clanInvite=null;
  }
  // The paths are local game renders, never downloaded wiki photography.
  const menuStills=Object.freeze({
    0:'assets/stills/level-00.jpg',
    1:'assets/stills/level-01.jpg',
    7:'assets/stills/level-07.jpg',
  });
  let activeReel=0;
  const reel=[
    {id:0,texture:'archive_wallpaper',tone:'#9e8859',caption:'Люминесцентный гул'},
    {id:1,texture:'damp_concrete',tone:'#638083',caption:'Складские пролёты'},
    {id:7,texture:'pool_ceramic',tone:'#42627c',caption:'Вода за дверью'},
  ];
  function home() {
    state=null;
    show('home');
    const page=h('main','bi-home');
    const mast=h('header','bi-home-mast');
    mast.append(brand('ПОЛЕВОЙ АРХИВ'),h('span','bi-home-signal','СИГНАЛ ПРИНЯТ'));
    const cover=h('div','bi-cover');
    const hero=h('div','bi-hero');
    hero.append(h('p','bi-kicker','НАЙДЕННАЯ КАССЕТА  /  BI–001'));
    const title=h('h1','bi-title');
    title.append(h('span','','BACKROOMS'),h('span','bi-title-second','INFINITY'));
    hero.append(title,h('p','bi-subtitle','Исследуй Закулисье. Выживи там, где выхода не было.'));
    cover.append(hero);
    const menu=h('nav','bi-home-nav');
    menu.setAttribute('aria-label','Главное меню');
    const links=[['Играть',play,'01'],['Настройки',()=>settingsView(home),'02'],['Авторы',credits,'03'],['Выйти из игры',quit,'04']];
    for (const [name,doIt,n] of links) {
      const link=btn('',doIt,'bi-menu-link'+(n==='01'?' bi-menu-primary':''));
      link.append(h('small','',n),h('strong','',name),h('span','',n==='01'?'→':'›'));
      menu.append(link);
    }
    cover.append(menu);
    const preview=h('figure','bi-reel');
    const frame=h('div','bi-reel-screen');
    const diorama=h('div','bi-diorama');
    diorama.setAttribute('aria-hidden','true');
    for(const plane of ['back','roof','left','right','ground','lamp'])diorama.append(h('i','bi-plane bi-plane-'+plane));
    const still=h('img','bi-reel-image');
    still.hidden=true;still.alt='';still.decoding='async';
    const frameMeta=h('div','bi-reel-meta');
    frameMeta.append(h('span','bi-record','REC'),h('span','bi-reel-frame','КАДР 01'));
    const scope=h('span','bi-reel-target','+');scope.setAttribute('aria-hidden','true');
    const frameBottom=h('div','bi-reel-bottom');
    const code=h('span','bi-reel-code','');
    frameBottom.append(code,h('span','bi-reel-date','АНАЛОГОВАЯ КОПИЯ'));
    frame.append(diorama,still,frameMeta,scope,frameBottom);
    const caption=h('figcaption','bi-reel-caption');
    const legend=h('div','bi-reel-legend');legend.setAttribute('aria-live','polite');
    const captionTitle=h('strong','');
    const captionNote=h('span','bi-muted');
    legend.append(captionTitle,captionNote);
    const tabs=h('div','bi-reel-tabs');
    tabs.setAttribute('aria-label','Архивные кадры');
    const steps=reel.map((entry,i)=>{
      const step=btn(levelNumber(entry.id),()=>selectReel(i),'bi-reel-step');
      step.setAttribute('aria-label','Уровень '+levelNumber(entry.id)+' — архивный кадр');
      tabs.append(step);
      return step;
    });
    function selectReel(i) {
      const entry=reel[i];
      activeReel=i;
      const data=catalog.find(l=>l.id===entry.id);
      frame.style.setProperty('--reel-texture',`url(${publicFile('assets/textures/'+entry.texture+'-medium.jpg')})`);
      frame.style.setProperty('--reel-tone',entry.tone);
      frame.dataset.reel=String(i);
      code.textContent='УРОВЕНЬ '+levelNumber(entry.id);
      captionTitle.textContent=levelName(data)||entry.caption;
      captionNote.textContent=entry.caption;
      frameMeta.lastChild.textContent='КАДР '+levelNumber(i+1);
      const src=menuStills[String(entry.id)];
      still.hidden=true;
      still.onload=()=>{still.hidden=false;};
      still.onerror=()=>{still.hidden=true;};
      if(src)still.src=publicFile(src).href;
      else still.removeAttribute('src');
      steps.forEach((element,index)=>element.setAttribute('aria-pressed',String(i===index)));
    }
    caption.append(legend,tabs);
    preview.append(frame,caption);
    selectReel(activeReel);
    const footer=h('footer','bi-home-footer');
    footer.append(h('span','bi-home-title','BACKROOMS INFINITY'),h('span','',`АРХИВ УРОВНЕЙ  ·  ${String(catalog.length).padStart(2,'0')}`),h('span','',`РЕНДЕР: ${backend==='—'?'АВТО':backend}`));
    page.append(mast,cover,preview,footer);
    layer.append(page);
  }
  function quit() {
    show('quit');
    const p=panel('Завершить сеанс?','ПОЛЕВАЯ КАССЕТА',home);
    p.append(bodyText('bi-muted','В браузере вкладку закрываешь ты. Здесь можно остановить сеанс и вернуться в меню.'));
    rows(p,btn('Завершить сеанс',async()=>{clearLobby();await onQuit?.();home();},'bi-button primary'),btn('Отмена',home));
  }
  function play() {
    show('play');
    const p=panel('Играть','ВЫБОР СЕАНСА',home);
    p.append(btn('Одиночная игра',saves,'bi-button primary'),btn('Сетевая игра',network,'bi-button'));
  }
  async function saves() {
    show('saves');
    const ticket=route;
    const p=panel('Одиночная игра','АРХИВ СОХРАНЕНИЙ',play,true);
    const list=h('div','bi-saves');
    p.append(list);
    rows(p,btn('Новое сохранение',newSave,'bi-button primary'),btn('Импорт JSON',()=>importSave(saves)));
    list.append(h('p','bi-muted','Читаем архив…'));
    let records=[];
    try { records=await store?.list?.() ?? []; }
    catch { if(ticket===route) list.replaceChildren(h('p','bi-muted','Не удалось прочитать архив. Можно начать новую игру.')); return; }
    if(ticket!==route)return;
    list.replaceChildren();
    if(!records.length) list.append(h('p','bi-muted','Архив пока пуст.'));
    for(const save of records) {
      const item=h('div','bi-save');
      const open=btn('',async()=>{
        try {
          const loaded=await store.load(save.id);
          if(!loaded)throw new Error('Сохранение не найдено.');
          await boot(loaded);
        } catch(e){ notify(e.message || 'Не удалось открыть сохранение');}
      },'bi-save-title');
      let last='';
      if(save.updatedAt){const d=new Date(save.updatedAt);if(!isNaN(d))last=' · '+d.toLocaleDateString('ru-RU');}
      open.append(h('strong','',save.name ?? 'Без имени'),h('small','bi-muted',`Уровень ${levelNumber(save.level)}${last}`));
      const exportButton=btn('Экспорт',async()=>{
        try{
          const data=await store.export(await store.load(save.id));
          const blob=data instanceof Blob?data:new Blob([typeof data==='string'?data:JSON.stringify(data,null,2)],{type:'application/json'});
          const url=URL.createObjectURL(blob);
          const a=h('a');a.href=url;a.download='backrooms-'+save.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
        } catch(e){notify(e.message||'Ошибка экспорта');}
      },'bi-button compact');
      const removeButton=btn('Удалить',async()=>{
        if(removeButton.dataset.confirm!=='yes'){
          removeButton.dataset.confirm='yes';removeButton.textContent='Подтвердить';return;
        }
        try{await store.remove(save.id);saves();}catch(e){notify(e.message || 'Ошибка удаления');}
      },'bi-button compact');
      item.append(open,exportButton,removeButton);list.append(item);
    }
  }
  function importSave(back) {
    const input=h('input');
    input.type='file';input.accept='.json,application/json';
    input.onchange=async()=>{
      try{const file=input.files[0];if(!file)return;if(file.size>5_000_000)throw new Error('Файл превышает 5 МБ.');
        await store.import(await file.text());notify('Сохранение импортировано');back();
      }catch(e){notify(e.message||'Неверный файл');}
    };
    input.click();
  }
  function newSave() {
    show('new');
    const p=panel('Новая запись','НАСТРОЙКА ВЫЛАЗКИ',saves);
    const name=textInput('','Имя сохранения');
    const level=pickLevel();
    const blurb=h('p','bi-muted');
    const describe=()=>{blurb.textContent=catalog.find(x=>x.id===Number(level.value))?.description??'';};
    level.onchange=describe;describe();
    const launch=btn('Начать исследование',async()=>{
      if(!name.value.trim()){name.focus();notify('Укажи имя сохранения.');return;}
      launch.disabled=true;launch.textContent='Загружаем уровень…';
      try{await boot(core.createGame(name.value.trim(),Number(level.value)));}
      catch(e){notify(e.message || 'Не удалось начать сеанс');launch.disabled=false;launch.textContent='Начать исследование';}
    },'bi-button primary');
    p.append(field('Название записи',name),field('Стартовый уровень',level),blurb,launch);
    name.addEventListener('keydown',e=>{if(e.key==='Enter')launch.click();});
    name.focus();
  }
  async function boot(data) {
    state=data;ctx={};
    await onStart?.(data);
  }
  function storage(back=home,initial=false) {
    show('storage');
    const p=panel('Хранилище данных','ПЕРВИЧНАЯ НАСТРОЙКА',initial?null:back);
    p.append(bodyText('bi-muted','Для первоначальной настройки выберите папку, в которой Backrooms Infinity будет хранить ваши сохранения, достижения и загруженные ресурсы игры.'));
    const note=h('p','bi-storage-note','Без доступа к папке сохранения и достижения будут храниться в локальном хранилище браузера. Очистка данных сайта может их удалить.');
    const choose=btn('Выбрать папку',async()=>{
      try {
        const chosen=await store.chooseFolder();
        if(!chosen){notify('Папка не выбрана. Можно продолжить в браузере.');return;}
        localStorage.setItem('bi:storage-intro','seen');notify('Папка данных подключена');back();
      } catch(e) { notify(e.name==='AbortError'?'Выбор отменён':(e.message||'Не удалось открыть папку')); }
    },'bi-button primary');
    const browser=btn(initial?'Продолжить в браузере':'Назад',()=>{
      try {localStorage.setItem('bi:storage-intro','seen');} catch{}
      back();
    });
    p.append(note);
    if(store?.mode==='folder')p.append(h('p','bi-muted',`Текущая папка: ${store.folder?.name??'подключена'}`));
    rows(p,choose,browser);
  }
  function settingsView(back=home) {
    settingsBack=back;
    show('settings');
    const p=panel('Настройки','КАЛИБРОВКА ТЕРМИНАЛА',back,true);
    const grid=h('div','bi-columns bi-settings-layout');
    const visuals=section('Изображение');
    const quality=select([['low','Низкие'],['medium','Средние'],['high','Высокие'],['ultra','Максимальные'],['custom','Пользовательские']],settings.preset||settings.quality);
    const qualityName=v=>({low:'низкое',medium:'среднее',high:'высокое',ultra:'максимальное'}[v]||v);
    quality.onchange=()=>{
      const q=quality.value;
      if(q==='custom')changeSettings({preset:'custom'});
      else changeSettings({preset:q,quality:q,shadowQuality:q,shadows:q!=='low',antialias:q!=='low',distance:{low:48,medium:80,high:130,ultra:160}[q]});
      settingsView(back);
    };
    const rendering=select([['auto','Автоматически'],['webgl','Только WebGL']],settings.backend);
    rendering.onchange=()=>changeSettings({backend:rendering.value});
    visuals.append(field('Графический модуль',rendering),field('Пресет',quality),h('p','bi-muted',`Рендер: ${backend==='—'?'выбирается при запуске':backend}. Текстуры: ${qualityName(settings.quality)}.`));
    if(settings.preset==='custom'){
      const tex=select([['low','Низкие'],['medium','Средние'],['high','Высокие'],['ultra','Максимальные']],settings.quality);
      tex.onchange=()=>changeSettings({quality:tex.value,preset:'custom'});
      visuals.append(field('Текстуры',tex));
    }
    visuals.append(toggle('VHS и зерно','vhs'),toggle('Тени','shadows'),toggle('Сглаживание после перезапуска','antialias'),range('Дальность, м','distance',30,160,5,true));
    const controls=section('Управление');
    controls.append(range('Чувствительность мыши','sensitivity',0.2,3,0.1),range('Чувствительность касания','touchSensitivity',0.2,3,0.1),toggle('Инвертировать ось Y','invert'));
    for(const [key,label] of Object.entries(actions)) {
      const remap=btn(prettyKey(settings.bindings[key]),()=>{
        captureCleanup?.();
        remap.textContent='Нажми клавишу…';
        const clean=()=>{document.removeEventListener('keydown',keyDown,true);document.removeEventListener('pointerdown',mouseDown,true);captureCleanup=null;};
        const apply=code=>{
          if(Object.entries(settings.bindings).some(([k,v])=>k!==key&&v===code)){notify('Клавиша уже назначена');return;}
          changeSettings({bindings:{...settings.bindings,[key]:code}});remap.textContent=prettyKey(code);clean();
        };
        function keyDown(e){e.preventDefault();e.stopImmediatePropagation();if(e.code==='Escape'){remap.textContent=prettyKey(settings.bindings[key]);clean();return;} if(e.code)apply(e.code);}
        function mouseDown(e){if(key!=='attack')return;e.preventDefault();e.stopImmediatePropagation();apply('Mouse'+e.button);}
        captureCleanup=clean;document.addEventListener('keydown',keyDown,true);if(key==='attack')document.addEventListener('pointerdown',mouseDown,true);
      },'bi-button compact key');
      controls.append(field(label,remap));
    }
    controls.append(btn('Сбросить клавиши',()=>{changeSettings({bindings:{...defaults.bindings}});settingsView(back);}));
    const sound=section('Звук');
    sound.append(range('Общая громкость','volume',0,1,.05),range('Музыка и эмбиент','music',0,1,.05),range('Эффекты','effects',0,1,.05),range('Сущности','entities',0,1,.05));
    const data=section('Данные');
    data.append(btn('Изменить папку данных',()=>storage(()=>settingsView(back))),btn('Импортировать сохранение',()=>importSave(()=>settingsView(back))));
    if(typeof store?.clearAssetCache==='function') {
      const current=h('p','bi-muted',store.mode==='folder'?'Читаем размер кэша…':'Без папки игра не хранит кэш текстур на диске.');
      if(store.mode==='folder')void store.cacheSize?.().then(n=>{current.textContent=`Кэш ресурсов: ${sizes(Number(n)/1048576)} МБ`;}).catch(()=>{current.textContent='Не удалось прочитать размер кэша.';});
      data.append(current,btn('Очистить кэш ресурсов',async()=>{
      try{await store.clearAssetCache();current.textContent='Кэш ресурсов: 0 МБ';notify('Кэш очищен, сохранения остались.');}catch(e){notify(e.message||'Ошибка очистки');}
      }));
    }
    const left=h('div','bi-settings-stack'),right=h('div','bi-settings-stack');
    left.append(visuals,sound);right.append(controls,data);grid.append(left,right);p.append(grid);
  }
  function toggle(label,key) {
    const input=h('input','bi-toggle');input.type='checkbox';input.checked=Boolean(settings[key]);
    input.onchange=()=>changeSettings({[key]:input.checked,...(['shadows','antialias'].includes(key)?{preset:'custom'}:{})});
    return field(label,input);
  }
  function range(label,key,min,max,step,custom=false) {
    const wrap=h('div','bi-range'),el=h('input','');
    el.type='range';el.min=min;el.max=max;el.step=step;el.value=settings[key];
    el.setAttribute('aria-label',label);
    const asText=value=>max===1?`${Math.round(Number(value)*100)} %`:sizes(value);
    const out=h('output','',asText(settings[key]));wrap.append(el,out);
    el.oninput=()=>{out.textContent=asText(el.value);changeSettings({[key]:Number(el.value),...(custom?{preset:'custom'}:{})});};
    return field(label,wrap);
  }
  async function credits() {
    show('credits');
    const ticket=route;
    const p=panel('Авторы','ИСТОЧНИКИ АРХИВА',home,true);
    const people=section('Контрибьютеры'),sources=section('Материалы');
    p.append(people,sources);
    const load=async path=>{try {const result=await fetch(publicFile(path));return result.ok?await result.json():null;}catch{return null;}};
    const [names,manifest]=await Promise.all([load('contributors.json'),load('assets/credits.json')]);
    if(ticket!==route)return;
    const who=Array.isArray(names)?names:names?.contributors??[];
    if(!who.length)people.append(bodyText('bi-muted','Список контрибьютеров для этой сборки не приложен.'));
    for(const entry of who)people.append(h('p','bi-credit',typeof entry==='string'?entry:entry.login||entry.name));
    const assets=Array.isArray(manifest)?manifest:manifest?.assets??manifest?.items??[];
    if(!assets.length)sources.append(bodyText('bi-muted','Подробности лицензий доступны в репозитории.'));
    for(const a of assets) {
      const row=h('div','bi-credit');
      const u=a.source||a.sourceUrl||a.url||a.source_url;
      const title=plainLabel(a,a.id||a.path||'Ассет');
      if(typeof u==='string' && /^https:\/\//.test(u)) {
        const link=h('a','',title);link.href=u;link.target='_blank';link.rel='noopener noreferrer';row.append(link);
      }else row.append(h('strong','',title));
      row.append(h('small','bi-muted',[a.author,a.license].filter(Boolean).join(' · ')));
      sources.append(row);
    }
    const source=h('a','bi-button','Репозиторий игры');source.href='https://github.com/Endlad2/BackroomsInfinity';source.target='_blank';source.rel='noopener noreferrer';
    p.append(source);
  }
  function network() {
    show('network');
    const p=panel('Сетевая игра','КАНАЛ СВЯЗИ',play);
    p.append(btn('World',()=>networkForm('world','guest'),'bi-button primary'),btn('P2P',()=>role('p2p')));
    if(opts.lanAvailable||opts.isNative||opts.native)p.append(btn('Локальная игра · QUIC',()=>role('lan')));
    else p.append(bodyText('bi-muted','LAN по QUIC доступен только в нативном клиенте.'));
  }
  function role(mode) {
    show('role');
    const p=panel(mode==='lan'?'Локальная игра':'P2P','УСТАНОВИТЬ СВЯЗЬ',network);
    p.append(btn('Хост',()=>networkForm(mode,'host'),'bi-button primary'),btn('Участник',()=>networkForm(mode,'guest')));
  }
  function networkForm(mode,roleType) {
    show('networkForm');
    const p=panel(mode==='world'?'World':roleType==='host'?'Создать лобби':'Найти лобби','КАНАЛ СВЯЗИ',()=>mode==='world'?network():role(mode));
    const name=textInput('Исследователь','','28');
    const code=textInput('','000000',6);
    code.inputMode='numeric';code.pattern='[0-9]{6}';
    const password=textInput('','Необязательный пароль',40);password.type='password';
    const url=textInput(opts.worldUrl||'','wss://server.example',500);
    const invitation=textInput('','Ключ приглашения',4096);
    invitation.autocomplete='off';invitation.spellcheck=false;
    const level=pickLevel();
    const button=btn(roleType==='host'?'Создать':'Подключиться',async()=>{
      if(!name.value.trim()){notify('Укажи имя.');return;}
      if(mode==='p2p'&&roleType==='guest'&&!/^\d{6}$/.test(code.value)){notify('Код должен состоять из шести цифр.');return;}
      if(mode==='world'&&!url.value.trim()){notify('Укажи адрес World-сервера.');return;}
      if(mode==='lan'&&roleType==='guest'){
        const addr=url.value.trim();
        const match=/^((?:[0-9]{1,3}\.){3}[0-9]{1,3}):([0-9]{1,5})$/.exec(addr);
        if(!match||match[1].split('.').some(x=>Number(x)>255)||Number(match[2])<1||Number(match[2])>65535||!invitation.value.trim()){
          notify('Укажи IPv4, порт и ключ приглашения хоста.');return;
        }
      }
      if(mode==='lan'&&roleType==='host'&&code.value&&(!/^\d{1,5}$/.test(code.value)||Number(code.value)>65535)){
        notify('Порт должен быть от 0 до 65535.');return;
      }
      button.disabled=true;
      try{
        const portVal=mode==='lan'&&roleType==='host'? Number(code.value||0):undefined;
        networkMode=mode;
        const session=await onNetwork?.({mode,role:roleType,name:name.value.trim(),code:code.value.trim(),password:password.value,url:url.value.trim(),level:Number(level.value),host:url.value.trim(),address:url.value.trim(),invitation:invitation.value.trim(),port:portVal});
        if(session&&session!==activeNetwork) lobby(session,mode);
      }catch(e){networkMode=null;notify(e.message||'Не удалось установить связь.');}
      finally{button.disabled=false;}
    },'bi-button primary');
    p.append(field('Твоё имя',name));
    if(mode==='p2p'&&roleType==='guest')p.append(field('Код лобби',code));
    if(mode==='world')p.append(field('Адрес сервера',url,'Глобальный мир требует отдельно запущенный сервер.'));
    if(mode==='lan'&&roleType==='guest'){
      url.placeholder='192.168.1.10:4433';
      p.append(field('Адрес хоста',url),field('Приглашение хоста',invitation,'Приглашение содержит данные для проверки подлинности QUIC-хоста.'));
    }
    if(mode==='lan'&&roleType==='host'){code.placeholder='0 — автоматически';p.append(field('Локальный порт',code));}
    if(roleType==='host')p.append(field('Стартовый уровень',level));
    if(mode==='p2p')p.append(field('Пароль лобби',password));
    p.append(button);
  }
  async function copyText(value){try{await navigator.clipboard.writeText(String(value));notify('Скопировано');}catch{notify('Не удалось скопировать');}}
  function lobby(session,mode='p2p') {
    if(overlay==='lobby' && !session.addEventListener && lobbyRender?.refresh){
      activeNetwork=session;
      lobbyRender.refresh(session);
      return;
    }
    detachLobby?.();
    show('lobby');
    activeNetwork=session;
    networkMode=mode;
    const p=panel(mode==='world'?'World':'Лобби','КАНАЛ СВЯЗИ',()=>{clearLobby();network();},true);
    const participants=h('div','bi-participants'),log=h('div','bi-chat');
    log.setAttribute('role','log');
    const box=h('div','bi-lobby-head');
    const form=h('form','bi-chat-form');
    const input=textInput('','Сообщение',300);
    const send=btn('Отправить',()=>form.requestSubmit(),'bi-button compact');
    form.append(input,send);
    form.onsubmit=e=>{e.preventDefault();if(!input.value.trim())return;try{activeNetwork.chat(input.value.trim());input.value='';}catch(err){notify(err.message);}};
    p.append(box,participants,log,form);
    const update=data=>{
      if(overlay!=='lobby')return;
      box.replaceChildren();participants.replaceChildren();
      const host=Boolean(data.hostId&&data.selfId===data.hostId);
      if(mode==='p2p'&&data.code!=null){const code=h('strong','bi-code',data.code);box.append(code,btn('Копировать код',async()=>{
        try{await navigator.clipboard.writeText(String(data.code));notify('Код скопирован');}catch{notify('Не удалось скопировать код');}
      },'bi-button compact'));}
      if(mode==='lan'&&(data.address||data.addresses?.length)){
        const endpoints=data.addresses?.length?data.addresses:[data.address];
        const shown=select(endpoints.map(x=>[x,x]),data.address??endpoints[0]);box.append(field('Адрес LAN по QUIC',shown));
        box.append(btn('Копировать адрес',()=>copyText(shown.value), 'bi-button compact'));
        if(data.invitation)box.append(btn('Копировать приглашение',()=>copyText(data.invitation), 'bi-button compact'));
      }
      if(mode!=='world') {
        const chosen=pickLevel(data.level);chosen.disabled=!host;chosen.onchange=()=>activeNetwork.setLevel(Number(chosen.value));
        const self=data.players?.find(player=>player.id===data.selfId);
        box.append(field('Уровень',chosen));
        if(host) {
          const start=btn('Начать',async()=>{try{const ok=await activeNetwork.start();if(ok===false)notify('Дождись готовности участников.');}catch(e){notify(e.message);}},'bi-button primary');
          start.disabled=Boolean(data.players?.some(player=>!player.ready));
          box.append(start);
          if(start.disabled)box.append(h('small','bi-muted','Ждём готовности участников.'));
        } else box.append(btn(self?.ready?'Не готов':'Готов',()=>activeNetwork.setReady(!self?.ready),'bi-button primary'));
      }
      for(const player of data.players||[])participants.append(h('span','bi-member',`${player.ready?'●':'○'} ${player.name}${player.id===data.hostId?' · хост':''}`));
    };
    const chat=data=>{const line=h('p','');line.append(h('strong','',data.name+': '),document.createTextNode(data.text));log.append(line);while(log.childElementCount>100)log.firstElementChild.remove();log.scrollTop=log.scrollHeight;};
    lobbyRender=update;
    lobbyRender.refresh=data=>{update(data);log.replaceChildren();for(const message of data.messages??[])chat(message);};
    const listen=(name,cb)=>{const handler=e=>cb(e.detail);session.addEventListener?.(name,handler);return()=>session.removeEventListener?.(name,handler);};
    const unbind=[listen('lobby',update),listen('chat',chat),listen('error',o=>notify(o?.message||'Ошибка соединения')),listen('close',()=>notify('Соединение закрыто'))];
    detachLobby=()=>unbind.forEach(dispose=>dispose());
    update(session.lobbyState??session.state??{...session,code:session.code,players:session.players??[],level:session.level??0});
    for(const message of session.messages??[])chat(message);
  }
  function slotContainer(targetState, slot) {
    if(slot.area==='chest'){
      const placed=targetState.placed?.find(x=>x.id===slot.chest);
      return placed?.inventory??placed?.slots??placed?.contents;
    }
    return targetState[slot.area];
  }
  function slotTitle(stack) {return stack?plainLabel(core.items?.[stack.id],stack.id):'';}
  function slotButton(targetState, slot, interact) {
    const stack=slotContainer(targetState,slot)?.[slot.index];
    const el=btn('',()=>interact(slot),'bi-slot'+(stack?' filled':''));
    el.dataset.slot=String(slot.index);
    const number=slot.area==='hotbar'?slot.index+1:slot.index+1;
    const title=slotTitle(stack);
    el.setAttribute('aria-label',`${slot.area==='hotbar'?'Хотбар':'Слот'} ${number}${title?', '+title:''}`);
    el.append(h('small','',number),h('span','',title||'—'));
    if(stack?.count>1)el.append(h('b','',stack.count));
    if(slot.area==='hotbar'&&slot.index===(targetState.selected??0))el.classList.add('selected');
    if(selectedSlot?.area===slot.area&&selectedSlot?.index===slot.index&&selectedSlot?.chest===slot.chest)el.classList.add('selected');
    return el;
  }
  function switchSlot(slot) {
    const stack=slotContainer(state,slot)?.[slot.index];
    if(!selectedSlot){if(stack){selectedSlot=slot;inventory(state,activeChest,true);}return;}
    if(selectedSlot.area===slot.area&&selectedSlot.index===slot.index&&selectedSlot.chest===slot.chest){selectedSlot=null;inventory(state,activeChest,true);return;}
    if(inWorld()){
      const from=selectedSlot;
      if(from.area==='chest'||slot.area==='chest'){notify('Сундуки World пока не поддерживают перенос.');return;}
      selectedSlot=null;requestWorld('move-item',{from,to:slot});inventory(state,activeChest,true);return;
    }
    if(core.move(state,selectedSlot,slot)){
      selectedSlot=null;onState?.(state);inventory(state,activeChest,true);
    }else{
      selectedSlot=stack ? slot : selectedSlot;
      inventory(state,activeChest,true);
      notify('Не удалось переместить предмет.');
    }
  }
  function inventory(data,chest=null,preserve=false) {
    state=data;
    if(!preserve)selectedSlot=null;
    activeChest=chest;
    const previous=preserve?modal?.scrollTop||0:0;
    show('inventory');
    const p=panel('Рюкзак','СНАРЯЖЕНИЕ И ПРОИЗВОДСТВО',resume,true);
    const view=h('div','bi-columns inventory');
    const pack=section('Рюкзак · 16 слотов');
    const grid=h('div','bi-slot-grid');
    for(let i=0;i<16;i++)grid.append(slotButton(state,{area:'inventory',index:i},switchSlot));
    pack.append(grid);
    const hot=section('Быстрый доступ · 4 слота');
    const hotGrid=h('div','bi-slot-grid');for(let i=0;i<4;i++)hotGrid.append(slotButton(state,{area:'hotbar',index:i},switchSlot));
    hot.append(hotGrid);
    const wallet=section('Чистые материалы');
    for(const [k,v] of Object.entries(state.materials??{}))wallet.append(metric(plainLabel(core.materials?.[k],k),sizes(v)));
    const stack=selectedSlot&&slotContainer(state,selectedSlot)?.[selectedSlot.index];
    if(stack){
      const record=core.items?.[stack.id]??{};
      const sub=section(slotTitle(stack));
      if(record.description)sub.append(bodyText('bi-muted',record.description));
      const canPlace=Boolean(record.place);
      const breakdown=record.composition||record.materials||record.components||record.salvage;
      if(breakdown)sub.append(bodyText('bi-muted',Object.entries(breakdown).map(([id,count])=>`${plainLabel(core.materials?.[id],id)} ×${count}`).join(', ')));
      rows(sub,btn('Разобрать',()=>{
        if(inWorld()){
          requestWorld('disassemble',{slot:selectedSlot,count:1});selectedSlot=null;inventory(state,activeChest,true);return;
        }
        const result=core.disassemble(state,selectedSlot,1);if(result===false||result?.ok===false)notify(result?.reason||'Предмет нельзя разобрать');
        else {selectedSlot=null;onState?.(state);inventory(state,activeChest,true);}
      },'bi-button compact'),btn('Использовать',()=>{
        const slot=selectedSlot;resume();
        if(inWorld()&&!canPlace&&!record.weapon&&!record.light){requestWorld('use-item',{slot});return;}
        onUse?.(slot);
      },'bi-button compact'));
      if(canPlace)sub.append(btn('Разместить',()=>{const slot=selectedSlot;resume();onPlace?.(slot);},'bi-button compact'));
      pack.append(sub);
    }
    if(chest){
      const chestId=typeof chest==='string'?chest:(chest.id??chest.chest);
      const placed=state.placed?.find(x=>x.id===chestId);
      if(placed){
        const ck=section('Сундук');
        const ckGrid=h('div','bi-slot-grid');
        const items=placed.inventory??placed.slots??placed.contents??[];
        for(let i=0;i<items.length;i++)ckGrid.append(slotButton(state,{area:'chest',index:i,chest:placed.id},switchSlot));
        ck.append(ckGrid);hot.append(ck);
      }
    }
    const production=section('Оборудование');
    const equipped=(state.placed||[]).filter(x=>(x.kind||x.item)!=='chest');
    if(!equipped.length)production.append(bodyText('bi-muted','Установок пока нет.'));
    for(const a of equipped)production.append(metric(plainLabel(core.items?.[a.item||a.kind],a.item||a.kind),({working:'Работает',power:'Нет питания',surface:'Нет ресурса',off:'Выключено',ready:'Готово'}[a.status])||`Уровень ${levelNumber(a.level)}`));
    const recipeBook=section('Книга крафтов');
    const book=h('div','bi-recipe-grid');
    const nearbyBench=Boolean(chest?.bench??ctx.bench??ctx.nearBench);
    recipeBook.append(bodyText('bi-muted',nearbyBench?'Верстак рядом. Цена материалов снижена.':'Подойди к верстаку, чтобы снизить цену материалов.'));
    const component=h('input','bi-toggle');component.type='checkbox';
    if(stack&&selectedSlot?.area!=='chest'){
      recipeBook.append(field(`Разобрать один «${slotTitle(stack)}» в процессе крафта`,component,'Компонент будет потрачен только при успешном изготовлении.'));
    }
    const selectedComponents=()=>component.checked&&selectedSlot?[selectedSlot]:[];
    const entries=Array.isArray(core.recipes)?core.recipes.map(r=>[r.id,r]):Object.entries(core.recipes??{});
    const category=select([['all','Все категории'],...(core.categories||[]).map(c=>[c,c])],'all');
    category.addEventListener('change',()=>{for(const r of book.children)r.hidden=category.value!=='all'&&r.dataset.category!==category.value;});
    recipeBook.append(field('Категория',category));
    for(const [id,r] of entries){
      const row=h('div','bi-recipe');row.dataset.category=r.category||'';
      row.append(h('strong','',plainLabel(r,plainLabel(core.items?.[r.output?.id||r.output||id],r.output?.id||r.output||id))));
      const ingress=core.craftCost?.(id,nearbyBench)??r.materials??r.cost??r.input;
      if(ingress&&typeof ingress==='object')row.append(h('small','bi-muted',Object.entries(ingress).map(([key,n])=>`${plainLabel(core.materials?.[key],key)} ×${n}`).join(' · ')));
      row.append(btn('Создать',()=>{
        if(inWorld()){
          requestWorld('craft',{id,components:selectedComponents()});
          selectedSlot=null;inventory(state,activeChest,true);return;
        }
        const out=core.craft(state,id,{bench:nearbyBench,components:selectedComponents()});
        if(out===false||out?.ok===false){notify(({materials:'Не хватает материалов.',full:'Нет места в рюкзаке.',component:'Компонент недоступен.'}[out?.reason])||'Не удалось создать предмет.');return;}
        onState?.(state);notify('Предмет создан');inventory(state,activeChest,true);
      },'bi-button compact'));
      book.append(row);
    }
    recipeBook.append(book);
    view.append(pack,hot,wallet,production);p.append(view,recipeBook);
    p.scrollTop=previous;
  }
  function metric(label,value) {
    const a=h('div','bi-metric');a.append(h('span','',label),h('strong','',value));return a;
  }
  function inWorld(){return (Object.hasOwn(ctx,'netMode')?ctx.netMode:networkMode)==='world' && typeof onWorldOperation==='function';}
  function requestWorld(type,payload) {
    try{onWorldOperation?.(type,payload);}catch(e){notify(e.message||'Ошибка World');}
  }
  function world(data,identity){
    if(identity!=null)ctx.worldId=identity;
    clanState=data??clanState;
    if(overlay==='clans')clans(false);
  }
  function worldInvite({invite,expires}={}){
    clanInvite=invite?{invite,expires}:null;
    if(overlay==='clans')clans(false);
    else if(invite)notify('Приглашение готово. Открой раздел «Кланы World».');
  }
  function refreshInventory(data){
    state=data??state;
    if(selectedSlot&&!slotContainer(state,selectedSlot)?.[selectedSlot.index])selectedSlot=null;
    if(overlay==='inventory')inventory(state,activeChest,true);
  }
  function clans(reload=true) {
    if(!inWorld())return;
    show('clans');
    const p=panel('Кланы World','ПОСТОЯННЫЙ МИР',()=>pause(state),true);
    if(reload)onWorldClans?.();
    const group=clanState?.clans?.[0];
    const head=section('Твой клан');
    if(group){
      head.append(h('strong','',group.name));
      const self=ctx.worldId,owner=self&&group.owner===self;
      for(const player of group.members??[]){
        head.append(metric(player.name,player.role==='owner'?'Владелец':'Участник'));
        if(owner&&player.id!==self)head.append(btn('Передать права: '+player.name,()=>requestWorld('clan-transfer',{member:player.id}),'bi-button compact'));
      }
      if(owner)head.append(btn('Создать приглашение',()=>requestWorld('clan-invite',{}),'bi-button compact'));
      if(clanInvite?.invite) {
        const expires=clanInvite.expires?new Date(clanInvite.expires).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}):null;
        head.append(btn('Скопировать приглашение'+(expires?' · до '+expires:''),()=>copyText(clanInvite.invite),'bi-button compact'));
      }
      head.append(btn('Выйти из клана',()=>requestWorld('clan-leave',{}),'bi-button compact'));
    }else{
      const name=textInput('','Название клана',28),invitation=textInput('','Код приглашения',256);
      head.append(field('Название',name),btn('Создать клан',()=>{if(name.value.trim())requestWorld('clan-create',{name:name.value.trim()});},'bi-button primary'));
      head.append(field('Приглашение',invitation),btn('Присоединиться',()=>{if(invitation.value.trim())requestWorld('clan-join',{invite:invitation.value.trim()});}));
    }
    const grid=h('div','bi-columns');
    for(const [key,label] of [['resources','Запасы ресурсов'],['levels','Исследованные уровни']]){
      const table=section(label);
      for(const [i,row] of (clanState?.rankings?.[key]??[]).entries())table.append(metric(`${i+1}. ${row.name}`,sizes(row[key])));
      if(!(clanState?.rankings?.[key]?.length))table.append(bodyText('bi-muted',clanState?'Пока нет записей.':'Ждём ответ сервера.'));
      grid.append(table);
    }
    p.append(head,grid);
    if(clanState?.ts)p.append(bodyText('bi-muted','Обновлено: '+new Date(clanState.ts).toLocaleString('ru-RU')));
    p.append(btn('Обновить',()=>onWorldClans?.()));
  }
  function pause(data) {
    state=data??state;
    show('pause');
    const p=panel('Пауза',ctx.online?'СЕТЬ НЕ ОСТАНОВЛЕНА':'СЕАНС ПРИОСТАНОВЛЕН');
    p.append(btn('Продолжить',resume,'bi-button primary'),btn('Настройки',()=>settingsView(()=>pause(state))));
    if(inWorld())p.append(btn('Кланы World',()=>clans()));
    if(!ctx.online) p.append(btn('Сохранить',async()=>{
      try {if(onSave)await onSave(state);else await store?.save(state);notify('Запись сохранена');}catch(e){notify(e.message||'Не удалось сохранить');}
    }));
    p.append(btn('В главное меню',async()=>{
      try{await onExit?.(state);clearLobby();home();}catch(e){notify(e.message||'Не удалось завершить');}
    }));
  }
  function death(data) {
    state=data;
    show('death');
    const p=panel('Сигнал потерян','КАССЕТА ОСТАНОВЛЕНА');
    p.append(bodyText('bi-muted','Выбери точку восстановления.'));
    for(const point of core.availableRespawns?.(state)??[]) p.append(btn(point.name||point.label||`Уровень ${levelNumber(point.level)}`,()=>onRespawn?.(point.id),'bi-button primary'));
    p.append(btn('В главное меню',async()=>{await onExit?.(state);home();}));
  }
  function resume() {
    hud(state,ctx);
    onResume?.();
  }
  function hud(data,context={}) {
    state=data??state;ctx={...ctx,...context};
    if(overlay==='hud' && hudView){paint();return;}
    show('hud');
    const view = h('div','bi-hud');
    const top=h('div','bi-hud-top');
    const title=h('div','bi-location');
    const titleCode=h('span','bi-location-code');
    const titleText=h('strong','bi-location-title');
    title.append(titleCode,titleText);
    const topRight=h('div','bi-hud-actions');
    const topStatus=h('span','bi-badge','');
    top.append(title,topRight);
    const pauseButton=btn('',()=>pause(state),'bi-icon');
    pauseButton.append(h('span','bi-pause-icon'));
    topRight.append(topStatus,pauseButton);
    topRight.lastChild.setAttribute('aria-label','Пауза');
    const cross=h('div','bi-cross');cross.setAttribute('aria-hidden','true');
    const prompt=h('div','bi-world-prompt');
    const bottom=h('div','bi-hud-bottom');
    const indicators=h('div','bi-indicators');
    const meters={};
    for(const [key,label] of [['health','Здоровье'],['stamina','Выносливость'],['water','Вода']]) {
      const block=h('div','bi-meter');
      const title=h('span','',label);
      const value=h('strong','bi-meter-value');
      const labels=h('div','bi-meter-labels');
      labels.append(title,value);
      const fill=h('i');const track=h('div','bi-meter-track');track.append(fill);
      title.setAttribute('id','bi-meter-'+key);
      track.setAttribute('role','progressbar');track.setAttribute('aria-labelledby',title.id);
      block.append(labels,track);indicators.append(block); meters[key]={track,fill,value};
    }
    const hotbar=h('div','bi-hud-hotbar');
    bottom.append(indicators,hotbar);
    const mobile=h('div','bi-touch');
    mobile.setAttribute('aria-label','Сенсорное управление');
    const movement=h('div','bi-joystick'),commands=h('div','bi-touch-actions');
    const knob=h('span','bi-stick');movement.setAttribute('role','img');movement.setAttribute('aria-label','Джойстик движения');movement.append(knob);
    let touchId=null;
    const directions=new Set();
    function joystickState(dx,dy){
      const radius=32,len=Math.hypot(dx,dy),extent=len>radius?radius/len:1;
      knob.style.transform=`translate(calc(-50% + ${dx*extent}px),calc(-50% + ${dy*extent}px))`;
      const target=new Set();
      if(len>12){const dead=len*.43;
        if(dx<-dead)target.add('left');if(dx>dead)target.add('right');
        if(dy<-dead)target.add('forward');if(dy>dead)target.add('back');
      }
      for(const d of directions)if(!target.has(d)){onInput?.(d,false);directions.delete(d);}
      for(const d of target)if(!directions.has(d)){onInput?.(d,true);directions.add(d);}
    }
    function drag(e){
      if(e.pointerId!==touchId)return;
      const rect=movement.getBoundingClientRect();
      joystickState(e.clientX-rect.left-rect.width/2,e.clientY-rect.top-rect.height/2);
    }
    movement.addEventListener('pointerdown',e=>{if(touchId!==null)return;e.preventDefault();touchId=e.pointerId;movement.setPointerCapture?.(touchId);drag(e);});
    movement.addEventListener('pointermove',drag);
    const stopDrag=e=>{if(e.pointerId!==touchId)return;touchId=null;joystickState(0,0);};
    movement.addEventListener('pointerup',stopDrag);movement.addEventListener('pointercancel',stopDrag);movement.addEventListener('lostpointercapture',stopDrag);
    const D=(key,label)=>{const el=btn(label,()=>{},'bi-touch-btn');el.dataset.action=key;
      el.addEventListener('pointerdown',e=>{e.preventDefault();el.setPointerCapture?.(e.pointerId);onTouch?.(key,true);onInput?.(key==='backward'?'back':key,true);root.dispatchEvent(new CustomEvent('bi:touch',{detail:{action:key,pressed:true},bubbles:true}));});
      const end=e=>{e.preventDefault();onTouch?.(key,false);onInput?.(key==='backward'?'back':key,false);root.dispatchEvent(new CustomEvent('bi:touch',{detail:{action:key,pressed:false},bubbles:true}));};
      el.addEventListener('pointerup',end);el.addEventListener('pointercancel',end);el.addEventListener('lostpointercapture',end);
      el.setAttribute('aria-label',actions[key]||label);return el;};
    commands.append(D('interact','ДЕЙСТВИЕ'),D('jump','ПРЫЖОК'),D('attack','АТАКА'),D('crouch','ПРИСЕСТЬ'),D('sprint','БЕГ'),btn('РЮКЗАК',()=>inventory(state),'bi-touch-btn'));
    mobile.append(movement,commands);
    view.append(top,cross,prompt,bottom,mobile);
    if(onTouchLook) {
      const surface=h('div','bi-look');
      let touch=null,point;
      surface.addEventListener('pointerdown',e=>{
        if(e.pointerType==='mouse'||touch!==null)return;
        touch=e.pointerId;point=[e.clientX,e.clientY];surface.setPointerCapture?.(touch);
      });
      surface.addEventListener('pointermove',e=>{
        if(e.pointerId!==touch)return;
        onTouchLook(e.clientX-point[0],e.clientY-point[1]);point=[e.clientX,e.clientY];
      });
      const stop=e=>{if(e.pointerId===touch)touch=null;};
      surface.addEventListener('pointerup',stop);surface.addEventListener('pointercancel',stop);surface.addEventListener('lostpointercapture',stop);
      view.prepend(surface);
    }
    layer.append(view);
    hudView={titleText,titleCode,prompt,meters,hotbar,topStatus};
    paint();
  }
  function paint() {
    if(!hudView||!state)return;
    const current=catalog.find(x=>x.id===state.level);
    const title=ctx.levelTitle||levelName(current)||'Закулисье';
    const interact=prettyKey(settings.bindings.interact);
    const raw=ctx.prompt??'';
    const prompt=ctx.placement
      ? typeof ctx.placement==='string'?ctx.placement:[ctx.placement.reason || raw.replace(/^\[[^\]]+\] /,''), `[${prettyKey(settings.bindings.rotate)}] поворот · [Esc] отмена`].filter(Boolean).join(' · ')
      : raw && !/^\[/.test(raw)?`[${interact}] ${raw}`:raw;
    const set=(el,text)=>{if(el.textContent!==text)el.textContent=text;};
    set(hudView.titleCode,'УР. '+levelNumber(state.level));
    set(hudView.titleText,title);
    set(hudView.prompt,prompt);
    hudView.prompt.hidden=!prompt;
    set(hudView.topStatus,ctx.online?'СВЯЗЬ АКТИВНА':ctx.outpost?'АВАНПОСТ НА УРОВНЕ':'◉ REC');
    for(const [key,{track,fill,value}] of Object.entries(hudView.meters)){
      const val=Math.max(0,Math.min(100,Number(state[key])||0));
      const score=String(Math.round(val));
      fill.style.width=val+'%';track.setAttribute('aria-valuenow',score);set(value,score);
    }
    const key=JSON.stringify([state.hotbar,state.selected]);
    if(hudView.lastHotbar!==key) {
      hudView.lastHotbar=key;
      hudView.hotbar.replaceChildren();
      for(let i=0;i<4;i++)hudView.hotbar.append(slotButton(state,{area:'hotbar',index:i},slot=>{
        state.selected=slot.index;onSelect?.(slot.index);onState?.(state);paint();
      }));
    }
  }
  function update(data,context={}) {
    state=data??state;ctx={...ctx,...context};
    if(state?.health<=0&&overlay==='hud'){death(state);return;}
    if(overlay==='lobby'&&context.lobby)lobbyRender?.(context.lobby);
    if(overlay==='hud')paint();
  }
  document.addEventListener('keydown',e=>{
    if(e.code!=='Escape' || e.defaultPrevented || captureCleanup)return;
    if(overlay==='settings'&&settingsBack){e.preventDefault();e.stopPropagation();settingsBack();}
    else if(overlay==='pause'||overlay==='inventory'){e.preventDefault();e.stopPropagation();resume();}
    else if(overlay==='hud'&&ctx.placement){e.preventDefault();e.stopPropagation();onAbortPlacement?.();ctx.placement=null;paint();}
  });
  root.classList.toggle('bi-no-vhs',!settings.vhs);
  return {home,hud,pause,inventory,lobby,notify,update,play,network,saves,storage,death,world,worldInvite,refreshInventory,
    settingsView:()=>settingsView(()=>state?pause(state):home()),
    setBackend(value){backend=value;if(overlay==='home')home();},
    setSettings(value){changeSettings(value);},
    get settings(){return {...settings,binds:{...settings.bindings,back:settings.bindings.backward}};},
    get overlay(){return overlay;},
    get settingsOpen(){return overlay==='settings';},
    get networkMode(){return networkMode;},
    get context(){return ctx;},
  };
}
