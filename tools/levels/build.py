#!/usr/bin/env python3
"""Build the 31 deterministic browser packages and the authoritative server map index."""
from __future__ import annotations

import hashlib
import io
import json
import math
import random
import struct
import sys
import wave
import xml.etree.ElementTree as ET
import zipfile
import zlib
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONTENT = ROOT / "content" / "levels"
DIST = ROOT / "public" / "levels"
sys.path.insert(0, str(CONTENT))
from briefs import BRIEFS, PLANS  # noqa: E402
from visual_00_10 import LOOKS as LOOKS_00_10, decorate as decorate_00_10  # noqa: E402
from visual_11_20 import LOOKS as LOOKS_11_20, decorate as decorate_11_20  # noqa: E402
from visual_21_30 import LOOKS as LOOKS_21_30, decorate as decorate_21_30  # noqa: E402
VISUAL_LOOKS = {**LOOKS_00_10, **LOOKS_11_20, **LOOKS_21_30}
VISUAL_KEYS = {"sky", "fog", "fogNear", "fogFar", "ambient", "ambientColor", "lightColor",
               "horizon", "zenith", "sunColor", "sunIntensity", "flashlight", "exposure"}

SIZE = 32
AUTHOR = {
    "author": "Backrooms Infinity contributors",
    "license": "MIT",
    "source": "https://github.com/Endlad2/BackroomsInfinity",
    "changes": "Original game asset; not a Wiki media copy.",
}
SOURCES = ROOT / "public" / "assets"
TEXTURES = {
    "lobby": ("ph_wallpaper", "mustard_carpet"),
    "pipes": ("rusted_metal", "ph_concrete"),
    "carrier": ("rusted_metal", "ph_concrete"),
    "ocean": ("pool_ceramic", "ph_tile"),
    "springs": ("ph_concrete", "ph_tile"),
    "attic": ("dark_wood", "ph_parquet"),
    "hotel": ("dark_wood", "mustard_carpet"),
    "arcade": ("ph_concrete", "dark_wood"),
    "offices": ("ph_concrete", "ph_parquet"),
    "warehouse": ("ph_concrete", "damp_concrete"),
    "stock": ("damp_concrete", "ph_concrete"),
    "parking": ("ph_concrete", "damp_concrete"),
    "memory": ("ph_wallpaper", "ph_parquet"),
    "apartments": ("ph_wallpaper", "ph_parquet"),
}
INDUSTRIAL = {"warehouse","pipes","switchgear","future","carrier","stock","parking","springs"}
UPHOLSTERED = {"lobby","offices","hotel","apartments","memory","arcade","folded","suburb","island"}
def prop_file(plan):
    if plan == "offices" and (SOURCES/"models"/"sf-office-chair-b.glb").is_file(): return "sf-office-chair-b"
    if plan in {"lobby","memory","suburb"} and (SOURCES/"models"/"sf-office-chair-a.glb").is_file(): return "sf-office-chair-a"
    if plan in {"attic","numbered","matrix"} and (SOURCES/"models"/"sf-filing-cabinet.glb").is_file(): return "sf-filing-cabinet"
    if plan in INDUSTRIAL: return "steel-locker"
    if plan in UPHOLSTERED: return "archive-chair"
    if plan in {"numbered","attic","matrix"}: return "filing-cabinet"
    return None

def credit_map():
    p=SOURCES/"credits.json"
    if not p.is_file(): return {}
    return {entry["file"]: entry for entry in json.loads(p.read_bytes())["assets"]}

ITEMS = ("water", "bandage", "scrap", "planks", "iron", "copper", "stone", "wire")
UNSAFE = {"water": 1.0, "heat": 1.5, "electric": 2.0}
OPEN = {"ocean","suburb","field","city","paradise","jungle","moon","fortress","island","fracture"}
UPLAND = {"field","paradise","jungle","petrified","fortress","island"}
HOSTILE = {2,3,8,9,15,17,22,23,25,26,28,30}
WATER = {"ocean","paradise","springs","island","fracture"}


def j(obj, compact=True):
    return json.dumps(obj, ensure_ascii=False, separators=(",",":") if compact else None, indent=None if compact else 2)


def sha(body):
    return hashlib.sha256(body).hexdigest()


def rgba(hexcolor, v=0):
    return [max(0,min(255,int(hexcolor[i:i+2],16)+int(v))) for i in (0,2,4)]


def shade(hexcolor, v):
    return "".join(f"{n:02x}" for n in rgba(hexcolor,v))


def png(finish, seed, size=128):
    """Tileable, original neutral-albedo patterns, tinted by the renderer."""
    rng = random.Random(seed)
    field = [rng.randint(-10,10) for _ in range(32)]
    base = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            sx, sy = x*128//size, y*128//size
            wavelet = math.cos(sx * math.tau / 64) * math.sin(sy * math.tau / 32)
            n = field[(sx//8+sy//8*13)%32] + int(wavelet*11) + rng.randrange(-8,9)
            if finish == "paper":
                n += 13 if (sx%32 in (3,4,25) and (sy//20)%2 == 0) else -15 if sx%64<2 else 0
            elif finish == "carpet":
                n += (sx%4-2)*3 + (sy%6-3)*3
            elif finish == "plank":
                n += int(12*math.sin(sx*.25 + wavelet*2)) - (27 if sx%32<2 or (sy+16*(sx//32))%64<2 else 0)
            elif finish == "ceramic":
                n += -49 if sy%32<2 or sx%32<2 else 20
            elif finish == "brick":
                n += -47 if sy%16<2 or (sx+16*(sy//16))%32<2 else 9
            elif finish == "tech":
                n += -43 if sx%64<2 or sy%64<2 else 18 if sx%16==3 else 0
            elif finish == "grass":
                n += 15 if (sx*13+sy*7)%21<4 else 0
            elif finish == "rock":
                n += int(18*math.cos(sx*.23+math.sin(sy*.31)*2))
            row.extend([max(0,min(255,215+n))]*3)
        base.append(row)
    def chunk(name, body):
        return struct.pack(">I",len(body))+name+body+struct.pack(">I",zlib.crc32(name+body)&0xffffffff)
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",size,size,8,2,0,0,0))+chunk(b"IDAT",zlib.compress(b"".join(base),9))+chunk(b"IEND",b"")


def wav(plan,seed):
    """A low band-limited loop. The blend and integer frequencies make its ends seamless."""
    rng=random.Random(seed)
    rate=8000
    seconds=4
    tones = {
        "fluorescent":(50,100,150,178), "mechanical":(36,54,76,108),
        "drip":(22,31,58,98), "outside":(24,37,43,59), "dread":(26,39,41,97),
    }[plan]
    phases=[rng.random()*math.tau for _ in tones]
    buf=io.BytesIO()
    with wave.open(buf,"wb") as w:
        w.setparams((1,2,rate,0,"NONE","not compressed"))
        values=[]
        for i in range(rate*seconds):
            t=i/rate
            slow=(1+.21*math.cos(math.tau*t/seconds))
            s=sum(math.sin(t*f*math.tau+p)/(2+k) for k,(f,p) in enumerate(zip(tones,phases)))
            values.append(int(s*slow*(350 if plan=="outside" else 530)))
        w.writeframes(struct.pack(f"<{len(values)}h",*values))
    return buf.getvalue()


def n(x):
    return f"{x:.3f}".rstrip("0").rstrip(".") if not isinstance(x,int) else str(x)


def tiles(nx,nz,style):
    result=[(x,z) for z in range(nz) for x in range(nx)]
    if style=="cross":
        cx,cz=nx//2,nz//2
        result=[(x,z) for x,z in result if x==cx or z==cz or (abs(x-cx)<=1 and abs(z-cz)<=1)]
        if nx==5:
            result.extend([(0,1),(4,1),(0,3),(4,3)])
    if style=="spokes":
        result=[(x,z) for x,z in result if (x,z) not in {(0,0),(nx-1,0),(nx-1,nz-1)}]
    return set(result)


def passage_graph(cells, start, style, rng, plan):
    edges=set()
    pose=start
    stack=[start]
    known={start}
    while stack:
        x,z=stack[-1]
        opts=[p for p in ((x+1,z),(x,z+1),(x-1,z),(x,z-1)) if p in cells and p not in known]
        if not opts:
            stack.pop(); continue
        rng.shuffle(opts)
        if style in {"rows","ribs"} and rng.random()<.80:
            opts.sort(key=lambda c:(c[0]==x) if plan not in {"hotel","apartments"} else (c[1]==z))
        q=opts[0]; known.add(q); stack.append(q)
        edges.add(tuple(sorted(((x,z),q))))
    assert known==cells, (style,pose,known^cells)
    chance={"rooms":.35,"clumps":.65,"ribs":.21,"rows":.55,"spokes":.32,"rings":.38,"cross":.64,"open":1}[style]
    for x,z in sorted(cells):
        for p in ((x+1,z),(x,z+1)):
            if p in cells and rng.random()<chance:
                edges.add(tuple(sorted(((x,z),p))))
    return edges


def geometry(brief):
    id,title,desc,plan,sky,wall,floor,amb,dist,hazard,surface=brief
    nx,nz,s,height,style,light=PLANS[plan]
    rng=random.Random(44_912+id*251687)
    furniture=prop_file(plan)
    furnishing=furniture and (SOURCES/"models"/f"{furniture}.glb").is_file()
    enemy_model=(SOURCES/"models"/"the-threadwalker.glb").is_file()
    colors={"wall":wall, "floor":floor, "trim":shade(wall,-32), "lamp":light, "water":"285268"}
    cells=tiles(nx,nz,style)
    start=(nx//2, nz//2)
    if start not in cells: start=sorted(cells)[0]
    graph=passage_graph(cells,start,style,rng,plan)
    def coord(cell): return ((cell[0]-start[0])*s,(cell[1]-start[1])*s)
    objects=[]
    ids=set()
    def obj(kind,tag,x,y,z,w,h,d, color=None,**meta):
        ident=f"{kind}_{tag}"
        assert ident not in ids, ident
        ids.add(ident)
        objects.append(dict(id=ident,kind=kind,x=round(x,3),y=round(y,3),z=round(z,3),w=round(w,3),h=round(h,3),d=round(d,3),
            color="#"+(color or colors.get(kind,wall)),**meta))
    def wallbox(tag,x,z,w,d,h=height, y=None, c=None, texture="wall_finish", solid=True):
        obj("wall",tag,x,h/2 if y is None else y,z,w,h,d,c,solid=solid,texture=texture)
    def trim(tag,x,y,z,w,h,d, c=None):
        obj("prop",tag,x,y,z,w,h,d,c or colors["trim"],solid=False)
    def boundary(a,b,tag,x,z,x_side):
        if b not in cells:
            if plan in OPEN:
                low=0.28 if plan in WATER else (0.72 if plan in {"field","moon"} else 1.15)
                wallbox(tag,x,z,.22 if x_side else s,s if x_side else .22,low, c=shade(wall,-11))
            else:
                wallbox(tag,x,z,.22 if x_side else s,s if x_side else .22)
            return
        connection=tuple(sorted((a,b))) in graph
        if plan in OPEN:
            if not connection: return
            # Deliberately open terrain: fencing/bridges rather than indoor walls.
            if plan in WATER and (sum(a)+sum(b)+id)%3 != 0:
                for k,off in enumerate((-1.42,1.42)):
                    wallbox(f"{tag}_rail{k}",x if x_side else x+off,z+off if x_side else z,.75 if x_side else .12,.12 if x_side else .75,.58,c=shade(wall,-24))
            return
        if not connection:
            wallbox(tag,x,z,.22 if x_side else s,s if x_side else .22)
            return
        gap={"rooms":2.15,"clumps":4.60,"ribs":2.80,"rows":2.65,"spokes":3.10,"rings":2.32,"cross":2.8}[style]
        if s-gap < 1: return
        side=(s-gap)/2
        for sign,suffix in ((1,"r"),(-1,"l")):
            var=sign*(gap/2+side/2)
            wallbox(tag+suffix,x if x_side else x+var,z+var if x_side else z,.22 if x_side else side,side if x_side else .22)
        top=height-2.20
        if top>.10:
            wallbox(tag+"t",x,z,.24 if x_side else gap,gap if x_side else .24,top,2.2+top/2,shade(wall,-8),solid=False)
        if plan in {"hotel","numbered","apartments","carrier","folded","future"}:
            for k,off in enumerate((-gap/2-.09,gap/2+.09)):
                trim(f"{tag}_j{k}",x if x_side else x+off,1.1,z+off if x_side else z,.30 if x_side else .18,2.20,.18 if x_side else .30,shade(wall,39))
    def column(tag,x,z,w,h,color=None):
        wallbox(tag,x,z,w,w,h,c=color)
    def margin(tag,x,z,kind):
        if kind in {"warehouse","stock","parking","arcade","switchgear","offices","future","carrier"}:
            for leg,t in enumerate((-0.7,.7)):
                column(f"{tag}_support{leg}",x+t,z,.15,2.05,shade(wall,-26))
            for lift,y in enumerate((.27,1.05,1.88)):
                trim(f"{tag}_shelf{lift}",x,y,z,1.65,.095,.64,shade(wall,-22 if lift%2 else 16))
        elif kind in {"cave","petrified","paradise","jungle","moon","fortress","island"}:
            for t in range(3):
                w=.62 + rng.random()*.55
                column(f"{tag}_pillar{t}",x+(t-1)*.84,z+rng.uniform(-.45,.45),w,.75+rng.random()*2,shade(wall,(-18,10,26)[t]))
        else:
            column(tag,x,z,.55,height*.96)
    def outside_detail(tag,x,z,a,b):
        off=s*.29
        if plan in {"suburb","city","island"}:
            key=(a+b*5)%4
            if key!=0:
                # A hollow low-rise module with a facade opening, placed away from the routes.
                sign=1 if key%2 else -1
                bx=x+off*sign
                bz=z+off
                reach=s*.21
                unit=2.8+(a+b)%2*1.1 if plan!="city" else 5.3+((a+b*3)%4)*1.46
                wallbox(f"{tag}_rear",bx,bz+reach,reach*2,.24,unit)
                wallbox(f"{tag}_east",bx+reach,bz,.25,reach*2,unit)
                wallbox(f"{tag}_west",bx-reach,bz,.25,reach*2,unit)
                for k,m in enumerate((-.71,.71)):
                    wallbox(f"{tag}_face{k}",bx+reach*m,bz-reach,reach*.55,.25,unit)
                obj("ceiling",tag,bx,unit,bz,reach*2.15,.20,reach*2.15,shade(wall,-30),texture="wall_finish")
                for k,m in enumerate((-1,1)):
                    trim(f"{tag}_window{k}",bx+m*reach*.68,1.61,bz-reach-.15,.72,.72,.06,light)
        elif plan in UPLAND or plan in {"moon","petrified"}:
            for k,(dx,dz) in enumerate(((-off,off),(off,-off),(off,off))):
                if plan in {"field"}:
                    for m in range(5):
                        trim(f"{tag}_grass{k}_{m}",x+dx+rng.uniform(-.85,.85),.27,z+dz+rng.uniform(-.8,.8),.07,.58,.07,shade("b4a265",rng.randrange(-28,22)))
                elif plan in {"paradise","jungle"}:
                    bx=x+dx;bz=z+dz
                    column(f"{tag}_tree{k}",bx,bz,.28,2.65,shade(wall,-22))
                    trim(f"{tag}_crown{k}",bx,2.91,bz,1.64,.58,1.45,shade(wall,30+k*7))
                else: margin(f"{tag}_feature{k}",x+dx,z+dz,plan)
        elif plan in WATER:
            for k,dp in enumerate((-off,off)):
                trim(f"{tag}_water{k}",x+dp,.016,z,off*.45,.036,s*.70,"285978")
    cx0,cz0=start
    for a,b in sorted(cells):
        cell=(a,b)
        x,z=coord(cell)
        tag=f"r{a}_{b}"
        in_spawn=cell==start
        obj("floor",tag,x,-.13,z,s+.01,.26,s+.01,shade(floor,rng.randint(-6,6)), texture="floor_finish",surface=surface)
        if plan not in OPEN:
            obj("ceiling",tag,x,height+.09,z,s+.01,.18,s+.01,shade(wall,-8),texture="wall_finish")
        for index,(dx,dz) in enumerate(((1,0),(0,1),(-1,0),(0,-1))):
            dest=(a+dx,b+dz)
            # Every shared wall is emitted once.
            if index>1 and dest in cells: continue
            boundary(cell,dest,f"{tag}_ed{index}",x+dx*s/2,z+dz*s/2,dx!=0)
        if plan in OPEN:
            outside_detail(tag,x,z,a,b)
        else:
            d=s*.28
            # Keep the north/south and east/west routes and the spawn interaction clear.
            for k,(ox,oz) in enumerate(((-d,-d),(d,d))):
                if (a+2*b+k)%5 != 0:
                    margin(f"{tag}_m{k}",x+ox,z+oz,plan)
            if plan in {"pipes","carrier","switchgear","future","attic"}:
                for r,ox in enumerate((-s*.24,s*.24)):
                    trim(f"{tag}_beam{r}",x+ox,height-.28,z,.19,.23,s*.88,shade(wall,-31+22*r))
            if plan in {"hotel","memory","arcade","offices","folded","matrix","lobby"}:
                for k,dx in enumerate((-s*.27,s*.27)):
                    trim(f"{tag}_stripe{k}",x+dx,.015,z,.095,.026,s*.97,shade(floor,27 if k else -38))
            if plan=="numbered":
                obj("prop",f"{tag}_number",x+.93,1.4,z+s/2-.16,.62,.22,.11,shade(wall,40),label=f"{(a+1)*101+b}",solid=False)
        if (a+b*3+id)%3 != 1 or in_spawn:
            luminous=0.19 if plan=="dark" else 1.15 if plan in {"offices","matrix","moon"} else .84
            col=light
            if plan in {"arcade","future","paradise"}: col=([light,"95c0ff","ffb2a1"])[(a+b)%3]
            obj("light",tag,x,height-.17,z,1.27,.09,.41,col,intensity=luminous)
        if furnishing and (in_spawn or (a+2*b)%3==2):
            high=1.80 if furniture=="steel-locker" else 1.15 if "filing-cabinet" in furniture else .85
            wide=.95 if furniture=="steel-locker" else .68
            obj("prop",f"{tag}_furniture",x-s*.27,high/2,z+s*.24,wide,high,.67,shade(wall,4),
                    solid=True,model="furniture",rotationY=(a+2*b)%4*90)
        if in_spawn or (a*5+b*7+id)%3==0:
            it="water" if in_spawn else ITEMS[(a*7+b*11+id)%len(ITEMS)]
            obj("loot",tag,x,.23,z-2.0 if in_spawn else z-.95,.36,.38,.35,("87c5e1" if it=="water" else "dfbd8a"),item=it,interactive=True)
        if in_spawn or (a+b)%3==1:
            element= {"dirt":"wood","wood":"wood","stone":"stone"}[surface]
            if not in_spawn and (a+b+id)%4 in (0,1):
                element=("iron","copper")[(a+b+id)%2]
            obj("resource",tag,x+.9,.24,z+1.6,.67,.40,.65,shade(floor,40),resource=element,interactive=True)
        if in_spawn or (a*2+b)%5==0:
            obj("base",tag,x+1.2,.027,z-1.42,1.2,.04,.94,"86b5a3",label="Площадка аванпоста",surface=surface)
        if not in_spawn and (a+4*b+id)%7==0 and hazard:
            obj("hazard",tag,x-s*.29,.025,z+s*.27,1.55,.05,1.6,"346578" if hazard=="water" else "d67e4a",
                    severity=UNSAFE[hazard],behavior=hazard)
        if not in_spawn and id in HOSTILE and (a*3+b*5+id)%13==0:
            obj("enemy",tag,x+.55,.84,z+.42,.62,1.68,.54,shade(wall,-50),behavior="stalker" if id%2 else "sentinel",**({"model":"entity"} if enemy_model else {}))
        if plan in {"arcade","stock","parking","switchgear","matrix"} and not in_spawn:
            tint={"arcade":"ae64c9","stock":"9c916d","parking":"d9c97a","switchgear":"b46048","matrix":"edf1f4"}[plan]
            trim(f"{tag}_guide",x,.015,z+1.25,s*.76,.018,.13,tint)
        if plan=="ocean" and in_spawn:
            for k,ox in enumerate((-2.1,2.1)):
                wallbox(f"ocean_start{k}",x+ox,z,.21,4.0,2.66,c="63828d")
    # Slow discovery and an optional return route encourage living across levels.
    far=max(cells,key=lambda p:(abs(p[0]-cx0)+abs(p[1]-cz0),p[0],p[1]))
    second=min(cells,key=lambda p:(p[0]-p[1],p[0]))
    routes=[(far, (id+1)%31, "Поиск выхода"),(second, (id-1)%31, "Обратный переход")]
    for k,(cell,t,label) in enumerate(routes):
        x,z=coord(cell)
        obj("exit",str(k),x,1.04,z+.85,.95,2.08,.24,"75b8bd",target=t,label=label,interactive=True)
        for h,dx in enumerate((-.56,.56)):
            trim(f"exit{k}_{h}",x+dx,.96,z+.86,.095,1.92,.17,"b1dbd6")
    spawn=dict(x=0,y=.02,z=0)
    decorate = decorate_00_10 if id <= 10 else decorate_11_20 if id <= 20 else decorate_21_30
    visual = decorate(id, objects, spawn, cells) or {}
    if "spawn" in visual: spawn.update(visual["spawn"])
    visual_env={**{k:v for k,v in visual.items() if k in VISUAL_KEYS},
                **{k:v for k,v in visual.get("environment", {}).items() if k in VISUAL_KEYS}}
    if plan in OPEN:
        visual_env.setdefault("horizon", "#"+shade(sky,25))
        visual_env.setdefault("zenith", "#"+shade(sky,-12))
        visual_env.setdefault("sunIntensity", .18 if plan in {"moon","suburb"} else .95)
        visual_env.setdefault("flashlight", plan in {"moon","suburb"})
    return dict(objects=objects, spawn=spawn, cells=cells, graph=graph, visual=visual_env)


def asset_body(path):
    if path.exists(): return path.read_bytes()
    return None


def asset_data(brief, world, all_credits):
    id,title,desc,plan,sky,wall,floor,amb,dist,hazard,surface=brief
    base = "damp_concrete"
    wall_default="brick" if plan in {"switchgear","fortress","cave","petrified"} else "tech" if plan in {"matrix","future","carrier","moon","pipes","dark"} else "grass" if plan in OPEN else "plank"
    floor_default="ceramic" if plan in WATER else "grass" if plan in UPLAND else "carpet" if plan in {"lobby","offices","memory","hotel"} else "rock"
    low = TEXTURES.get(plan,(base,base))
    finish = ["paper" if plan=="lobby" else wall_default, floor_default]
    files={}
    assets={}
    credits={}
    external_credits={}
    def add(name,path,body):
        files[name]=body
        if path is not None:
            relative=path.relative_to(SOURCES).as_posix()
            c=all_credits.get(relative)
            if c is None:
                raise RuntimeError(f"No credit manifest entry for {relative}")
            if c.get("sha256") and (c["sha256"]!=sha(body) or c.get("bytes")!=len(body)):
                raise RuntimeError(f"Unverified asset bytes for {relative}")
            credits[name]={k:c[k] for k in ("author","license","source","licenseUrl","changes") if k in c}
    for i,kind in enumerate(("wall_finish","floor_finish")):
        stem=low[i]
        p=SOURCES/"textures"/f"{stem}-low.jpg"
        # Special environments keep their authored styles even when the shared pack is present.
        if plan not in TEXTURES: p=Path("/nonexistent")
        if p.is_file():
            name=f"assets/textures/{kind}_low.jpg"
            add(name,p,p.read_bytes())
            assets[kind]={"low":{"type":"file","path":name}}
            for q in ["medium","high","ultra"]:
                qpath=SOURCES/"textures"/f"{stem}-{q}.jpg"
                if qpath.is_file():
                    body=qpath.read_bytes()
                    uri=f"./assets/textures/{qpath.name}"
                    relative=qpath.relative_to(SOURCES).as_posix()
                    c=all_credits.get(relative)
                    if c is None or c.get("sha256")!=sha(body): raise RuntimeError(f"Uncredited or changed external {relative}")
                    assets[kind][q]={"type":"url","url":uri,"hash":sha(body),"size":len(body)}
                    external_credits[uri]={k:c[k] for k in ("author","license","source","licenseUrl","changes") if k in c}
        else:
            name=f"assets/textures/{kind}_low.png"
            files[name]=png(finish[i],id*271+i)
            assets[kind]={"low":{"type":"file","path":name}}
    p=SOURCES/"audio"/f"{amb}.ogg"
    if p.is_file() and p.stat().st_size<200_000:
        name="assets/audio/room.ogg"; add(name,p,p.read_bytes())
    else:
        name="assets/audio/room.wav"; files[name]=wav(amb,id)
    assets["ambient"]={"type":"file","path":name}
    for key, stem in (("furniture",prop_file(plan)),("entity","the-threadwalker")):
        if stem and any(o.get("model")==key for o in world["objects"]):
            p=SOURCES/"models"/f"{stem}.glb"
            name=f"assets/models/{stem}.glb"
            add(name,p,p.read_bytes())
            assets[key]={"type":"file","path":name}
    return assets,files,credits,external_credits


def xml_level(brief,cfg,world,assets):
    id,title,desc,plan,sky,wall,floor,amb,dist,hazard,surface=brief
    attrs = dict(id=str(id),version="1",schemaVersion="1",chunkSize=str(SIZE))
    root=ET.Element("level",attrs)
    ET.SubElement(root,"assets").text=j(assets)
    environment={
        "sky":"#"+sky,"fog":"#"+sky,"fogNear":n(max(4,dist*.25)),"fogFar":n(dist),
        "ambient":n(.12 if plan=="dark" else .64 if plan in OPEN else .54 if plan in {"offices","matrix"} else .39),
        "lightColor":"#"+cfg[-1],"audio":"%ambient%",
    }
    for k,v in world["visual"].items():
        if isinstance(v,bool): v="true" if v else "false"
        elif isinstance(v,(int,float)): v=n(v)
        elif k in {"sky","fog","ambientColor","lightColor","horizon","zenith","sunColor"} and not v.startswith("#"): v="#"+v
        environment[k]=v
    ET.SubElement(root,"environment",environment)
    ET.SubElement(ET.SubElement(root,"spawns"),"spawn",dict(id="start",**{k:n(v) for k,v in world["spawn"].items()}))
    chunks=ET.SubElement(root,"chunks")
    physical=defaultdict(list)
    for o in world["objects"]:
        key=(math.floor((o["x"]+SIZE/2)/SIZE),math.floor((o["z"]+SIZE/2)/SIZE))
        physical[key].append(o)
    for (ix,iz),objs in sorted(physical.items()):
        xx,zz=ix*SIZE,iz*SIZE
        chunk=ET.SubElement(chunks,"chunk",dict(id=f"chunk_{ix}_{iz}",x=n(xx),y="0",z=n(zz)))
        allobs=ET.SubElement(chunk,"objects")
        for o in objs:
            a={}
            for key,v in o.items():
                if key=="x": v-=xx
                if key=="z": v-=zz
                if isinstance(v,bool): v="true" if v else "false"
                elif isinstance(v,(int,float)): v=n(v)
                elif key in ("model","texture","sound"): v=f"%{v}%"
                a[key]=v
            ET.SubElement(allobs,"object",a)
    ET.SubElement(ET.SubElement(root,"scripts"),"script",dict(id="welcome",event="levelEnter",action="showLevelNotice"))
    ET.indent(root,space="  ")
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def pack(id, assets, files, credits, external_credits):
    external = [d for v in assets.values() if "type" not in v for d in v.values() if d["type"]=="url"]
    manifest=dict(schemaVersion=1,version=1,level=id,
        files=[dict(path=key,size=len(body),hash=sha(body),credit=credits.get(key,AUTHOR)) for key,body in sorted(files.items())],
        external=[dict(d,credit=external_credits[d["url"]]) for d in external])
    files={"assets.json":j(manifest).encode(),**files}
    out=DIST/f"level-{id:02}.zip"
    with zipfile.ZipFile(out,"w",compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for path,body in sorted(files.items()):
            info=zipfile.ZipInfo(path)
            info.create_system=3
            info.external_attr=(0o100644 << 16)
            z.writestr(info,body,compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    return out.stat().st_size


def main():
    DIST.mkdir(parents=True,exist_ok=True)
    catalog=[]
    index=[]
    all_credits=credit_map()
    total=0
    for brief in BRIEFS:
        id,title,desc,plan,sky,*_=brief
        world=geometry(brief)
        assets, files, credits, remote_credits=asset_data(brief,world,all_credits)
        files["level.xml"]=xml_level(brief,PLANS[plan],world,assets)
        total+=pack(id,assets,files,credits,remote_credits)
        catalog.append(dict(id=id,title=title,description=desc,theme=plan,sky="#"+sky,source=f"https://www.backroomswiki.ru/level-{id}", visual=VISUAL_LOOKS.get(id, "")))
        index.append(dict(id=id,spawn={k:world["spawn"][k] for k in ("x","y","z")},objects=[
            {k:v for k,v in o.items() if k in {"id","kind","x","y","z","w","h","d","solid","item","target","resource","surface","severity"}}
            for o in world["objects"] if o.get("solid") or o["kind"] in {"floor","enemy","hazard","loot","resource","exit","base"}
        ]))
    (CONTENT/"catalog.json").write_text(j(catalog,False)+"\n")
    (CONTENT/"world-index.json").write_text(j(index)+"\n")
    print(f"Built {len(catalog)} deterministic packages, {total//1024} KiB total.")


if __name__=="__main__":
    main()
