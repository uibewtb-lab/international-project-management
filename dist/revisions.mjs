import { isActualPeriod, nowMonth, currencies } from './catalog.mjs';
import { precedesKnownDate } from './project-state.mjs';

// The original signature remains the basis for annual signing statistics.
export function contractAt(p, month = '9999-12') {
  let cents = Math.round((p.contract?.amount ?? 0) * 100);
  for (const r of p.contractRevisions ?? []) {
    if (r.month <= month) cents += Math.round(r.delta * 100);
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
  if (!p.contractRevisions?.length) return '';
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
