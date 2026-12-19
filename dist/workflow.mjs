import { outstanding } from './external.mjs';
import { firstRecordedNode } from './finance.mjs';
import { isActualPeriod } from './catalog.mjs';
import {
  batchDeliveryNodes,
  nodeNames,
  isMonth,
  deliveryPlanKinds,
  deliveryNodes,
  chain,
  optionalExecutionNodes,
  projectNodeOrder,
  departments,
  levels,
  businessCategories
} from './catalog.mjs';
import { deliveryPlanRows } from './delivery-rows.mjs';
import {
  optionalExecutionState,
  teamKeys,
  hasProjectTeams,
  usesContractSettlement,
  nodeRecorded,
  subcontractList,
  settlementProgress,
  teamSkipped,
  normalizeName
} from './project-state.mjs';

export const milestones = ['estimate', 'signed', 'effective'];
export const executionPlanMonths = ['settlement', 'forecast', 'final', 'close'];
export const priorityPlanNodes = new Set([
  ...milestones,
  ...Object.values(batchDeliveryNodes).filter((key) => key !== 'training')
]);
export function updatePlanMonths(project, months) {
  const plan = { ...project.plan };
  const expectedMonths = { ...project.history?.expectedMonths };
  const issues = [];
  for (const [key, month] of Object.entries(months)) {
    if (month && !isMonth(month)) {
      issues.push('请选择有效的计划月：' + nodeNames[key]);
      continue;
    }
    if (month) plan[key] = month;
    else delete plan[key];
    delete expectedMonths[key];
  }
  const history = project.history
    ? {
        ...project.history,
        expectedMonths,
        ...(Object.hasOwn(months, project.history.next) ? { next: '', nextDate: '' } : {})
      }
    : null;
  return { issues, project: { ...project, plan, ...(history ? { history } : {}) } };
}
export function executionPlanIssues(project) {
  const required = ['shipments', 'receipts', 'factory', 'provisional', 'finalAcceptance'];
  const missing = required.filter((kind) => {
    if (kind === 'factory' && optionalExecutionState(project, 'factoryAcceptance') === 'notApplicable') return false;
    return !deliveryPlanRows(project, kind).some((row) => isMonth(row.month) || (kind === 'receipts' && row.terms));
  });
  return missing.length
    ? ['预算审批前请补齐执行计划：' + missing.map((kind) => deliveryPlanKinds[kind]).join('、') + '。']
    : [];
}
export const historicalOptionalMilestones = ['signed', 'effective'];
export const startedAfterFiling = (project) => firstRecordedNode(project) !== 'filed';
export const requiresMilestoneMonth = (project, key) =>
  !startedAfterFiling(project) || !historicalOptionalMilestones.includes(key);
export const lifecycleEntries = (data) => Object.entries(data).filter(([key]) => Object.hasOwn(nodeNames, key));
export function normalizeHistoricalFurthest(furthest, nodes, level) {
  if (furthest === 'domestic') return 'budget';
  if (furthest !== 'bid' && (hasProjectTeams(level) || !teamKeys.includes(furthest))) return furthest;
  return (
    [...chain].reverse().find((key) => nodes[key] && (hasProjectTeams(level) || !teamKeys.includes(key))) ??
    (furthest === 'deliveryTeam' ? 'signed' : 'filed')
  );
}
export function historicalRecordPastTransfer(p) {
  if (!p.history) return false;
  const furthest = normalizeHistoricalFurthest(p.history.furthest, p.nodes, p.level);
  return furthest !== 'terminate' && chain.indexOf(furthest) > chain.indexOf('transfer');
}
export const historicalTransferPending = (p) => !p.nodes.transfer && historicalRecordPastTransfer(p);
export function historyCovered(p, key) {
  if (
    !p.history ||
    (key === 'transfer' && historicalTransferPending(p)) ||
    ((key === 'effective' && !p.history.platformTransfer) || ['deliveryTeam', 'terminate', 'close'].includes(key)) ||
    usesContractSettlement(p, key) ||
    p.history.incomplete?.includes(key) ||
    (teamKeys.includes(key) && !hasProjectTeams(p.level))
  )
    return false;
  const index = chain.indexOf(key);
  const furthest = normalizeHistoricalFurthest(p.history.furthest, p.nodes, p.level);
  return index >= 0 && furthest !== 'terminate' && index <= chain.indexOf(furthest);
}
export const execution = (p) => nodeRecorded(p, 'transfer') || historicalTransferPending(p);
export const closed = (p) => nodeRecorded(p, 'terminate') || nodeRecorded(p, 'close');
export const phase = (p) =>
  closed(p) ? '已归档' : execution(p) || ['running', 'finished'].includes(p.workState) ? '执行' : '推销';
export const workFinished = (p) => !outstanding(p).length && (p.workState === 'finished' || nodeRecorded(p, 'final'));
export const trackingStages = ['备案后未签约', '已签待转执行', '执行中', '履约已关闭', '营销已终止'];
export function trackingStage(p) {
  if (nodeRecorded(p, 'close')) return trackingStages[3];
  if (nodeRecorded(p, 'terminate')) return trackingStages[4];
  if (workFinished(p) || execution(p) || p.workState === 'running') return trackingStages[2];
  return nodeRecorded(p, 'signed') ? trackingStages[1] : trackingStages[0];
}
export function inactiveNode(p, key) {
  return (
    (key === 'approved' && p.level === '小额纯贸易') ||
    (teamKeys.includes(key) && !hasProjectTeams(p.level)) ||
    (optionalExecutionNodes.includes(key) && optionalExecutionState(p, key) === 'notApplicable') ||
    (key === 'settlement' && subcontractList(p).length > 0 && !settlementProgress(p).total) ||
    (key === 'terminate' && (execution(p) || ['running', 'finished'].includes(p.workState))) ||
    ((key === 'transfer' || chain.indexOf(key) >= chain.indexOf('deliveryTeam')) && nodeRecorded(p, 'terminate'))
  );
}
export function pending(p) {
  return closed(p)
    ? []
    : projectNodeOrder
        .slice(1)
        .filter(
          (k) =>
            k !== 'salesTeam' &&
            !(k === 'forecast' && nodeRecorded(p, 'final')) &&
            (!optionalExecutionNodes.includes(k) || nodeRecorded(p, 'signed')) &&
            !nodeRecorded(p, k) &&
            !historyCovered(p, k) &&
            !inactiveNode(p, k) &&
            !teamSkipped(p, k)
        );
}
// 补录时未登记的执行节点仍可追加实绩，不能据此推断已完成或把主待办倒退。
export function historicalExecutionGap(p, key) {
  if (!p.history || !startedAfterFiling(p) || (!deliveryNodes.includes(key) && key !== 'deliveryTeam') ||
      p.history.incomplete?.includes(key) || nodeRecorded(p, key)) return false;
  const baseline = normalizeHistoricalFurthest(p.history.furthest, p.nodes, p.level);
  const reached = projectNodeOrder.findLast(
    node => chain.includes(node) && node !== 'terminate' && (node === baseline || p.nodes[node])
  );
  return projectNodeOrder.indexOf(key) < projectNodeOrder.indexOf(reached);
}

export function nextStep(p) {
  if(p.external&&!closed(p)){
    const pendingContracts=outstanding(p);
    if(pendingContracts.length)return '合同待履约 '+pendingContracts.length+' 份';
  }
  const stage = trackingStage(p);
  const steps = pending(p).filter(
    (key) =>
      key !== 'training' &&
      key !== 'settlement' &&
      !historicalExecutionGap(p, key) &&
      key !== 'terminate' &&
      !(key === 'transfer' && historicalTransferPending(p)) &&
      !(key === 'factoryAcceptance' && nodeRecorded(p, 'shipment'))
  );
  if (stage === '执行中' && steps.includes('transfer')) return '核对转执行记录';
  const next = steps[0];
  if (next === 'factoryAcceptance') {
    if (!optionalExecutionState(p, next)) return '确认是否需要工厂验收';
    if (!isMonth(p.plan[next])) return '安排工厂验收计划';
  }
  if (next && projectNodeOrder.indexOf(next) < projectNodeOrder.indexOf('forecast')) return nodeNames[next];
  if (stage === '执行中' && workFinished(p)) {
    if (next === 'finalAcceptance') return nodeNames[next];
    if (steps.includes('final')) return '财务决算';
    if (steps.includes('close')) return '履约关闭';
  }
  return next ? nodeNames[next] : '—';
}
export function planErrors(p, plan) {
  const missing = milestones.filter(
    (key) => (requiresMilestoneMonth(p, key) || plan[key]) && !isMonth(plan[key] ?? '')
  );
  return missing.length ? ['请选择计划月份：' + missing.map((key) => nodeNames[key]).join('、')] : [];
}
export function existingProject(p, all) {
  return all.some(
    (other) =>
      other.id !== p.id && other.department === p.department && normalizeName(other.name) === normalizeName(p.name)
  );
}
export function existingOA(p, all) {
  return Boolean(
    p.oaReference &&
    all.some(
      (other) =>
        other.id !== p.id &&
        other.department === p.department &&
        other.oaReference &&
        normalizeName(other.oaReference) === normalizeName(p.oaReference)
    )
  );
}
export function projectErrors(p, all, { checkPlan = true } = {}) {
  const issues = [];
  if (!p.name || !p.country || !p.owner || !p.manager) issues.push('请填写项目名称、国别、业主和负责人。');
  if (!departments.includes(p.department) || !levels.includes(p.level)) issues.push('请选择有效的地区部及项目级别。');
  if (p.businessCategory && !businessCategories.includes(p.businessCategory))
    issues.push('请选择有效的项目主业类别。');
  if (!isActualPeriod(p.nodes.filed))
    issues.push('备案必须填写有效的实际月份，且不得晚于当前月。');
  if (existingProject(p, all)) issues.push('同一地区部已存在同名项目。');
  if (existingOA(p, all)) issues.push('同一地区部已登记此 OA 备案编号，请核对原项目。');
  if (checkPlan && (p.level === '小额纯贸易' || p.nodes.approved)) issues.push(...planErrors(p, p.plan));
  return issues;
}
