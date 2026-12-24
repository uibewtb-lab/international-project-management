import { revisionWarning, budgetReview } from './revisions.mjs';
import {
  isMonth,
  monthNumber,
  deliveryNodes,
  chain,
  batchDeliveryNodes,
  nodeNames,
  deliveryActualKinds,
  deliveryBatchLabel,
  offsetMonth,
  projectNodeOrder,
  nowMonth,
  asDate,
  isDate
} from './catalog.mjs';
import { plannedDeliveryRow, receiptProgress, originalAmountLabel } from './delivery.mjs';
import { nodeRecorded, teamSkipped } from './project-state.mjs';
import {
  closed,
  inactiveNode,
  lifecycleEntries,
  historyCovered,
  priorityPlanNodes,
  historicalTransferPending
} from './workflow.mjs';
import { projectFollowUp } from './follow-up.mjs';

function compareProgressMonth(plan, actual, current, { archived, actualUnknown, waitingForSignature }) {
  if (actualUnknown || (actual && !isMonth(actual))) return { kind: 'unknown', label: '实际月份待核实' };
  if (!isMonth(plan)) return { kind: 'unknown', label: '未设计划基准' };
  if (isMonth(actual)) {
    const difference = monthNumber(actual) - monthNumber(plan);
    if (difference < 0) return { kind: 'early', label: '' };
    if (difference > 0) return { kind: 'late', label: '延期 ' + difference + ' 个月', monthsLate: difference };
    return { kind: 'ontime', label: '按期完成' };
  }
  if (archived) return { kind: 'unknown', label: '归档时实际未录入' };
  if (waitingForSignature) return { kind: 'pending', label: '待签约' };
  if (plan < current) {
    const monthsLate = monthNumber(current) - monthNumber(plan);
    return { kind: 'overdue', label: '逾期未完成 ' + monthsLate + ' 个月', monthsLate };
  }
  if (plan === current) return { kind: 'due', label: '本月待完成' };
  return { kind: 'pending', label: '待完成' };
}
const waitsForSignature = (key) =>
  key !== 'terminate' && (chain.indexOf(key) > chain.indexOf('signed') || deliveryNodes.includes(key));
function hasDetailedDeliveryPlan(project, key) {
  return Object.entries(batchDeliveryNodes).some(
    ([kind, node]) => node === key && project.deliveryPlan?.[kind]?.some((row) => isMonth(row.month))
  );
}
function compareDeliveryBatches(project, current) {
  const signed = nodeRecorded(project, 'signed');
  const archived = closed(project);
  return Object.entries(deliveryActualKinds).flatMap(([kind, key]) => {
    if ((kind === 'receipts' && !signed) || (key && inactiveNode(project, key))) return [];
    const receipt = kind === 'receipts';
    const plans = (project.deliveryPlan?.[kind] ?? []).filter((row) => receipt || isMonth(row.month));
    const matched = new Map();
    for (const row of signed ? (project.deliveryActuals?.[kind] ?? []) : []) {
      if (receipt && row.managed) continue;
      const plan = plannedDeliveryRow(project, kind, row);
      if (plan) matched.set(plan.id, row);
    }
    const summaries = receipt ? new Map(receiptProgress(project).items.map((item) => [item.plan.id, item])) : null;
    return plans.map((row) => {
      const summary = summaries?.get(row.id);
      const record = matched.get(row.id);
      const partial = receipt && record && Number(record.ratio) + 1e-8 < Number(row.ratio);
      const plan = row.month;
      const monetary = receipt && (row.managed || summary.received > 0);
      const actual = monetary ? summary.actual : partial ? '' : record?.month;
      const status = isMonth(plan)
        ? compareProgressMonth(plan, actual, current, { archived, waitingForSignature: !signed })
        : { kind: 'unknown', label: '待定计划月' };
      if (!archived && signed && !actual && status.kind === 'pending' && plan === offsetMonth(current, 1)) {
        status.kind = 'upcoming';
        status.label = '下月到期';
      } else if (status.kind === 'due') status.label = '本月到期';
      const balance = summary?.balance;
      const progress =
        monetary && balance !== null
          ? actual
            ? '已结清' +
              (status.kind === 'late' && summary.lateBalance
                ? '，到期未收 ' + originalAmountLabel({ amount: summary.lateBalance, currency: row.currency })
                : '')
            : '待收 ' + originalAmountLabel({ amount: balance, currency: row.currency })
          : partial
            ? `已收 ${record.ratio}%／计划 ${row.ratio}%`
            : '';
      const topic = (receipt ? '收汇' : nodeNames[key]) + ' · ' + deliveryBatchLabel(row);
      return {
        ...status,
        plan,
        actual,
        deliveryKind: kind,
        actualId: record?.id,
        topic,
        progress,
        money: receipt ? originalAmountLabel(row) : '',
        name: topic + (receipt && !row.managed ? ' ' + row.ratio + '%' : ''),
        label: [status.label, progress].filter(Boolean).join(' · ')
      };
    });
  });
}
export function effectiveProjectPlan(project) {
  const { next, nextDate, expectedMonths = {} } = project.history ?? {};
  const legacy = Object.fromEntries(lifecycleEntries(expectedMonths ?? {}).filter(([, month]) => isMonth(month)));
  const nextMonth = nextDate?.slice(0, 7);
  if (Object.hasOwn(nodeNames, next) && !legacy[next] && isMonth(nextMonth)) legacy[next] = nextMonth;
  return { ...legacy, ...Object.fromEntries(lifecycleEntries(project.plan ?? {})) };
}
export function projectPlanComparison(project, current = nowMonth()) {
  const signed = nodeRecorded(project, 'signed');
  const plans = effectiveProjectPlan(project);
  const keys = new Set([...Object.keys(plans), ...Object.keys(project.nodes)]);
  const archived = closed(project);
  const milestoneKeys = projectNodeOrder.filter(
    (key) => keys.has(key) && !inactiveNode(project, key) && !teamSkipped(project, key)
  );
  const milestones = milestoneKeys.map((key) => {
    const plan = plans[key],
      actual = project.nodes[key];
    const status = compareProgressMonth(plan, actual, current, {
      archived,
      actualUnknown: !actual && (nodeRecorded(project, key) || historyCovered(project, key)),
      waitingForSignature: !signed && waitsForSignature(key)
    });
    if (hasDetailedDeliveryPlan(project, key)) return { name: nodeNames[key], actual, hasBatches: true };
    return {
      name: nodeNames[key],
      plan,
      actual,
      ...status,
      ...(key === 'effective' && project.effectivePlanMoney
        ? { money: originalAmountLabel(project.effectivePlanMoney) }
        : {})
    };
  });
  return { milestones, batches: compareDeliveryBatches(project, current) };
}
export function tenderDeadline(project, today = asDate()) {
  const approval = project.reviews?.approved;
  if (!approval?.tender || !isDate(approval.bidDeadline)) return;
  const date = approval.bidDeadline;
  const days = (Date.parse(date) - Date.parse(today.slice(0, 10))) / 86400000;
  return { date, days, eligible: !closed(project) && !nodeRecorded(project, 'signed') };
}
export function listAlerts(projects, today = asDate()) {
  const alerts = [];
  const current = today.slice(0, 7);
  for (const p of projects) {
    const warning=revisionWarning(p);
    if(warning)alerts.push({id:p.id,type:p.contractRevisions?.length?'合同修订':'生效核验',topic:'生效额待核对',detail:warning,latest:p.contractRevisions?.at(-1)?.month || p.nodes.effective,active:true});
    if (closed(p)) continue;
    const review=budgetReview(p);
    if(review?.pending)alerts.push({id:p.id,type:'合同修订',topic:'预算待核对',detail:review.message,latest:review.month,active:true});
    if (historicalTransferPending(p))
      alerts.push({
        id: p.id,
        type: '节点待完善',
        topic: nodeNames.transfer,
        detail: '项目尚未登记 OA 营销关闭（转执行），请核实后填写。',
        latest: p.nodes.budget ?? p.history.addedMonth ?? current,
        active: true
      });
    const tender = tenderDeadline(p, today);
    if (tender?.eligible) {
      const { date: deadline, days } = tender;
      if (days <= 7)
        alerts.push({
          id: p.id,
          type: '截标提醒',
          topic: '投标截标',
          detail:
            days < 0
              ? '截标日期已过：' + deadline
              : days === 0
                ? '今日截标：' + deadline
                : '截标日期 ' + deadline + '，还有 ' + days + ' 天',
          latest: deadline,
          active: days >= 0
        });
    }
    for (const [key, month] of lifecycleEntries(effectiveProjectPlan(p))) {
      if (!priorityPlanNodes.has(key) || hasDetailedDeliveryPlan(p, key)) continue;
      const actual = p.nodes[key];
      if (inactiveNode(p, key) || teamSkipped(p, key) || (!nodeRecorded(p, 'signed') && waitsForSignature(key)))
        continue;
      const { kind, monthsLate } = compareProgressMonth(month, actual, current, {
        actualUnknown: !actual && (nodeRecorded(p, key) || historyCovered(p, key))
      });
      if (kind === 'overdue')
        alerts.push({
          id: p.id,
          type: '逾期未达成',
          topic: nodeNames[key],
          detail: '计划 ' + month,
          latest: month,
          active: true
        });
      if (kind === 'late')
        alerts.push({
          id: p.id,
          type: '逾期达成',
          topic: nodeNames[key],
          detail: '计划 ' + month + '，实际 ' + actual + '，逾期 ' + monthsLate + ' 个月',
          latest: actual,
          active: false
        });
    }
    const batchAlertTypes = { upcoming: '下月到期', due: '本月到期', overdue: '逾期未达成', late: '逾期达成' };
    for (const entry of compareDeliveryBatches(p, current)) {
      if (entry.deliveryKind === 'training' || !Object.hasOwn(batchAlertTypes, entry.kind)) continue;
      const { kind, topic, plan, actual, monthsLate, progress } = entry;
      const detail = [
        '计划 ' + plan,
        actual && '实际 ' + actual,
        monthsLate && '晚 ' + monthsLate + ' 个月',
        progress
      ]
        .filter(Boolean)
        .join('，');
      alerts.push({
        id: p.id,
        type: batchAlertTypes[kind],
        topic,
        detail,
        latest: actual || plan,
        active: kind !== 'late'
      });
    }
    const notes = projectFollowUp(p);
    if (notes.blocker || ['中', '高'].includes(notes.risk)) {
      const detail = [['中', '高'].includes(notes.risk) ? notes.risk + '风险' : '', notes.blocker]
        .filter(Boolean)
        .join(' · ');
      alerts.push({
        id: p.id,
        type: '项目风险',
        topic: '当前卡点/风险',
        detail,
        latest: notes.updatedMonth,
        active: true
      });
    }
  }
  return alerts.sort((a, b) => Number(b.active) - Number(a.active) || (b.latest ?? '').localeCompare(a.latest ?? ''));
}
