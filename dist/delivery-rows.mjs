import { batchDeliveryNodes, isMonth } from './catalog.mjs';

// A single handover satisfies both workflow gates, but is displayed only once.
export function singleAcceptance(p) {
  return Boolean(p.nodes?.acceptance && p.nodes.acceptance === p.nodes.finalAcceptance &&
    !p.deliveryActuals?.provisional?.length && !deliveryPlanRows(p,'provisional').length &&
    (p.deliveryActuals?.finalAcceptance?.length || deliveryPlanRows(p,'finalAcceptance').length));
}

export const optionalBatchKind = { training: 'training', factoryAcceptance: 'factory' };
export function deliveryPlanRows(project, kind) {
  const key = batchDeliveryNodes[kind];
  if (Object.hasOwn(optionalBatchKind, key) && project?.optionalExecution?.[key] === 'notApplicable') return [];
  const rows = project?.deliveryPlan?.[kind];
  if (rows?.length || kind === 'receipts') return rows ?? [];
  const month =
    project?.plan?.[key] ??
    project?.history?.expectedMonths?.[key] ??
    (project?.history?.next === key ? project.history.nextDate?.slice(0, 7) : '');
  return isMonth(month) ? [{ id: 'legacy-' + key, name: kind === 'training' ? '原培训计划' : '第 1 批', month }] : [];
}
