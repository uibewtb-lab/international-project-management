import { contractAt, priorEffectiveLimit } from './revisions.mjs';
import { FIRST_TREND_YEAR, isActualPeriod } from './catalog.mjs';
import { currencies, isBusinessDepartment, nowMonth, isMonth, isDate } from './catalog.mjs';
import { nodeRecorded, precedesKnownDate } from './project-state.mjs';

export const validSignedContract = (contract) =>
  Boolean(
    contract &&
    currencies.includes(contract.currency) &&
    Number.isFinite(contract.amount) &&
    contract.amount >= 0 &&
    ((contract.currency === '美元' && contract.usd == null) || (Number.isFinite(contract.usd) && contract.usd >= 0))
  );
export function signedAmountUSD(p) {
  if (!nodeRecorded(p, 'signed')) return 0;
  const contract = p.contract;
  if (
    !contract ||
    !currencies.includes(contract.currency) ||
    !Number.isFinite(contract.amount) ||
    contract.amount < 0
  )
    return null;
  const usd = contract.currency === '美元' ? contract.amount : contract.usd;
  return Number.isFinite(usd) && usd >= 0 ? usd : null;
}
export function signedTotals(projects) {
  const totals = { 美元: 0, 欧元: 0, 人民币: 0 };
  let signedUSD = 0,
    pendingUSD = 0;
  for (const p of projects) {
    if (!isBusinessDepartment(p.department) || p.sample || !nodeRecorded(p, 'signed')) continue;
    const contract = p.contract;
    if (
      contract &&
      currencies.includes(contract.currency) &&
      Number.isFinite(contract.amount) &&
      contract.amount >= 0
    )
      totals[contract.currency] += contract.amount;
    const usd = signedAmountUSD(p);
    if (usd === null) pendingUSD++;
    else signedUSD += usd;
  }
  return { totals, signedUSD, pendingUSD };
}
export function annualSignedTotals(projects, currentYear = Number(nowMonth().slice(0, 4))) {
  const firstYear = FIRST_TREND_YEAR;
  const years = Array.from({ length: Math.max(0, currentYear - firstYear + 1) }, (_, index) => ({
    year: firstYear + index,
    amount: 0,
    pending: 0
  }));
  let missingYear = 0;
  for (const project of projects) {
    if (!isBusinessDepartment(project.department) || project.sample || !nodeRecorded(project, 'signed')) continue;
    const date = project.nodes.signed ?? '';
    if (!/^20\d{2}$/.test(date) && !isMonth(date) && !isDate(date)) {
      missingYear++;
      continue;
    }
    const annual = years[Number(date.slice(0, 4)) - firstYear];
    if (!annual) continue;
    const amount = signedAmountUSD(project);
    if (amount === null) annual.pending++;
    else annual.amount += amount;
  }
  return { years, missingYear };
}
export function effectivenessRows(project) {
  return project.effectiveEvents?.length
    ? project.effectiveEvents
    : project.nodes.effective && project.effectiveActualMoney
      ? [{ month: project.nodes.effective, amount: project.effectiveActualMoney.amount, ...(project.effectiveActualMoney.usd != null ? {usd:project.effectiveActualMoney.usd} : {}) }]
      : [];
}
function effectivenessAmount(raw) {
  if (typeof raw === 'number') return raw;
  const text = String(raw ?? '').trim();
  if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?|\.\d{1,2})$/.test(text)) return NaN;
  return Number(text.replaceAll(',', ''));
}
export function validateEffectivenessEvents(project, source, today = nowMonth()) {
  const issues = [];
  const rows = source
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line, index) => {
      const [month, kind, value, usd, ...extra] = line.split(/[|｜]/).map((part) => part.trim());
      const amount = effectivenessAmount(value);
      if (
        extra.length ||
        !isActualPeriod(month, today) ||
        !['生效', '撤销'].includes(kind) ||
        !Number.isFinite(amount) ||
        amount <= 0 ||
        !Number.isSafeInteger(Math.round(amount * 100)) ||
        Math.abs(amount - Math.round(amount * 100) / 100) > 1e-8
      ) {
        issues.push('生效明细第 ' + (index + 1) + ' 行须填写有效的年月、类型和金额（最多两位小数）。');
      }
      const { effective, signed, terminate, close } = project.nodes;
      if (
        !effective ||
        precedesKnownDate(month, effective) ||
        (signed && precedesKnownDate(month, signed)) ||
        ((terminate || close) && precedesKnownDate(terminate || close, month))
      ) {
        issues.push('生效明细第 ' + (index + 1) + ' 行须在首次生效至项目关闭期间。');
      }
      return { month, amount: kind === '撤销' ? -amount : amount,
        ...actualUsd(usd, project.contract?.currency, '生效明细第 ' + (index + 1) + ' 行', issues) };
    })
    .sort((a, b) => a.month.localeCompare(b.month));
  if (rows.length && !validSignedContract(project.contract)) issues.push('请先补齐实际签约金额及币种。');
  if (
    rows.length &&
    project.effectiveActualMoney &&
    project.effectiveActualMoney.currency !== project.contract?.currency
  )
    issues.push('原生效金额币种与签约币种不一致，请先核对。');
  const firstPositive = rows.find((row) => row.amount > 0);
  const effectivePeriod = project.nodes.effective?.slice(0, 7);
  if (rows.length && (!firstPositive || !effectivePeriod || firstPositive.month.slice(0, effectivePeriod.length) !== effectivePeriod))
    issues.push('首笔生效的年月须与上方登记的首次生效年月一致。');
  let balance = 0;
  for (const [index,{ amount, month }] of rows.entries()) {
    balance += Math.round(amount * 100);
    if (balance < 0 || (amount > 0 && balance > Math.max(Math.round(contractAt(project,month) * 100), priorEffectiveLimit(project,month,index,amount)))) {
      issues.push('逐笔累计生效净额须介于零和实际签约金额之间。' + (project.contractRevisions?.length?'调增部分须在修订协议签署当月或之后生效。':''));
      break;
    }
  }
  return { issues, rows };
}
export const formatEffectivenessEvents = (rows) =>
  rows.map(({ month, amount, usd }) => [month, amount < 0 ? '撤销' : '生效', Math.abs(amount), ...(usd == null ? [] : [usd])].join(' | ')).join('\n');
export function annualActualTotals(projects, metric, currentYear = Number(nowMonth().slice(0, 4))) {
  const firstYear = FIRST_TREND_YEAR;
  const years = Array.from({ length: Math.max(0, currentYear - firstYear + 1) }, (_, index) => ({
    year: firstYear + index,
    totals: {}, usd: 0, missingUsd: 0,
    pending: 0
  }));
  let missingYear = 0;
  for (const project of projects) {
    if (!isBusinessDepartment(project.department) || project.sample) continue;
    const entries =
      metric === 'effective'
        ? project.effectiveEvents?.length
          ? project.effectiveEvents.map((row) => ({ ...row, currency: project.contract?.currency }))
          : nodeRecorded(project, 'effective')
            ? [{ ...project.effectiveActualMoney, month: project.nodes.effective }]
            : []
        : nodeRecorded(project, 'signed')
          ? (project.deliveryActuals?.receipts ?? [])
          : [];
    for (const { month = '', amount, currency, usd } of entries) {
      if (!/^20[0-9]{2}$/.test(month) && !isMonth(month) && !isDate(month)) {
        missingYear++;
        continue;
      }
      const annual = years[Number(month.slice(0, 4)) - firstYear];
      if (!annual) continue;
      if (!currencies.includes(currency) || !Number.isFinite(amount) || (amount < 0 && metric !== 'effective'))
        annual.pending++;
      else {
        annual.totals[currency] = (annual.totals[currency] ?? 0) + amount;
        const converted = currency === '美元' ? amount :
          Number.isFinite(usd) && usd > 0 ? Math.sign(amount) * usd : null;
        if (converted === null) annual.missingUsd++;
        else annual.usd = (Math.round(annual.usd * 100) + Math.round(converted * 100)) / 100;
      }
    }
  }
  return { years, missingYear };
}
export function actualUsd(raw, currency, label, issues) {
  if (currency === '美元' || raw == null || (typeof raw === 'string' && !raw.trim())) return {};
  const usd = effectivenessAmount(raw);
  if (!currencies.includes(currency) || !(usd > 0) ||
      !Number.isSafeInteger(Math.round(usd * 100)) || Math.round(usd * 100) / 100 !== usd)
    issues.push(label + '的折合美元金额仅适用于非美元业务，须为正数且最多两位小数。');
  return { usd };
}
export function readEffectivenessMoney({ amount, currency, usd }, label, issues) {
  if (amount === '' && !currency && !usd) return undefined;
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) issues.push(label + '须填写大于 0 的数字。');
  if (!currencies.includes(currency)) issues.push('填写' + label + '时，请选择币种。');
  return { amount: value, currency, ...actualUsd(usd,currency,label,issues) };
}
