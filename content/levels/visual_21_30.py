"""Original 3D compositions developed from RU Wiki photographs, not photographic assets."""
from __future__ import annotations

import math
import random

LOOKS = {
    21: "Белый гостиничный коридор: тёмно-серый ковёр, светлые прямоугольники по краям и двери с обеих сторон. В центре стол регистрации.",
    22: "Пустая парковка с низкими балками, рядами серых колонн, осыпавшимся бетоном и следами лагеря под оранжевым тентом.",
    23: "Заросшая пещера с гигантскими переплетёнными корнями, живым зелёным свечением и затерянным храмом под каменным сводом.",
    24: "Матовая пластиковая Луна в настольном оррерии: кратеры, планеты на латунных опорах и тёплые силуэты гигантского кабинета.",
    25: "Тёплый, пыльный зал аркадных автоматов с бирюзовыми корпусами, цветными экранами и красной вывеской над входом.",
    26: "Узкая жилая галерея с оливковыми стенами, тёмным потолком, мягким светом фонарей и дверями в тупиковые лестницы.",
    27: "Тёплые подземные источники среди неровного известняка, светлые пятна на стенах и тихие переходы вдоль бассейнов.",
    28: "Руины каменной цитадели на тёмно-синем холме: обвалившиеся башни, разбитые ворота и грозовой минерал в низине.",
    29: "Альпийская долина острова: терракотовая дорога, хвойный лес, тёмные деревянные хижины и скальный берег.",
    30: "Парящие травяные острова под дневным небом. Под мостиками простирается облачная бездна.",
}
KEEP = {'loot', 'resource', 'exit', 'enemy', 'base', 'hazard'}
ENV = {
    21: dict(sky='252729', fog='575a59', fogNear=9, fogFar=53, ambient=1.04, lightColor='fff3e4'),
    22: dict(sky='202327', fog='282b2d', fogNear=14, fogFar=64, ambient=.51, lightColor='aabcc0'),
    23: dict(sky='101916', fog='142319', fogNear=8, fogFar=48, ambient=.43, lightColor='b9ce7a', ambientColor='92af81', flashlight=7),
    24: dict(sky='312018', fog='312018', fogNear=31, fogFar=92, ambient=.62, lightColor='ffd5ac', ambientColor='dca581', horizon='6b4432', zenith='2a1c17', sunColor='ffc893', sunIntensity=.76),
    25: dict(sky='26150f', fog='331a13', fogNear=13, fogFar=47, ambient=.72, lightColor='ffba7d'),
    26: dict(sky='272920', fog='34382b', fogNear=9, fogFar=40, ambient=.59, lightColor='f4d293'),
    27: dict(sky='182520', fog='243328', fogNear=10, fogFar=46, ambient=.52, lightColor='f9ddad'),
    28: dict(sky='171951', fog='22294a', fogNear=22, fogFar=79, ambient=.67, lightColor='a6adff', ambientColor='a5aef4', horizon='393c69', zenith='111643', sunColor='a4aaff', sunIntensity=.65),
    29: dict(sky='aba8af', fog='9a969d', fogNear=34, fogFar=96, ambient=1.06, lightColor='f6d5bd', horizon='bbb1a7', zenith='9598b1', sunColor='ffe3bd', sunIntensity=1.43),
    30: dict(sky='6ca8df', fog='a3c9e6', fogNear=37, fogFar=112, ambient=1.30, lightColor='e6f4ff', horizon='bddceb', zenith='5b91d3', sunColor='fff0cc', sunIntensity=1.58),
}


class Craft:
    def __init__(self, number, objects):
        self.number = number
        self.serial = 0
        self.objects = objects
        self.floors = [dict(o) for o in objects if o['kind'] == 'floor']
        self.r = random.Random(731_931 + number * 2951)
        self.s = round(self.floors[0]['w'], 1) if self.floors else 10
        objects[:] = [o for o in objects if o['kind'] in KEEP]

    def shape(self, tag, x, y, z, w, h, d, color, kind='prop', solid=False, form='box', **kw):
        self.serial += 1
        self.objects.append(dict(id=f'v{self.number}_{tag}_{self.serial}', kind=kind, x=round(x, 3), y=round(y, 3), z=round(z, 3),
                                 w=round(w, 3), h=round(h, 3), d=round(d, 3), color='#'+color.lstrip('#'), solid=solid, form=form, **kw))

    def floor(self, x, z, w, d, color, material='stone', y=0, thickness=.25, **kw):
        self.shape('floor', x, y-thickness/2, z, w, thickness, d, color, 'floor', True, surface=material, **kw)

    def wall(self, x, z, w, d, h, color, y=None, solid=True, **kw):
        self.shape('wall', x, h/2 if y is None else y, z, w, h, d, color, 'wall', solid, **kw)

    def light(self, x, y, z, color='f3e8cd', intensity=.85, w=1.1, d=.26):
        self.shape('light', x, y, z, w, .075, d, color, 'light', False, intensity=intensity, surfaceStyle='neon')

    def tile(self, colors, style=None, texture=False):
        for i, f in enumerate(self.floors):
            opt = dict(surfaceStyle=style) if style else {}
            if texture: opt['texture'] = 'floor_finish'
            self.floor(f['x'], f['z'], f['w'], f['d'], colors[i % len(colors)], f.get('surface','stone'), **opt)

    def each(self):
        for f in self.floors:
            yield f['x'], f['z']

    def rim(self, color, height=.42, omit=False):
        points = set(self.each())
        s = self.s
        for x,z in sorted(points):
            for dx,dz in ((1,0),(-1,0),(0,1),(0,-1)):
                if (x+dx*s,z+dz*s) not in points:
                    self.wall(x+dx*s/2,z+dz*s/2,.22 if dx else s,s if dx else .22,height,color,solid=not omit)

    def disk(self, tag, x, y, z, w, h, d, col, **kw):
        self.shape(tag, x, y, z, w, h, d, col, form='cylinder', **kw)

    def blob(self, tag, x, y, z, w, h, d, col, **kw):
        self.shape(tag, x, y, z, w, h, d, col, form='sphere', **kw)

    def line(self, tag, p, q, size, color, shape='cylinder', **kw):
        dx,dy,dz=(q[i]-p[i] for i in range(3)); length=math.sqrt(dx*dx+dy*dy+dz*dz)
        if length < .005:
            return
        u=math.asin(max(-1,min(1,dz/length))); v=math.atan2(-dx,dy)
        self.shape(tag, *((p[i]+q[i])*.5 for i in range(3)), size, length, size, color, form=shape,
                   rotationX=round(math.degrees(u),3), rotationZ=round(math.degrees(v),3), **kw)

    def mineral(self, x, z, resource, co, y=.28):
        self.shape(resource,x,y,z,.62,.55,.57,co,kind='resource',form='sphere',surfaceStyle='stone',resource=resource,interactive=True)

    def forest_tree(self, x, z, h, variant=0, petrified=False):
        color=('4a3825','61462b','392c21','514432')[variant%4]
        self.disk('trunk',x,h*.44,z,h*.12,h*.89,h*.14,color,surfaceStyle='stone')
        if petrified:
            for a in range(5):
                th=a*1.27+.25*variant
                e=(x+math.cos(th)*h*.38,h*(.50+a*.07),z+math.sin(th)*h*.38)
                self.line('branch',(x,h*.37,z),e,h*.036,color)
                end=(e[0]+math.cos(th+.3)*h*.12,e[1]+h*.31,e[2]+math.sin(th+.3)*h*.12)
                self.line('twig',e,end,h*.019,'a07b47' if variant==0 else color)
                if a%2==0:
                    self.blob('canopy',end[0],end[1],end[2],h*.36,h*.16,h*.27,'253421')
                root=(x+math.cos(th)*h*.26,.08,z+math.sin(th)*h*.26)
                self.line('root',root,(x,h*.18,z),h*.08,color)
        else:
            for i,(y,w) in enumerate(((.44,.43),(.60,.36),(.75,.29),(.88,.16))):
                self.shape('fir',x,h*y,z,h*w,h*.41,h*w,('173727','294835','304c36','455340')[i],form='cone',surfaceStyle='grass')


def corridor(c):
    # Lobby keeps enough width to circle the archival desk on all four arms.
    c.tile(('655f61','716a69'),texture=True)
    s=c.s
    for x,z in c.each():
        if x==z==0:
            c.shape('lobby_roof',0,3.54,0,7.05,.25,7.05,'f5efe9',kind='ceiling')
            for px in (-2.2,2.2):
                c.light(px,3.28,-2.1,'fff4e8',.8,.58,.40)
            c.shape('desk_top',-2,.94,1.35,1.38,.13,.75,'705440',solid=True)
            for u in (-2.58,-1.42):
                c.shape('desk_end',u,.44,1.35,.14,.82,.63,'62493c')
            continue
        along_z=abs(z)>=abs(x)
        h=2.86
        c.shape('false_roof',x,h+.07,z,s+.01,.14,s+.01,'dfdfd7',kind='ceiling')
        c.light(x,h-.14,z,'fff7f1',.88,.37,.45)
        for side in (-1,1):
            # Two banks of long plain walls, with apparent door recesses and a continuous contrasting carpet edge.
            for j,u in enumerate((-2.54,0,2.54)):
                kx,kz=(x+side*2.15,z+u) if along_z else (x+u,z+side*2.15)
                c.wall(kx,kz,.14 if along_z else 2.45,2.45 if along_z else .14,h,'eeebe6',solid=(abs(x)<.01 if along_z else abs(z)<.01))
                obx,obz=(kx-side*.084,kz) if along_z else (kx,kz-side*.084)
                c.shape('door_frame',obx,1.17,obz,.12 if along_z else 1.21,2.29,1.21 if along_z else .12,'443f3b')
                c.shape('door',obx-side*.067 if along_z else obx,1.06,obz if along_z else obz-side*.067,
                        .08 if along_z else 1.02,2.03,1.02 if along_z else .08,('bab1a9','b3ada4','d8d1c5')[(j+int(x+z))%3])
                c.shape('knob',obx-side*.126 if along_z else obx+.34,.98,obz+.33 if along_z else obz-side*.126,
                        .08,.08,.08,'a89783',form='sphere',surfaceStyle='metal')
                # Number rendered as physical plate; no foreground overlay.
                px,pz=(obx-side*.125,obz-.36) if along_z else (obx-.36,obz-side*.125)
                c.shape('number',px,1.78,pz,.032 if along_z else .24,.13,.24 if along_z else .032,'dad6c8',
                        label=str(100+(abs(int(x))*7+abs(int(z))*9+j*3+side)%899))
            for u in (-2.8,-1.4,0,1.4,2.8):
                fx,fz=(x+side*1.38,z+u) if along_z else (x+u,z+side*1.38)
                c.shape('carpet_square',fx,.012,fz,.84 if along_z else 1.02,.022,1.02 if along_z else .84,'b7a59d')
        # Play objects remain in the gallery, never behind decorative sealed doors.
        for o in c.objects:
            if o['kind'] not in KEEP or abs(o['x']-x)>s*.5 or abs(o['z']-z)>s*.5: continue
            if along_z: o['x']=min(x+1.5,max(x-1.5,o['x']))
            else: o['z']=min(z+1.5,max(z-1.5,o['z']))
    c.rim('726664',.72)


def parking(c):
    c.tile(('515657','474d4d','535553'),texture=True)
    c.rim('585b58',.7)
    for i,(x,z) in enumerate(c.each()):
        # Match the wide horizontal deck, not a maze of partitions.
        c.shape('concrete_slab',x,3.63,z,c.s+.01,.22,c.s+.01,'424a4b',kind='ceiling',texture='wall_finish')
        for dx in (-3.75,3.75):
            c.shape('ceiling_rib',x+dx,3.34,z,.30,.39,c.s+.04,'303638')
        for zz in (-2.7,2.7):
            c.light(x,3.22,z+zz,'ccd8ce',.47,.85,.11)
        # One column per parking bay, wrapped in a scraped warning band.
        px,pz=x+3.45,z+3.23
        c.wall(px,pz,.65,.65,3.5,'747974')
        c.shape('safety_band',px,.63,pz,.69,.34,.69,'ad8841')
        for dz in (-3,-1,1,3):
            c.shape('bay_mark',x-3.5,.012,z+dz,2.85,.017,.065,'aa9767')
        for j in range(4):
            qx,qz=x+c.r.uniform(-3.8,-2.25),z+c.r.uniform(.0,3.9)
            c.blob('rubble',qx,.12,qz,c.r.uniform(.27,.64),c.r.uniform(.2,.48),c.r.uniform(.25,.57),
                   ('68665e','4c4a49','8c8370','77796d')[j],surfaceStyle='stone')
        if i%7==3:
            c.shape('fallen_beam',x-2.7,.26,z+2.7,.55,.38,2.55,'626565',rotationY=36)
    # Amber survivor canopy just to the side of the main car lane.
    ax,az=3.35,-4.2
    for j in (-1,1):
        c.shape('canvas',ax+j*.98,2.13,az,2.18,.07,3.4,'9d4b28',rotationZ=-j*23)
        for z in (az-1.55,az+1.55):
            c.disk('tent_pole',ax+j*1.95,.87,z,.065,1.74,.065,'765338',surfaceStyle='metal')
    c.light(ax,1.9,az,'ff8c35',1.22,.25,.23)
    c.shape('tent_rug',ax,.018,az,3.8,.02,3.1,'4c271f')


def roots(c):
    c.tile(('242819','2c2d20','37382b'),texture=True)
    c.rim('292d23',1.12)
    for i,(x,z) in enumerate(c.each()):
        # Jagged roof hangs high over the otherwise open underground forest.
        c.blob('roof_rock',x,9.1,z,c.s*1.5,4.4,c.s*1.55,'20231e',surfaceStyle='stone')
        for j,(dx,dz) in enumerate(((-3.0,-2.9),(3.1,3.5))):
            c.forest_tree(x+dx,z+dz,6.35+c.r.uniform(-.6,1.7),i+j,True)
        for j in range(3):
            gx,gz=x+1.85+1.63*c.r.random(),z-c.r.uniform(.3,3.8)
            h=.28+c.r.random()*.38
            c.disk('mushroom_stem',gx,h/2,gz,.09,h,.09,'82784b')
            c.blob('mushroom_cap',gx,h,gz,h*.95,h*.33,h*.95,'609443',surfaceStyle='neon')
            for k in range(3):
                a=k*2.1
                c.blob('spore',gx+math.cos(a)*h*.23,h*1.145,gz+math.sin(a)*h*.23,.041,.032,.041,'a5ef72',surfaceStyle='neon')
        if i%4==0: c.light(x+2,1.22,z-2,'8fc15d',.25,.04,.05)
    c.forest_tree(-2.2,-4.8,7.3,0,True)
    c.light(-3.45,5.1,-6.5,'f6cf73',1.15,.22,.33)
    # Masonry ruins fit under the high vault. A passage remains between columns.
    for i,px in enumerate((-2.95,-1.8,1.8,2.95)):
        c.wall(px,-11.2,.83,.88,2.98,'565441',texture='wall_finish')
        c.shape('pilaster_cap',px,2.78,-11.2,1.02,.19,1.04,'6b644b')
    for i in range(3):
        c.shape('limestone_cap',0,3+i*.19,-11.21,6.85-i*.25,.18,1.13,'686047',surfaceStyle='stone')
    for i in range(7):
        x=-3.6+i*1.22
        c.line('creeping_vine',(x,.13,-11.77),(x+.35,4.08-c.r.random(),-11.65),.058,('575235','343a20','64613d')[i%3])


def orbit(c):
    c.tile(('827b79','8f8580','827e7e'),texture=True)
    c.rim('9b8b83',.35)
    # Heel-high crater rims with dark bowls, dents and painted ejecta on the model.
    for i,(x,z) in enumerate(c.each()):
        for j,(dx,dz) in enumerate(((-3.45,-3.65),(3.25,3.43))):
            rad=1.1+c.r.random()*1.25
            gx,gz=x+dx,z+dz
            c.disk('grey_crater',gx,.018,gz,rad*2.06,.029,rad*2.06,'696265',surfaceStyle='stone')
            for k in range(9):
                a=k*math.tau/9
                c.blob('rim_moulding',gx+rad*math.cos(a),.02,gz+rad*math.sin(a),rad*.83,.24,rad*.66,
                       ('9c928a','88807b','978981')[k%3],surfaceStyle='stone')
        if i%6==0:
            c.mineral(x+2.55,z+.6,'plastic','b8a49c')
    # The source photo is blurred furniture; model the full scale contrast from lore.
    for x,y,z,d,col in ((-15,13,-30,10,'bd8b64'),(16,12,-28,8,'d79862'),(1,17,-48,12,'f8b96d'),(23,16,-14,8,'7c969f')):
        c.blob('orrery_planet',x,y,z,d,d,d,col,surfaceStyle='neon' if d==12 else 'stone')
        c.line('planet_support',(x,y-d*.48,z),(x*.43,-1,z+9),.29,'ac8655',surfaceStyle='metal')
    c.shape('saturn_ring',16,12,-28,12,.14,12,'cfad82',form='torus',rotationX=70,surfaceStyle='metal')
    c.light(1,16,-42,'f6a14a',3.3,1,.6)
    for x,z,y,w in ((-34,-28,16,5.8),(-34,4,18,6),(34,-30,17,5.3),(34,6,14,7)):
        c.shape('cabinet_side',x,y,z,w,y*2,8.5,'4f2e21',texture='wall_finish')
        for k in range(4):
            c.shape('cabinet_shelf',x,y*.55+k*3.4,z+4.25,w*1.08,.38,.42,'805034')


def arcade(c):
    c.tile(('634d4b','65504a','5a4945'),texture=True)
    c.rim('69534a',3.2)
    for i,(x,z) in enumerate(c.each()):
        c.shape('acoustic_roof',x,3.48,z,c.s+.01,.18,c.s+.01,'40312c',kind='ceiling')
        if i%2==0:
            c.light(x,3.25,z,'ffaf66',.8,1.98,.2)
        else:
            c.light(x,3.25,z,'ffcf9c',.38,1.32,.19)
        for j,(dx,dz) in enumerate(((-3.67,-3.20),(-2.40,-3.20),(2.6,-3.2),(3.76,-3.2))):
            ax,az=x+dx,z+dz
            tint=['357e83','8b3e31','9e7938','353d73'][(i+j)%4]
            screen=['82ced1','c77859','afab62','7987c3'][(j+i//2)%4]
            c.shape('cabinet',ax,.89,az,.86,1.79,.93,tint,solid=True)
            c.shape('crt_bezel',ax,1.32,az+.476,.69,.55,.075,'302823',rotationX=-8)
            c.shape('crt_glass',ax,1.32,az+.524,.55,.38,.038,screen,rotationX=-8,surfaceStyle='neon' if (i+j)%3==0 else 'glass')
            c.shape('score_marquee',ax,1.88,az+.24,.86,.22,.40,screen,surfaceStyle='neon')
            c.shape('button_deck',ax,.92,az+.55,.87,.10,.39,'382c29')
            c.disk('joystick',ax-.25,1.045,az+.63,.055,.16,.053,'9c3e29')
            for k in range(3):
                c.disk('control_button',ax+.04+k*.105,.987,az+.64,.055,.03,.052,('a06136','ad4632','cac261')[k])
    c.shape('sign_back',0,2.60,-5.24,5.9,.45,.08,'3c231a')
    c.shape('sign_glow',0,2.57,-5.18,5.7,.12,.04,'e75f35',surfaceStyle='neon')
    c.light(0,2.57,-4.98,'ef6335',1.55,1.3,.09)


def folded(c):
    c.tile(('616554','646952','606450'),texture=True)
    c.rim('77705a',3.58)
    s=c.s
    for i,(x,z) in enumerate(c.each()):
        c.shape('exposed_ceiling',x,3.33,z,s+.01,.14,s+.01,'4c5049',kind='ceiling')
        for sign in (-1,1):
            c.shape('steel_grid',x+sign*.85,3.15,z,.085,.12,s+.02,'272d2c',surfaceStyle='metal')
        for dz in (-2.52,0,2.52):
            c.shape('crossrail',x,3.10,z+dz,2.21,.07,.07,'383a33',surfaceStyle='metal')
        c.light(x,3.07,z+1.1,'e8d8a1',.74,.54,.42)
        for sign in (-1,1):
            x1=x+sign*1.48
            for j,dz in enumerate((-2.94,-.63,2.78)):
                if j==2 and i%3==1: continue
                c.wall(x1,z+dz,.16,2.25,3.26,('a29c7b','8e8d70','ada083')[j],solid=abs(x)<.1)
            c.wall(x+sign*2.68,z-2.22,2.16,.144,3.21,'a29a7e',solid=False)
            c.shape('timber_jamb',x1-sign*.08,1.17,z-1.60,.14,2.34,.10,'393025')
            c.shape('timber_jamb',x1-sign*.08,1.17,z-.31,.14,2.34,.10,'393025')
            c.shape('door_lintel',x1,2.3,z-.955,.20,.14,1.40,'494235')
            c.shape('door_to_solid',x1-sign*.097,1.11,z-.955,.064,2.15,1.13,'574333')
            c.shape('lantern_frame',x1-sign*.12,1.8,z+.87,.17,.48,.21,'634834')
            c.shape('lantern_glass',x1-sign*.18,1.81,z+.87,.12,.34,.14,'e9b471',surfaceStyle='neon')
            c.shape('fire_cabinet',x1-sign*.103,.89,z+2,.16,.55,.30,'cec7ae')
        for j in range(4):
            c.shape('stair_into_wall',x-2.68,.112+j*.12,z+2.47+j*.21,1.58,.22+j*.24,.30,'656253')
    for o in c.objects:
        if o['kind'] in KEEP and abs(o['x'])<1.6: o['x']=max(-1.04,min(1.04,o['x']))


def springs(c):
    c.tile(('5d5a41','59543f','5b5c46'),texture=True)
    c.rim('4e4b3b',1.15)
    for i,(x,z) in enumerate(c.each()):
        c.blob('karst_vault',x,7.42,z,c.s*1.42,5.48,c.s*1.50,'504c3c',surfaceStyle='stone')
        if i%3!=1:
            bx,bz=x+2.57,z-2.43
            c.disk('spring_surface',bx,.012,bz,4.65,.018,3.94,'3d6760',surfaceStyle='water',opacity=.89)
            for j in range(9):
                a=j*math.tau/9
                c.blob('limestone_rim',bx+math.cos(a)*2.12,.14,bz+math.sin(a)*1.81,.77,.50,.61,
                       ('817553','605339','9a8b60')[j%3],surfaceStyle='stone')
        for dx,dz in ((-3.05,-2.62),(3.16,3.3)):
            c.blob('stalagmite',x+dx,1.5,z+dz,1.88,3.18,1.51,'6b6043',surfaceStyle='stone')
            c.shape('stalactite',x+dx,4.35,z+dz,1.36,2.4,1.17,'7c7450',form='cone',rotationZ=180,surfaceStyle='stone')
        if i%2==0: c.light(x+2.3,3.2,z-2.2,'fbedab',1.68,.22,.25)
    for px,pz in ((-1.8,-6.1),(-3.0,-5.8),(-3.6,-7.2),(1.2,-6.1)):
        c.blob('shore_slab',px,.32,pz,2.04,.71,1.69,'998760',surfaceStyle='stone')
    c.light(-.7,2.4,-5.3,'ffeeaf',1.5,.13,.20)


def castle(c):
    c.tile(('253a3a','263a3f','2b3d42','26403b'),style='grass')
    c.rim('3f4553',.37)
    for i,(x,z) in enumerate(c.each()):
        for j in range(7):
            angle=c.r.random()*math.tau
            qx,qz=x+c.r.uniform(2.4,4.7),z+c.r.uniform(-4.5,4.5)
            c.line('blue_grass',(qx,.018,qz),(qx+math.cos(angle)*.12,.24+c.r.random()*.35,qz+math.sin(angle)*.1),
                   .035,('3b6272','3d5567','526870')[j%3],shape='box')
        if abs(x)+abs(z)>22:
            c.blob('storm_rubble',x-4.2,.49,z+3.4,2.5,1.55,2.21,'303c55',surfaceStyle='stone')
        if i%8==4:
            c.mineral(x+2.5,z-2.5,'iridium','56528c')
    # Castle rises at the first skyline, seen behind broken low curtain walls.
    TX='wall_finish'
    for k,(x,z,w,h) in enumerate(((-3.22,-12.1,3.3,7.2),(3.27,-12.9,3.2,9.4),(-4.77,-17.8,2.75,5.9),(2.6,-19.35,3.3,11.8))):
        c.wall(x,z,w,w,h,'56576b',texture=TX,repeatX=2,repeatY=4)
        for j in range(3):
            c.wall(x+(j-1)*w*.36,z+w*.33,w*.23,w*.32,.88+(j==1)*.25,'4b4b60',y=h+.31)
        for yy in (2.1,4.25,6.5):
            if yy<h-1:
                c.shape('arrow_slit',x,yy,z+w*.503,.21,1.17,.048,'191c2c')
    for px in (-4.2,4.2):
        c.wall(px,-8.7,6.35,.76,1.14,'545865',texture=TX)
        c.shape('low_stone',px,1.25,-8.7,5.6,.33,.79,'636574')
    for x in (-1.6,1.6): c.wall(x,-12.2,.55,.82,4.6,'676575',texture=TX)
    c.shape('gate_bridge',0,4.46,-12.2,3.3,.36,.83,'666577',texture=TX)
    for i in range(7):
        dx=-9+i*3.1
        c.blob('hillside',dx,-.25,-24.4+.12*i,10.8,2.86,8.9,'233340',surfaceStyle='grass')
    for x,z in ((-25,-18),(26,-31),(16,-43)):
        c.shape('storm_peak',x,5.5,z,12,14.2,15,'303449',form='cone',surfaceStyle='stone')


def alpine(c):
    c.tile(('67744b','717a53','63704b','808457'),style='grass')
    c.rim('6d7569',.48)
    for i,(x,z) in enumerate(c.each()):
        dx=1.1*math.sin(z*.12)
        c.shape('dirt_track',x+dx,.015,z,2.7,.022,c.s+.035,'9b7251',surfaceStyle='sand',rotationY=8*math.cos(z*.12))
        for d in (-4.45,4.42):
            for dz in (-4.3,3.8):
                c.forest_tree(x+d+c.r.uniform(-.6,.6),z+dz+c.r.uniform(-1,1),c.r.uniform(4.5,8.6),i)
        if i%6==2: c.mineral(x+4.1,z-.5,'oak','857047')
    for k,(x,z,h,w) in enumerate(((-11,-28,19,17),(5,-34,29,25),(24,-28,22,17),(31,-9,16,15),(-37,-28,28,21),(-29,15,16,17))):
        c.shape('rock_spire',x,h*.42,z,w,h,w*.66,'777c70',form='cone',rotationZ=(k%3-1)*12,surfaceStyle='stone')
        c.shape('snow_ridge',x,h*.77,z,w*.45,h*.46,w*.27,'b5b4ac',form='cone',rotationZ=(k%3-1)*10,surfaceStyle='stone')
        c.blob('cliff_foot',x,h*.055,z,w*1.13,h*.29,w*.88,'65675b',surfaceStyle='stone')
    def chalet(x,z):
        c.wall(x,z-1.52,5.25,.19,3.25,'654936',texture='wall_finish')
        for sign in (-1,1):
            c.wall(x+sign*2.63,z,.185,3.12,3.22,'64503c',texture='wall_finish')
            c.wall(x+sign*1.5,z+1.6,2.17,.16,3.21,'49372b',texture='wall_finish')
            c.shape('roof_pane',x+sign*1.45,3.93,z,3.31,.15,4.04,'2d302a',rotationZ=-sign*25)
            for dy in (.29,.51,.73,1.1):
                c.shape('weatherboard',x+sign*1.55,dy,z+1.73,2.22,.08,.11,'79654c')
            c.shape('warm_window',x+sign*1.71,1.88,z+1.72,.66,.68,.054,'caac70',surfaceStyle='glass')
        c.shape('entry_threshold',x,.04,z+1.74,1.14,.085,.67,'70604d')
    for x,z in ((4.66,-8.7),(-5.3,-17.7),(4.5,7.3)): chalet(x,z)
    for k in range(6):
        x=16+k*7.0
        c.shape('sea_bay',x,-.69,23,8,.035,16,'53727b',surfaceStyle='water')
        c.blob('shore_badlands',x,0,18,8.7,2.3,3.35,'5b5a53',surfaceStyle='stone')


def islands(c):
    s=c.s
    pts=set(c.each())
    for i,(x,z) in enumerate(c.each()):
        side=s*.80
        c.floor(x,z,side,side,'788854','dirt',surfaceStyle='grass')
        c.blob('unterrock',x,-1.38,z,side*.96,3.19,side*.97,'6e7371',surfaceStyle='stone')
        for qx,qz in ((.33*side,.36*side),(-.32*side,.31*side),(.29*side,-.34*side)):
            c.blob('floating_scree',x+qx,.05,z+qz,.71,.65,.57,'7b8474',surfaceStyle='stone')
        # Drive the actual movement topology: every adjoining playable ledge has
        # a platform over the gap, the surrounding compacted clouds are non-solid.
        for ax,az in ((1,0),(0,1)):
            if (x+s*ax,z+s*az) not in pts: continue
            direction=s-side+.5
            cx,cz=x+ax*s/2,z+az*s/2
            c.floor(cx,cz,direction if ax else 2.02,2.02 if ax else direction,'a19577','stone',surfaceStyle='sand')
            for sign in (-1,1):
                rx,rz=(cx,cz+sign*.98) if ax else (cx+sign*.98,cz)
                c.shape('bridge_trim',rx,.051,rz,direction if ax else .08,.105,.08 if ax else direction,'818678')
        for k in range(9):
            gx,gz=x+c.r.uniform(-.34,.34)*side,z+c.r.uniform(-.34,.34)*side
            c.line('fescue',(gx,.022,gz),(gx+.055,.20+c.r.random()*.20,gz+.087),.029,('8c9b4e','869a62','536544')[k%3],shape='box')
    for o in c.objects:
        if o['kind'] not in KEEP: continue
        near=min(pts,key=lambda p:(p[0]-o['x'])**2+(p[1]-o['z'])**2)
        margin=s*.33
        o['x']=max(near[0]-margin,min(near[0]+margin,o['x']))
        o['z']=max(near[1]-margin,min(near[1]+margin,o['z']))
    for k in range(19):
        x,z=c.r.uniform(-58,58),c.r.uniform(-59,58)
        c.blob('cloud_layer',x,-6.3-c.r.random()*3,z,14+c.r.random()*13,1.15+c.r.random()*1.9,
               8.4+c.r.random()*10,'e3eef3',opacity=.84)
    for k in range(14):
        x,z=c.r.uniform(-73,72),-25-c.r.uniform(11,31)
        c.blob('cloud_on_horizon',x,10.3+c.r.random()*7,z,5.8+c.r.random()*12,1.34+c.r.random()*1.2,
               6.3+c.r.random()*5,'eef3ec',opacity=.9)
    for x,z,rs in ((-19,-31,10),(19,-24,8),(27,-40,15),(-33,-40,13),(46,-15,11)):
        c.disk('unreachable_grass',x,-3.9,z,rs,.31,rs*.83,'7a9258',surfaceStyle='grass')
        c.blob('unreachable_cliff',x,-5,z,rs*.97,2.25,rs*.85,'79807b',surfaceStyle='stone')


_BUILDERS = {21:corridor,22:parking,23:roots,24:orbit,25:arcade,26:folded,27:springs,28:castle,29:alpine,30:islands}


def decorate(level, objects, spawn, cells=None):
    """Mutate finalized world-space objects; return environment/camera overrides."""
    if level not in _BUILDERS:
        return {}
    c=Craft(level, objects)
    _BUILDERS[level](c)
    # Main camera looks down -Z; angle the levels that benefit from an oblique entry.
    spawn['yaw']={22:.14,23:.19,24:-.12,25:-.09,27:-.12,29:-.18,30:-.12}.get(level,0.0)
    return {**ENV[level], 'spawn':spawn, 'description':LOOKS[level]}
