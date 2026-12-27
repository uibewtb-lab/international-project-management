"""Plan, collect and verify regression runs. Invoke from the repository root."""
import base64
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess as sp
import sys
import tempfile

from evidence import collect, generate, validate
from regression import GROUPS, OUT, VERSION, packages, require

TAG = 'v'+VERSION
DOCS = Path('docs/acceptance')


def cmd(*args):
    return sp.check_output(args, text=True).strip()


def git(*args):
    return cmd('git', *args)


def api(path):
    return json.loads(cmd('gh','api','repos/{owner}/{repo}/'+path))


def ancestor(sha, ref='HEAD'):
    return bool(re.fullmatch('[a-f0-9]{40}',sha)) and sp.run(
        ['git','merge-base','--is-ancestor',sha,ref]).returncode == 0


def is_record(path):
    # This versioned fixture is a real input of the coverage gate.
    if path == "docs/acceptance/v139.0.3-paths.json":
        return False
    return path == 'docs/candidate.sha256' or bool(re.fullmatch(
        r'docs/acceptance/(?:trial-[0-9a-f]{40}|v\d+\.\d+\.\d+(?:-beta\.\d+)?)(?:\.md|-paths\.json)',path))


def fingerprint(ref, promote=False):
    """Include names, Git modes and blob IDs, even for tests, lock files and CI itself."""
    digest = hashlib.sha256()
    version = json.loads(git('show',ref+':package.json'))['version']
    require(re.fullmatch(r'\d+\.\d+\.\d+(?:-beta\.\d+)?',version),version)
    for entry in git('ls-tree','-rz',ref).split('\0'):
        if not entry:
            continue
        info,path = entry.split('\t',1)
        mode,_,oid = info.split()
        if is_record(path):
            continue
        if promote:
            if path in ('CHANGELOG.md','README.md','docs/STATUS.md') or re.fullmatch(
                    r'docs/releases/v\d+\.\d+\.\d+(?:-beta\.\d+)?\.md',path):
                continue
            if path in ('package.json','package-lock.json','dist/index.html'):
                require(mode=='100644',path)
                body = sp.check_output(['git','show',ref+':'+path])
                if path=='dist/index.html':
                    old = f'<div>V{version}<small>'.encode()
                    require(body.count(old)==1,path)
                    body = body.replace(old,b'<div>VERSION<small>')
                else:
                    obj = json.loads(body)
                    require(obj['version']==version,path)
                    obj['version']='VERSION'
                    if path=='package-lock.json':
                        require(obj['packages']['']['version']==version,path)
                        obj['packages']['']['version']='VERSION'
                    body = json.dumps(obj,sort_keys=True).encode()
                oid = hashlib.sha256(body).hexdigest()
        digest.update(f'{mode} {oid} {path}\0'.encode())
    return digest.hexdigest()


def log_copy(data, md):
    # Text-only fallback for clients without access to the Actions blob host.
    raw = json.dumps([data, md],ensure_ascii=False).encode()
    print('REPORT-SHA256',hashlib.sha256(raw).hexdigest())
    encoded = base64.b64encode(gzip.compress(raw)).decode()
    for start in range(0,len(encoded),1024):
        print('REPORT-DATA',encoded[start:start+1024])


def read_copy(log):
    lines = [line for line in log.splitlines() if line.startswith('test\tRun python3 tools/release_flow.py summarize\t')]
    checksum, = [line.split('REPORT-SHA256 ')[1] for line in lines if 'REPORT-SHA256 ' in line]
    chunks = [line.split('REPORT-DATA ')[1] for line in lines if 'REPORT-DATA ' in line]
    raw = gzip.decompress(base64.b64decode(''.join(chunks), validate=True))
    require(hashlib.sha256(raw).hexdigest()==checksum, 'damaged evidence copy')
    return json.loads(raw)


def download(run):
    require(str(run).isdigit(),'invalid run')
    meta = api(f'actions/runs/{run}')
    require(meta['event']=='push' and meta['conclusion']=='success' and
            meta['path']=='.github/workflows/regression.yml' and
            meta['head_repository']['id']==meta['repository']['id'] and
            ancestor(meta['head_sha']), 'not a successful ancestor push')
    with tempfile.TemporaryDirectory() as tmp:
        name = f"acceptance-{meta['run_attempt']}"
        result = sp.run(['gh','run','download',str(run),'-n',name,'-D',tmp],stderr=sp.PIPE)
        if result.returncode:
            artifacts = api(f'actions/runs/{run}/artifacts')['artifacts']
            require(any(a['name']==name and not a['expired'] for a in artifacts),'missing artifact')
            data,md = read_copy(cmd('gh','run','view',str(run),'--log'))
        else:
            path, = Path(tmp).glob('v*-paths.json')
            data = json.loads(path.read_text())
            md = path.with_name(path.name.replace('-paths.json','.md')).read_text()
        require(data['repo']==meta['repository']['full_name'] and data['run']==int(run)
                and data['sha']==meta['head_sha'], 'wrong artifact')
        validate(data)
        return data,md


def compatible(data):
    sha = data['sha']
    require(data['mode']=='full' and data['full']==dict(run=data['run'],sha=sha), 'no chained reuse')
    require(data['fingerprint']==fingerprint(sha), 'stale fingerprint')
    if data['version']==VERSION:
        require(fingerprint('HEAD')==data['fingerprint'], 'different inputs')
        return 'archive'
    beta = 'v'+data['version']
    require(re.fullmatch(re.escape(TAG)+r'-beta\.\d+',beta), 'different version')
    release = api('releases/tags/'+beta)
    require(release['prerelease'] and not release['draft'], 'unpublished beta')
    tag_sha = git('rev-parse',beta+'^{commit}')
    require(ancestor(sha,tag_sha) and ancestor(tag_sha) and
            fingerprint(beta)==data['fingerprint'], 'wrong beta tag')
    require(fingerprint('HEAD',True)==fingerprint(beta,True),'changes beyond version metadata')
    return 'promotion'


def candidates():
    # Only explicit version records can nominate a cross-commit source.
    tags = [TAG]
    if '-beta.' not in TAG:
        tags += git('tag','--sort=-v:refname','-l',TAG+'-beta.*').splitlines()[:1]
    for tag in tags:
        path = DOCS/(tag+'-paths.json')
        if path.exists():
            run = json.loads(path.read_text()).get('full',{}).get('run')
            if run:
                yield run
    # Identical commit already tested on a different branch.
    sha = git('rev-parse','HEAD')
    for run in api('actions/workflows/regression.yml/runs?event=push&status=success&head_sha='+sha)['workflow_runs']:
        if run['head_sha']==sha:
            yield run['id']


def plan():
    groups = GROUPS
    if os.environ.get('GITHUB_EVENT_NAME')=='push':
        try:
            for run in candidates():
                data,_ = download(run)
                mode = compatible(data)
                OUT.mkdir(parents=True,exist_ok=True)
                (OUT/'origin.json').write_text(json.dumps(dict(mode=mode,data=data)))
                print(mode,run)
                groups = ('smoke',)
                break
        except (ValueError,TypeError,KeyError,OSError,EOFError,sp.CalledProcessError) as e:
            print('Full regression required:',e)
    with open(os.environ['GITHUB_OUTPUT'],'a') as f:
        print('groups='+json.dumps(groups),file=f)


def summarize():
    sha = git('rev-parse','HEAD')
    run = int(os.environ['GITHUB_RUN_ID'])
    origin = OUT/'origin.json'
    selected = tuple(json.loads(os.environ['PLANNED_GROUPS']))
    require(selected in (('smoke',), GROUPS), 'incomplete plan')
    require(origin.exists() == (selected==('smoke',)), 'unexpected reuse evidence')
    data, builds = collect(selected,sha)
    if origin.exists():
        prior = json.loads(origin.read_text())
        data, mode = prior['data'], prior['mode']
        if mode=='archive':
            require(builds==data['packages'],'rebuild changed')
    else:
        mode = 'full'
        data['full'] = dict(run=run,sha=sha)
    data.update(sha=sha,run=run,mode=mode,version=VERSION,packages=builds,
                repo=os.environ['GITHUB_REPOSITORY'],fingerprint=fingerprint('HEAD'))
    generate(data)
    log_copy(data,Path(f'build/report/{TAG}.md').read_text())


def archive(run, trial=False):
    data,md = download(run)
    require(data['sha']==git('rev-parse','HEAD') and data['version']==VERSION,'wrong checkout')
    name = 'trial-'+data['sha'] if trial else TAG
    if trial:
        md = md.replace('docs/acceptance/'+TAG+'-paths.json','docs/acceptance/'+name+'-paths.json')
    for suffix,body in [('.md',md),('-paths.json',json.dumps(data,ensure_ascii=False,indent=1)+'\n')]:
        path = DOCS/(name+suffix)
        require(not path.exists() or path.read_text()==body,'refuse to overwrite '+str(path))
        path.write_text(body)
    print('Review evidence and add manual checks before committing:',name)


def gate():
    data = json.loads((DOCS/(TAG+'-paths.json')).read_text())
    md = (DOCS/(TAG+'.md')).read_text()
    validate(data)
    require(data['version']==VERSION and ancestor(data['sha']) and
            fingerprint(data['sha'])==data['fingerprint']==fingerprint('HEAD'), 'candidate changed')
    require(data['packages']==packages(),'unverified release build')
    require('候选提交：'+data['sha'] in md and all(h in md for h in data['packages'].values()),'wrong record')
    repo = os.environ['GITHUB_REPOSITORY']
    require(data['repo']==repo and f"完整回归：https://github.com/{repo}/actions/runs/{data['full']['run']}" in md,'wrong run')
    original,generated = download(data['run'])
    require(md.startswith(generated.rstrip()+'\n'),'edited automated results')
    require(original==data,'archive and Actions evidence differ')


if __name__=='__main__':
    actions = {'plan':plan,'summarize':summarize,'gate':gate,'archive':archive,
               'trial':lambda run:archive(run,True)}
    actions[sys.argv[1]](*sys.argv[2:])
