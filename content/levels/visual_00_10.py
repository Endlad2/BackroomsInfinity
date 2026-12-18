"""Original 3D compositions visually studied against 21 photos, not photo textures."""
from math import cos, sin, tau
from random import Random

LOOKS = {
    0: "Линейка белых светильников в жёлтой комнате; близкий асимметричный выступ справа",
    1: "Мокрые колеи, стеклянные лужи, широкая стоянка с низкой плитой и белыми лампами на колоннах",
    2: "Близкие стеновые пучки тёмных труб, узкие вентиляционные стойки и чёрная глубина",
    3: "Стальная решётка, узкий кирпичный машинный ход, ослепительно тёплый дальний проём",
    4: "Пустой зал, серо-зелёный сплошной ковролин, подвесные плитки и световой ритм боковых окон",
    5: "Деревянные кессоны, старый ковёр, тёплые люстры и высокие оконные переплёты отеля",
    6: "Почти бесформенная темнота; узкий холодный свет выявляет лишь ближайшие металлические стыки",
    7: "Почти чёрная отражающая вода, затопленный склад и ступенчатые груды дерева",
    8: "Нависающие каменные массы и зубья сталактитов в синевато-зелёной подземной пустоте",
    9: "Пустая мокрая дорога с зелёным фонарём и тёплым габаритом деревянного дома",
    10: "Золотое поле, тёмная дальняя кромка леса, широкий серый горизонт и красный амбар",
}

ENV = [
    dict(sky="#a1986b",fog="#938a59",fogNear=13,fogFar=46,ambient=.84,lightColor="#fff4b1"),
    dict(sky="#5b6264",fog="#5b6468",fogNear=17,fogFar=58,ambient=.55,lightColor="#f4fbff"),
    dict(sky="#252b32",fog="#19202a",fogNear=8,fogFar=35,ambient=.32,lightColor="#d3ddff"),
    dict(sky="#241a17",fog="#261914",fogNear=12,fogFar=39,ambient=.35,lightColor="#ffdc97"),
    dict(sky="#8e9997",fog="#8e9997",fogNear=18,fogFar=71,ambient=.93,lightColor="#f9fff0"),
    dict(sky="#5e4732",fog="#493323",fogNear=15,fogFar=49,ambient=.64,lightColor="#ffd090"),
    dict(sky="#080a10",fog="#070a0f",fogNear=6,fogFar=21,ambient=.055,lightColor="#6d8499",flashlight=True,exposure=.81),
    dict(sky="#304954",fog="#344d55",fogNear=14,fogFar=63,ambient=.61,lightColor="#a3bfcc"),
    dict(sky="#13242b",fog="#14272c",fogNear=12,fogFar=44,ambient=.38,lightColor="#89c4bb"),
    dict(sky="#071517",fog="#101b1d",fogNear=19,fogFar=71,ambient=.22,lightColor="#86e4c5",horizon="#182528",zenith="#061215",sunIntensity=.04,flashlight=False),
    dict(sky="#b5bdc4",fog="#a8ac9d",fogNear=32,fogFar=105,ambient=1.04,lightColor="#e8e4d7",horizon="#c4c6bc",zenith="#969fa9",sunIntensity=.95,sunColor="#eae6d9",flashlight=False),
]


def decorate(level, objects, spawn, cells):
    """Object centers are world coordinates. Change the framing without deleting game state."""
    if level not in LOOKS:
        return {}
    rng = Random(82971 + level * 369)
    ox, oz = spawn["x"], spawn["z"]
    p = lambda o: (o["x"]-ox,o["z"]-oz)
    original_floor = [(o["x"]-ox,o["z"]-oz,o["w"],o["d"]) for o in objects if o["kind"]=="floor"]
    seq = 0

    def add(x,y,z,w,h,d,c,*,kind="prop",form="box",solid=False,**attrs):
        nonlocal seq
        seq += 1
        updated=dict(id=f"ref{level:02d}_{seq:04d}",kind=kind,x=round(x+ox,3),y=round(y,3),z=round(z+oz,3),
                     w=round(w,3),h=round(h,3),d=round(d,3),color=c,solid=solid,form=form)
        updated.update(attrs)
        objects.append(updated)
        return updated

    def lamp(x,y,z,w,d,c,power=4):
        add(x,y,z,w,.055,d,c,kind="light",intensity=power,surfaceStyle="neon")

    def slab(x,y,z,w,d,c,style=None,**extra):
        add(x,y,z,w,.027,d,c,form="plane",**({"surfaceStyle":style} if style else {}),**extra)

    def trim(x,y,z,w,h,d,c,**kw):
        return add(x,y,z,w,h,d,c,**kw)

    def wall(x,y,z,w,h,d,c,**kw):
        return add(x,y,z,w,h,d,c,kind="wall",solid=True,**kw)

    def inside(x,z,w,d):
        return abs(x)<w and abs(z)<d

    def in_zone(o,w,d):
        return inside(*p(o),w,d)

    def clean(w,d,*,walls=True,ceiling=False,furniture=True):
        # Keep source geometry outside signature room; remove central grid partitions.
        objects[:] = [o for o in objects if not in_zone(o,w,d)
                      or o["kind"] not in ({"prop", "light"} | ({"wall"} if walls else set()) |
                                           ({"ceiling"} if ceiling else set()))
                      or (not furniture and o.get("model"))]

    def tint(w,d,wc,fc,cc,*,flat=()):
        for o in objects:
            if not in_zone(o,w,d):
                continue
            c={"wall":wc,"floor":fc,"ceiling":cc}.get(o["kind"])
            if c:
                o["color"]=c
                if o["kind"] in flat:
                    o.pop("texture",None)

    def tube(x,y,z,r,length,axis,c):
        if axis=="z":
            add(x,y,z,r*2,length,r*2,c,form="cylinder",rotationX=90,surfaceStyle="metal")
        elif axis=="x":
            add(x,y,z,r*2,length,r*2,c,form="cylinder",rotationZ=90,surfaceStyle="metal")
        else:
            add(x,y,z,r*2,length,r*2,c,form="cylinder",surfaceStyle="metal")

    if level==0:
        clean(9,12,ceiling=True)
        tint(22,22,"#ccbf7b","#9d8550","#c1b67c")
        trim(0,2.77,-3.3,18.1,.18,18.2,"#b7ac71")
        # Offset aperture is framed by a broad wallpaper pier on the right, like the photographed viewpoint.
        wall(-4.6,1.34,-3.7,4.0,2.68,.22,"#c9bb70",texture="wall_finish")
        wall(3.9,1.34,-3.7,5.25,2.68,.28,"#c8ba70",texture="wall_finish")
        wall(3.2,1.34,-8.4,.28,2.68,6.45,"#c7b977",texture="wall_finish")
        wall(-6.0,1.34,-8.2,.22,2.68,6.5,"#d4c77e",texture="wall_finish")
        for z in (-.6,-2.5,-4.9,-7.2,-9.6,-11.9):
            lamp(-.25,2.66,z,1.10,.42,"#fff9cf",5)
        for x,w in [(-4.6,4.0),(3.9,5.25)]:
            trim(x,.10,-3.56,w,.19,.09,"#837753")
        trim(-5.87,.1,-8.17,.08,.19,6.5,"#877954")
    elif level==1:
        clean(16,19,ceiling=True)
        tint(26,35,"#8a8e8b","#636966","#a0a4a2",flat=("floor",))
        trim(0,3.55,-4.7,31.0,.22,28.6,"#767b79")
        for x in (-5.9,5.65):
            for z in (-13,-6.9,-1.85,4.9):
                wall(x,1.72,z,.92,3.45,.82,"#999c94",texture="wall_finish")
                lamp(x-(.49 if x>0 else -.49),1.69,z,.08,.39,"#f7ffff",7)
                trim(x,1.86,z+.456,.12,1.12,.035,"#f1ffff",surfaceStyle="neon")
        for x in (-2.9,-1.6,1.70,2.8):
            slab(x,.024,-5,.30,25.0,"#262f2c","water",opacity=.76)
        for i in range(22):
            x=rng.uniform(-12.2,12.2); z=rng.uniform(-17.2,5.2)
            slab(x,.020+i*.00012,z,rng.uniform(.7,3.2),rng.uniform(.9,4.0),"#4c585a","water",opacity=.69)
        for x in (-4.2,4.2):
            for z in (-16,-10.5,-5.0,.4):
                lamp(x,3.40,z,1.1,.19,"#edf7ff",5)
            tube(x+.50,3.18,-5,.065,25,"z","#626d73")
            tube(x+.26,3.20,-5,.038,24,"z","#a9aeae")
    elif level==2:
        clean(5.2,12.6,ceiling=True)
        tint(17,21,"#565048","#3d4859","#373b3e")
        trim(0,2.92,-4.3,8.5,.20,16.9,"#27292b")
        for sign in (-1,1):
            wall(sign*2.35,1.39,-5.6,.24,2.79,13.8,"#777063",texture="wall_finish")
            for j in range(5):
                y=.43+j*.40; x=sign*(2.16-.17*(j%3))
                tube(x,y,-5.2,.087+.024*(j%3),15.1,"z",("#29272a","#66554a","#443936","#a49178","#423c39")[j])
                for z in (-10,-7.6,-4.4,-1.3,1.5):
                    tube(x,y,z,.135+.016*(j%3),.15,"z","#4d4a47")
            for z in (-10.9,-6.5,-2.2,1.46):
                trim(sign*2.108,1.5,z,.145,2.78,.11,"#31343b")
            tube(sign*1.35,2.51,-4.1,.19,15.1,"z","#3b3634")
        for z in (-1.9,-8.0,-11.7):
            lamp(0,2.71,z,.3,.51,"#dae3eb",3.1)
        slab(0,.026,-4.9,1.40,13,"#394a62")
    elif level==3:
        clean(6.6,14,ceiling=True)
        tint(22,24,"#775747","#73706a","#503b32")
        trim(0,3.40,-4.9,10.8,.26,17.1,"#493c32")
        for x in (-2.36,2.36):
            wall(x,1.62,-6.1,.22,3.21,13.1,"#815940",texture="wall_finish")
        # Gate leaves modelled from open security grids, clear along center.
        for sign in (-1,1):
            x=sign*1.94
            for z in (-2.86,-3.25,-3.64,-4.03,-4.42,-4.81):
                trim(x,1.26,z,.056,2.49,.056,"#b0a7a5",surfaceStyle="metal")
            for y in (.16,.87,1.63,2.39):
                trim(x,y,-3.83,.061,.075,2.02,"#a6a09b",surfaceStyle="metal")
            trim(sign*2.05,2.60,-3.86,.19,.19,2.1,"#827b72")
            lamp(sign*1.64,2.90,-8.3,.24,.63,"#ffe7a7",7)
            for i,z in enumerate((-7.2,-10.9)):
                trim(sign*1.97,.91,z,.49,1.8,.74,"#4c504d",surfaceStyle="metal")
                for j in range(4):
                    trim(sign*1.69,1.13+j*.11,z,.025,.041,.44,"#242b2a")
                trim(sign*1.68,1.54,z-.12,.04,.12,.17,"#d7643b",surfaceStyle="neon")
        lamp(0,2.96,-11.7,1.82,.7,"#ffcf91",9)
        slab(0,.025,-10.9,2.72,1.9,"#8c7768","water",opacity=.48)
    elif level==4:
        clean(13.9,14,ceiling=True)
        tint(24,22,"#cbd4ce","#778883","#c4ccca",flat=("floor","wall","ceiling"))
        trim(0,2.89,-4.7,25.0,.20,24.5,"#a9b5b2")
        for x in (-12.3,12.3):
            wall(x,1.48,-4.2,.24,2.96,15.2,"#d9dfd8")
            for z in (-10.7,-8.0,-5.0,-1.9,1.15):
                wx=x+(.15 if x<0 else -.15)
                trim(wx,1.77,z,.055,1.43,1.10,"#eff8ee",surfaceStyle="neon")
                for y in (1.03,2.49):
                    trim(wx,.0+y,z,.16,.069,1.21,"#adbcb6")
                trim(wx-.02,1.80,z,.17,1.41,.054,"#afb9ae")
        for x in range(-11,12,2):
            trim(x,2.78,-4.5,.014,.026,23.5,"#7d8c85")
        for z in range(-15,8,2):
            trim(0,2.77,z,24.5,.025,.013,"#72857d")
        for x,z in [(-6,-11),(0,-5),(6,3),(-4,-1),(6,-13)]:
            trim(x,2.764,z,1.22,.029,1.20,"#525957")
            for j in range(6):
                trim(x,2.748,z+(j-2.5)*.165,1.13,.027,.049,"#2b3632")
        for x in (-5,5):
            lamp(x,2.752,-10,.24,1.18,"#f2fcf3",6)
            lamp(x,2.752,-1,.24,1.18,"#f2fcf3",6)
        for x in (-6.6,6.6):
            trim(x,1.53,-12.1,.40,3.05,.42,"#b4c0b9")
    elif level==5:
        clean(10.3,12.4,ceiling=True)
        tint(23,24,"#966439","#70554a","#9f6231")
        trim(0,3.92,-3.4,17.8,.18,19.5,"#ad6e35")
        slab(0,.034,-3.6,5.0,15.6,"#a26952",texture="floor_finish",repeatX=3,repeatY=10)
        for x in (-2.56,2.56):
            slab(x,.039,-3.6,.18,15.7,"#d0ab71")
        for z in (-9.8,-7.8,-5.8,-3.8,-1.8,.22,2.22,4.22):
            trim(0,3.75,z,17.6,.29,.19,"#4d2e23")
        for x in (-6.2,-3.15,0,3.15,6.2):
            trim(x,3.76,-3.2,.19,.30,19.0,"#573223")
        for s in (-1,1):
            for z in (2.6,-2.2,-7.5):
                x=s*5.3
                wall(x,1.81,z,.49,3.61,.55,"#543328",texture="wall_finish")
                trim(x,.24,z,.77,.45,.82,"#73472c")
                trim(x,3.47,z,.70,.38,.76,"#8e5e37")
                trim(x,1.94,z,.70,.42,.13,"#f0aa61",surfaceStyle="neon")
        for z in (-2.2,-6.9):
            tube(0,3.34,z,.07,.63,"y","#6a4928")
            add(0,3.02,z,1.45,.15,1.45,"#ad733d",form="torus",rotationX=90,surfaceStyle="metal")
            for j in range(7):
                theta=tau*j/7
                x=.68*cos(theta); dz=.68*sin(theta)
                add(x,3.06,z+dz,.135,.26,.135,"#ffd297",form="sphere",surfaceStyle="neon")
            lamp(0,2.94,z,.14,.13,"#ffcb94",9.5)
        for x in (-6.7,6.7):
            for j in range(3):
                z=-9.5+j*3.1
                trim(x,1.96,z,.083,2.29,1.25,"#d6b38e",surfaceStyle="neon")
                for y in (1.23,1.99,2.79):
                    trim(x+.03, y,z,.088,.055,1.26,"#64402c")
                trim(x+.03,1.96,z,.087,2.3,.05,"#68452f")
    elif level==6:
        clean(3.4,6.4,walls=False,ceiling=False,furniture=False)
        tint(26,23,"#171a20","#29272b","#101216",flat=("wall","ceiling"))
        for o in objects:
            if o["kind"]=="light":
                o.update(intensity=.2,color="#57697a")
        for side in (-1,1):
            for z in (-1.9,-3.1,-4.7,-6.3,-7.5,-10.0):
                trim(side*2.02,1.14,z,.11,2.18,.075,"#323a43",surfaceStyle="metal")
                trim(side*2.05,.09,z,.071,.016,.25,"#526272",surfaceStyle="metal")
            tube(side*1.96,.28,-5.4,.044,9.3,"z","#29313d")
        for z in (-1.1,-4.3,-7.1):
            trim(0,.048,z,.40,.015,.07,"#4e5960",surfaceStyle="neon",opacity=.41)
    elif level==7:
        clean(9.8,12.8,ceiling=True)
        tint(20,21,"#7b766a","#303c43","#58594e",flat=("floor",))
        slab(0,.047,-5.12,19.1,14.4,"#283e46","water",opacity=.88)
        # A dry narrow aisle starts left of the water and loops past stacked wood.
        for i in range(6):
            z=-1.52-i*1.02
            trim(-1.26,.072,z,1.52,.083,.92,"#766553",texture="wall_finish")
        for i in range(5):
            trim(2.2,.20+i*.237,-6.1-i*.20,2.66-i*.16,.23,1.45,"#80624f",texture="wall_finish")
        for side in (-1,1):
            x=side*5.65
            wall(x,1.55,-4.5,.26,3.08,13.3,"#716a5f",texture="wall_finish")
            for z in (-8.7,-5.6,-1.8):
                wall(x-side*.49,1.55,z,.38,3.1,.36,"#967d64",texture="wall_finish")
                trim(x-side*.67,.51,z,1.05,.88,1.17,"#685344",texture="wall_finish")
                trim(x-side*.75,1.01,z,.88,.12,1.13,"#997954")
            lamp(x-side*.80,2.68,-7.4,1.24,.39,"#d6dfd8",5)
        trim(0,3.08,-4.4,13.2,.18,13.7,"#5e6057")
        for x,z in [(-3,-8),(-2.2,-9.6),(3,-7.8),(3.8,-8.9)]:
            add(x,.36,z,.45,.67,.45,"#4d4840",form="cylinder",surfaceStyle="metal")
        lamp(-.3,2.98,-9.8,.53,1.12,"#d8e6e2",8)
    elif level==8:
        clean(11,14,ceiling=True)
        tint(22,24,"#435753","#44534b","#283f42",flat=("wall","ceiling","floor"))
        for side in (-1,1):
            for i in range(16):
                z=2.8-i*1.00+rng.uniform(-.26,.31)
                x=side*(4.8+rng.uniform(-.65,.63))
                h=rng.uniform(1.7,4.3)
                add(x,h*.38,z,rng.uniform(1.6,3.2),h,rng.uniform(1,2.6),
                    rng.choice(("#34494b","#496361","#526c63","#273b43")),form="sphere",surfaceStyle="stone")
        for i in range(37):
            x=rng.uniform(-4.5,4.5);z=rng.uniform(-13.1,4.9);h=rng.uniform(.41,2.05)
            # Cone tip points down; surface stays over the crouch envelope.
            add(x,4.2-h*.49,z,rng.uniform(.28,.92),h,rng.uniform(.25,.68),
                rng.choice(("#416160","#344f52","#2c444d","#56706a")),
                form="cone",rotationZ=180,surfaceStyle="stone")
        for z in (-11,-8,-4,-1,2):
            add(0,4.53,z,11.3,1.29,4.2,"#243d48",form="sphere",surfaceStyle="stone")
        for x,z in [(-2.4,-5.1),(2.6,-6.9),(-3.9,-11.4),(4.1,-11.2)]:
            add(x,.55,z,1.34,1.65,1.39,"#47645c",form="cone",surfaceStyle="stone")
        slab(.3,.042,-8.3,3.8,4.8,"#203f46","water",opacity=.70)
        for x,z in [(-4.1,-5.9),(3.9,-10.4),(-4.4,-11.1)]:
            lamp(x,2.50,z,.16,.24,"#8ebfba",3)
    elif level==9:
        clean(14,18,ceiling=True)
        tint(28,26,"#2e3736","#2c3531","#212d2b",flat=("floor",))
        slab(0,.027,-5.3,5.7,26.8,"#273c44","water",opacity=.90)
        for x in (-3.04,3.04):
            trim(x,.072,-5.4,.20,.14,27.0,"#60675b")
            slab(x*1.18,.039,-5.4,1.1,26.8,"#555d58")
        for i in range(14):
            slab(rng.uniform(-2.35,2.35),.034+(i*.0001),rng.uniform(-15,6),
                 rng.uniform(.33,1.3),rng.uniform(.49,2.5),"#263941","water",opacity=.50)
        for x,z,c in [(-3.44,-4.3,"#83dfb9"),(3.41,-15.1,"#ffb872"),(-3.45,-11.4,"#96e5bf")]:
            tube(x,2.02,z,.058,4.05,"y","#566257")
            tube(x+.39,3.95,z,.046,.74,"x","#505b52")
            lamp(x+.76,3.91,z,.33,.23,c,17)
            slab(x*.56,.045,z,2.2,3.1,c,"water",opacity=.18)
        for x,z,color in [(-8.3,-8.5,"#324a39"),(8.15,-7.1,"#435242"),(-8.0,-14.5,"#334542")]:
            wall(x,1.52,z,5.6,3.04,3.7,color)
            trim(x-.95,3.42,z,3.18,.15,4.0,"#242d31",rotationZ=23)
            trim(x+.95,3.42,z,3.18,.15,4.0,"#273336",rotationZ=-23)
            for dx in (-1.63,1.56):
                trim(x+dx,1.64,z+1.872,1.06,1.21,.055,"#7a9880",surfaceStyle="glass",opacity=.60)
                trim(x+dx,1.64,z+1.903,.04,1.2,.05,"#5e725f")
            trim(x,1.12,z+1.88,.89,2.22,.09,"#273d34")
            for j,st in enumerate((.27,.45,.60)):
                trim(x,.09+j*.06,z+2.10+j*.22,1.36,.18,.66,"#4b5953")
            for iy in range(7):
                trim(x,.27+iy*.37,z+1.871,5.6,.035,.038,"#526451")
        for side in (-1,1):
            for i in range(7):
                x=side*rng.uniform(4.5,5.8);z=rng.uniform(-16.5,6.5)
                tube(x,1.4,z,.15,2.7,"y","#39463c")
                for j in range(4):
                    add(x+rng.uniform(-.55,.55),2.6+j*.37,z+rng.uniform(-.65,.65),
                        rng.uniform(1,1.7),1.28,rng.uniform(1.0,1.7),
                        rng.choice(("#253a2d","#35483a","#223b35")),form="sphere")
    elif level==10:
        clean(38.1,38.1,walls=False,ceiling=True)
        tint(45,45,"#89977c","#ad9751","#b7bcc0",flat=("floor",))
        slab(0,.034,-7.9,2.05,31.0,"#aba288","sand")
        for s in (-1,1):
            for row in range(12):
                z=-21.8+row*2.02
                for rs in range(3):
                    x=s*(4.5+rs*5.12)
                    # Low field mounds and faceted grain tufts leave walking rows.
                    slab(x,.056,z,4.5,1.77,("#b6954c","#c3a65b","#b6a45e")[rs],"grass")
                    for i in range(2):
                        xx=x+rng.uniform(-1.78,1.78);zz=z+rng.uniform(-.61,.62)
                        add(xx,.30+rng.uniform(-.07,.08),zz,rng.uniform(.36,.79),rng.uniform(.52,.78),
                            rng.uniform(.4,.8),rng.choice(("#b9a052","#d0b468","#ab8a40")),form="cone",surfaceStyle="grass")
        # Barn and dark line of trees are seen from the spawn track, standing on the original tiled ground.
        bx,bz=7.0,-16.0
        wall(bx,1.43,bz,7.9,2.85,4.45,"#975b3e",texture="wall_finish")
        trim(bx-1.88,3.16,bz,4.68,.17,4.88,"#5f5e54",rotationZ=21)
        trim(bx+1.88,3.16,bz,4.68,.17,4.88,"#666358",rotationZ=-21)
        trim(bx,1.39,bz+2.24,2.6,2.54,.08,"#525752",surfaceStyle="metal")
        trim(bx,1.39,bz+2.30,.068,2.55,.067,"#a38764")
        for i in range(14):
            x=-22.5+i*3.45;z=-24.25+rng.uniform(-1.1,.54)
            tube(x,1.13,z,.128,2.2,"y","#494939")
            add(x,2.3+rng.uniform(-.20,.7),z,rng.uniform(2.4,3.5),rng.uniform(1.9,3.3),rng.uniform(1.8,2.7),
                rng.choice(("#4b6246","#52634d","#59694c")),form="sphere")
        slab(-11.0,.032,-21.0,8.6,4.0,"#465e68","water",opacity=.88)
    return dict(ENV[level])
