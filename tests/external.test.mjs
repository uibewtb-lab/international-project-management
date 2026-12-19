import test from 'node:test';
import assert from 'node:assert/strict';
import {
  changeExternal,
  current,
  allocation,
  exceptions,
  guardExternal,
  externalAlerts,
  outstanding,
  activeEvents
} from '../dist/external.mjs';
import { annualSignedTotals, signedTotals, annualActualTotals } from '../dist/operations.mjs';
import { mergeFields } from '../dist/backup-data.mjs';
import { decodeProjects } from '../dist/storage.mjs';
const today = '2026-09-01';
const base = {
  id: 'p',
  name: '测试',
  department: '非洲一部',
  level: '一般项目',
  nodes: { filed: '2023-01', signed: '2024-01' },
  contract: { currency: '美元', amount: 100 },
  plan: {},
  reviews: {
    approved: { expectedAmountUsd: 100 },
    estimate: { contractAmount: 100, contractCurrency: '美元' }
  }
};
const add = (p, d) => changeExternal(p, d, today);
const root = (kind = '总体合同') =>
  add(kind === '无金额框架' ? { ...base, contract: null } : base, {
    action: '签约',
    kind,
    no: 'P',
    currency: '美元',
    amount: 100,
    signed: '2024-01-10',
    terms: { 有效期: '2026-12-01' },
    batch: '原始',
    budget: 'B',
    scope: '一致',
    estimate: '原概算'
  });
const row = (p, i = 0) => p.external.contracts[i];
const batch = (p, override = {}) =>
  add(p, {
    action: '签约',
    parent: row(p).id,
    lines: 'A|40\nB|60',
    currency: '美元',
    signed: '2025-02-01',
    batch: '批1',
    budget: 'B',
    estimate: '原概算',
    scope: '一致',
    ...override
  });
const amend = (p, delta, i = 0, opts = {}) =>
  add(p, {
    id: row(p, i).id,
    action: '变更',
    no: '协议',
    delta,
    reason: '调整',
    terms: {},
    signed: '2026-01-01',
    date: '2026-02-01',
    ...opts
  });
const fact = (p, i, step, amount = 0, date = '2025-04-01', opts = {}) =>
  add(p, { id: row(p, i).id, action: '履约', batch: '一期', step, amount, date, ...opts });
test('总体合同不重复计额；框架仅计执行合同，跨年调增调减不改变年度', () => {
  for (const kind of ['总体合同', '独立合同', '上限框架', '无金额框架']) {
    const p = batch(root(kind));
    const q = amend(p, -5, 1);
    assert.equal(signedTotals([q]).signedUSD, 100);
    const years = annualSignedTotals([q], 2026).years;
    assert.deepEqual(
      years.slice(-3).map((r) => r.amount),
      kind.includes('框架') ? [0, 100, 0] : [100, 0, 0]
    );
    assert.equal(current(row(q, 1), today).amount, 35);
    assert.equal(allocation(q, row(q), today).left, kind === '无金额框架' ? null : 5);
  }
});
test('部分批次须重概算，分期不套用整项浮动，完整覆盖可复用', () => {
  const p = root('上限框架');
  assert.throws(() => batch(p, { lines: 'A|40' }), /重新概算/);
  assert.throws(() => batch(p, { scope: '范围变化' }), /重新概算/);
  const d = { action: '概算', no: 'G2', reason: '首期', amount: 40, currency: '美元', date: '2025-01-01' };
  assert.throws(() => add(p, { ...d, full: true }), /立项/);
  const q = batch(add(p, d), { lines: 'A|40', estimate: 'G2' });
  assert.equal(signedTotals([q]).signedUSD, 40);
  assert.equal(row(batch(root(), { lines: 'A|40', scope: '既定分期' }), 1).amount, 40);
  assert.throws(() => batch(root(), { lines: 'A|101', scope: '既定分期' }), /超额/);
});
test('调减不改事实，四类存量异常可保存，限制新增，处理后自动解除', () => {
  let p = batch(root());
  for (const step of ['生效', '应收', '收汇']) p = fact(p, 0, step, 90);
  const q = amend(p, -30);
  assert.deepEqual(row(q).events, row(p).events);
  assert.deepEqual(
    exceptions(q, today).map((a) => a.diff),
    [30, 20, 20, 20]
  );
  for (const step of ['生效', '收汇', '应收'])
    assert.throws(() => fact(q, 0, step, 5, '2026-06-01', { batch: '二期' }), /超过/);
  const r = fact(q, 0, '应收', 65);
  assert.equal(exceptions(r, today).length, 3);
  const s = add(r, { action: '撤销', id: row(r).id, no: '协议', reason: '协商撤销' });
  assert.equal(exceptions(s, today).length, 0);
  assert.equal(s.external.audit.filter((r) => r.action === '解除').length, 4);
  assert.equal(annualActualTotals([s], 'receipts', 2026).years.at(-2).totals.美元, 90);
});
test('多份协议按生效顺序重算，最新期限告警，保留原始计划', () => {
  let p = root('独立合同');
  p = fact(p, 0, '发货', 0, '2025-02-01', { plan: true });
  p = amend(p, 10, 0, { terms: { 交货期: '2026-06-01', 质保: '一年' } });
  p = amend(p, -5, 0, { no: '二', date: '2026-12-01', terms: { 付款: '分期' } });
  assert.equal(current(row(p), today).amount, 110);
  assert.equal(current(row(p), '2027-01-01').amount, 105);
  assert.equal(row(p).events[0].date, '2025-02-01');
  assert.ok(externalAlerts(p, today).some((r) => r.latest === '2026-06-01'));
  assert.throws(() => amend(p, 5, 0, { no: '三', date: '2024-01-02' }), /日期/);
});
test('并行交叉推进，单合同终验不得关闭；框架到期及日期校验', () => {
  let p = batch(root('上限框架'));
  p = fact(p, 1, '生效', 40);
  p = fact(p, 2, '生效', 60);
  p = fact(p, 2, 'T0', 0, '2025-04-03');
  assert.throws(() => fact(p, 2, '发货', 0, '2025-04-02'), /倒置/);
  p = fact(p, 1, '终验');
  const close = (q, d) => guardExternal(q, { ...q, nodes: { ...q.nodes, close: d } }, today);
  assert.throws(() => close(p, '2026-08'), /未完成/);
  p = fact(p, 2, '终验', 0, '2025-05-01');
  assert.equal(outstanding(p).length, 0);
  assert.throws(() => close(p, '2026-08'), /未到期/);
  p = add(p, { id: row(p).id, action: '终止', date: '2026-04-01', reason: '到期前终止' });
  assert.ok(close(p, '2026-08'));
  assert.throws(() => close(p, '2025-01'));
  const q = add(p, { action: '退回', id: row(p, 2).id, event: row(p, 2).events.at(-1).id, reason: '误录' });
  assert.equal(activeEvents(row(q, 2)).length, 2);
  assert.equal(outstanding(q).length, 1);
});
test('旧数据保留，JSON 备份合并幂等，跨币种按折美元比较', () => {
  const p = batch(root('上限框架'), { currency: '欧元', lines: 'A|80|100' });
  assert.equal(signedTotals([p]).signedUSD, 100);
  assert.equal(allocation(p, row(p)).left, 0);
  const restored = decodeProjects(JSON.stringify([p]))[0];
  assert.deepEqual(mergeFields(restored, restored).external, restored.external);
  assert.deepEqual(decodeProjects(JSON.stringify([base]))[0].contract, base.contract);
});

test('旧合同生效及收汇直接参与调减复核，备份不能改写原始事实', () => {
  const p = {
    ...root('独立合同'),
    nodes: { ...base.nodes, effective: '2024-05' },
    effectiveEvents: [
      { month: '2024-05', amount: 80 },
      { month: '2024-06', amount: -10 }
    ],
    deliveryActuals: { receipts: [{ amount: 85, currency: '美元' }] },
    deliveryPlan: { receipts: [{ amount: 95, currency: '美元' }] }
  };
  const q = amend(fact(p, 0, 'T0'), -40);
  assert.deepEqual(
    exceptions(q, today).map((a) => a.diff),
    [10, 25, 35]
  );
  assert.deepEqual(q.effectiveEvents, p.effectiveEvents);
  const altered = structuredClone(q);
  row(altered).events[0].date = '2025-06-01';
  assert.throws(() => guardExternal(q, altered, today), /覆盖履约/);
  assert.throws(() => fact(q, 0, '生效', -60, '2024-02-01', { reason: '误录' }), /撤销/);
});
test('执行合同调减撤销后保留原分配并自动复核，禁止新增超额', () => {
  const p = amend(batch(root()), -10, 1);
  const q = amend(p, -10);
  assert.equal(exceptions(q, today).length, 0);
  const r = add(q, { action: '撤销', id: row(q, 1).id, no: '协议', reason: '恢复原额' });
  assert.equal(exceptions(r, today)[0].diff, 10);
  assert.throws(() => amend(r, 1, 2), /超额/);
});
test('未来协议按期重算，自动解除时保留原因和原差额', () => {
  const p = amend(fact(root(), 0, '收汇', 90), -30, 0, { date: '2026-10-01' });
  assert.equal(exceptions(p, today).length, 0);
  const day = '2026-10-05';
  assert.equal(exceptions(p, day)[0].diff, 20);
  const q = changeExternal(
    p,
    { id: row(p).id, action: '履约', step: '收汇', date: day, batch: '退款', amount: -20, reason: '退还' },
    day
  );
  assert.equal(exceptions(q, day).length, 0);
  assert.equal(q.external.audit.at(-1).action, '解除');
});
