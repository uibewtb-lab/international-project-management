import { isActualPeriod, nowMonth, currencies } from './catalog.mjs';
import { precedesKnownDate } from './project-state.mjs';

// The original signature remains the basis for annual signing statistics.
export function contractAt(p, month = '9999-12') {
  let cents = Math.round((p.contract?.amount ?? 0) * 100);
  for (const r of p.contractRevisions ?? []) {
    if (!precedesKnownDate(month, r.month)) cents += Math.round(r.delta * 100);
  }
  return cents / 100;
}

export function revisionIssues(p, today = nowMonth()) {
  const rows = p.contractRevisions;
  if (rows == null) return [];
  if (!Array.isArray(rows)) return ['合同修订记录格式错误。'];
  if (!rows.length) return [];
  const { signed, close, terminate } = p.nodes;
  if (!signed || !Number.isFinite(p.contract?.amount) || !currencies.includes(p.contract.currency))
    return ['请先补齐原合同签约年月、金额及币种。'];
  const problems = [];
  const ids = new Set();
  let balance = Math.round(p.contract.amount * 100);
  let prior = '';
  for (const [i, r] of rows.entries()) {
    const label = '合同修订第 ' + (i + 1) + ' 次：';
    if (!r || typeof r.id !== 'string' || !r.id || ids.has(r.id)) return [label + '记录编号无效或重复。'];
    ids.add(r.id);
    if (
      !isActualPeriod(r.month, today) ||
      precedesKnownDate(r.month, signed) ||
      ((close || terminate) && precedesKnownDate(close || terminate, r.month))
    )
      problems.push(label + '协议签署年月须在原签约至关闭期间，且不晚于当前月。');
    if (r.month < prior) problems.push(label + '请按协议签署时间先后录入。');
    prior = r.month;
    if (typeof r.note !== 'string' || !r.note.trim() || r.note.length > 1000)
      problems.push(label + '请填写不超过 1000 字的调整说明。');
    if (
      r.priorEvents &&
      (!Array.isArray(r.priorEvents) ||
        !r.priorEvents.every((e) => e && isActualPeriod(e.month, today) && Number.isFinite(e.amount)))
    )
      problems.push(label + '原生效明细格式无效。');
    if (
      r.budgetChecks &&
      (!Array.isArray(r.budgetChecks) ||
        !r.budgetChecks.every(
          (v) =>
            v &&
            typeof v.basis === 'string' &&
            typeof v.note === 'string' &&
            v.note.trim() &&
            isActualPeriod(v.month, today)
        ))
    )
      problems.push(label + '预算核对记录无效。');
    const delta = Math.round(r.delta * 100);
    if (
      !Number.isFinite(r.delta) ||
      !Number.isSafeInteger(delta) ||
      delta / 100 !== r.delta ||
      (r.delta && r.currency !== p.contract.currency)
    )
      problems.push(label + '请按原签约币种填写正数金额，最多两位小数。');
    balance += delta;
    if (balance < 0 || !Number.isSafeInteger(balance))
      problems.push(label + '修订后合同金额不能为负或超出范围。');
  }
  return problems;
}

export function revisionWarning(p) {
  if (!Number.isFinite(p.contract?.amount) || !p.nodes?.effective) return '';
  if (!p.effectiveEvents?.length && p.effectiveActualMoney?.currency &&
      p.effectiveActualMoney.currency !== p.contract.currency)
    return '生效额与签约额币种不同，请核对原记录。';
  const net = p.effectiveEvents?.length
    ? p.effectiveEvents.reduce((s, r) => s + Math.round(r.amount * 100), 0)
    : Math.round((p.effectiveActualMoney?.amount ?? 0) * 100);
  const gap = net - Math.round(contractAt(p) * 100);
  return gap > 0
    ? '累计净生效额超过现行合同额 ' +
        (gap / 100).toFixed(2) +
        ' ' +
        p.contract.currency +
        '，请核对是否需办理生效撤销。原生效记录已保留。'
    : '';
}

// At monthly precision a booked amount can precede a reduction in the same month.
// Carry only the previously recorded positive entries, never a new increase.
export function priorEffectiveLimit(p, month, index, amount) {
  const existing = p.contractRevisions?.find(
    (r) => r.month === month && r.delta < 0 && r.priorEvents?.length
  );
  if (!existing) return 0;
  const entry = existing.priorEvents[index];
  if (!entry || entry.month !== month || entry.amount !== amount) return 0;
  return existing.priorEvents.slice(0, index + 1).reduce((s, r) => s + Math.round(r.amount * 100), 0);
}

// A mismatch asks for a review. It never changes an approved budget or blocks a signature.
export function budgetReview(p) {
  const change = p.contractRevisions?.findLast((r) => r.delta !== 0);
  if (!change) return null;
  const current = contractAt(p);
  const unit = p.contract.currency;
  const adjusted = p.financialAdjustments?.budget;
  const month = adjusted?.month || p.nodes.budget;
  const budget = adjusted ? adjusted.amount : p.reviews?.budget?.contractAmount;
  const currency = adjusted ? adjusted.currency : p.reviews?.budget?.contractCurrency;
  const label = adjusted ? '最新调整预算' : '原预算';
  const info = '现行合同额 ' + current.toFixed(2) + ' ' + unit + '。';
  if (!month && !adjusted && !p.reviews?.budget)
    return { pending: false, message: info + '尚无预算记录，办理预算时请核对修订后的合同额。' };
  let message;
  if (!Number.isFinite(budget) || !currency) message = info + '预算金额或币种待补，请核实审批记录。';
  else {
    message = info + label + ' ' + budget.toFixed(2) + ' ' + currency + '。';
    if (unit !== currency) message += '币种不同，请按审批口径人工核对。';
    else {
      const gap = Math.round(current * 100) - Math.round(budget * 100);
      if (!gap) return { pending: false, message: message + '金额一致。' };
      message +=
        '合同额比预算' +
        (gap > 0 ? '高' : '低') +
        ' ' +
        (Math.abs(gap) / 100).toFixed(2) +
        ' ' +
        currency +
        '，请核对是否需要调整预算。';
    }
  }
  const basis = JSON.stringify([
    change.id,
    change.month,
    change.delta,
    current,
    unit,
    month,
    budget,
    currency,
    !!adjusted
  ]);
  const review = change.budgetChecks?.findLast((r) => r.basis === basis && r.note?.trim());
  return {
    pending: !review,
    basis,
    id: change.id,
    month: change.month,
    message: review ? message + ' 已核对（' + review.month + '）：' + review.note : message
  };
}
