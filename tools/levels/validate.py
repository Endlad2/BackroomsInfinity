#!/usr/bin/env python3
"""Independent content validation. Run after tools/levels/build.py."""
from __future__ import annotations

import hashlib
import json
import math
import re
import sys
import urllib.parse
import xml.etree.ElementTree as ET
import zipfile
from collections import deque
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SAFE = re.compile(r"assets/(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_-]+\.[a-z0-9]+\Z")
NAME = re.compile(r"[a-z][a-z0-9_]{0,80}\Z")
IDENT = re.compile(r"[A-Za-z0-9_-]{1,120}\Z")
REF = re.compile(r"%([a-z][a-z0-9_]{0,80})%\Z")
SHA = re.compile(r"[a-f0-9]{64}\Z")
CATEGORIES = {"floor", "wall", "ceiling", "prop", "light", "loot", "exit", "enemy", "resource", "hazard", "base"}
KINDS = {"textures": {".png", ".jpg", ".jpeg", ".webp"},
         "models": {".glb"}, "audio": {".ogg", ".wav", ".mp3"}}
ITEMS = {"water", "bandage", "scrap", "planks", "iron", "copper", "stone", "wire"}
QUALITIES = {"low", "medium", "high", "ultra"}
MIB = 1024**2


def check(ok, why):
    if not ok: raise ValueError(why)


def n(the, key):
    value=float(the.get(key,"NaN"))
    check(math.isfinite(value) and abs(value)<100_000,f"{key}: not finite or out of bounds")
    return value


def vec(the):
    return [n(the,k) for k in ("x", "y", "z")]


def path_ok(path):
    if path in {"assets.json","level.xml"}: return True
    if not SAFE.fullmatch(path): return False
    parts=path.split("/")
    return len(parts)>=3 and Path(path).suffix in KINDS.get(parts[1],set())


def unique(ids, item):
    name=item.get("id","")
    check(IDENT.fullmatch(name) and name not in ids, f"invalid/reused ID: {name}")
    ids.add(name)


def sha(body):
    return hashlib.sha256(body).hexdigest()


def credit(c):
    return isinstance(c,dict) and c.get("author") and c.get("license") and c.get("source")


def named(asset, known):
    mt=REF.fullmatch(asset)
    check(mt and mt[1] in known, f"bad asset reference: {asset}")
    return mt[1]


def geometry(root, shape, known, simulated=None):
    seen=set()
    starts=root.findall("./spawns/spawn[@id='start']")
    check(len(starts)==1,"one start spawn required")
    start=vec(starts[0])
    rows=[]
    indexes=[]
    for chunk in root.findall("./chunks/chunk"):
        unique(seen,chunk)
        cx,cy,cz=vec(chunk)
        check(all((val%shape)==0 for val in (cx,cz)), "chunk not aligned")
        for o in chunk.findall("./objects/object"):
            unique(seen,o)
            x,y,z=vec(o)
            check(abs(x)<=shape/2+.001 and abs(z)<=shape/2+.001,"object center outside chunk")
            w,h,d=[n(o,k) for k in ("w","h","d")]
            check(0<min(w,h,d) and max(w,h,d)<=128,"bad object dimensions")
            kind=o.get("kind")
            check(kind in CATEGORIES and re.fullmatch(r"#[\dA-Fa-f]{6}",o.get("color","")),f"invalid object {kind}")
            for key,folder in (("texture","textures"),("model","models"),("sound","audio")):
                if key not in o.attrib: continue
                asset=known[named(o.get(key),known)]
                desc=asset if "type" in asset else asset["low"]
                keypath=desc.get("path", desc.get("url",""))
                check(f"assets/{folder}/" in keypath,f"{key}: wrong asset type")
            if kind=="loot": check(o.get("item") in ITEMS,"unknown pickup")
            if kind=="exit": check(o.get("target","").isdigit() and 0<=int(o.get("target"))<=30,"unknown exit target")
            row=dict(id=o.get("id"),kind=kind,x=round(x+cx,3),y=round(y+cy,3),z=round(z+cz,3),w=w,h=h,d=d)
            if "solid" in o.attrib: row["solid"]=o.get("solid")=="true"
            if "target" in o.attrib: row["target"]=int(o.get("target"))
            if "severity" in o.attrib: row["severity"]=n(o,"severity")
            for key in ("item","surface","resource"):
                if key in o.attrib: row[key]=o.get(key)
            rows.append(row)
            if row.get("solid") or kind in {"floor","enemy","hazard","loot","resource","exit","base"}:
                indexes.append(row)
    if simulated is not None:
        check(simulated["spawn"] == dict(zip("xyz",start)),"server/browser spawn mismatch")
        index_by_id={v["id"]:v for v in indexes}
        check(index_by_id=={v["id"]:v for v in simulated["objects"]}, "server/browser world index mismatch")
    for e in root.findall("./scripts/script"):
        unique(seen,e)
        check((e.get("event"),e.get("action"))==("levelEnter","showLevelNotice"),"unknown scripted action")
    check(len(rows)>=40 and len(root.findall("./chunks/chunk"))>=4,"not enough authored geometry or chunks")
    return start, rows


def navigate(start,rows):
    """Approximate the actual axis-aligned player with a 32 cm radius and 28 cm grid."""
    floor=[a for a in rows if a["kind"]=="floor"]
    obstacles=[a for a in rows if a.get("solid") and a["y"]+a["h"]/2>.08 and a["y"]-a["h"]/2<1.6]
    grid=.28
    r=.32
    def ints(low,high):
        return range(math.ceil(low/grid-1e-6),math.floor(high/grid+1e-6)+1)
    def rect(o,margin):
        return {(xi,zi) for xi in ints(o["x"]-o["w"]/2-margin,o["x"]+o["w"]/2+margin)
                for zi in ints(o["z"]-o["d"]/2-margin,o["z"]+o["d"]/2+margin)}
    available=set().union(*(rect(x,0) for x in floor))
    available.difference_update(*(rect(x,r) for x in obstacles))
    at=(round(start[0]/grid), round(start[2]/grid))
    check(at in available,"spawn collision or void")
    seen={at}; q=deque([at])
    while q:
        x,z=q.popleft()
        for p in ((x+1,z),(x-1,z),(x,z+1),(x,z-1)):
            if p in available and p not in seen:
                seen.add(p);q.append(p)
    parts={(math.floor((x*grid+16)/32),math.floor((z*grid+16)/32)) for x,z in seen}
    check(len(parts)>=4,"walkable area does not cross four chunks")
    exits=[o for o in rows if o["kind"]=="exit"]
    loot=[o for o in rows if o["kind"] in {"loot","base","resource"}]
    check(len(exits)>=2 and len(loot)>=4,"not enough authored exits/drops")
    for o in exits+loot:
        check(seen & rect(o,.65),f"no approach to {o['id']}")
    return len(parts),len(seen)


def validate_archive(path, id, authored=None, nav=True):
    check(path.stat().st_size<=12*MIB,"archive too big")
    with zipfile.ZipFile(path) as a:
        infos=a.infolist()
        names=[z.filename for z in infos]
        check(len(names)<=256 and len(set(names))==len(names),"ZIP duplicate or too many entries")
        check(sum(z.file_size for z in infos)<=36*MIB,"ZIP uncompressed limit exceeded")
        check(all(path_ok(z.filename) and z.file_size<=12*MIB and not (z.flag_bits&1)
            and (z.external_attr>>28) not in (0xA,0x4) and z.compress_type in (zipfile.ZIP_STORED,zipfile.ZIP_DEFLATED)
            for z in infos),"unsafe ZIP metadata")
        check({"assets.json","level.xml"}.issubset(names),"missing level or manifest")
        files={n:a.read(n) for n in names}
    meta=json.loads(files["assets.json"])
    check((meta.get("schemaVersion"),meta.get("version"),meta.get("level"))==(1,1,id),"incompatible manifest")
    listed=meta.get("files",[])
    check(len(listed)==len(names)-1 and {r["path"] for r in listed}==set(names)-{"assets.json"},"incomplete or duplicated manifest")
    for x in listed:
        body=files[x["path"]]
        check(len(body)==x["size"] and sha(body)==x["hash"] and credit(x["credit"]),f"invalid manifest record for {x['path']}")
    raw=files["level.xml"]
    check(not re.search(rb"<!\s*(DOCTYPE|ENTITY)\b",raw,re.I),"XML DTD forbidden")
    r=ET.fromstring(raw)
    check(r.tag=="level" and (r.get("id"),r.get("version"),r.get("schemaVersion"))==(str(id),"1","1"),"XML ID/schema mismatch")
    check(len(r.findall("assets"))==1 and r[0].tag=="assets","missing first assets section")
    assets=json.loads(r[0].text or "")
    remote=meta.get("external",[])
    stored=set()
    urls=set()
    for key, value in assets.items():
        check(NAME.fullmatch(key) and isinstance(value,dict),"invalid asset key/descriptor")
        variants=[value] if "type" in value else list(value.values())
        if "type" not in value:
            check(set(value)<=QUALITIES and value.get("low",{}).get("type")=="file","invalid texture qualities, low must be embedded")
        for v in variants:
            if v.get("type")=="file":
                p=v["path"]
                check(p in files and p.startswith("assets/") and path_ok(p), "unknown asset path")
                stored.add(p)
                continue
            check(v.get("type")=="url","invalid descriptor")
            u=v.get("url","")
            if u.startswith("./"):
                relative=u[2:]
                check(path_ok(relative),f"unsafe same-origin asset: {u}")
                f=ROOT/"public"/relative
                check(f.is_file() and f.stat().st_size==v.get("size") and sha(f.read_bytes())==v.get("hash"),f"same-origin variant absent or changed: {u}")
            else:
                p=urllib.parse.urlsplit(u)
                check(p.scheme=="https" and p.hostname and not p.username and not p.password and not p.fragment,"unsafe asset URL")
            check(isinstance(v.get("size"),int) and 0<v["size"]<=12*MIB and SHA.fullmatch(v.get("hash","")),"unsigned remote variant")
            check(any(x.get("url")==u and x.get("size")==v["size"] and x.get("hash")==v["hash"] and credit(x["credit"]) for x in remote),"external variant without credit")
            urls.add(u)
    check(stored==set(files)-{"assets.json","level.xml"} and urls=={x["url"] for x in remote},"orphan assets or variants")
    environment=r.find("environment")
    check(environment is not None and 0<=n(environment,"ambient")<=3 and 0<=n(environment,"fogNear")<n(environment,"fogFar"),"bad environment")
    named(environment.get("audio",""),assets)
    start,rows=geometry(r,n(r,"chunkSize"),assets,authored)
    parts,grids=navigate(start,rows) if nav else (None,None)
    return dict(id=id,objects=len(rows),chunks=parts,walkable=grids,
        distinct=sha(just_geometry(rows)),media=[n for n in names if n.startswith("assets/")])


def just_geometry(rows):
    return json.dumps([(r["kind"],r["x"],r["y"],r["z"],r["w"],r["h"],r["d"]) for r in rows]).encode()


def main():
    cat=json.loads((ROOT/"content/levels/catalog.json").read_bytes())
    server=json.loads((ROOT/"content/levels/world-index.json").read_bytes())
    check([x["id"] for x in cat]==list(range(31)) and [x["id"] for x in server]==list(range(31)),"31 sequential titles and server maps required")
    check(len({x["title"] for x in cat})==31 and len({x["theme"] for x in cat})==31,"duplicate design briefs")
    results=[validate_archive(ROOT/f"public/levels/level-{entry['id']:02}.zip",entry["id"],server[entry["id"]]) for entry in cat]
    check(len({r["distinct"] for r in results})==31,"duplicate level geometry")
    print("Validated 31 ZIP/XML/hash manifests, verified browser/server map identity, and planned collision-safe paths across all maps.")
    for r in results:
        print(f'{r["id"]:02}: {r["objects"]:4} objects, {r["chunks"]:2} reached chunks, {r["walkable"]:5} reachable points, {len(r["media"])} embedded assets')


if __name__=="__main__":
    try: main()
    except (ValueError,TypeError,KeyError,OSError) as exc:
        print(f"LEVEL VALIDATION FAILED: {exc}",file=sys.stderr)
        sys.exit(1)
