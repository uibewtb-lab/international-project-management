import assert from 'node:assert/strict';
import { estimateExceedsApproval } from '../dist/finance.mjs';
import { isActualPeriod } from '../dist/catalog.mjs';
import { validateEffectivenessEvents } from '../dist/operations.mjs';
import { suggestAllocations, receiptBalances } from '../dist/receipt-allocation.mjs';
const totals = { period: 0, estimate: 0, events: 0, allocation: 0 };
for (let y = 2019; y <= 2027; y++)
  for (let m = 0; m <= 13; m++)
    for (let flag of [true, false]) {
      const t = y + '-' + String(m).padStart(2, '0');
      assert.equal(isActualPeriod(t, '2026-12', flag), y >= 2020 && y <= 2026 && m >= 1 && m <= 12);
      totals.period++;
      if (!m) {
        assert.equal(isActualPeriod(String(y), '2026-12', flag), flag && y >= 2020 && y <= 2026);
        totals.period++;
      }
    }
for (const currency of ['人民币', '欧元', '美元']) {
  for (let a = 1; a <= 10000; a++)
    for (const b of [
      Math.floor((a * 4) / 5) - 1,
      Math.floor((a * 4) / 5),
      Math.floor((a * 4) / 5) + 1,
      Math.floor((a * 6) / 5) - 1,
      Math.floor((a * 6) / 5),
      Math.floor((a * 6) / 5) + 1,
    ]) {
      if (b < 0) continue;
      assert.equal(
        estimateExceedsApproval(
          { expectedAmount: a / 100, expectedCurrency: currency },
          { contractCurrency: currency, contractAmount: b / 100 },
        ),
        Math.abs(b - a) * 5 > a,
        [currency, a, b].join('/'),
      );
      totals.estimate++;
    }
  const p = {
    contract: { amount: 100, currency, usd: 120 },
    nodes: { signed: '2021-01', effective: '2021-03', close: '2025-12' },
  };
  for (const a of [0, 0.001, 0.01, 50, 99.99, 100, 100.01])
    for (const b of [0, 0.001, 0.01, 50, 99.99, 100, 100.01])
      for (const kind of ['生效', '撤销'])
        for (let y = 2020; y <= 2026; y++)
          for (let m = 1; m <= 12; m++) {
            const month = y + '-' + String(m).padStart(2, '0');
            const valid =
              a >= 0.01 &&
              a <= 100 &&
              b >= 0.01 &&
              month >= '2021-03' &&
              month <= '2025-12' &&
              (kind === '生效' ? a + b <= 100 : b <= a);
            const result = validateEffectivenessEvents(
              p,
              '2021-03|生效|' + a + '\n' + month + '|' + kind + '|' + b,
              '2026-12',
            );
            assert.equal(result.issues.length === 0, valid, [a, b, kind, month].join('/'));
            totals.events++;
          }
  const vals = [1, 2, 99, 100, 101, 9999, 10000, 10001, 123456789012];
  for (const a of vals)
    for (const b of vals)
      for (const c of vals)
        for (const d of vals)
          for (const seq of ['all', '01', '10']) {
            const plans = [a, b].map((x, i) => ({ id: 'p' + i, name: '款' + i, currency, amount: x / 100 }));
            const rows = [c, d].map((x, i) => ({
              id: 'r' + i,
              managed: true,
              currency,
              amount: x / 100,
              allocations: [],
            }));
            for (const target of seq === 'all' ? [undefined] : [...seq].map((i) => 'r' + i))
              for (const { rowId, ...s } of suggestAllocations(plans, rows, target))
                rows.find((x) => x.id === rowId).allocations.push(s);
            const { due, free, invalid } = receiptBalances(plans, rows);
            assert.equal(invalid, false);
            assert.equal(due.get('p0') + due.get('p1'), Math.max(0, a + b - c - d));
            assert.equal(free.get('r0') + free.get('r1'), Math.max(0, c + d - a - b));
            assert.deepEqual(suggestAllocations(plans, rows), []);
            totals.allocation++;
          }
}
console.log(totals);
function* permute(ids) {
  if (!ids.length) {
    yield [];
    return;
  }
  for (const id of ids) for (const rest of permute(ids.filter((x) => x !== id))) yield [id, ...rest];
}
let permutations = 0;
for (const sequence of permute([0, 1, 2, 3, 4, 5]))
  for (const immediate of [true, false]) {
    const plans = [],
      rows = [];
    for (const id of sequence) {
      const row = {
        name: '款' + id,
        id: String(id),
        amount: [0.01, 39.99, 60, 55, 25, 20][id],
        currency: '欧元',
        managed: true,
        allocations: [],
      };
      (id < 3 ? plans : rows).push(row);
      if (immediate || plans.length + rows.length === 6)
        for (const { rowId, ...part } of suggestAllocations(plans, rows))
          rows.find((x) => x.id === rowId).allocations.push(part);
      const balance = receiptBalances(plans, rows);
      assert.equal(balance.invalid, false);
    }
    const end = receiptBalances(plans, rows);
    assert.ok([...end.due.values(), ...end.free.values()].every((x) => x === 0));
    permutations++;
  }
console.log('Order permutations PASS', permutations);
