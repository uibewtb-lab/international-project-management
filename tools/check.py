"""Run from any directory. No production data is loaded."""
from pathlib import Path
import hashlib
import json
import os
import subprocess
import sys
import zipfile

os.chdir(Path(__file__).resolve().parents[1])
version = json.loads(Path('package.json').read_text())['version']
os.environ['PYTHON'] = sys.executable
if not __debug__:
    raise SystemExit('Run without -O')

def run(*args):
    subprocess.run(args, check=True)

def packages():
    run(sys.executable,'tools/build.py')
    result = {}
    for platform in ('Windows','macOS'):
        name = f'International-Project-Management-v{version}-{platform}-Offline'
        path = Path('build',name+'.zip')
        with zipfile.ZipFile(path) as package:
            assert package.testzip() is None
            for file, source in [('Open-Offline.html','build/package'),('historical-import-template.xlsx','dist')]:
                assert package.read(name+'/'+file) == Path(source,file).read_bytes()
        result[name] = hashlib.sha256(path.read_bytes()).hexdigest()
    return result

run('node','--experimental-vm-modules','tests/link.mjs')
run('node','--test','tests/rules.test.mjs')
run('node','tests/matrix.mjs')
first = packages()
run('node','tests/regression.mjs')
assert first == packages(), 'Non-reproducible build'
print('PASS',first)
