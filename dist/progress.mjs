import { contractAt, revisionIssues } from './revisions.mjs';
import { isActualPeriod } from './catalog.mjs';
import { signingIssues, importedAfterEstimate, financialLabel, estimateExceedsApproval } from './finance.mjs';
import { lifecycleReview, validateReview, readFinancialAmount } from './lifecycle.mjs';
import { nodeNames, chain, batchDeliveryNodes, nowMonth, isDate } from './catalog.mjs';
import { validateDeliveryActuals } from './delivery.mjs';
import { teamKeys, defaultTeam, teamSkipped, nodeRecorded, precedesKnownDate } from './project-state.mjs';
import { syncSubcontractSettlement, updateSubcontracts } from './contracts.mjs';
import { validateTeam, validateMemberRoster } from './teams.mjs';
import {
  milestones,
  historicalTransferPending,
  historyCovered,
  closed,
  inactiveNode,
  pending,
  planErrors
} from './workflow.mjs';
import {
  validSignedContract,
  validateEffectivenessEvents,
  formatEffectivenessEvents,
  readEffectivenessMoney
} from './operations.mjs';
import { validApprovalAmount, progressDateRules, nodeDateConflicts } from './corrections.mjs';

export function applyProgress(project, changes, plan, contract, today = nowMonth(), additions = {}) {
  const keys = Object.keys(changes);
  const approvalLevel = keys.includes('approved') ? (additions.approvalLevel ?? project.level) : project.level;
  const proposed = { ...project, level: approvalLevel };
  const valid = new Set(pending(proposed));
  const { issues, contracts } = updateSubcontracts(project, additions.contracts, additions.settlements, today);
  const teams = { ...project.teams };
  const reviews = { ...project.reviews };
  const rosterChanges = additions.teams ?? {};
  const nodes = { ...project.nodes, ...changes };
  const changedBatches = Object.fromEntries(
    Object.entries(batchDeliveryNodes)
      .filter(([kind, key]) => keys.includes(key) && project.deliveryActuals?.[kind]?.length)
      .map(([kind]) => [kind, project.deliveryActuals[kind]])
  );
  issues.push(...validateDeliveryActuals(changedBatches, { nodes }, today).issues);
  const has = (key) => Boolean(nodes[key]) || nodeRecorded(project, key) || historyCovered(project, key);
  const requireBefore = (later, before) => {
    if (inactiveNode(project, before)) return;
    if (before === 'transfer' && !nodes.transfer && historicalTransferPending(project)) return;
    if (!has(before) || (nodes[before] && precedesKnownDate(nodes[later], nodes[before])))
      issues.push(nodeNames[later] + '须在' + nodeNames[before] + '达成后记录，同月可以。');
  };
  if (closed(project)) issues.push('项目已归档。');
  for (const key of [...keys].sort((a, b) => chain.indexOf(a) - chain.indexOf(b))) {
    const month = changes[key];
    if (!valid.has(key) && !(teamSkipped(project, key) && rosterChanges[key])) {
      issues.push((nodeNames[key] ?? key) + '当前不可推进。');
    }
    if (teamKeys.includes(key)) {
      const record = rosterChanges[key];
      if (key === 'salesTeam') issues.push('请在立项时登记推销项目组。');
      else if (record?.status !== 'established') issues.push(nodeNames[key] + '请先录入成员名单。');
      else {
        issues.push(...validateTeam(proposed, key, record));
        teams[key] = {
          ...record,
          ...(key === 'deliveryTeam'
            ? { baseline: defaultTeam({ ...project, teams }, 'salesTeam').members ?? [] }
            : {})
        };
      }
    }
    if (
      key === 'settlement' &&
      (!contracts.some((c) => !c.settlementExemption) ||
        contracts.some((c) => !c.settlementExemption && (!c.settlement || c.settlement.month > month)))
    ) {
      issues.push('请逐份完成分包合同结算后，再确认项目竣工结算。');
    }
    if (!isActualPeriod(month, today) || (nodes.filed && month < nodes.filed))
      issues.push((nodeNames[key] ?? key) + '须填写备案月到当前月之间的有效完成月份。');
    if (lifecycleReview(project, key)) {
      const draft = additions.reviews?.[key] ?? {};
      let record = { ...reviews[key], ...draft };
      if (key === 'estimate' || key === 'budget') {
        const financial = readFinancialAmount(key, record, record, {
          required: true
        });
        record = financial.record;
        issues.push(
          ...financial.issues.map(([label, message]) => financialLabel(nodeNames[key], label) + '：' + message)
        );
      }
      validateReview(proposed, key, record, (before) => requireBefore(key, before), issues);
      reviews[key] = record;
    }
    if (key === 'approved') {
      const approval = reviews.approved ?? {};
      if (project.level === '小额纯贸易' || !['重点项目', '一般项目'].includes(approvalLevel))
        issues.push('请选择重点项目或一般项目。小额纯贸易项目无须立项。');
      if (!validApprovalAmount(approval) || !Number.isFinite(approval.expectedAmountUsd))
        issues.push('请填写有效的预计签约金额和币种，非美元金额须填写折合美元金额。');
      if (typeof approval.tender !== 'boolean') issues.push('请选择是否为投标项目。');
      if (approval.tender && !isDate(approval.bidDeadline)) issues.push('投标项目须填写有效的截标日期。');
      if (!approval.tender) approval.bidDeadline = '';
      if (approvalLevel === '重点项目') {
        delete approval.marketingMembers;
        const team = rosterChanges.salesTeam;
        if (team?.status === 'established' || team?.status === 'skipped') {
          issues.push(
            ...validateTeam({ ...proposed, nodes: { ...project.nodes, salesTeam: undefined } }, 'salesTeam', team)
          );
          teams.salesTeam = team;
          delete nodes.salesTeam;
          if (team.status === 'established') nodes.salesTeam = project.nodes.salesTeam || month;
        } else issues.push('请选择是否成立推销项目组。');
      } else if (approvalLevel === '一般项目') {
        approval.marketingMembers = additions.marketingMembers ?? [];
        issues.push(
          ...validateMemberRoster(approval.marketingMembers).map((issue) => '项目营销主要成员名单：' + issue)
        );
      }
    }
  }
  if (keys.includes('estimate') && !inactiveNode(project, 'approved') && !importedAfterEstimate(project)) {
    if (!Number.isFinite(reviews.approved?.expectedAmountUsd) || reviews.approved.expectedAmountUsd <= 0) {
      issues.push('请先填写立项预计签约金额及美元口径，再推进概算。');
    } else if (estimateExceedsApproval(reviews.approved, reviews.estimate)) {
      issues.push(
        '概算对外签约金额较立项预计签约金额上下浮动超过 20%。请提醒地区部重新发起 OA 立项审批，批准后在项目详情更新立项金额，再推进概算。'
      );
    }
  }
  if (keys.includes('budget')) {
    const estimateRate = reviews.estimate?.profitRate;
    const budget = reviews.budget;
    if (
      Number.isFinite(estimateRate) &&
      Number.isFinite(budget.profitRate) &&
      budget.profitRate < estimateRate &&
      !(typeof budget.profitRateReason === 'string' && budget.profitRateReason.trim())
    ) {
      issues.push(
        '预算毛利率（' + budget.profitRate + '%）低于概算毛利率（' + estimateRate + '%），请填写差异原因。'
      );
    }
  }
  if (
    additions.contracts?.some(
      (contract) => (!has('budget') && !project.nodes.domestic) || (nodes.budget && contract.month < nodes.budget)
    )
  ) {
    issues.push('新增分包合同的签约年月不得早于预算达成年月。请先登记预算节点。');
  }
  for (const [later, before] of progressDateRules) if (later in changes) requireBefore(later, before);
  const outstanding = (month) =>
    contracts.some((c) => !c.settlementExemption && (!c.settlement || c.settlement.month > month));
  if ('close' in changes && reviews.close?.completion?.startsWith('合同工作完成') && outstanding(nodes.close)) {
    issues.push('履约关闭前，请完成各应结分包合同的竣工结算。');
  }
  if (has('transfer') && has('terminate')) issues.push('营销关闭（转执行）与营销关闭（终止）只能选择一项。');
  if (nodes.terminate && nodes.effective && precedesKnownDate(nodes.terminate, nodes.effective))
    issues.push('终止年月不能早于首次生效年月。');
  if (has('terminate') && has('signed') && nodes.terminate < nodes.signed)
    issues.push('终止月份不能早于已记录的签约月份。');
  if (keys.includes('approved')) issues.push(...planErrors(project, plan));
  const revisions = additions.contractRevisions ?? project.contractRevisions;
  const revised = { ...project, nodes, contract: keys.includes('signed') ? contract : project.contract,
    ...(revisions ? {contractRevisions:revisions} : {}) };
  issues.push(...revisionIssues(revised,today));
  let effectiveActualMoney = project.effectiveActualMoney;
  if (keys.includes('effective') && additions.effectiveActualMoney) {
    effectiveActualMoney = readEffectivenessMoney(additions.effectiveActualMoney, '实际生效金额', issues);
    const signedContract = keys.includes('signed') ? contract : project.contract;
    if (
      !additions.effectiveEvents &&
      effectiveActualMoney &&
      signedContract &&
      (effectiveActualMoney.currency !== signedContract.currency ||
        effectiveActualMoney.amount !== (revisions?.length ? contractAt(revised,nodes.effective) : signedContract.amount))
    )
      issues.push('部分生效请逐笔填写生效明细；单次全额生效的金额和币种须与签约一致。');
    if (!additions.effectiveEvents && !effectiveActualMoney) issues.push('请登记全额生效金额或填写部分生效明细。');
  }
  if (keys.includes('signed') && !validSignedContract(contract)) {
    issues.push('签约时请填写有效的实际金额和币种，非美元合同须填写约合美元金额。');
  }
  let effectiveEvents = project.effectiveEvents;
  const eventSource =
    additions.effectiveEvents ?? (effectiveEvents ? formatEffectivenessEvents(effectiveEvents) : '');
  if (effectiveEvents?.length && !eventSource) issues.push('请保留至少一笔生效明细。');
  if (eventSource || effectiveEvents) {
    const result = validateEffectivenessEvents(
      revised,
      eventSource,
      today
    );
    issues.push(...result.issues);
    effectiveEvents = result.rows;
    if (effectiveEvents.length) effectiveActualMoney = undefined;
  }
  if (issues.length) return { issues };
  const nextPlan = { ...project.plan };
  let history = project.history;
  if (keys.includes('transfer') && history?.incomplete?.includes('transfer')) {
    history = { ...history, incomplete: history.incomplete.filter((node) => node !== 'transfer') };
  }
  if (keys.includes('approved')) {
    for (const key of milestones) {
      if (plan[key]) nextPlan[key] = plan[key];
      else {
        delete nextPlan[key];
        if (history) {
          const expectedMonths = { ...history.expectedMonths };
          delete expectedMonths[key];
          history = { ...history, expectedMonths, ...(history.next === key ? { nextDate: '' } : {}) };
        }
      }
    }
  }
  const updated = syncSubcontractSettlement({
      ...project,
      ...(revisions ? {contractRevisions:revisions} : {}),
      level: approvalLevel,
      nodes,
      teams,
      reviews,
      subcontracts: contracts,
      plan: nextPlan,
      ...(history ? { history } : {}),
      ...(effectiveEvents ? { effectiveEvents } : {}),
      ...(effectiveActualMoney || Object.hasOwn(project, 'effectiveActualMoney') ? { effectiveActualMoney } : {}),
      contract: keys.includes('signed') ? contract : project.contract
  });
  if (keys.includes('signed')) issues.push(...signingIssues(project, updated, additions.estimateAdjustments));
  issues.push(...nodeDateConflicts(project, updated));
  return issues.length ? { issues } : { issues, project: updated };
}
