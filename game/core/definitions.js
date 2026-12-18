const def = (name, description, composition = {}, extra = {}) => ({name, description, composition, stack: 1, ...extra});
export const categories = ['Оружие','Предметы','Мебель','Медпрепараты','Буры','Защита','Дополнительное'];
const [weapon, object, furniture, medicine, drill, defense, extra] = categories;
export const materials = {
  wood:'Древесина', oak:'Дуб', pine:'Сосна', birch:'Берёза',
  stone:'Камень', iron:'Железо', copper:'Медь', gold:'Золото',
  uranium:'Уран', iridium:'Иридий', cloth:'Ткань', plastic:'Пластик',
  electricity:'Электричество',
};
export const items = {
  water:def('Миндальная вода','Восстанавливает запас воды.',{plastic:1},{stack:6,drink:48}),
  ration:def('Сухой паёк','Немного восстанавливает силы и здоровье.',{},{stack:6,heal:8,rest:60}),
  bandage:def('Бинт','Восстанавливает 30 здоровья.',{cloth:1},{stack:5,heal:30}),
  medicine:def('Аптечка','Восстанавливает 65 здоровья.',{cloth:2,plastic:1},{stack:3,heal:65}),
  scrap:def('Обломок','Разберите, чтобы получить железо и медь.',{iron:3,copper:1},{stack:12}),
  planks:def('Дощечки','Годятся для ручного крафта или разборки.',{wood:3},{stack:12}),
  iron:def('Железная пластина','Сырьё для инструментов и обороны.',{iron:4},{stack:12}),
  copper:def('Медная пластина','Сырьё для электрических устройств.',{copper:4},{stack:12}),
  stone:def('Кусок камня','Сырьё для фундамента и инструментов.',{stone:4},{stack:12}),
  wire:def('Моток провода','Можно разобрать на чистую медь.',{copper:1},{stack:8}),
  cloth:def('Кусок ткани','Материал для медицинских принадлежностей.',{cloth:3},{stack:10}),
  plastic:def('Пластиковая деталь','Изолирующий материал.',{plastic:3},{stack:10}),
  oak:def('Дубовая заготовка','Плотная древесина для построек.',{oak:3,wood:1},{stack:10}),
  pine:def('Сосновая заготовка','Лёгкая древесина для мебели.',{pine:3,wood:1},{stack:10}),
  birch:def('Берёзовая заготовка','Упругая древесина для оборудования.',{birch:3,wood:1},{stack:10}),
  gold:def('Золотой самородок','Редкий компонент электроники.',{gold:3},{stack:10}),
  uranium:def('Герметичная руда','Поздний компонент энергоустановок.',{uranium:3},{stack:8}),
  iridium:def('Иридиевый осколок','Поздний компонент оборудования.',{iridium:3},{stack:8}),
  baton:def('Дубинка','Рабочее оружие ближнего боя.',{wood:2},{weapon:{damage:15,range:2.4,cooldown:.65}}),
  spear:def('Копьё','Позволяет держать противника на расстоянии.',{iron:2,wood:1},{weapon:{damage:27,range:3.2,cooldown:.85}}),
  pistol:def('Сигнальный пистолет','Редкое оружие дальнего боя. Требует патроны.',{iron:4,copper:1},{weapon:{damage:45,range:28,cooldown:.9,ammo:'rounds'}}),
  rounds:def('Патроны','Боеприпасы к сигнальному пистолету.',{},{stack:36}),
  lamp:def('Фонарь','Инструмент разведчика для тёмных помещений.',{plastic:1,copper:1},{light:true}),
  vest:def('Защитный жилет','Снижает получаемый урон на четверть, пока выбран в хотбаре.',{cloth:3,iron:2},{armor:.25}),
  bed:def('Кровать','Отдых и восстановление внутри аванпоста.',{wood:3,cloth:1},{place:'bed',territory:true,extent:1.9}),
  bench:def('Верстак','Снижает стоимость подходящих рецептов на 20% с округлением вверх.',{wood:4,iron:2},{place:'bench',territory:true,extent:1.4}),
  chest:def('Сундук','12 дополнительных слотов внутри аванпоста.',{wood:3,iron:1},{place:'chest',territory:true,extent:1.2}),
  barrier:def('Заградительный ёж','Преграждает путь сущностям.',{iron:2},{place:'barrier',territory:true,extent:1.2}),
  barbed_wire:def('Колючая проволока','Узкое препятствие вокруг аванпоста.',{iron:1,copper:1},{place:'barrier',territory:true,extent:1.6}),
  turret:def('Турель','Автоматическое устройство обороны. Расходует 4 единицы энергии за выстрел.',{iron:8,copper:3},{place:'turret',territory:true,extent:1.2,turret:{energy:4,damage:26,range:16,cooldown:1.6}}),
  generator:def('Динамо','Генерирует 2 единицы энергии в секунду.',{iron:3,copper:3},{place:'generator',territory:true,extent:1.2,generation:2}),
  generator_mk2:def('Мощное динамо','Генерирует 8 единиц энергии в секунду.',{iron:8,copper:5,gold:2},{place:'generator',territory:true,extent:1.6,generation:8}),
};
const r = (id,category,cost,n=1,discount=true) => ({id,category,cost,n,discount});
export const recipes = [
  r('bandage',medicine,{cloth:2}), r('medicine',medicine,{cloth:6,plastic:3}),
  r('baton',weapon,{wood:5}),r('spear',weapon,{wood:4,iron:6}),
  r('pistol',weapon,{iron:22,copper:11,gold:3}),r('rounds',weapon,{iron:3,copper:2},6),
  r('wire',object,{copper:3}), r('water',medicine,{plastic:4,wood:2}),r('ration',object,{plastic:2,wood:2}),
  r('lamp',extra,{copper:5,plastic:5}),r('vest',defense,{cloth:12,iron:8}),
  r('bed',furniture,{wood:12,cloth:5}),r('chest',furniture,{wood:10,iron:4}),
  r('bench',furniture,{wood:14,iron:6}),r('barrier',defense,{iron:7}),
  r('barbed_wire',defense,{iron:4,copper:3}),r('turret',defense,{iron:32,copper:17,gold:5}),
  r('generator',extra,{iron:13,copper:10}),r('generator_mk2',extra,{iron:36,copper:25,gold:9,iridium:4}),
];
for (const [i,radius,cost] of [[1,10,{wood:12,iron:6,cloth:4}],[2,25,{wood:33,iron:17,cloth:9}],[3,50,{wood:55,iron:31,cloth:17,gold:5}],[4,100,{wood:90,iron:60,cloth:25,gold:15,iridium:10}]]) {
  const id='outpost'+i;
  items[id]=def('Флаг аванпоста '+i,'Размечает территорию радиусом '+radius+' м.',{wood:i*2,iron:i},{place:'outpost',radius,extent:1.6});
  recipes.push(r(id,defense,cost,1,false));
}
for (const [mat,name,rate,energy] of [
  ['stone','Каменолом',.8,.8],['oak','Дубозаготовщик',.6,1],['pine','Соснозаготовщик',.75,.9],
  ['birch','Берёзозаготовщик',.7,1],['iron','Железорудный бур',.6,1.2],['copper','Меднорудный бур',.5,1.4],
  ['gold','Золоторудный бур',.35,2.2],['uranium','Урановый бур',.24,2.8],['iridium','Иридиевый бур',.18,3.8],
]) {
  const id='drill_'+mat;
  const rare=['gold','uranium','iridium'].includes(mat);
  items[id]=def(name,'Добывает '+materials[mat].toLowerCase()+' из подходящей точки.',{iron:rare?12:7,copper:4},{place:'drill',extent:1.2,drill:{material:mat,rate,energy}});
  recipes.push(r(id,drill,{iron:rare?36:20,copper:rare?22:14,stone:10,...(rare?{gold:8}:{}),...(mat==='iridium'?{uranium:5}:{})}));
}
export const materialDefinitions=materials, itemDefinitions=items, recipeDefinitions=recipes;
