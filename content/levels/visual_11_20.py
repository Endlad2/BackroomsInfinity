"""Original 3D adaptations of the viewed RU Wiki references for levels 11–20."""
from __future__ import annotations

import math
import random

LOOKS = {
    11: "Пустая городская магистраль: шахты фасадов, жёлтая разметка и ряд деревьев за бордюром.",
    12: "Белый зал, разорванный монохромными полосами и чёрно-белыми блоками тестового сигнала.",
    13: "Тесный жилой коридор: блеклые ромбы на обоях, старая ковровая дорожка и лампы в потолке.",
    14: "Лес с чёрными стволами над малиновым слоем опавших листьев. Вдали синий туман.",
    15: "Длинный полированный тоннель: кабельная магистраль под аркой и световые окна у пола.",
    16: "Синяя дымка над бескрайним пологом. Там, где склон обрывается, видны обесцвеченные ступени.",
    17: "Белые переборки корабля, синее покрытие и цепочка овальных водонепроницаемых проёмов.",
    18: "Полузабытый детский сад: выцветшие игровые маты, низкие шкафчики и тихий тёплый свет.",
    19: "Тесное пространство под двускатной крышей, грубый настил и наклонные деревянные стропила.",
    20: "Узкий проход между горами товара в плёнке. Поддоны, стеллажи и лампы на высоте.",
}

SPACING = {11:13,12:7,13:8,14:10,15:9,16:10,17:7,18:9,19:7,20:10}
OUTDOOR = {11,14,16}
OVERRIDE = {
    11:("c7c9b9","aeb5af",.99,13,105),
    12:("a6a6a6","d9d9d9",1.20,7,30),
    13:("343327","5d6049",.40,6,40),
    14:("1d2352","29305f",.52,5,39),
    15:("3e474b","919994",.88,10,57),
    16:("467db0","385b8b",.73,6,64),
    17:("3e4d58","798089",.68,6,35),
    18:("cab585","cdb98d",.86,8,35),
    19:("211516","302023",.29,6,29),
    20:("6d675e","a39985",.72,10,42),
}
PALETTES = {
    11:("686863","62615c","888577"),12:("efeeeb","efefef","fffef5"),
    13:("543a29","777b58","a49f73"),14:("973555","97183f",None),
    15:("9babab","7b8988","c3cccc"),16:("4c6485","233c56",None),
    17:("23314d","c3c4b8","c3bfa8"),18:("b3aa81","887f66","e5d7a8"),
    19:("4d3728","69503a","695039"),20:("797872","827562","8e8477"),
}


def decorate(level, objects, spawn, cells):
    # The central reference room is rebuilt but side rooms and their original linked routes remain.
    if not isinstance(level,int):
        level = level["id"] if isinstance(level,dict) else level[0]
    if level not in LOOKS:
        return {}
    s = SPACING[level]
    outdoors = level in OUTDOOR
    r = random.Random(3319 + 1031 * level)
    floors = [o for o in objects if o["kind"]=="floor"]
    minz = min(o["z"] for o in floors)
    maxz = max(o["z"] for o in floors)
    minx = min(o["x"] for o in floors)
    maxx = max(o["x"] for o in floors)
    floor, wall, ceiling = PALETTES[level]
    serial = 0

    def make(x,y,z,w,h,d,c,*,kind="prop",solid=False,form=None,style=None,**meta):
        nonlocal serial
        serial+=1
        item = dict(id=f"ref{level}_{serial}",kind=kind,x=round(x,3),y=round(y,3),z=round(z,3),
                    w=round(w,3),h=round(h,3),d=round(d,3),color="#"+c,solid=solid,**meta)
        if form: item["form"]=form
        if style: item["surfaceStyle"]=style
        objects.append(item)
        return item

    def beam(a,b,width,c,depth=None,style=None):
        ax,ay,az=a;bx,by,bz=b
        # Authored beams lie in one transverse plane.
        assert az == bz
        return make((ax+bx)/2,(ay+by)/2,az,math.hypot(bx-ax,by-ay),width,depth or width,c,
                    style=style,rotationZ=math.degrees(math.atan2(by-ay,bx-ax)))

    def lamp(x,y,z,w,d,c="fff5ca",power=8):
        return make(x,y,z,w,.075,d,c,kind="light",style="neon",intensity=power)

    def range_z(start=None, end=None, step=None):
        return range(round(minz if start is None else start),round(maxz if end is None else end)+1,step or s)

    essential = [o for o in objects if o["kind"] in {"loot", "base", "exit", "resource", "enemy"}]
    filtered = []
    for o in objects:
        tag=o["id"]
        k=o["kind"]
        x,z=o["x"],o["z"]
        if k=="floor":
            o.update(color="#"+floor,texture="floor_finish",repeatX=max(1,s/3.5),repeatY=max(1,s/3.5))
            if level in (14,16): o.update(surfaceStyle="grass")
            if level in (11,12,16,19,20):
                o.pop("texture",None)
            if level==15: o.update(surfaceStyle="metal"); o.pop("texture",None)
        if k=="wall" and outdoors:
            # Remove old fine scenery and toy houses, preserve outer rail/collision bounds.
            if "_ed" not in tag or "_rail" in tag: continue
            o.update(color="#"+wall)
            o.pop("texture",None)
        if k=="wall" and not outdoors:
            boundary = min(abs(z-(minz-s/2)),abs(z-(maxz+s/2))) < .2
            # Open a continuous north–south reference sightline even through originally sealed cells.
            if "_ed" in tag and not boundary and abs(x)<o["w"]/2+1.15 and o["d"]<.4:
                continue
            if "_ed" not in tag: continue
            o.update(color="#"+wall)
            if level in (12,13,15,17,18,19,20): o.pop("texture",None)
        if k=="ceiling":
            if outdoors or level in (15,19) and abs(x)<s*.2: continue
            o.update(color="#"+ceiling)
            if level not in (19,): o.pop("texture",None)
        if k=="prop" and ("exit" not in tag and not o.get("model")): continue
        if k=="prop" and o.get("model"):
            if level not in (13,18): continue
            # Retain detailed licensed/author-made props in side rooms only.
            if abs(x)<s*.35: continue
        if k=="light": continue
        filtered.append(o)
    objects[:] = filtered

    if level==11:
        avenue_w=9.6
        make(0,.012,(minz+maxz)/2,avenue_w,.023,maxz-minz+s,"575951",style="stone")
        for z in range(math.floor(minz-s/2)+2,round(maxz+s/2),5):
            for x in (-.115,.115): make(x,.033,z,.074,.012,2.4,"b8a559")
        for side in (-1,1):
            x=side*5.57
            make(x,.080,(minz+maxz)/2,1.4,.15,maxz-minz+s,"9b9784",style="stone")
            for z in range_z(step=10):
                make(x,.81,z,.27,1.51,.27,"594b34",form="cylinder")
                for i,(dx,zo) in enumerate(((0,.3),(-.47,0),(.60,-.33))):
                    make(x+dx,2.25+i*.22,z+zo,1.28,1.9,1.56,("314326","45522d","3d4c2b")[i],form="sphere",style="grass")
        for z in range_z(step=13):
            for side in (-1,1):
                for band in (0,1):
                    x=side*(11.2+band*14.0)
                    ht=14+r.randrange(3,14)+band*6
                    w=8.5+r.random()*1.8; d=9.7+r.random()*1.4
                    tan=r.choice(("797463","878274","666761","9d927d"))
                    needs_arcade = any(abs(o["x"]-x)<w/2+1.15 and abs(o["z"]-z)<d/2+1.15 for o in essential)
                    clear = 2.8 if needs_arcade else 0
                    make(x,(ht+clear)/2,z,w,ht-clear,d,tan,kind="wall",solid=True,style="stone")
                    if clear:
                        for xx in (x-w/2+.24,x+w/2-.24):
                            for zz in (z-d/2+.25,z+d/2-.25):
                                if not any(abs(o["x"]-xx)<1.12 and abs(o["z"]-zz)<1.12 for o in essential):
                                    make(xx,1.44,zz,.42,2.88,.42,tan,kind="wall",solid=True,style="stone")
                    # Contrast window bands with mullions on the street-facing elevation.
                    fx=x-side*(w/2+.033)
                    for fl in range(3 if clear else 1,math.floor(ht/1.35)):
                        fy=fl*1.35
                        make(fx,fy,z,.065,.83,d*.91,r.choice(("445051","586061","545c5c")),style="glass")
                    for dz in (-3.6,-2.14,-.69,.75,2.2,3.65):
                        make(fx-side*.04,(ht+clear)/2,z+dz,.09,ht-clear,.11,tan)
                    if band==0:
                        if not clear: make(fx-side*.14,1.35,z,.12,2.3,d*.84,"434540",style="glass")
                        make(fx-side*.49,2.9,z,.92,.19,d*.95,"514c40")
        for row in (-5.85,4.0):
            for j in range(7):
                make(-3.1+j*1.03,.038,row,.65,.013,.26,"a39967")
        for x,z in ((-4.9,-6.7),(4.9,-6.7),(-4.9,6.1),(4.9,6.1)):
            make(x,1.86,z,.075,3.7,.075,"50514d",form="cylinder")
            make(x,3.46,z,.22,.46,.20,"34332e")
            make(x,3.55,z+.11,.11,.11,.04,"d62f24",form="sphere",style="neon")

    elif level==12:
        # Distorted monochrome signal: seven isolated vertical swatches and reversed lower markers.
        tones=("fafafa","dfdfdf","bebebe","9c9c9c","676767","444444","202020")
        for z in range_z(step=7):
            lamp(0,2.74,z,2.2,2.2,"fffefa",13)
            for x in (-2.32,2.32):
                for i,c in enumerate(tones):
                    zz=z+(i-3)*.74
                    make(x,1.4,zz,.07,2.40,.69,c)
                    make(x,.35,zz,.085,.48,.69,tones[-i-1])
                make(x,2.53,z,.08,.08,5.28,"f8f8f8",style="neon")
            for i,c in enumerate(("131313","dddddd","202020","ececec","434343")):
                if i%2==0:
                    make(-1.48+i*.75,.017,z-1.6,.69,.02,.23,c)
        # An offset cuboid crops the view rather than acting like another template corridor.
        for x,z,sc in ((3.2,-11.2,1.8),(-4.5,-8,2.1),(4.1,3.4,2.3)):
            make(x,sc/2,z,sc,sc,sc,"cccccc",kind="wall",solid=True)
            make(x,sc+.012,z,sc*.96,.026,sc*.95,"f6f6f6")

    elif level==13:
        for i,z in enumerate(range(math.floor(minz-s/2)+1,math.floor(maxz+s/2),2)):
            lamp(0,3.12,z,.36,.25,"fff5c3",8 if i%4==0 else .7)
            make(0,.022,z,3.68,.016,1.994,r.choice(("6f4430","654330","694834")),texture="floor_finish",repeatX=1,repeatY=1)
            for x in (-2.03,2.03):
                make(x,.075,z,.10,.15,1.97,"69563b")
                make(x,2.89,z,.074,.043,1.97,"aaa77a")
                for y in (.57,1.00,1.43,1.86,2.29,2.72):
                    for j in (-1,0,1):
                        color="898963" if j%2==i%2 else "66684b"
                        make(x, y, z+j*.46,.018,.34,.34,color,rotationX=45)
                if i%3==0:
                    make(x-math.copysign(.012,x),1.10,z,.10,2.12,.93,"463c2b")
                    make(x-math.copysign(.06,x),1.13,z-.34,.06,.10,.07,"aa8f52",form="sphere")
                    make(x-math.copysign(.07,x),2.27,z,.06,.12,.19,"887846")
        for y in (.13,.33):
            make(-1.46,y,-6.8,.75,.19,.83,"655343")
        for o in objects:
            if o["kind"]=="ceiling": o["color"]="#66664e"

    elif level==14:
        for site in floors:
            fx,fz=site["x"],site["z"]
            for i in range(8):
                x=fx+r.uniform(-4.7,4.7); z=fz+r.uniform(-4.7,4.7)
                if abs(x)<1.40 or abs(x-fx)<.92 and abs(z-fz)<2.2: continue
                ht=r.uniform(5.5,11.0); dia=r.uniform(.105,.47)
                tan=r.choice(("201629","19152f","311935","2b1734","1d192b"))
                make(x,ht/2,z,dia,ht,dia,tan,form="cylinder",rotationZ=r.uniform(-5,5),style="stone")
                # Narrow distant trunk and leafy crown above eye level.
                if i%2==0:
                    make(x+.13,ht*.88,z,r.uniform(1.0,2.7),r.uniform(1.8,3.4),r.uniform(1.2,2.7),
                         r.choice(("302844","272143","292644")),form="sphere",style="grass")
                make(x,.018+i*.0008,z,r.uniform(.36,1.14),.014,r.uniform(.47,1.38),
                     r.choice(("c94056","aa2648","a52355","6f2348","d04a53")),rotationY=r.uniform(-70,70),style="grass")
        for i,z in enumerate(range_z(step=7)):
            lamp(-1.29,.125,z,.06,.07,"a72551",4.1)
            if i%2: make(2.15,.18,z+1.8,.82,.39,.62,"40274e",form="sphere",style="stone")

    elif level==15:
        for z in range_z(step=3):
            make(0,3.96,z,2.48,.29,2.99,"9ca6a8",style="metal")
            for sign in (-1,1):
                beam((sign*1.10,3.88,z),(sign*2.18,3.40,z),.14,"acb2af",2.99,"metal")
                beam((sign*2.18,3.40,z),(sign*2.62,2.63,z),.14,"a5afae",2.99,"metal")
                make(sign*2.62,1.29,z,.10,2.60,2.99,"798885",style="metal")
                make(sign*2.56,.86,z,.14,1.10,.66,"eef9ee",style="neon")
                make(sign*2.57,.14,z,.14,.12,2.98,"424b4d",style="metal")
                make(sign*.24,3.74,z,.14,2.96,.14,"333840",form="cylinder",rotationX=90,style="metal")
            lamp(0,3.70,z,.20,.63,"f0fff8",12)
            make(0,.030,z,2.9,.012,2.99,"87918f",style="metal")
        for x in (-3.3,3.3):
            for j,(xx,yy,ww,hh) in enumerate(((.30,1.39,.51,.08),(.30,1.07,.51,.08),(.30,.75,.51,.08),(.52,1.22,.08,.34),(.52,.92,.08,.34))):
                make(x+math.copysign(xx,x),yy,-10.4,ww,hh,.06,"bfc5bf")

    elif level==16:
        for site in floors:
            fx,fz=site["x"],site["z"]
            for i in range(5):
                x=fx+r.uniform(-4.6,4.6); z=fz+r.uniform(-4.6,4.6)
                if abs(x)<2.0 or abs(x-fx)<1 and abs(z-fz)<1.5: continue
                h=r.uniform(4.0,10.8); d=r.uniform(.20,.67)
                make(x,h*.48,z,d,h,d,"263e50",form="cylinder",style="stone",rotationZ=r.uniform(-7,7))
                for j in range(2):
                    make(x+r.uniform(-1.5,1.5),h*(.83+j*.21),z+r.uniform(-1.1,1.1),r.uniform(1.7,4.0),r.uniform(.82,2.0),
                         r.uniform(1.7,3.5),r.choice(("345262","2c505d","405d79","3c6b81")),form="sphere",style="grass")
        # A low forest silhouette beyond the walkable territory, and fractured ledges in the foreground.
        for j in range(4):
            for i in range(12):
                z=minz-9-j*8+r.uniform(-2.2,2.2); x=(i-5.5)*7 + j*1.4
                make(x,-3+j*1.6,z,13+r.random()*7,4.6+j*.60,15+r.random()*7,("25415d","2d5074","35618e","4279a2")[j],form="sphere",style="grass")
        for i in range(8):
            x=2.35+i*.57; y=.12-i*.051
            make(x,y,-4.75-i*.41,r.uniform(.76,1.32),.15,r.uniform(.76,1.81),("89939c","9ea2a0","637480")[i%3],style="stone",rotationY=r.uniform(-21,32))
        for x in (-2.4,2.4):
            for z in (-3.2,-8.7): make(x,.16,z,.57,.45,.54,"59666a",form="sphere",style="stone")

    elif level==17:
        for i,z in enumerate(range_z(step=3)):
            make(0,.023,z,3.36,.018,2.98,"213148")
            lamp(0,2.62,z,.40,.65,"fff8d3",7)
            for d in (-1,1):
                make(d*1.68,1.37,z,.11,2.70,2.99,"b9bdab",style="metal")
                make(d*1.61,.12,z,.13,.21,2.99,"c0bfa5")
                make(d*1.48,2.50,z,.094,2.98,.094,"575e51",form="cylinder",rotationX=90,style="metal")
                if i%2==0:
                    make(d*1.57,1.20,z-.80,.08,1.42,.84,"8b9488")
                    make(d*1.49,1.14,z-.76,.11,.16,.08,"726747")
                if i%4==0:
                    make(d*1.57,1.33,z+.3,.07,.29,.27,"dfaa33",form="torus",rotationY=90)
            if i%2==0:
                make(0,1.25,z+.47,2.16,2.48,.19,"747869",form="torus",style="metal")
                make(0,.065,z+.44,1.49,.12,.30,"858985",style="metal")
        for sign in (-1,1):
            make(sign*1.47,1.53,-1.45,.14,.34,.23,"aa372e")
            make(sign*1.39,1.54,-1.45,.01,.14,.14,"cf4941",style="neon")

    elif level==18:
        pastels=("b17b6e","7e906c","81a0a0","ccac6f","a7849c","bda97b")
        for z in range_z(step=5):
            lamp(.9,2.98,z,1.44,.49,"ffeece",9)
            make(-2.1,.020,z,2.7,.026,2.66,"ba916e",form="cylinder")
            make(-2.1,.044,z,2.32,.014,2.27,"7c927f",form="cylinder")
            for k,c in enumerate(pastels):
                x=1.36+(k%3)*.56;zz=z-.80+(k//3)*.57
                make(x,.040,zz,.54,.035,.54,c)
                make(2.95,1.18+(k%2)*.40,z-.85+k*.29,.08,.27,.25,c,rotationX=(-1 if k%2 else 1)*8)
            make(-2.11,.40,z-.07,.82,.15,.68,"b78f59",form="cylinder")
            for dx,dz in ((.30,.20),(-.30,.20),(.30,-.20),(-.30,-.20)):
                make(-2.11+dx,.21,z-.07+dz,.12,.42,.12,"8e7154",form="cylinder")
            for j in range(3):
                x=2.95;zz=z+1.2+j*.24
                make(x,.32,zz,.43,.63,.235,pastels[j])
                make(x-.24,.37,zz,.052,.11,.072,"7c674d")
            for k in range(3):
                c=pastels[(k+3)%len(pastels)]
                make(-2.41+k*.31,.555,z-.12,.13,.19,.12,c,rotationY=k*17)
        for k,r_ in enumerate((.9,.57,.35)):
            make(-2.05,.14,-2.30,r_,.14,r_,pastels[k],form="cylinder")

    elif level==19:
        for i,z in enumerate(range_z(step=2)):
            for sign in (-1,1):
                beam((sign*0.02,4.09,z),(sign*3.25,.78,z),.19,"4d3427",1.98)
                beam((sign*.025,3.94,z+.02),(sign*3.17,.73,z+.02),.18,"775841",.19)
                if i%3!=0:
                    beam((sign*.51,3.33,z),(sign*2.37,.34,z),.13,"6a5142",.15)
                    make(sign*3.0,.62,z+.59,.69,.48,.55,"584333")
                    make(sign*3.0,.87,z+.59,.65,.078,.52,"7b644b")
            if i%4==0: lamp(-.15,3.63,z,.21,.17,"dfac6b",3.9)
            make(0,.012,z,3.7,.02,1.98,"62503d",texture="floor_finish",repeatX=2.2,repeatY=1)
        for x in (-1.47,-1.41,1.43,1.50):
            make(x,.027,(minz+maxz)/2,.022,.018,maxz-minz+s,"362b20")
        for d in (-1,1):
            for z in (-3.1,-13.6,6.15):
                make(d*2.56,.39,z,.73,.68,1.21,"332723")
                make(d*2.56,.725,z,.81,.085,1.27,"725943")

    elif level==20:
        plastic=("999d98","a4a6a1","bab9a7","989991","b7b2a1","c1bdae")
        stock=("c7b48a","92978d","af9278","8c9995","c8b08b","b3a78a")
        for i,z in enumerate(range_z(step=3)):
            lamp(0,4.36,z,1.36,.24,"f4f4e3",10)
            make(0,.022,z,2.97,.016,2.985,"857969",texture="floor_finish",repeatX=1.2,repeatY=1.2)
            for side in (-1,1):
                x=2.52*side
                for plank in (-.74,-.24,.24,.74):
                    make(x,.09,z+plank,1.82,.16,.128,"4c677f")
                for j in range(8):
                    y=.38+j*.43
                    c=stock[(i+2*j+(side>0))%len(stock)]
                    d=2.44-r.uniform(.0,.13);wd=1.72+r.uniform(-.06,.08)
                    make(x,y,z,wd,.391,d,c)
                    make(x-math.copysign(wd*.515,x),y+.033,z,.043,.346,d,
                         plastic[(i+j)%len(plastic)],style="glass",opacity=.55)
                    if j%3!=0:
                        for k in (-.71,0,.71):
                            make(x-math.copysign(wd*.54,x),y-.09,z+k,.027,.063,.25,"696658" if side<0 else "ae5338")
                if i%2==0:
                    make(x,.18,z,1.81,.12,2.68,"3f6b91",style="metal")
                    make(x,2.04,z,1.81,.084,2.48,"3e6988",style="metal")
            if i%3==0:
                make(-1.33,2.94,z+1.30,.064,1.72,.085,"6f726e",style="metal")
                make(1.33,2.94,z+1.30,.064,1.72,.085,"6f726e",style="metal")
    sky,fog,ambient,near,far=OVERRIDE[level]
    visual={"sky":"#"+sky,"fog":"#"+fog,"ambient":ambient,"fogNear":near,"fogFar":far,
            "description":LOOKS[level],"spawn":{**spawn,"yaw":0},"flashlight":False}
    adaptations={
        11: {"horizon":"#d6dac5","zenith":"#bbc5af","sunColor":"#fff7dd","sunIntensity":1.1},
        12: {"ambientColor":"#ffffff","exposure":1.14},
        13: {"ambientColor":"#c5c6a9","exposure":.84},
        14: {"horizon":"#3f346c","zenith":"#17234c","sunColor":"#7785c2","sunIntensity":.57,"ambientColor":"#998ec4"},
        15: {"ambientColor":"#e7eee8","exposure":.97},
        16: {"horizon":"#6197c4","zenith":"#305f9c","sunColor":"#a1c9eb","sunIntensity":.78,"ambientColor":"#a7cae8"},
        17: {"ambientColor":"#dcd9c8","exposure":.94},
        18: {"ambientColor":"#ffe7a7","exposure":1.12},
        19: {"ambientColor":"#956b52","exposure":.87},
        20: {"ambientColor":"#e5e3d2","exposure":.96},
    }
    return {**visual,**adaptations[level]}
