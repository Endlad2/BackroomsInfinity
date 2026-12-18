#!/usr/bin/env python3
"""Regenerate /assets/credits.json or verify its exact on-disk files and SHA-256s."""
import argparse, hashlib, json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'public/assets'
MANIFEST=OUT/'credits.json'
def make():
    records={}
    def add(files,**data):
        for file in files:
            p=OUT/file
            if file in records: raise ValueError(f'duplicate: {file}')
            records[file]=dict(file=file,sha256=hashlib.sha256(p.read_bytes()).hexdigest(),
                               bytes=p.stat().st_size,**data)
    for entry in json.loads((OUT/'polyhaven-sources.json').read_text()):
        add(entry['files'],name=entry['title'],author=entry['author'],source=entry['url'],
            license=entry['license'],licenseUrl=entry['licenseUrl'],changes=entry['changes'],obtained='2026-12-18')
    sk=OUT/'sketchfab-sources.json'
    if sk.exists():
        for entry in json.loads(sk.read_text()):
            add(entry['files'],name=entry['title'],author=entry['author'],source=entry['url'],
                license=entry['license'],licenseUrl=entry['licenseUrl'],changes=entry['changes'],obtained='2026-12-18')
    for pattern,category in [('audio/*.ogg','Sound bed'),('textures/*.jpg','Surface material'),('models/*.glb','glTF model')]:
        for p in sorted(OUT.glob(pattern)):
            file=str(p.relative_to(OUT))
            if file not in records: add([file],name=f'{category}: {p.stem}',author='Backrooms Infinity contributors',
                source='https://github.com/Endlad2/BackroomsInfinity',license='MIT',
                licenseUrl='https://github.com/Endlad2/BackroomsInfinity/blob/main/LICENSE',
                changes='Original deterministic source; generator is checked into tools/.')
    for still in sorted(OUT.glob('stills/level-*.jpg')):
        add([str(still.relative_to(OUT))], name=f'Game still: {still.stem}', author='Backrooms Infinity contributors',
            source='https://github.com/Endlad2/BackroomsInfinity', license='MIT',
            licenseUrl='https://github.com/Endlad2/BackroomsInfinity/blob/main/LICENSE',
            changes='Original in-game render, not a Wiki photograph. Third-party asset attribution is listed separately.')
    add(['fonts/archive-mono.ttf'],name='DejaVu Sans Mono',author='Bitstream, Inc. and the DejaVu project',
        source='https://dejavu-fonts.github.io/', license='Bitstream Vera Font License; DejaVu changes public domain',
        licenseUrl='https://dejavu-fonts.github.io/License.html',changes='Original unmodified font file; renamed only on disk.')
    expected={str(p.relative_to(OUT)) for p in OUT.rglob('*') if p.is_file() and p.suffix in ('.glb','.jpg','.ttf','.ogg')}
    if set(records)!=expected: raise ValueError(f'not inventoried: {expected-set(records)}')
    return dict(schemaVersion=1,assets=[records[k] for k in sorted(records)])
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--check',action='store_true');args=p.parse_args()
    data=make()
    if args.check:
        if data!=json.loads(MANIFEST.read_text()):raise SystemExit('Asset credits are obsolete or a file was changed.')
    else:MANIFEST.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
    print(f'{len(data["assets"])} asset hashes verified')
