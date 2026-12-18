import { isActualPeriod } from './catalog.mjs';
import { subcontractList, settlementProgress, normalizeName, precedesKnownDate } from './project-state.mjs';
import { execution, closed } from './workflow.mjs';
import { currencies, nowMonth, isDate } from './catalog.mjs';

export function syncSubcontractSettlement(p) {
  const { month } = settlementProgress(p);
  if (!subcontractList(p).length || (closed(p) && (!month || p.nodes.settlement)) || !execution(p)) return p;
  if ((p.nodes.settlement ?? '') === month) return p;
  const nodes = { ...p.nodes };
  if (month) nodes.settlement = month;
  else delete nodes.settlement;
  return { ...p, nodes };
}
export function updateSubcontracts(p, added = [], settlements = [], today = nowMonth(), historical = false) {
  const issues = [];
  const contracts = [...subcontractList(p)];
  for (const contract of added) {
    if (
      !contract.vendor ||
      !contract.title ||
      !contract.content ||
      !contract.status ||
      !currencies.includes(contract.currency) ||
      !Number.isFinite(contract.amount) ||
      contract.amount < 0 ||
      !isActualPeriod(contract.month, today) ||
      (p.nodes.filed && contract.month < p.nodes.filed)
    ) {
      issues.push('请完整填写分包商、合同信息、金额及有效的签约年月。');
      continue;
    }
    if (p.nodes.close && precedesKnownDate(p.nodes.close, contract.month)) {
      issues.push('分包合同签约年月不能晚于已登记的履约关闭时间。');
      continue;
    }
    if (contract.settlementMode === 'exempt' && !contract.settlementExemption) {
      issues.push('免办竣工结算须注明对应制度依据：' + contract.title);
      continue;
    }
    const vendor =
      contracts.find((c) => normalizeName(c.vendor) === normalizeName(contract.vendor))?.vendor ?? contract.vendor;
    if (
      contracts.some(
        (c) =>
          c.id === contract.id ||
          (normalizeName(c.vendor) === normalizeName(vendor) &&
            normalizeName(c.title) === normalizeName(contract.title))
      )
    ) {
      issues.push('该分包商已有同名或同编号合同：' + contract.title);
      continue;
    }
    contracts.push({ ...contract, vendor });
  }
  for (const { id, settlement } of settlements) {
    const index = contracts.findIndex((c) => c.id === id);
    if (index < 0 || contracts[index].settlement || contracts[index].settlementExemption) {
      issues.push('请选择本项目尚未结算的合同。');
      continue;
    }
    const contract = contracts[index];
    if (!historical && !settlement.conditionsConfirmed) {
      issues.push('请核验合同结算条件并确认审批已完成：' + contract.title);
      continue;
    }
    const settlementCurrency = settlement.currency ?? contract.currency;
    if (
      !isDate(settlement.accepted) ||
      !isActualPeriod(settlement.month, today) ||
      settlement.accepted.slice(0, 7) < contract.month ||
      settlement.accepted.slice(0, 7) > settlement.month ||
      !currencies.includes(settlementCurrency) ||
      !Number.isFinite(settlement.amount) ||
      settlement.amount < 0 ||
      !Number.isFinite(settlement.balance) ||
      settlement.balance < 0 ||
      settlement.balance > settlement.amount
    ) {
      issues.push('请填写有效的验收日期、结算年月、结算币种、结算金额和尾款金额。');
      continue;
    }
    if (p.nodes.close && precedesKnownDate(p.nodes.close, settlement.month)) {
      issues.push('结算年月不能晚于已登记的履约关闭时间。');
      continue;
    }
    contracts[index] = { ...contract, settlement: { ...settlement, currency: settlementCurrency } };
  }
  return { issues, contracts };
}
export function correctSubcontract(p, id, draft, isSettlement, today = nowMonth()) {
  const rows = subcontractList(p);
  const original = rows.find((c) => c.id === id);
  if (!original || !draft || (isSettlement && !original.settlement)) return { issues: ['找不到需更正的分包记录。'] };
  if (!isSettlement && original.settlement && draft.settlementExemption)
    return { issues: ['已结算合同须保留结算适用性。'] };
  if (
    !isSettlement &&
    p.nodes.budget &&
    precedesKnownDate(draft.month, p.nodes.budget) &&
    draft.month !== original.month
  )
    return { issues: ['分包合同签约年月不得早于预算完成年月。'] };
  const remaining = rows.filter((c) => c.id !== id);
  const contract = isSettlement ? original : { ...original, ...draft, id };
  const settlement = isSettlement
    ? { ...original.settlement, ...draft }
    : (draft.settlement ?? (original.settlement ? { ...original.settlement, currency: original.settlement.currency ?? original.currency } : undefined));
  const { settlement: removed, ...withoutSettlement } = contract;
  const base = { ...p, subcontracts: remaining };
  const added = isSettlement ? { ...base, subcontracts: [...remaining, withoutSettlement] } : base;
  const { issues, contracts } = updateSubcontracts(
    added,
    isSettlement ? [] : [withoutSettlement],
    settlement ? [{ id, settlement }] : [],
    today,
    true
  );
  const corrected = contracts.find((c) => c.id === id);
  if (issues.length) return { issues };
  const project = { ...p, subcontracts: rows.map((c) => (c.id === id ? corrected : c)) };
  const month = settlementProgress(project).month;
  if (p.nodes.settlement && month) project.nodes = { ...p.nodes, settlement: month };
  return { issues, project: syncSubcontractSettlement(project) };
}
