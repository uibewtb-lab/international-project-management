import { budgetReview } from './revisions.mjs';
import {
  nowMonth,
  updateSubcontracts,
  syncSubcontractSettlement,
  settlementProgress,
  historicalTransferPending
} from './model.mjs';
import { adjustmentDraft, saveFinancialAdjustments } from './ui-finance.mjs';
import { validateHistorical } from './history.mjs';
import { projectIdentityFields, historyDraft } from './ui-history.mjs';
import { formSubcontracts } from './ui-contracts.mjs';

export function submitHistory({
  form,
  data,
  stored,
  projects,
  notify,
  commit,
  refreshProject,
  projectEditChanges,
  saveProjectBasicEdit,
  historyContractStage,
  editedFollowUp,
  errors
}) {
  if (form.dataset.id && !stored) {
    errors(form, ['项目已不存在。']);
    return;
  }
  const changed = stored ? projectEditChanges(data) : null;
  const simple = [...projectIdentityFields, 'edit-risk', 'edit-blocker', 'edit-issue'];
  if (stored && changed && [...changed].every((key) => simple.includes(key))) {
    const { project, issues } = saveProjectBasicEdit(data, stored, changed);
    if (issues.length) {
      errors(form, issues);
      return;
    }
    if (commit(projects.map((item) => (item.id === stored.id ? project : item)))) {
      refreshProject(project.id);
      notify('项目信息已保存。');
    }
    return;
  }
  const draft = historyDraft(data, stored);
  if ((!stored || !stored.nodes.signed) && draft.nodes.finalAcceptance && !draft.nodes.acceptance &&
      !draft.deliveryPlan.provisional?.length && !draft.deliveryActuals.provisional?.length)
    draft.nodes.acceptance = draft.nodes.finalAcceptance;
  draft.intakeRoute = form.dataset.signingOrigin;
  draft.signingOrigin = draft.intakeRoute === 'B' && draft.kind === 'C' ? 'C' : draft.intakeRoute;
  draft.adjustments = { estimate: adjustmentDraft(data, 'estimate') };
  if (changed) {
    const hasPrefix = (prefix) => [...changed].some((field) => field.startsWith(prefix));
    if (draft.planMonths)
      draft.planMonths = Object.fromEntries(
        Object.entries(draft.planMonths).filter(([key]) => changed.has('milestone-' + key))
      );
    draft.deliveryPlan = Object.fromEntries(
      Object.entries(draft.deliveryPlan).filter(
        ([kind]) => hasPrefix(kind + '-') || (kind === 'receipts' && hasPrefix('receipt-'))
      )
    );
    draft.deliveryActuals = Object.fromEntries(
      Object.entries(draft.deliveryActuals).filter(
        ([kind]) =>
          hasPrefix('actual-batch-' + kind + '-') || (kind === 'receipts' && hasPrefix('receipt-allocation-'))
      )
    );
    draft.rosters = Object.fromEntries(
      Object.entries(draft.rosters).filter(([key]) => hasPrefix('history-' + key + '-'))
    );
    draft.nodeReviews = Object.fromEntries(
      Object.entries(draft.nodeReviews).filter(([key]) => hasPrefix('review-' + key + '-'))
    );
    if (!hasPrefix('approval') && !hasPrefix('review-approved-') && !hasPrefix('correctedApproval'))
      delete draft.approvalReview;
    if (!hasPrefix('effectiveEvent') && !hasPrefix('effectiveActual')) {
      delete draft.effectiveEvents;
      delete draft.effectiveActual;
    }
  }
  const { contracts, settlements } = formSubcontracts(form);
  const stage = historyContractStage(form);
  const subcontractManagedSettlement = Boolean(
    stored?.subcontracts?.length || (stage.subcontracts && contracts.length)
  );
  const result = validateHistorical(
    { ...draft, platformTransfer: form.dataset.platform === 'true', editChanges: changed, subcontractManagedSettlement },
    projects
  );
  if (result.errors.length) {
    errors(
      form,
      result.errors.map((i) => i.field + '：' + i.message)
    );
    return;
  }
  const subcontractResult = updateSubcontracts(
    result.project,
    stage.subcontracts ? contracts : [],
    stage.settlement ? settlements : [],
    nowMonth(),
    true
  );
  if (subcontractResult.issues.length) {
    errors(form, subcontractResult.issues);
    return;
  }
  const adjusted = saveFinancialAdjustments(result.project, data, nowMonth(), stored ?? null);
  if (adjusted.issues.length) {
    errors(form, adjusted.issues);
    return;
  }
  const updated = { ...adjusted.project, subcontracts: subcontractResult.contracts };
  if(data.has('budgetReviewed') || data.get('budgetReviewNote')?.trim()){
    const review=budgetReview(updated);
    const note=data.get('budgetReviewNote')?.trim();
    if(!data.has('budgetReviewed')||!note||!review?.pending||review.basis!==budgetReview(stored)?.basis){
      errors(form,['请先保存合同或预算变动，再核对当前差异、勾选确认并填写核对依据。']);
      return;
    }
    const record={basis:review.basis,month:nowMonth(),note};
    updated.contractRevisions=updated.contractRevisions.map(r=>r.id===review.id?
      {...r,budgetChecks:[...(r.budgetChecks||[]),record]}:r);
  }
  // Standalone historical settlement has no subcontract ledger to aggregate on re-entry.
  const priorSettlement = stored?.nodeRollbacks?.findLast(row => row.key === 'settlement');
  const restoringStandalone = stored?.history && !stored.nodes.settlement &&
    priorSettlement?.completed && !priorSettlement.subcontracts?.length && !updated.subcontracts.length;
  if (stored && !restoringStandalone && updated.nodes.settlement && updated.nodes.settlement !== stored.nodes.settlement) {
    const { month } = settlementProgress(updated);
    if (!month || month !== updated.nodes.settlement) {
      errors(form, ['竣工结算完成年月须与各应结分包合同的最晚结算年月一致。请先逐份登记结算。']);
      return;
    }
  }
  const p = editedFollowUp(data, syncSubcontractSettlement(updated));
  if (commit(stored ? projects.map((item) => (item.id === p.id ? p : item)) : [...projects, p])) {
    location.hash = 'projects';
    refreshProject(p.id);
    notify(
      (stored ? '项目信息已保存。' : '项目已录入。') +
        (historicalTransferPending(p) ? ' 营销关闭（转执行）待完善。' : '')
    );
  }
}
