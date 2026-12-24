import { revisionIssues } from './revisions.mjs';
import { FIRST_ACTUAL_YEAR, isActualPeriod } from './catalog.mjs';
import {
  projectNodeOrder,
  deliveryNodes,
  chain,
  nowMonth,
  currencies,
  isMonth,
  nodeNames,
  batchDeliveryNodes,
  isDate
} from './catalog.mjs';
import {
  nodeRecorded,
  teamKeys,
  subcontractList,
  settlementProgress,
  precedesKnownDate,
  teamSkipped,
  defaultTeam
} from './project-state.mjs';
import {
  historyCovered,
  inactiveNode,
  pending,
  historicalTransferPending,
  historicalRecordPastTransfer
} from './workflow.mjs';
import { syncSubcontractSettlement } from './contracts.mjs';
import { correctedFinancialIssues, financialLabel, adjustmentRows } from './finance.mjs';
import {
  validateEffectivenessEvents,
  formatEffectivenessEvents,
  validSignedContract,
  readEffectivenessMoney
} from './operations.mjs';
import { lifecycleReview, readFinancialAmount } from './lifecycle.mjs';

export function rollbackNode(p) {
  const key =
    ['close', 'terminate'].find((key) => nodeRecorded(p, key)) ??
    projectNodeOrder.findLast(
      (key) =>
        !['filed', 'salesTeam'].includes(key) &&
        !inactiveNode(p, key) &&
        (nodeRecorded(p, key) || historyCovered(p, key))
    );
  return key && p.nodes[key] ? key : '';
}
export function rollbackProgress(project, key, reason = '') {
  if (!key || key !== rollbackNode(project))
    return { issues: ['节点状态已变化，或没有可退回的节点。请重新打开项目详情核对。'] };
  const nodes = { ...project.nodes };
  const record = { key, completed: nodes[key], month: nowMonth(), reason: reason.trim() };
  const updated = { ...project, nodes, nodeRollbacks: [...(project.nodeRollbacks ?? []), record] };
  delete nodes[key];
  if (project.reviews?.[key]) {
    record.review = project.reviews[key];
    updated.reviews = { ...project.reviews };
    delete updated.reviews[key];
  }
  if (project.financialAdjustments?.[key]) {
    record.financialAdjustment = project.financialAdjustments[key];
    updated.financialAdjustments = { ...project.financialAdjustments };
    delete updated.financialAdjustments[key];
  }
  if (teamKeys.includes(key) && project.teams?.[key]) {
    record.team = project.teams[key];
    updated.teams = { ...project.teams };
    delete updated.teams[key];
  }
  if (key === 'approved') {
    record.team = project.teams?.salesTeam;
    record.salesTeamMonth = nodes.salesTeam;
    delete nodes.salesTeam;
    updated.teams = { ...project.teams };
    delete updated.teams.salesTeam;
  }
  if (key === 'effective' && project.effectiveActualMoney) {
    record.effectiveActualMoney = project.effectiveActualMoney;
    delete updated.effectiveActualMoney;
  }
  if (key === 'effective' && project.effectiveEvents) {
    record.effectiveEvents = project.effectiveEvents;
    delete updated.effectiveEvents;
  }
  if (key === 'signed') {
    if(project.contractRevisions){
      record.contractRevisions=project.contractRevisions;
      delete updated.contractRevisions;
    }
    record.contract = project.contract;
    updated.contract = null;
  }
  if (key === 'settlement') {
    const contracts = subcontractList(project);
    if (contracts.length) {
      record.subcontracts = contracts;
      const latest = settlementProgress(project).month;
      updated.subcontracts = contracts.map((contract) => {
        if (!contract.settlement || contract.settlement.month !== latest) return contract;
        const { settlement, ...unsettled } = contract;
        return unsettled;
      });
    }
  }
  if (key === 'signed' || key === 'transfer') updated.workState = '';
  else if (project.workState === 'finished' && deliveryNodes.includes(key)) updated.workState = 'running';
  if (project.history) {
    const history = { ...project.history };
    if (history.furthest === key || (key === 'approved' && history.furthest === 'salesTeam')) {
      const earlier = chain
        .slice(0, chain.indexOf(key))
        .findLast(
          (node) => !inactiveNode(project, node) && (nodeRecorded(project, node) || historyCovered(project, node))
        );
      history.furthest = earlier ?? 'filed';
    }
    if (key === 'signed') history.signed = false;
    updated.history = history;
  }
  return { issues: [], project: syncSubcontractSettlement(updated) };
}
export function canUpdateApprovalAmount(project) {
  return (
    !inactiveNode(project, 'approved') &&
    (nodeRecorded(project, 'approved') || historyCovered(project, 'approved')) &&
    pending(project).includes('estimate')
  );
}
export const validApprovalAmount = ({ expectedAmount, expectedCurrency, expectedAmountUsd }) =>
  Number.isFinite(expectedAmount) &&
  expectedAmount >= 0.01 &&
  currencies.includes(expectedCurrency) &&
  (expectedCurrency === '美元'
    ? expectedAmountUsd === expectedAmount
    : expectedAmountUsd == null || (Number.isFinite(expectedAmountUsd) && expectedAmountUsd >= 0.01));
export function updateApprovalAmount(
  project,
  { amount, currency = '美元', usd, month, reference },
  today = nowMonth()
) {
  if (!canUpdateApprovalAmount(project)) return { issues: ['当前项目不能更新立项金额。'] };
  const record = project.reviews?.approved ?? {};
  const issues = [];
  const money = {
    expectedAmount: amount,
    expectedCurrency: currency,
    expectedAmountUsd: currency === '美元' ? amount : usd
  };
  if (!validApprovalAmount(money) || !Number.isFinite(money.expectedAmountUsd))
    issues.push('请填写有效的预计签约金额和币种，非美元金额须填写折合美元金额。');
  const earliest = record.amountApprovalMonth || project.nodes.approved || project.nodes.filed;
  if (!isActualPeriod(month, today) || (earliest && month < earliest))
    issues.push('OA 批准年月应在原立项或上次批准之后（可同月），且不得晚于当前月。');
  if (!reference?.trim()) issues.push('请填写已批准的 OA 立项单号或材料索引。');
  if (issues.length) return { issues };
  const previous = {
    amount: record.expectedAmountUsd,
    originalAmount: record.expectedAmount,
    originalCurrency: record.expectedCurrency,
    month: record.amountApprovalMonth || project.nodes.approved || '',
    reference: record.amountApprovalReference || record.reference || ''
  };
  const history = record.amountHistory ?? [];
  const approved = {
    ...record,
    ...money,
    amountApprovalMonth: month,
    amountApprovalReference: reference.trim(),
    amountHistory: Number.isFinite(previous.amount) ? [...history, previous] : history
  };
  return { issues, project: { ...project, reviews: { ...project.reviews, approved } } };
}
export const progressDateRules = [
  ['approved', 'filed'],
  ['estimate', 'approved'],
  ['signed', 'estimate'],
  ['effective', 'signed'],
  ['transfer', 'signed'],
  ['shipment', 'signed'],
  ['acceptance', 'shipment'],
  ['finalAcceptance', 'acceptance'],
  ['budget', 'signed'],
  ...['settlement', 'forecast', 'final', 'close'].map((key) => [key, 'transfer'])
];
function estimateAfterSigning(rows, signed) {
  return signed && rows.some(row => row.month && precedesKnownDate(signed, row.month))
    ? '概算调整不能晚于原合同签约年月。签约后合同变更或采购成本变化请核对预算。' : '';
}

// previous 为保存前状态，首次历史录入传 null，同次推进签约仍可登记签约前已批的概算调整。
export function validateFinancialAdjustments(project, draft, today = nowMonth(), previous = project) {
  const financialAdjustments = { ...project.financialAdjustments };
  const issues = [];
  for (const key of ['estimate', 'budget']) {
    if (!Object.hasOwn(draft, key)) continue;
    if (key === 'estimate' && previous && (nodeRecorded(previous, 'signed') || historyCovered(previous, 'signed'))) {
      issues.push('项目已签约，概算调整记录只读。请在预算板块办理后续调整。');
      continue;
    }
    const value = draft[key];
    if (value === null) {
      delete financialAdjustments[key];
      continue;
    }
    const records = [];
    for (const [index, row] of (Array.isArray(value) ? value : [value]).entries()) {
      const { month, currency, amount, profitRate } = row;
      const baseline = project.nodes[key];
      if (
        !baseline ||
        !isActualPeriod(month, today) ||
        precedesKnownDate(month, baseline) ||
        amount == null ||
        amount === '' ||
        !Number.isFinite(Number(amount)) ||
        Number(amount) < 0 ||
        !currencies.includes(currency) ||
        profitRate == null ||
        profitRate === '' ||
        !Number.isFinite(Number(profitRate))
      ) {
        issues.push(nodeNames[key] + '第 ' + (index + 1) + ' 次调整须填写有效的年月、金额、币种和毛利率，年月须在原审批与当前月份之间。');
        continue;
      }
      const usd = key === 'estimate' && currency !== '美元' && row.usd != null && row.usd !== '' ? Number(row.usd) : undefined;
      if (usd !== undefined && (!Number.isFinite(usd) || usd < 0)) issues.push('概算调整折合美元金额无效。');
      records.push({ month, amount: Number(amount), currency, profitRate: Number(profitRate), ...(usd !== undefined ? {usd} : {}) });
    }
    records.sort((a, b) => a.month.localeCompare(b.month));
    if (key === 'estimate' && records.length) {
      const conflict = estimateAfterSigning(records, project.nodes.signed);
      if (conflict) issues.push(conflict);
    }
    const latest = records.pop();
    if (latest) financialAdjustments[key] = records.length ? { ...latest, earlier: records } : latest;
    else if (Array.isArray(value) && !value.length) delete financialAdjustments[key];
  }
  return {
    issues,
    project: Object.keys(draft).length && !issues.length ? { ...project, financialAdjustments } : project
  };
}
export function canCorrectNode(p, key) {
  return (
    chain.includes(key) &&
    !inactiveNode(p, key) &&
    !teamSkipped(p, key) &&
    (nodeRecorded(p, key) || historyCovered(p, key) || (key === 'transfer' && historicalTransferPending(p))) &&
    !(key === 'settlement' && subcontractList(p).some((c) => !c.settlementExemption))
  );
}
// Date order is independent of mandatory prerequisites. Missing historical
// milestones do not hide a conflict between two recorded dates.
const orderedPairs = (...keys) =>
  keys.flatMap((later, i) => keys.slice(0, i).map(before => [later, before]));
const knownDateRules = [
  ...progressDateRules,
  ...orderedPairs('approved', 'estimate', 'signed', 'budget', 'forecast', 'final'),
  ...orderedPairs('signed', 'shipment', 'acceptance', 'finalAcceptance'),
  ['salesTeam', 'approved'],
  ['factoryAcceptance', 'signed'],
  ['settlement', 'budget'],
  ...['approved','salesTeam','estimate','signed','effective'].map(key => ['terminate', key]),
  ...[...chain, ...deliveryNodes].filter(key => !['terminate','close'].includes(key)).map(key => ['close', key])
];

export function nodeDateConflicts(previous, project) {
  const { nodes } = project;
  const changed = key => nodes[key] !== previous?.nodes?.[key];
  const issues = new Set();
  if (changed('signed')) {
    const conflict = estimateAfterSigning(adjustmentRows(project.financialAdjustments?.estimate), nodes.signed);
    if (conflict) issues.add(conflict);
  }
  const rules = [...knownDateRules, ...Object.keys(nodes).filter(k => k !== 'filed').map(k => [k,'filed'])];
  for (const [later,before] of rules) {
    if (!nodes[later] || !nodes[before] || !(changed(later) || changed(before))) continue;
    if (before === 'transfer' && later !== 'close' && historicalRecordPastTransfer(project)) continue;
    if (precedesKnownDate(nodes[later], nodes[before]))
      issues.add(nodeNames[later] + '不能早于' + nodeNames[before] + '。');
  }
  if (nodes.close && changed('close')) {
    const afterClose = month => month && precedesKnownDate(nodes.close, month);
    for (const [kind, rows] of Object.entries(project.deliveryActuals ?? {})) {
      if (rows.some(row => afterClose(row.month))) {
        const label = kind === 'receipts' ? '实际收汇' : nodeNames[batchDeliveryNodes[kind]];
        issues.add('履约关闭不能早于' + label + '记录。');
      }
    }
    for (const contract of subcontractList(project)) {
      if (afterClose(contract.month)) issues.add('履约关闭不能早于分包合同签约年月。');
      if (afterClose(contract.settlement?.month)) issues.add('履约关闭不能早于分包竣工结算年月。');
    }
  }
  return [...issues];
}
export function correctedDateIssues(previous, project, today = nowMonth()) {
  const issues = nodeDateConflicts(previous, project);
  const { nodes } = project;
  for (const [key, month] of Object.entries(nodes)) {
    if (!month || month === previous?.nodes?.[key]) continue;
    if (
      !isActualPeriod(month, today, Boolean(project.history))
    ) {
      issues.push(nodeNames[key] + `：请填写 ${FIRST_ACTUAL_YEAR} 年起且不晚于当前的有效完成时间。`);
      continue;
    }
    for (const [kind, rows] of Object.entries(project.deliveryActuals ?? {})) {
      const lower = key === 'filed' || (key === 'signed' && kind !== 'training');
      if (lower && rows.some(row => row.month && precedesKnownDate(row.month, month))) {
        issues.push(
          '所填时间与已有' + (kind === 'receipts' ? '实际收汇' : nodeNames[batchDeliveryNodes[kind]]) + '记录冲突。'
        );
      }
    }
    if ((key === 'budget' || key === 'filed') &&
        subcontractList(project).some(c => c.month && precedesKnownDate(c.month, month))) {
      issues.push('所填时间与已有分包签约记录冲突。');
    }
  }
  return [...new Set(issues)];
}
export function correctNodes(p, records, today = nowMonth()) {
  const issues = [];
  const nodes = { ...p.nodes };
  for (const [key, { month }] of Object.entries(records)) {
    if (!canCorrectNode(p, key)) issues.push('当前节点无可更正记录。');
    else if (month) nodes[key] = month;
    else if (p.nodes[key]) {
      if (key === 'transfer' && historicalRecordPastTransfer(p)) delete nodes[key];
      else issues.push(nodeNames[key] + '：请填写有效完成时间。');
    }
  }
  if (issues.length) return { issues };
  let project = { ...p, nodes };
  for (const [key, draft] of Object.entries(records)) {
    const result = applyNodeCorrection(project, key, draft, today);
    issues.push(...result.issues);
    if (result.project) project = result.project;
  }
  if (Object.hasOwn(records, 'transfer') && historicalRecordPastTransfer(project)) {
    const incomplete = (p.history.incomplete ?? []).filter((node) => node !== 'transfer');
    if (!nodes.transfer) incomplete.push('transfer');
    project.history = { ...p.history, incomplete };
  }
  const events =
    records.effective?.effectiveEvents ?? (p.effectiveEvents ? formatEffectivenessEvents(p.effectiveEvents) : '');
  if (p.effectiveEvents?.length && !events) issues.push('请保留至少一笔生效明细；取消生效节点可使用退回功能。');
  if (events || p.effectiveEvents) {
    const result = validateEffectivenessEvents(project, events, today);
    issues.push(...result.issues);
    project.effectiveEvents = result.rows;
    if (result.rows.length) delete project.effectiveActualMoney;
  }
  issues.push(...revisionIssues(project,today), ...correctedDateIssues(p, project, today), ...correctedFinancialIssues(p, project));
  return issues.length ? { issues } : { issues, project };
}
export function correctNode(p, key, month, draft = {}, today = nowMonth()) {
  return correctNodes(p, { [key]: { ...draft, month } }, today);
}
function applyNodeCorrection(p, key, draft, today) {
  const issues = [];
  let project = p;
  if (draft.review) {
    const previous = p.reviews?.[key] ?? {};
    let review = { ...previous, ...draft.review };
    if (['estimate', 'budget'].includes(key)) {
      const { contractAmount, contractCurrency, contractAmountUsd, ...details } = review;
      const result = readFinancialAmount(key, { contractAmount, contractCurrency, contractAmountUsd }, previous, {
        required: Number.isFinite(previous.contractAmount)
      });
      review = { ...result.record, ...details };
      issues.push(...result.issues.map(([label, message]) => financialLabel(nodeNames[key], label) + '：' + message));
    }
    for (const [name, label, values] of lifecycleReview(p, key).fields) {
      const value = review[name];
      if (
        value === previous[name] ||
        ((value === '' || value == null) && (previous[name] === '' || previous[name] == null))
      )
        continue;
      if (
        Array.isArray(values)
          ? !values.includes(value)
          : values
            ? !Number.isFinite(value) || (values.min != null && value < values.min)
            : value !== '已确认'
      )
        issues.push('请填写有效的「' + label + '」。');
    }
    if (key === 'approved') {
      if (review.tender && !isDate(review.bidDeadline)) issues.push('投标项目须填写有效的截标日期。');
      if (review.tender === false) review.bidDeadline = '';
      if (draft.hasApprovalMoney && !validApprovalAmount(review))
        issues.push('请填写有效的预计签约金额和币种，并核对已填写的折合美元金额。');
      if (
        Object.hasOwn(draft.review, 'amountApprovalMonth') &&
        (!isMonth(review.amountApprovalMonth) ||
          review.amountApprovalMonth > today ||
          !review.amountApprovalReference)
      )
        issues.push('请填写有效的 OA 批准年月及立项单号或材料索引。');
    }
    if (
      key === 'close' &&
      review.finalDone !== previous.finalDone &&
      ((review.finalDone === '否' && !review.completion?.startsWith('与业主、分包等责任方已签署')) ||
        (review.finalDone === '是' && !nodeRecorded(p, 'final') && !historyCovered(p, 'final')))
    )
      issues.push('请先完成决算，再办理履约关闭。');
    project = { ...project, reviews: { ...p.reviews, [key]: review } };
  }
  if (key === 'signed' && Object.hasOwn(draft, 'contract')) {
    if ((draft.contract || p.contract) && !validSignedContract(draft.contract))
      issues.push('请填写有效的实际签约金额及币种，非美元合同须填写约合美元金额。');
    else project = { ...project, contract: draft.contract };
  }
  if (key === 'effective' && draft.effectiveMoney)
    project = {
      ...project,
      effectiveActualMoney: readEffectivenessMoney(draft.effectiveMoney, '实际生效金额', issues)
    };
  if (draft.teamReason !== undefined) {
    const salesTeam = defaultTeam(p, 'salesTeam');
    if (salesTeam.status === 'skipped' && draft.teamReason.trim())
      project = { ...project, teams: { ...p.teams, salesTeam: { ...salesTeam, reason: draft.teamReason.trim() } } };
    else if (salesTeam.status === 'skipped') issues.push('请填写推销项目组不成立原因。');
  }
  return issues.length ? { issues } : { issues, project };
}
