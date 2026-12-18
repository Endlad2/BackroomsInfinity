"""Regression cases for ordinary invalid schema and files, using copied demo content."""
import importlib.util
import json
import tempfile
import unittest
import zipfile
from pathlib import Path

here = Path(__file__).parent
spec = importlib.util.spec_from_file_location('bi_validate',here/'validate.py')
validator = importlib.util.module_from_spec(spec)
spec.loader.exec_module(validator)

class Packages(unittest.TestCase):
    def setUp(self):
        with zipfile.ZipFile(validator.ROOT/'public/levels/level-00.zip') as archive:
            self.files={n:archive.read(n) for n in archive.namelist()}

    def write(self, tmp, changes=None):
        target=Path(tmp)/'level.zip'
        data=dict(self.files)
        data.update(changes or {})
        with zipfile.ZipFile(target,'w',compression=zipfile.ZIP_DEFLATED) as a:
            for n,body in data.items(): a.writestr(n,body)
        return target

    def test_baseline(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(0,validator.validate_archive(self.write(tmp),0,nav=False)['id'])

    def test_wrong_level(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError,'incompatible manifest'):
                validator.validate_archive(self.write(tmp),1,nav=False)

    def test_missing_byte(self):
        name=next(k for k in self.files if k.startswith('assets/textures'))
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError,'invalid manifest record'):
                validator.validate_archive(self.write(tmp,{name:self.files[name][1:]}),0,nav=False)

    def test_missing_credit(self):
        meta=json.loads(self.files['assets.json'])
        meta['files'][0]['credit']={}
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError,'invalid manifest record'):
                validator.validate_archive(self.write(tmp,{'assets.json':json.dumps(meta).encode()}),0,nav=False)

    def test_bad_number(self):
        replacement=self.files['level.xml'].replace(b'x="0"',b'x="NaN"',1)
        self.assertNotEqual(replacement,self.files['level.xml'])
        meta=json.loads(self.files['assets.json'])
        row=next(x for x in meta['files'] if x['path']=='level.xml')
        row['size']=len(replacement);row['hash']=validator.sha(replacement)
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError,'not finite'):
                validator.validate_archive(self.write(tmp,{'assets.json':json.dumps(meta).encode(),'level.xml':replacement}),0,nav=False)

if __name__=='__main__': unittest.main()
