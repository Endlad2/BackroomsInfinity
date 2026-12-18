#!/usr/bin/env python3
"""Verify the documented source SHA and resize embedded GLB textures for level ZIPs."""
from hashlib import sha256
import io,json,struct,sys,urllib.request
from pathlib import Path
from PIL import Image

OUT=Path(__file__).resolve().parents[1]/'public/assets'
SOURCES={
 'sf-office-chair-a':('000-041','87a8de3461bf44848f3629fa8a8dcd68','Office Chair','Tytan (@tylerhalterman)','office-chair'),
 'sf-office-chair-b':('000-071','69208f9465c346308a2bf423c7e5b8f6','Office Chair','Tomaso (@Tomasoo)','office-chair'),
 'sf-filing-cabinet':('000-025','2a542407ee1e4c9d94d466777082c89a','filing cabinet closed','Harry Bond (@hb0nd)','filing-cabinet-closed'),
}
def optimize(src):
    magic,v,n=struct.unpack_from('<4sII',src)
    if magic!=b'glTF' or v!=2 or len(src)!=n: raise ValueError('bad GLB header')
    json_n,json_type=struct.unpack_from('<I4s',src,12)
    bn,btype=struct.unpack_from('<I4s',src,20+json_n)
    if json_type!=b'JSON' or btype!=b'BIN\0' or json_n+28+bn!=n: raise ValueError('bad GLB body')
    model=json.loads(src[20:20+json_n]); blob=src[json_n+28:]; out=bytearray()
    if len(model['buffers'])!=1 or 'uri' in model['buffers'][0] or model.get('extensionsRequired'):raise ValueError('external buffer or required extension')
    imgs={}
    for im in model.get('images',[]):
        if 'uri' in im or im['mimeType'] not in ['image/png','image/jpeg']:raise ValueError('external or invalid image')
        imgs[im['bufferView']]=im
    for i,view in enumerate(model['bufferViews']):
        a=view.get('byteOffset',0); b=a+view['byteLength']
        if not (0<=a<b<=len(blob)) or view['buffer']!=0: raise ValueError('external or invalid view')
        data=blob[a:b]
        if i in imgs:
            iminfo=imgs[i]; im=Image.open(io.BytesIO(data)); im.thumbnail((256,256),Image.Resampling.LANCZOS)
            stream=io.BytesIO()
            if iminfo['mimeType']=='image/jpeg':
                im.convert('RGB').save(stream,'JPEG',quality=84,optimize=True)
            else: im.save(stream,'PNG',optimize=True,compress_level=8)
            data=stream.getvalue()
        view['byteOffset']=len(out)
        view['byteLength']=len(data)
        out.extend(data)
        out.extend(b'\0'*((-len(out))%4))
    model['buffers'][0]['byteLength']=len(out)
    js=json.dumps(model,separators=(',',':'),ensure_ascii=False).encode()
    js+=b' '*((-len(js))%4)
    return struct.pack('<4sII',b'glTF',2,len(js)+len(out)+28)+struct.pack('<I4s',len(js),b'JSON')+js+struct.pack('<I4s',len(out),b'BIN\0')+out

manifest=OUT/'sketchfab-sources.json'
prev={s['slug']:s for s in json.loads(manifest.read_text())} if manifest.exists() else {}
local=Path(sys.argv[1]) if len(sys.argv)>1 else None
for slug,(group,id_,title,author,webslug) in SOURCES.items():
    dl=f'https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/{group}/{id_}.glb'
    if local is not None:
        source=(local/f'{id_}.glb').read_bytes()
    else:
        with urllib.request.urlopen(dl,timeout=60) as r: source=r.read(12*1024*1024+1)
    digest=sha256(source).hexdigest()
    if slug in prev and digest!=prev[slug]['downloadSha256']:raise ValueError('AI2 source changed; re-audit before substituting model')
    out=optimize(source)
    dest='models/'+slug+'.glb'; (OUT/dest).write_bytes(out)
    prev[slug]=dict(slug=slug,title=title,author=author,url=f'https://sketchfab.com/3d-models/{webslug}-{id_}',download=dl,
                    downloadSha256=digest, license='CC-BY-4.0',licenseUrl='https://creativecommons.org/licenses/by/4.0/',
                    changes='AI2 Objaverse glTF conversion; Backrooms Infinity downsampled and re-encoded embedded textures to 256 px and repacked the GLB. Mesh, materials, UVs and authored nodes retained.',
                    dataset='https://huggingface.co/datasets/allenai/objaverse',files=[dest])
    print(slug,len(source),'->',len(out))
manifest.write_text(json.dumps(list(prev.values()), indent=2)+'\n')
