import { nodeRecorded, updatePlanMonths, planErrors, rollbackProgress, updateApprovalAmount } from './model.mjs';
import { val } from './ui-fields.mjs';
import { readApprovalMoney } from './ui-finance.mjs';
import { readMilestoneMonths, canEditDeliveryActuals } from './ui-delivery.mjs';

export function submitNode({
  form,
  data,
  stored,
  projects,
  notify,
  commit,
  refreshProject,
  saveExecutionPlan,
  errors
}) {
  if (form.id === 'rollback-progress') {
    if (!stored) {
      errors(form, ['项目已不存在。']);
      return;
    }
    if (stored.nodes[form.dataset.node] !== form.dataset.completed) {
      errors(form, ['节点完成月份已变化，请重新打开项目详情核对后退回。']);
      return;
    }
    const result = rollbackProgress(stored, form.dataset.node, val(data, 'reason'));
    if (result.issues.length) {
      errors(form, result.issues);
      return;
    }
    if (commit(projects.map((p) => (p.id === stored.id ? result.project : p)))) {
      refreshProject(stored.id);
      notify('节点已退回，可重新推进。');
    }
    return;
  }
  if (form.id === 'approval-amount') {
    if (!stored) {
      errors(form, ['项目已不存在。']);
      return;
    }
    const { expectedAmount: amount, expectedCurrency: currency, expectedAmountUsd: usd } = readApprovalMoney(data);
    const result = updateApprovalAmount(stored, {
      amount,
      currency,
      usd,
      month: val(data, 'month'),
      reference: val(data, 'reference')
    });
    if (result.issues.length) {
      errors(form, result.issues);
      return;
    }
    if (commit(projects.map((p) => (p.id === stored.id ? result.project : p)))) {
      refreshProject(stored.id);
      notify('立项金额已保存。');
    }
    return;
  }
  if (form.id === 'delivery-plan' || form.id === 'front-plan') {
    const front = form.id === 'front-plan';
    if (
      !stored ||
      (front
        ? !(stored.history || stored.level === '小额纯贸易' || nodeRecorded(stored, 'approved'))
        : !canEditDeliveryActuals(stored))
    )
      return;
    const result = front ? updatePlanMonths(stored, readMilestoneMonths(data)) : saveExecutionPlan(stored, data);
    if (front && !stored.history && Object.keys(readMilestoneMonths(data)).length)
      result.issues.push(...planErrors(stored, result.project.plan));
    if (result.issues.length) {
      errors(form, result.issues);
      return;
    }
    if (commit(projects.map((p) => (p.id === stored.id ? result.project : p)))) {
      refreshProject(stored.id);
      notify((front ? '推销计划' : '执行计划') + '已保存。');
    }
    return;
  }
}
