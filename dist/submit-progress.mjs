import { readRevisions } from './ui-revisions.mjs';
import {
  nowMonth,
  nodeRecorded,
  isMonth,
  receiptAllocationIssues,
  closed,
  teamKeys,
  applyProgress,
  pending,
  deliveryPlanRows,
  startedAfterFiling,
  validateDeliveryActuals
} from './model.mjs';
import { val, moneyValue } from './ui-fields.mjs';
import { adjustmentDraft, getReviews, readEffectivenessFields, saveFinancialAdjustments } from './ui-finance.mjs';
import { readDeliveryPlans, canEditDeliveryActuals } from './ui-delivery.mjs';
import { historyFinancialNodes } from './history.mjs';
import { getRoster } from './ui-teams.mjs';
import { formSubcontracts } from './ui-contracts.mjs';
import { hasBatchPlan } from './ui-progress.mjs';
import { projectFollowUp } from './follow-up.mjs';

export function submitProgress({
  form,
  data,
  stored,
  projects,
  notify,
  commit,
  refreshProject,
  saveExecutionPlan,
  extractPlan,
  errors,
  readContract
}) {
  const selectedNodes = data.getAll('node');
  const effectiveEvents = readEffectivenessFields(data);
  const changes = Object.fromEntries(
    selectedNodes.filter((key) => key !== 'settlement').map((key) => [key, val(data, 'completed-' + key)])
  );
  const batchDraft = readDeliveryPlans(data, true);
  const month = nowMonth();
  const budgetPlan =
    'budget' in changes
      ? saveExecutionPlan(stored, data, { required: !startedAfterFiling(stored), checkAllocations: false })
      : null;
  const base = budgetPlan?.project ?? stored;
  if (changes.finalAcceptance && !selectedNodes.includes('acceptance') && pending(stored).includes('acceptance')
      && !batchDraft.provisional?.some(row=>row.month) && !deliveryPlanRows(base,'provisional').length)
    changes.acceptance = changes.finalAcceptance;
  const proposed = { ...base, nodes: { ...stored.nodes, ...changes } };
  const batches = validateDeliveryActuals(batchDraft, proposed, month);
  if (batches.issues.length) {
    errors(form, batches.issues);
    return;
  }
  const batchesChanged = Object.entries(batches.deliveryActuals).some(
    ([kind, rows]) => JSON.stringify(rows) !== JSON.stringify(stored.deliveryActuals?.[kind] ?? [])
  );
  if (batchesChanged && !canEditDeliveryActuals(proposed)) {
    errors(form, ['请先登记对外合同签约，或勾选签约节点与本次实绩一并保存。']);
    return;
  }
  const withBatches = batchesChanged
    ? { ...base, deliveryActuals: { ...base.deliveryActuals, ...batches.deliveryActuals } }
    : base;
  const allocationIssues = receiptAllocationIssues(withBatches);
  if (allocationIssues.length) {
    errors(form, allocationIssues);
    return;
  }
  if (closed(stored)) {
    if (batchesChanged && commit(projects.map((item) => (item.id === stored.id ? withBatches : item)))) {
      refreshProject(stored.id);
      notify('实际交付进度已保存。');
    } else if (!batchesChanged) errors(form, ['请先更新分批实际进度。']);
    return;
  }
  const next = val(data, 'next');
  const nextPlanMonth = val(data, 'nextPlanMonth');
  const priorNotes = projectFollowUp(stored);
  const notes = {
    risk: val(data, 'risk') || '低',
    blocker: val(data, 'blocker'),
    issue: val(data, 'issue').replace(/\r\n/g, '\n')
  };
  const notesChanged =
    notes.risk !== (priorNotes.risk ?? '低') ||
    notes.blocker !== (priorNotes.blocker ?? '') ||
    notes.issue !== priorNotes.issue.replace(/\r\n/g, '\n');
  const additions = form.querySelector('#progress-subcontracts').disabled
    ? { contracts: [], settlements: [] }
    : formSubcontracts(form);
  if (selectedNodes.includes('settlement') && !additions.settlements.length) {
    errors(form, ['请选择本次办理结算的分包合同。']);
    return;
  }
  if (
    !Object.keys(changes).length &&
    !additions.contracts.length &&
    !additions.settlements.length &&
    !notesChanged &&
    !next &&
    !nextPlanMonth &&
    !batchesChanged &&
    !effectiveEvents && !data.has('reviseContract') &&
    !historyFinancialNodes.some((key) => data.has('adjustment-' + key + '-enabled'))
  ) {
    errors(form, ['请登记节点、分批实际进度、分包或结算，或更新计划和备注。']);
    return;
  }
  if (!['低', '中', '高'].includes(notes.risk)) {
    errors(form, ['请选择有效的风险等级。']);
    return;
  }
  const contract = readContract(data);
  additions.contractRevisions = readRevisions(data,stored);
  if ('effective' in changes && (data.has('effectiveActualAmount') || data.has('effectiveActualCurrency'))) {
    additions.effectiveActualMoney = {
      amount: moneyValue(data, 'effectiveActualAmount'),
      currency: val(data, 'effectiveActualCurrency'), usd: moneyValue(data,'effectiveActualUsd')
    };
  }
  if (effectiveEvents !== undefined) additions.effectiveEvents = effectiveEvents;
  additions.teams = Object.fromEntries(
    teamKeys
      .filter((key) => key in changes)
      .map((key) => [
        key,
        { status: 'established', members: getRoster(form.querySelector('[data-team-panel="' + key + '"]')) }
      ])
  );
  if ('approved' in changes) {
    additions.approvalLevel = val(data, 'approvalLevel');
    if (additions.approvalLevel === '重点项目') {
      const status = val(data, 'approvalTeam');
      additions.teams.salesTeam =
        status === 'established'
          ? { status, members: getRoster(form.querySelector('[data-approval-roster]')) }
          : { status, reason: val(data, 'approvalTeamReason') };
    } else if (additions.approvalLevel === '一般项目') {
      additions.marketingMembers = getRoster(form.querySelector('[data-approval-marketing]'));
    }
  }
  additions.estimateAdjustments = adjustmentDraft(data, "estimate");
  additions.reviews = getReviews(data, stored, Object.keys(changes));
  const result = applyProgress(withBatches, changes, extractPlan(data), contract, month, additions);
  if (result.issues.length) {
    errors(form, result.issues);
    return;
  }
  if (budgetPlan?.issues.length) {
    errors(form, budgetPlan.issues);
    return;
  }
  const adjusted = saveFinancialAdjustments(result.project, data, month, stored);
  if (adjusted.issues.length) {
    errors(form, adjusted.issues);
    return;
  }
  const p = adjusted.project;
  if ((next || nextPlanMonth) && !nodeRecorded(p, 'effective')) {
    errors(form, ['生效前的下一步计划由里程碑自动带入。']);
    return;
  }
  if ((next || nextPlanMonth) && (!next || !isMonth(nextPlanMonth))) {
    errors(form, ['更新计划时，请同时选择节点和计划完成月。']);
    return;
  }
  if (next && !pending(p).includes(next)) {
    errors(form, ['请选择保存后仍待完成的节点作为下一步计划。']);
    return;
  }
  if (hasBatchPlan(p, next)) {
    errors(form, ['请在「编辑信息」的执行计划中调整批次。']);
    return;
  }
  if (next) p.plan = { ...p.plan, [next]: nextPlanMonth };
  if (notesChanged) {
    const { coordinate, ...savedNotes } = stored.progressNotes ?? {};
    p.progressNotes = { ...savedNotes, ...notes, mergedLegacyNotes: true, updatedMonth: month };
  }
  if (commit(projects.map((item) => (item.id === p.id ? p : item)))) {
    refreshProject(p.id);
    notify('项目进展已保存。');
  }
}
