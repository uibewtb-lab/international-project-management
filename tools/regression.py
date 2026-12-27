"""Partition the existing npm test graph. Each worker gets an isolated checkout."""
import hashlib
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys

ROUTES = ('manual', 'excel', 'json', 'platform', 'legacy')
GROUPS = ('core', 'browser', 'visual', *ROUTES)
VERSION = json.loads(Path('package.json').read_text())['version']
OUT = Path('build/evidence')


def require(ok, message):
    if not ok:
        raise ValueError(message)


def packages():
    result = {}
    for platform in ('Windows', 'macOS'):
        path = Path(f'build/International-Project-Management-v{VERSION}-{platform}-Offline.zip')
        result[platform] = hashlib.sha256(path.read_bytes()).hexdigest()
    return result


def commands():
    scripts = json.loads(Path('package.json').read_text())['scripts']

    def expand(name):
        for command in scripts[name].split(' && '):
            if command.startswith('npm run '):
                yield from expand(command[8:])
            else:
                require(command.startswith(('node ', 'python3 ')), command)
                yield command

    groups = {key: [] for key in GROUPS}
    for command in expand('test'):
        if command == 'node tests/lifecycle/browser.mjs':
            for route in ROUTES:
                groups[route].append(command + ' ' + route)
        elif command.endswith('/visual-cross.cjs'):
            groups['visual'].append(command)
        elif command.endswith(('/browser.cjs', '/platform.cjs', '/entry.cjs')):
            groups['browser'].append(command)
        else:
            groups['core'].append(command)
    require(all(groups.values()), 'missing mandatory test group')
    groups['smoke'] = ['node tests/' + name + '.cjs' for name in
                       ('acceptance', 'static', 'entry', 'patch13902', 'patch13903', 'browser')]
    return groups


def tasks(group):
    prep = ['node tools/check-agent.mjs']
    if group in ('core', 'smoke'):
        prep += ['python3 tools/check.py', 'python3 tools/test_release_flow.py']
    else:
        prep.append('python3 tools/build.py')
    return prep + commands()[group]


def worker(group):
    OUT.mkdir(parents=True, exist_ok=True)
    logs = {}
    for command in tasks(group):
        print('::group::' + command, flush=True)
        proc = subprocess.run(shlex.split(command), stdout=subprocess.PIPE, text=True)
        print(proc.stdout, end='')
        print('::endgroup::', flush=True)
        proc.check_returncode()
        require(command not in logs, 'duplicate command')
        logs[command] = proc.stdout
    result = dict(sha=os.environ['GITHUB_SHA'], group=group, logs=logs, packages=packages())
    (OUT / (group+'.json')).write_text(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    worker(sys.argv[1])
