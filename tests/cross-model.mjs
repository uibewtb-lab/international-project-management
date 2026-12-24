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
          const full={...d,effectiveEvents:[],effectiveActualMoney:{amount:100,currency,...(currency==='美元'?{}:{usd:121})}};
          const byMonth=M.annualActualTotals([full],'effective',2026).years;
          assert.equal(byMonth[0].usd,currency==='美元'?100:121);
          assert.equal(byMonth.reduce((sum,y)=>sum+y.missingUsd,0),0);
          const foreign = currency !== '美元';
          const fx = structuredClone(d);
          for(const metric of ['effective','receipts']){
            const record = row => M.annualActualTotals([row],metric,2026).years;
            const prior = record(d);
            const rows = metric==='effective' ? fx.effectiveEvents : fx.deliveryActuals.receipts;
            assert.equal(prior.reduce((n,y)=>n+y.missingUsd,0),foreign ? rows.length : 0);
            if(foreign) rows.forEach((r,i)=>{r.usd=metric==='effective'?[78,42,23][i]:[67,54][i]});
            const after = record(fx);
            assert.deepEqual(after.map(y=>y.totals),prior.map(y=>y.totals));
            assert.equal(after.reduce((n,y)=>n+y.missingUsd,0),0);
            assert.equal(after.reduce((n,y)=>n+y.usd,0),metric==='effective'?(foreign?97:80):(foreign?121:100));
          }
          assert.deepEqual(M.annualSignedTotals([d],2026),M.annualSignedTotals([fx],2026));
          assert.deepEqual(M.projectPlanComparison(d,'2023-04'),M.projectPlanComparison(fx,'2023-04'));
          count++;
        }
console.log('Cross-model PASS', count);
