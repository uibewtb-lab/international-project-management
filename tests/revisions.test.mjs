import { reviewSummary } from '../dist/ui-finance.mjs';
import assert from 'node:assert/strict';
import { levels, currencies } from '../dist/catalog.mjs';
import { contractAt, revisionIssues, revisionWarning } from '../dist/revisions.mjs';
import { validateEffectivenessEvents, annualSignedTotals, annualActualTotals } from '../dist/operations.mjs';
import { validateDeliveryActuals } from '../dist/delivery.mjs';
import { applyProgress } from '../dist/progress.mjs';
import { rollbackProgress, correctNodes } from '../dist/corrections.mjs';
import { mergeFields, isProject } from '../dist/backup-data.mjs';
import { listAlerts } from '../dist/comparison.mjs';

const today = '2025-10';
let cases = 0;
for (const level of levels)
  for (const currency of currencies) {
    const sample = {
      id: 'test',
      name: '样例',
      level,
      department: '非洲一部',
      country: '示例国',
      plan: {},
      teams: {},
      nodes: { filed: '2024-02', signed: '2024-03', effective: '2024-04' },
      contract: { currency, amount: 100, usd: currency === '美元' ? null : 70 },
      effectiveActualMoney: { amount: 100, currency }
    };
    const rev = (month, delta, id = 'a') => ({ id, month, delta, currency, note: '修订条款' });
    const events = (month, amount) => '2024-04 | 生效 | 100\n' + month + ' | 生效 | ' + amount;
    for (const delta of [-100.01, -100, -10, 0, 0.01, 20]) {
      const row = rev('2025-04', delta);
      const r = applyProgress(sample, {}, {}, null, today, { contractRevisions: [row] });
      assert.equal(!r.issues.length, delta >= -100, r.issues.join());
      cases++;
      if (!r.project) continue;
      const p = r.project;
      assert.equal(contractAt(p), 100 + delta);
      assert.equal(!!revisionWarning(p), delta < 0);
      assert.equal(
        listAlerts([p], '2025-10-01').some((a) => a.type === '合同修订'),
        delta < 0
      );
      assert.deepEqual(p.contract, sample.contract);
      assert.deepEqual(annualSignedTotals([p], 2025), annualSignedTotals([sample], 2025));
      assert.ok(isProject(p));
      assert.deepEqual(mergeFields(p, JSON.parse(JSON.stringify(p))).contractRevisions, [row]);
      for (const month of ['2025-03', '2025-04', '2025-05']) {
        for (const amount of [0.01, 20, 20.01]) {
          const result = validateEffectivenessEvents(p, events(month, amount), today);
          assert.equal(!result.issues.length, month >= '2025-04' && amount <= delta);
          cases++;
        }
        const actual = {
          name: '到账',
          id: 'r',
          month,
          currency,
          amount: 120,
          managed: true,
          allocations: []
        };
        assert.deepEqual(validateDeliveryActuals({ receipts: [actual] }, p, today).issues, []);
        assert.ok(
          validateDeliveryActuals({ receipts: [{ ...actual, month: '2024-02' }] }, p, today).issues.length
        );
        cases += 2;
      }
    }
    const records = [rev('2025-04', 20), rev('2025-05', 0, 'b'), rev('2025-06', -10, 'c')];
    const result = applyProgress(sample, {}, {}, null, today, {
      contractRevisions: records,
      effectiveEvents: events('2025-04', 20)
    });
    assert.deepEqual(result.issues, []);
    const p = result.project;
    assert.equal(contractAt(p), 110);
    assert.equal(annualActualTotals([p], 'effective', 2025).years.at(-1).totals[currency], 20);
    assert.equal(annualActualTotals([p], 'effective', 2025).years.at(-2).totals[currency], 100);
    assert.ok(revisionWarning(p));
    const correction = applyProgress(p, {}, {}, null, today, {
      effectiveEvents: events('2025-04', 20) + '\n2025-06 | 撤销 | 10'
    });
    assert.deepEqual(correction.issues, []);
    assert.equal(revisionWarning(correction.project), '');
    for (const invalid of [
      rev('2024-02', 0),
      rev('2025-11', 0),
      rev('2025-03', 0.001),
      { ...rev('2025-03', 0), note: ' ' }
    ])
      assert.ok(revisionIssues({ ...p, contractRevisions: [invalid] }, today).length);
    assert.ok(revisionIssues({ ...p, nodes: { ...p.nodes, close: '2025-05' } }, today).length);
    assert.ok(correctNodes(p, { signed: { month: '2025-07' } }, today).issues.length);
    const signed = { ...p, nodes: { filed: '2024-02', signed: '2024-03' }, effectiveEvents: undefined };
    const back = rollbackProgress(signed, 'signed', '日期更正').project;
    assert.equal(back.contractRevisions, undefined);
    assert.deepEqual(back.nodeRollbacks.at(-1).contractRevisions, records);
  }
console.log('PASS revision matrix', cases, 'combinations plus restoration, dates, amounts and annual totals');

const { readRevisions } = await import('../dist/ui-revisions.mjs');
const old = {
  nodes: { signed: '2025-01', effective: '2025-02' },
  contract: { amount: 100, currency: '美元' },
  effectiveEvents: [{ month: '2025-02', amount: 100 }]
};
const data = new URLSearchParams({
  reviseContract: 'on',
  revisionId: 'x',
  'revision-x-money': '是',
  'revision-x-month': '2025-02',
  'revision-x-direction': '调减',
  'revision-x-amount': '10',
  'revision-x-note': '减量'
});
const sameMonth = { ...old, contractRevisions: readRevisions(data, old) };
assert.deepEqual(validateEffectivenessEvents(sameMonth, '2025-02 | 生效 | 100', today).issues, []);
assert.ok(validateEffectivenessEvents(sameMonth, '2025-02 | 生效 | 99', today).issues.length);
assert.ok(
  validateEffectivenessEvents(sameMonth, '2025-02 | 生效 | 100\n2025-02 | 生效 | 1', today).issues.length
);

const { budgetReview } = await import('../dist/revisions.mjs');
const { correctedFinancialIssues } = await import('../dist/finance.mjs');
const { validateFinancialAdjustments } = await import('../dist/corrections.mjs');
let combinations = 0;
for (const level of levels)
  for (const currency of currencies) {
    const base = {
      level,
      nodes: { filed: '2023-01', signed: '2024-02', budget: '2024-03' },
      plan: {},
      contract: { amount: 100, currency, usd: 100 },
      reviews: {
        approved: { expectedAmountUsd: 100 },
        estimate: { contractAmount: 100, contractCurrency: currency, profitRate: 12 },
        budget: { contractAmount: 100, contractCurrency: currency, profitRate: 12 }
      }
    };
    for (const a of [-70, -20, -0.01, 0, 0.01, 20, 70])
      for (const b of [-70, -20, -0.01, 0, 0.01, 20, 70]) {
        for (const date of ['2024-12', '2025-01']) {
          const records = [
            { month: '2024-12', id: 'a', note: '首笔', currency, delta: a },
            { month: date, id: 'b', note: '第二笔', currency, delta: b }
          ];
          const original = structuredClone(base);
          const { project, issues } = applyProgress(base, {}, {}, null, today, {
            contractRevisions: records
          });
          combinations++;
          const cents = 10000 + Math.round(a * 100) + Math.round(b * 100);
          assert.equal(issues.length > 0, cents < 0);
          assert.deepEqual(base, original);
          if (cents < 0) continue;
          assert.equal(contractAt(project), cents / 100);
          assert.deepEqual(project.reviews, original.reviews);
          assert.deepEqual(correctedFinancialIssues(original, project), []);
          assert.deepEqual(annualSignedTotals([project], 2025), annualSignedTotals([original], 2025));
          if (!a && !b) {
            assert.equal(budgetReview(project), null);
            continue;
          }
          const check = budgetReview(project);
          assert.equal(check.pending, cents !== 10000);
          assert.equal(
            listAlerts([project], today).some((x) => x.topic === '预算待核对'),
            cents !== 10000
          );
          const noBudget = { ...project, nodes: { filed: '2023-01', signed: '2024-02' }, reviews: {} };
          assert.equal(budgetReview(noBudget).pending, false);
          assert.match(budgetReview(noBudget).message, /办理预算/);
          const incomplete = { ...project, reviews: {} };
          assert.ok(budgetReview(incomplete).pending);
          const aligned = validateFinancialAdjustments(
            project,
            {
              budget: [
                { month: '2025-02', currency, amount: 111, profitRate: 12 },
                { month: '2025-03', currency, amount: cents / 100, profitRate: 12 }
              ]
            },
            today
          );
          assert.deepEqual(aligned.issues, []);
          assert.equal(budgetReview(aligned.project).pending, false);
          const foreign = validateFinancialAdjustments(
            project,
            {
              budget: {
                month: '2025-02',
                currency: currency === '美元' ? '欧元' : '美元',
                amount: cents / 100,
                profitRate: 12
              }
            },
            today
          );
          assert.match(budgetReview(foreign.project).message, /币种不同/);
          assert.equal(budgetReview(foreign.project).pending, true);
          const low = {
            ...project,
            reviews: { ...project.reviews, budget: { ...project.reviews.budget, profitRate: 8 } }
          };
          assert.ok(correctedFinancialIssues(project, low).some((s) => s.includes('毛利率')));
        }
      }
  }
console.log('PASS revision sequences x budget review', combinations);

const month = '2025-03', currency = '美元';
const history = reviewSummary({
  level: levels[0], nodes: { approved: '2024-01', estimate: month, signed: month, budget: month },
  contract: { amount: 100, currency },
  reviews: {
    approved: { amountHistory: [{ amount: 90, month: '2024-01', reference: '原审批' }],
      expectedAmountUsd: 100, amountApprovalMonth: '2024-02', amountApprovalReference: '补充审批' },
    estimate: { contractAmount: 90, contractCurrency: currency, profitRate: 0 },
    budget: { contractAmount: 100, contractCurrency: currency }
  },
  financialAdjustments: { estimate: { month, amount: 100, currency, profitRate: 5 },
    budget: { month, amount: 105, currency, profitRate: 0 } },
  contractRevisions: [{ month, currency, delta: 15, note: '<增签>' }, { month, currency, delta: -10, note: '减签' }]
});
assert.match(history, /原审批[\s\S]*补充审批[\s\S]*第 1 次概算调整[\s\S]*签约年月[\s\S]*115\.00[\s\S]*&lt;增签&gt;[\s\S]*115\.00[\s\S]*105\.00[\s\S]*减签[\s\S]*第 1 次预算调整[\s\S]*毛利率：0%/);
console.log('PASS same-month approval, adjustment and contract history');

for (const level of levels) {
  const before = { level, plan: {}, teams: {}, nodes: { filed: '2024-01', approved: '2024-02', estimate: '2024-03' } };
  const estimate = { month: '2024-05', amount: 100, currency, profitRate: 10 };
  const contract = { amount: 100, currency };
  const adjusted = validateFinancialAdjustments(before, { estimate }, today).project;
  const sign = (p, signed) => applyProgress(p, { signed }, {}, contract, today);
  assert.match(sign(adjusted, '2024-04').issues.join(), /概算调整不能晚于/);
  const signed = { ...adjusted, contract, nodes: { ...before.nodes, signed: '2024-06' } };
  assert.match(correctNodes(signed, { signed: { month: '2024-04' } }, today).issues.join(), /概算调整不能晚于/);
  for (const value of [null, [], estimate, { ...estimate, amount: 110 }])
    assert.match(validateFinancialAdjustments(signed, { estimate: value }, today).issues.join(), /只读/);
  for (const date of ['2024-05', '2024-06', '2024-07']) {
    const draft = { estimate: { ...estimate, month: date } };
    for (const previous of [null, before])
      assert.equal(validateFinancialAdjustments(signed, draft, today, previous).issues.length, date === '2024-07' ? 1 : 0);
  }
  const back = rollbackProgress(signed, 'signed').project;
  assert.deepEqual(validateFinancialAdjustments(back, { estimate }, today).issues, []);
  assert.match(sign(back, '2024-04').issues.join(), /概算调整不能晚于/);
  const legacy = { ...signed, nodes: { ...signed.nodes, budget: '2024-07' },
    financialAdjustments: { estimate: { ...estimate, month: '2024-08' } } };
  const cost = validateFinancialAdjustments(legacy, { budget: { ...estimate, month: '2024-09', profitRate: 7 } }, today);
  assert.deepEqual(cost.issues, []);
  assert.deepEqual(cost.project.financialAdjustments.estimate, legacy.financialAdjustments.estimate);
  assert.equal(cost.project.financialAdjustments.budget.profitRate, 7);
}
console.log('PASS estimate cutoff, signing, rollback, legacy preservation and cost-only budget change');
