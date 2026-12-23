import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

import { execFileSync } from 'node:child_process';

const trial = process.argv[2] === 'trial';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const sha = trial && git('rev-parse', 'HEAD');
const tag = trial ? 'trial-' + sha : process.argv[2];
if (trial) {
  assert.equal(git('status', '--porcelain', '--', '.', ':(exclude)docs/acceptance/**'), '', '请先提交候选版本改动');
} else assert.match(tag, /^v\d+\.\d+\.\d+(?:-beta\.\d+)?$/);
const file = 'docs/acceptance/' + tag + '.md';
const template = readFileSync('docs/acceptance/TEMPLATE.md', 'utf8');
const record = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
const headings = text => text.match(/^## .+$/gm) ?? [];
assert.equal(headings(template).length, 4);
assert.deepEqual(headings(record), headings(template), file + ' 须逐级填写四级验收');
const [summary, ...levels] = record.split(/^## /m);
assert.match(summary, /^候选提交：[ \t]*[a-f0-9]{7,40}[ \t]*$/m);
if (trial) assert.equal(summary.match(/^候选提交：(.+)$/m)[1].trim(), sha, '试用记录与当前提交不符');
assert.match(summary, /^完整回归：[ \t]*https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/actions\/runs\/\d+[ \t]*$/m);
for (const section of levels) {
  const title = section.split('\n')[0];
  const counts = section.split('\n').filter(line => line.startsWith('应测：'));
  assert.equal(counts.length, 1, title + ' 须提供一行覆盖统计');
  const match = /^应测：([1-9]\d*) 实测：([1-9]\d*) 通过：([1-9]\d*) 失败：0 跳过：0 未验：0$/.exec(counts[0]);
  assert.ok(match && match[1] === match[2] && match[2] === match[3], title + ' 存在缺项或未通过');
  const results = section.match(/^结论：.*$/gm) ?? [];
  assert.deepEqual(results, ['结论：通过'], title + ' 未通过');
  assert.match(section, /^证据：[ \t]*[^\n]*(?:https:\/\/\S+|docs\/\S+|tests\/\S+)[^\n]*$/m, title + ' 缺少证据');
}
console.log('PASS 四级验收记录格式', file);
