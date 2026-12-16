// Offline repository preflight. No package install or customer data needed.
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { historyApplicableNodes } from '../dist/history.mjs';
import { levels, nodeNames, projectNodeOrder } from '../dist/catalog.mjs';
import assert from 'node:assert/strict';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const docs = ['STATUS','REQUIREMENTS','BUSINESS_RULES','ARCHITECTURE','DATA_DICTIONARY',
  'UI_GUIDELINES','DECISIONS','TESTING','LIFECYCLE_TESTS','KNOWN_ISSUES'].map(n => 'docs/' + n + '.md');
for (const p of [...docs, 'AGENTS.md', 'CLAUDE.md', 'README.md', 'CHANGELOG.md']) {
  const body = read(p);
  assert.ok(body.trim(), p);
  for (const [,link] of body.matchAll(/\]\(([^)#]+)\)/g)) {
    if (!/^https?:/.test(link)) assert.ok(existsSync(new URL(link,new URL('../'+p,import.meta.url))), p+' -> '+link);
  }
}
const {scripts} = JSON.parse(read('package.json'));
for (const [name, steps] of Object.entries({
  test: ['npm run test:cross'],
  'test:cross': ['node tests/lifecycle/browser.mjs','npm run test:lifecycle'],
  'test:lifecycle': ['orders','dates','relations','cancel'].map(k => 'node tests/lifecycle/'+k+'.mjs')
})) {
  for (const step of steps) {
    assert.ok(scripts[name].split(' && ').includes(step), 'Missing mandatory step '+step);
    if (step.startsWith('node ')) assert.ok(read(step.slice(5)).trim());
  }
}
const version = JSON.parse(read('package.json')).version;
assert.ok(read('docs/STATUS.md').includes('V'+version));
assert.ok(read('dist/index.html').includes('V'+version));
const rules = read('docs/BUSINESS_RULES.md').split('## 实际日期')[0];
for (const key of projectNodeOrder) {
  const cells = levels.map(level => historyApplicableNodes(level).includes(key) ? '可选' : '—');
  assert.ok(rules.includes('|'+[nodeNames[key], ...cells].join('|')+'|'), '起点矩阵不符 '+key);
}
const legacy = read('tests/fixtures/v138.9.html').replaceAll('\r\n','\n');
assert.equal(createHash('sha256').update(legacy).digest('hex'),
  '877839658e10c17cfd41a4685ce9a71d50b2d7de361e1be256e18a11ae038224');
console.log('PASS agent handoff', version, levels.length, 'levels',projectNodeOrder.length,'nodes');
