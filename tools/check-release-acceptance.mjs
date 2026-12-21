import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const tag = process.argv[2];
assert.match(tag, /^v\d+\.\d+\.\d+$/);
const file = 'docs/acceptance/' + tag + '.md';
const template = readFileSync('docs/acceptance/TEMPLATE.md', 'utf8');
const record = readFileSync(file, 'utf8');
const headings = text => text.match(/^## .+$/gm) ?? [];
assert.equal(headings(template).length, 4);
assert.deepEqual(headings(record), headings(template), file + ' 须逐级填写四级验收');
const [summary, ...levels] = record.split(/^## /m);
assert.match(summary, /^候选提交：[ \t]*[a-f0-9]{7,40}[ \t]*$/m);
assert.match(summary, /^完整回归：[ \t]*https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/actions\/runs\/\d+[ \t]*$/m);
for (const section of levels) {
  const title = section.split('\n')[0];
  const results = section.match(/^结论：.*$/gm) ?? [];
  assert.deepEqual(results, ['结论：通过'], title + ' 未通过');
  assert.match(section, /^证据：[ \t]*[^\n]*(?:https:\/\/\S+|docs\/\S+|tests\/\S+)[^\n]*$/m, title + ' 缺少证据');
}
console.log('PASS 四级验收记录格式', file);
