import * as M from '../dist/model.mjs';
import { projectPlanComparison } from '../dist/comparison.mjs';
import { suggestAllocations } from '../dist/receipt-allocation.mjs';
import assert from 'node:assert/strict';
let count = 0;
for (const level of M.levels)
  for (const currency of ['欧元', '人民币', '美元'])
    for (const training of ['applicable', 'notApplicable'])
      for (const factoryAcceptance of ['applicable', 'notApplicable'])
        for (const order of ['plan', 'actual']) {
          const p = {
            id: 'test',
            level,
            department: '非洲一部',
            plan: {},
            nodes: {
              filed: '2022-01',
              estimate: '2022-04',
              signed: '2022-06',
              effective: '2022-07',
              budget: '2022-08',
            },
            contract: { amount: 100, currency, usd: currency === '美元' ? 100 : 120 },
            optionalExecution: { training, factoryAcceptance },
            deliveryActuals: {},
            deliveryPlan: {},
          };
          const events = M.validateEffectivenessEvents(
            p,
            '2022-07|生效|65\n2023-01|生效|35\n2023-03|撤销|20',
          );
          assert.deepEqual(events.issues, []);
          p.effectiveEvents = events.rows;
          assert.ok(M.validateEffectivenessEvents(p, '2022-07|生效|65\n2023-01|撤销|66').issues.length);
          const plans = [40, 60].map((amount, i) => ({
            id: 'p' + i,
            name: '款' + i,
            amount,
            month: '2023-0' + (1 + i),
            currency,
            managed: true,
          }));
          const rows = [55, 45].map((amount, i) => ({
            id: 'r' + i,
            name: '实收' + i,
            amount,
            month: '2023-0' + (1 + 2 * i),
            currency,
            managed: true,
            allocations: [],
          }));
          const matrix = () => projectPlanComparison(p, '2023-04').batches;
          const alerts = () => M.listAlerts([p], '2023-04-15').filter((a) => a.topic.startsWith('收汇'));
          if (order === 'actual') {
            p.deliveryActuals.receipts = rows;
            assert.equal(matrix().length, 0);
          } else {
            p.deliveryPlan.receipts = plans;
            assert.equal(alerts().length, 2);
          }
          p.deliveryPlan.receipts = plans;
          p.deliveryActuals.receipts = rows;
          for (const [kind, state] of [
            ['factory', factoryAcceptance],
            ['training', training],
          ])
            p.deliveryPlan[kind] = [{ id: kind, name: kind, month: '2023-02' }];
          assert.equal(
            matrix().length,
            2 + Number(training === 'applicable') + Number(factoryAcceptance === 'applicable'),
          );
          const changes = suggestAllocations(plans, rows);
          assert.deepEqual(
            changes.map((x) => x.amount),
            [40, 15, 45],
          );
          for (const { rowId, ...split } of changes) rows.find((x) => x.id === rowId).allocations.push(split);
          assert.equal(M.receiptProgress(p).complete, false);
          const confirmation = M.updateReceiptPlan(p, plans, { confirmed: true });
          assert.deepEqual(confirmation.issues, []);
          p.receiptPlanConfirmation = confirmation.project.receiptPlanConfirmation;
          assert.equal(M.receiptProgress(p).complete, true);
          assert.deepEqual(
            matrix()
              .filter((x) => x.deliveryKind === 'receipts')
              .map((x) => x.actual),
            ['2023-01', '2023-03'],
          );
          assert.deepEqual(
            alerts().map((a) => a.active),
            [false],
          );
          rows[1].month = '2023-02';
          assert.equal(alerts().length, 0);
          assert.equal(M.receiptProgress(p).items[1].actual, '2023-02');
          let d = p;
          for (const key of ['estimate', 'budget'])
            for (const amount of [110, 95]) {
              const change = M.validateFinancialAdjustments(d, {
                [key]: {
                  month: key === 'estimate' ? '2022-05' : '2022-09',
                  currency,
                  amount,
                  profitRate: amount / 10,
                },
              }, undefined, null);
              assert.deepEqual(change.issues, []);
              d = change.project;
            }
          assert.equal(M.signedTotals([d]).signedUSD, p.contract.usd);
          const totals = (metric) =>
            M.annualActualTotals([d], metric, 2026)
              .years.map((y) => y.totals[currency] || 0)
              .reduce((a, b) => a + b);
          assert.equal(totals('effective'), 80);
          assert.equal(totals('receipts'), 100);
          assert.equal(M.listAlerts([{ ...d, nodes: { ...d.nodes, close: '2023-06' } }]).length, 0);
          count++;
        }
console.log('Cross-model PASS', count);
