import { signingRows, activeEvents } from './external.mjs';
import { FIRST_TREND_YEAR, isActualPeriod } from './catalog.mjs';
import { currencies, isBusinessDepartment, nowMonth, isMonth, isDate } from './catalog.mjs';
import { nodeRecorded } from './project-state.mjs';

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
  if(p.external)return signingRows(p).reduce((n,r)=>n+signedAmountUSD(r),0);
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
  for (const p of projects.flatMap(signingRows)) {
    if (!isBusinessDepartment(p.department) || !nodeRecorded(p, 'signed')) continue;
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
  for (const project of projects.flatMap(signingRows)) {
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
      ? [{ month: project.nodes.effective, amount: project.effectiveActualMoney.amount }]
      : [];
}
export function validateEffectivenessEvents(project, source, today = nowMonth()) {
  const issues = [];
  const rows = source
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line, index) => {
      const [month, kind, value, ...extra] = line.split(/[|｜]/).map((part) => part.trim());
      const amount = Number(value?.replaceAll(',', ''));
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
        month < effective.slice(0, 7) ||
        (signed && month < signed.slice(0, 7)) ||
        ((terminate || close) && month > (terminate || close).slice(0, 7))
      ) {
        issues.push('生效明细第 ' + (index + 1) + ' 行须在首次生效至项目关闭期间。');
      }
      return { month, amount: kind === '撤销' ? -amount : amount };
    })
    .sort((a, b) => a.month.localeCompare(b.month));
  if (rows.length && !validSignedContract(project.contract)) issues.push('请先补齐实际签约金额及币种。');
  if (
    rows.length &&
    project.effectiveActualMoney &&
    project.effectiveActualMoney.currency !== project.contract?.currency
  )
    issues.push('原生效金额币种与签约币种不一致，请先核对。');
  if (rows.length && rows.find((row) => row.amount > 0)?.month !== project.nodes.effective?.slice(0, 7))
    issues.push('首笔生效的年月须与上方登记的首次生效年月一致。');
  let balance = 0;
  for (const { amount } of rows) {
    balance += Math.round(amount * 100);
    if (balance < 0 || balance > Math.round((project.contract?.amount ?? 0) * 100)) {
      issues.push('逐笔累计生效净额须介于零和实际签约金额之间。');
      break;
    }
  }
  return { issues, rows };
}
export const formatEffectivenessEvents = (rows) =>
  rows.map(({ month, amount }) => [month, amount < 0 ? '撤销' : '生效', Math.abs(amount)].join(' | ')).join('\n');
export function annualActualTotals(projects, metric, currentYear = Number(nowMonth().slice(0, 4))) {
  const firstYear = FIRST_TREND_YEAR;
  const years = Array.from({ length: Math.max(0, currentYear - firstYear + 1) }, (_, index) => ({
    year: firstYear + index,
    totals: {},
    pending: 0
  }));
  let missingYear = 0;
  for (const project of projects) {
    if (!isBusinessDepartment(project.department) || project.sample) continue;
    const entries =
      metric === 'effective'
        ? project.effectiveEvents?.length
          ? project.effectiveEvents.map((row) => ({ ...row, currency: project.contract?.currency }))
          : nodeRecorded(project, 'effective') && (!project.external || project.effectiveActualMoney)
            ? [{ ...project.effectiveActualMoney, month: project.nodes.effective }]
            : []
        : nodeRecorded(project, 'signed')
          ? (project.deliveryActuals?.receipts ?? [])
          : [];
    const contractEntries=(project.external?.contracts||[]).flatMap(c=>activeEvents(c)
      .filter(e=>!e.plan&&e.step===(metric==='effective'?'生效':'收汇'))
      .map(e=>({month:e.date,amount:e.amount,currency:c.currency,external:true})));
    for (const { month = '', amount, currency, external } of [...entries,...contractEntries]) {
      if (!/^20[0-9]{2}$/.test(month) && !isMonth(month) && !isDate(month)) {
        missingYear++;
        continue;
      }
      const annual = years[Number(month.slice(0, 4)) - firstYear];
      if (!annual) continue;
      if (!currencies.includes(currency) || !Number.isFinite(amount) || (amount < 0 && metric !== 'effective' && !external))
        annual.pending++;
      else annual.totals[currency] = (annual.totals[currency] ?? 0) + amount;
    }
  }
  return { years, missingYear };
}
export function readEffectivenessMoney({ amount, currency }, label, issues) {
  if (amount === '' && !currency) return undefined;
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) issues.push(label + '须填写大于 0 的数字。');
  if (!currencies.includes(currency)) issues.push('填写' + label + '时，请选择币种。');
  return { amount: value, currency };
}
