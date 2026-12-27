import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from regression import commands, ROUTES
from evidence import validate
import release_flow as flow


class Gates(unittest.TestCase):
    def test_missing_duplicate_and_failed(self):
        data = json.loads(Path('docs/acceptance/v139.0.3-paths.json').read_text())
        self.assertEqual(validate(data), (2835,900))
        for name in ('paths','visual','platform'):
            with self.assertRaises(ValueError):
                validate({**data, name: data[name][1:] + [data[name][-1]]})
        data['paths'][0]['restored'] = False
        with self.assertRaises(ValueError):
            validate(data)

    def test_partition(self):
        groups = commands()
        self.assertEqual(sum(len(groups[g]) for g in ROUTES),5)
        self.assertIn('node tests/lifecycle/cancel.mjs',groups['core'])
        self.assertIn('node tests/visual-cross.cjs',groups['visual'])

    def test_reuse(self):
        cwd = os.getcwd()
        with tempfile.TemporaryDirectory() as d, patch.object(flow,'VERSION','1.0.0'), patch.object(flow,'TAG','v1.0.0'):
            self.addCleanup(os.chdir,cwd)
            os.chdir(d)
            git = flow.git
            git('init','-q')
            def commit(path, body):
                f = Path(path)
                f.parent.mkdir(exist_ok=True,parents=True)
                f.write_text(body)
                git('add','.')
                git('-c','user.name=t','-c','user.email=t@example.invalid','commit','-qm','test')
                return git('rev-parse','HEAD')
            def version(v):
                commit('dist/index.html',f'<div>V{v}<small>')
                commit('package-lock.json',json.dumps(dict(version=v,packages={'':dict(version=v)})))
                return commit('package.json',json.dumps(dict(version=v)))
            beta = version('1.0.0-beta.1')
            git('tag','v1.0.0-beta.1')
            def proof(sha,v):
                return dict(mode='full', version=v, run=1, sha=sha, fingerprint=flow.fingerprint(sha),
                            full=dict(sha=sha,run=1))
            source = proof(beta,'1.0.0-beta.1')
            final = version('1.0.0')
            stable = proof(final,'1.0.0')
            commit('docs/acceptance/v1.0.0.md','archive')
            self.assertEqual(flow.compatible(stable),'archive')
            with patch.object(flow,'api',return_value=dict(prerelease=True,draft=False)):
                self.assertEqual(flow.compatible(source),'promotion')
                for path in ['dist/index.html','dist/theme.css','package-lock.json','tests/test.mjs',
                             'tools/build.py','.github/workflows/regression.yml','docs/BUSINESS_RULES.md',
                             'docs/acceptance/TEMPLATE.md','dist/historical-import-template.xlsx']:
                    commit(path,'changed')
                    for data in [stable,source]:
                        with self.assertRaises(ValueError):
                            flow.compatible(data)
                    git('switch','--detach','-q',final)
            with self.assertRaises(ValueError):
                flow.compatible({**stable,'mode':'archive'})


if __name__=='__main__':
    unittest.main()
