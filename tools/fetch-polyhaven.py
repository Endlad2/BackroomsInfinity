#!/usr/bin/env python3
"""Regenerate hash-checked CC0 Poly Haven derived textures using the official API/CDN."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import md5
import io,json,time,urllib.request
from pathlib import Path
from PIL import Image,ImageOps

OUT=Path(__file__).resolve().parents[1]/'public/assets'
SOURCES={
 'decrepit_wallpaper': ('ph_wallpaper','Rob Tuytel'),
 'painted_concrete_02': ('ph_concrete','Rob Tuytel'),
 'herringbone_parquet': ('ph_parquet','Jenelle van Heerden (processing), Sergej Majboroda (photography)'),
 'blue_floor_tiles_01': ('ph_tile','Rob Tuytel'),
}

def get(url,n=3):
    err=None
    for attempt in range(n):
        try:
            req=urllib.request.Request(url,headers={'User-Agent':'BackroomsInfinity/1.0 (CC0 texture snapshots; https://github.com/Endlad2/BackroomsInfinity)'})
            with urllib.request.urlopen(req,timeout=22) as r:
                data=r.read(8*1024*1024+1)
            if len(data)>8*1024*1024: raise ValueError('oversize source')
            return data
        except Exception as e:
            err=e; time.sleep(.5+attempt)
    raise RuntimeError(f'{url}: {err}')

def produce(slug):
    api=f'https://api.polyhaven.com/files/{slug}'
    entry=json.loads(get(api))
    name,author=SOURCES[slug]
    metadata={'id':slug,'alias':name,'title':slug.replace('_',' ').title(),'version':1,'author':author,
              'url':f'https://polyhaven.com/a/{slug}','license':'CC0-1.0','licenseUrl':'https://polyhaven.com/license',
              'changes':'Downsampled and JPEG re-encoded; original source verified against Poly Haven MD5 and byte count.',
              'api':api, 'sources':{},'files':[]}
    def download(key,out):
        item=entry[key]['1k'].get('jpg') or entry[key]['1k']['png']
        data=get(item['url'])
        if len(data)!=item['size'] or md5(data).hexdigest()!=item['md5']:
            raise ValueError('Poly Haven source digest mismatch')
        im=ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert('RGB' if key!='Rough' else 'L')
        sizes={'low':128,'medium':512,'high':1024} if key=='Diffuse' else {out:512}
        files=[]
        for variant,size in sizes.items():
            dest=OUT/'textures'/f'{name}-{variant}.jpg'
            im.thumbnail((1024,1024),Image.Resampling.LANCZOS)
            width,height=im.size
            w=max(1,round(width*size/max(width,height)));h=max(1,round(height*size/max(width,height)))
            im.resize((w,h),Image.Resampling.LANCZOS).save(dest,optimize=True,quality=82 if key=='Diffuse' else 78)
            files.append(str(dest.relative_to(OUT)))
        return key,item,files
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures=[pool.submit(download,k,fmt) for k,fmt in [('Diffuse','color'),('nor_gl','normal'),('Rough','rough')]]
        for k,fut in zip(('Diffuse','nor_gl','Rough'),futures):
            try:
                key,item,files=fut.result()
            except Exception:
                if k=='Diffuse':raise
                continue
            metadata['sources'][key]=item
            metadata['files'].extend(files)
    return metadata

if __name__=='__main__':
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures={slug:pool.submit(produce,slug) for slug in SOURCES}
        entries=[]
        for slug,job in futures.items():
            try:entries.append(job.result())
            except Exception as e: print(e)
    target=OUT/'polyhaven-sources.json'
    if entries:
        previous={e['id']:e for e in json.loads(target.read_text())} if target.is_file() else {}
        previous.update({e['id']:e for e in entries})
        target.write_text(json.dumps(list(previous.values()), indent=2)+'\n')
        print([i['id'] for i in entries])
    else:
        raise SystemExit(1)
