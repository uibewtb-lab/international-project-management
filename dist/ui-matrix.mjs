import { singleAcceptance } from './delivery-rows.mjs';
import { badge } from './ui-fields.mjs';
import {
  tenderDeadline,
  originalAmountLabel,
  deliveryPlanRows,
  nodeNames,
  isMonth,
  subcontractList,
  nodeRecorded,
  deliveryActualKinds,
  plannedDeliveryRow,
  deliveryBatchLabel,
  nowMonth,
  offsetMonth,
  projectPlanComparison
} from './model.mjs';

export const deviationTypes = { overdue: '未完成逾期', late: '已完成延期' };
const deviationTone = { overdue: 'bad', late: 'warn', ontime: 'good', due: 'warn', upcoming: 'warn' };
export const comparisonBadge = (entry) => (entry.label ? badge(entry.label, deviationTone[entry.kind] ?? '') : '');
export function matrixPlans({ milestones, batches }) {
  return [...milestones.filter((entry) => !entry.hasBatches), ...batches];
}
export function matrixTenderEntry(project, today) {
  const tender = tenderDeadline(project, today);
  if (!tender) return [];
  const { date, days, eligible } = tender;
  const [, month, day] = date.split('-');
  const highlighted = eligible && days >= 0 && days <= 7;
  return [
    {
      name: '截标 · ' + Number(month) + '月' + Number(day) + '日',
      plan: date.slice(0, 7),
      deadline: date,
      highlighted,
      kind: highlighted ? 'due' : undefined,
      label: highlighted ? (days === 0 ? '今日截标' : '还有 ' + days + ' 天') : ''
    }
  ];
}
export function receiptDistribution(project, row) {
  const plans = deliveryPlanRows(project, 'receipts');
  const allocations = row.allocations ?? [];
  const lines = allocations.map((item) =>
    [
      plans.find((plan) => plan.id === item.planId)?.name ?? '待核对款项',
      originalAmountLabel({ amount: item.amount, currency: row.currency }) +
        (item.credit ? ' → 抵扣 ' + originalAmountLabel({ amount:item.credit, currency:plans.find(p => p.id === item.planId)?.currency }) : '')
    ].join(' · ')
  );
  const unallocated =
    (Math.round(row.amount * 100) - allocations.reduce((sum, item) => sum + Math.round(item.amount * 100), 0)) / 100;
  if (unallocated > 0) lines.push('待分配 ' + originalAmountLabel({ amount: unallocated, currency: row.currency }));
  return lines.join('；');
}
export function matrixActuals(project, { milestones, batches }) {
  const detailed = (nodeRecorded(project, 'signed') ? Object.entries(deliveryActualKinds) : []).flatMap(
    ([kind, key]) =>
      (project.deliveryActuals?.[kind] ?? [])
        .filter((row) => isMonth(row.month))
        .map((row) => {
          const comparison = batches.find((entry) => entry.deliveryKind === kind && entry.actualId === row.id);
          return {
            node: nodeNames[key],
            name:
              (key ? nodeNames[key] : '收汇') +
              ' · ' +
              deliveryBatchLabel(row) +
              (key || row.managed ? '' : ' ' + row.ratio + '%'),
            actual: row.month,
            plan: comparison?.plan ?? plannedDeliveryRow(project, kind, row)?.month,
            kind: comparison?.kind,
            label: row.managed ? receiptDistribution(project, row) : comparison?.label,
            money: key ? '' : originalAmountLabel(row)
          };
        })
  );
  const settlementRecords = subcontractList(project)
    .filter((row) => row.settlement)
    .map((row) => ({ name: '竣工结算 · ' + row.title, actual: row.settlement.month }));
  return [
    ...milestones.filter(entry => !(singleAcceptance(project) && entry.name===nodeNames.acceptance)).map(({ money, ...entry }) => {
      if (entry.hasBatches || detailed.some((batch) => batch.node === entry.name))
        return { ...entry, name: entry.name + ' · 整项完成' };
      if (entry.name === nodeNames.effective && project.effectiveActualMoney)
        return { ...entry, money: originalAmountLabel(project.effectiveActualMoney) };
      return entry;
    }),
    ...detailed,
    ...settlementRecords,
    ...(project.effectiveEvents ?? []).map((row) => ({
      name: row.amount < 0 ? '撤销生效' : '生效明细',
      actual: row.month,
      money: originalAmountLabel({ currency: project.contract?.currency, amount: Math.abs(row.amount) })
    }))
  ];
}
export const matrixDates = ({ plans, actuals }) =>
  [...plans.map((entry) => entry.plan), ...actuals.map((entry) => entry.actual)].filter(isMonth);
export function matrixStartMonth(project) {
  const current = nowMonth();
  const comparison = projectPlanComparison(project, current);
  const dates = matrixDates({
    plans: [...matrixPlans(comparison), ...matrixTenderEntry(project)],
    actuals: matrixActuals(project, comparison)
  }).sort();
  const start = offsetMonth(current, -2),
    end = offsetMonth(current, 4);
  if (dates.some((month) => month >= start && month <= end)) return current;
  return dates.find((month) => month > current) ?? dates.at(-1) ?? current;
}
