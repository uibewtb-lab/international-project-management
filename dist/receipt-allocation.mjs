// All arithmetic uses minor units. Reserve existing splits before suggesting any new ones.
const cents = value => {
  const n = Math.round(Number(value) * 100);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

export function receiptBalances(plans, receipts) {
  const due = new Map();
  const free = new Map();
  let invalid = false;
  for (const plan of plans) {
    if (!plan.id || due.has(plan.id)) invalid = true;
    due.set(plan.id, cents(plan.amount));
  }
  for (const row of receipts) {
    if (!row.managed) continue;
    if (!row.id || free.has(row.id)) invalid = true;
    let rest = cents(row.amount);
    const seen = new Set();
    for (const split of row.allocations ?? []) {
      if (!split.planId && !split.amount) continue;
      const id = split.planId;
      const amount = cents(split.amount);
      const plan = plans.find(item => item.id === id);
      const cross = plan && plan.currency !== row.currency;
      const credit = cross ? cents(split.credit) : amount;
      if (!credit || (!cross && split.credit)) invalid = true;
      if (!plan || !amount || seen.has(id)) {
        invalid = true;
        continue;
      }
      seen.add(id);
      rest -= amount;
      due.set(id, due.get(id) - credit);
      if (rest < 0 || due.get(id) < 0) invalid = true;
    }
    free.set(row.id, rest);
  }
  return { due, free, invalid };
}

export function suggestAllocations(plans, receipts, onlyId) {
  const { due, free, invalid } = receiptBalances(plans, receipts);
  if (invalid) return null;
  const changes = [];
  for (const row of receipts) {
    if (!row.managed || !row.currency || (onlyId && row.id !== onlyId)) continue;
    const used = new Set((row.allocations ?? []).map(item => item.planId));
    for (const plan of plans) {
      if (!plan.name || plan.currency !== row.currency || used.has(plan.id)) continue;
      const amount = Math.min(due.get(plan.id), free.get(row.id));
      if (amount <= 0) continue;
      changes.push({ rowId: row.id, planId: plan.id, amount: amount / 100 });
      due.set(plan.id, due.get(plan.id) - amount);
      free.set(row.id, free.get(row.id) - amount);
    }
  }
  return changes;
}
