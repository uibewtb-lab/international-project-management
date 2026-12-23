const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');

const cwd = mkdtempSync(join(tmpdir(), 'acceptance-'));
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const check = (tag, pass) => {
  const result = spawnSync(process.execPath, [resolve('tools/check-release-acceptance.mjs'), tag], { cwd, encoding: 'utf8' });
  assert.equal(result.status, pass ? 0 : 1, result.stderr);
};
try {
  const dir = join(cwd, 'docs/acceptance');
  mkdirSync(dir, { recursive: true });
  const template = readFileSync('docs/acceptance/TEMPLATE.md', 'utf8');
  writeFileSync(join(dir, 'TEMPLATE.md'), template);
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture');
  const sha = git('rev-parse', 'HEAD');
  const record = template.replace('候选提交：', '候选提交：' + sha)
    .replace('完整回归：', '完整回归：https://github.com/example/test/actions/runs/1')
    .replaceAll(/应测：.+/g, '应测：2 实测：2 通过：2 失败：0 跳过：0 未验：0')
    .replaceAll('待核验', '通过').replaceAll(/^证据：$/gm, '证据：tests/example');
  for (const tag of ['trial', 'v1.0.0-beta.1', 'v1.0.0']) {
    const path = join(dir, (tag === 'trial' ? 'trial-' + sha : tag) + '.md');
    check(tag, false);
    writeFileSync(path, record);
    check(tag, true);
    for (const [from, to] of [['实测：2','实测：1'], ['通过：2','通过：1'], ['失败：0','失败：1'],
      ['跳过：0','跳过：1'], ['未验：0','未验：1'], ['结论：通过','结论：待核验'], ['tests/example','']]) {
      writeFileSync(path, record.replace(from, to));
      check(tag, false);
    }
  }
  const trial = join(dir, 'trial-' + sha + '.md');
  writeFileSync(trial, record.replace(sha, 'a'.repeat(40)));
  check('trial', false);
  writeFileSync(trial, record);
  writeFileSync(join(cwd, 'changed'), 'modified');
  check('trial', false);
  console.log('PASS trial, prerelease and release acceptance checks');
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
