import { actualUsd } from './operations.mjs';
import { FIRST_ACTUAL_YEAR, isActualPeriod } from './catalog.mjs';
import {
  batchDeliveryNodes,
  currencies,
  isMonth,
  nowMonth,
  nodeNames,
  deliveryActualKinds,
  trainingVenues,
  deliveryPlanKinds,
  optionalExecutionNodes
} from './catalog.mjs';
import { deliveryPlanRows, optionalBatchKind } from './delivery-rows.mjs';
import { normalizeName, nodeRecorded, optionalExecutionStates } from './project-state.mjs';
import { inactiveNode, historyCovered } from './workflow.mjs';

export function deliveryActualRows(project, kind) {
  const saved = project?.deliveryActuals?.[kind];
  if (saved) return saved;
  const key = batchDeliveryNodes[kind];
  const month = project?.nodes?.[key];
  return month ? [{ id: 'legacy-actual-' + key, name: '第 1 批', month }] : [];
}
export function plannedDeliveryRow(project, kind, row) {
  const plans = deliveryPlanRows(project, kind);
  if (row.planId) return plans.find((plan) => plan.id === row.planId);
  if (row.planReference) {
    const [name, month] = row.planReference;
    return plans.find((plan) => plan.name === name && plan.month === month);
  }
  const matching = plans.filter(
    (plan) =>
      normalizeName(plan.name) === normalizeName(row.name) && (kind !== 'training' || plan.venue === row.venue)
  );
  return matching.length === 1 ? matching[0] : undefined;
}
function receiptMoney({ amount, currency }, field, issues) {
  const hasAmount = amount != null && amount !== '';
  const value = Number(amount);
  if (hasAmount && (!Number.isFinite(value) || value <= 0)) issues.push(field + '的金额须为大于 0 的数字。');
  if (currency && !currencies.includes(currency)) issues.push(field + '的币种无效。');
  return { ...(hasAmount ? { amount: value } : {}), ...(currency ? { currency } : {}) };
}
const cents = (value) => Math.round(Number(value) * 100);
const positiveMoney = (value) => Number.isSafeInteger(cents(value)) && cents(value) > 0;
const receiptHasMoney = (row) => positiveMoney(row.amount) && currencies.includes(row.currency);
function validateReceiptAllocations(row, project, field, issues) {
  const { allocations = [] } = row;
  if (!Array.isArray(allocations)) {
    issues.push(field + '的到账分配无效。');
    return [];
  }
  const plans = deliveryPlanRows(project, 'receipts');
  const result = [];
  for (const { planId, planName, amount, credit } of allocations.filter((item) => item && typeof item === 'object')) {
    if (!planId && !planName && !amount) continue;
    const named = planName ? plans.filter((item) => item.name === planName && item.currency === row.currency) : [];
    const plan = planId ? plans.find((item) => item.id === planId) : named.length === 1 ? named[0] : undefined;
    if (!plan || !receiptHasMoney(plan) || !positiveMoney(amount) ||
        (plan.currency !== row.currency ? !positiveMoney(credit) : !!credit)) {
      issues.push(field + '请核对分配金额。跨币种须同时填写实际分配和应收抵扣金额，同币种请勿填写额外抵扣。');
      continue;
    }
    if (result.some((item) => item.planId === plan.id)) {
      issues.push(field + '的同一应收款项请合并填写分配金额。');
      continue;
    }
    result.push({ planId: plan.id, amount: cents(amount) / 100, ...(credit ? {credit:cents(credit)/100} : {}) });
  }
  if (result.reduce((sum, item) => sum + cents(item.amount), 0) > cents(row.amount))
    issues.push(field + '的分配金额合计超过该笔实收金额。');
  return result;
}
export function receiptAllocationIssues(project) {
  const issues = [];
  const receipts = deliveryActualRows(project, 'receipts');
  const plans = deliveryPlanRows(project, 'receipts');
  if (new Set(receipts.filter((row) => row.id).map((row) => row.id)).size !== receipts.filter((row) => row.id).length)
    issues.push('实际收汇存在重复的到账记录编号。');
  receipts.forEach((row, index) => {
    if (row.managed) validateReceiptAllocations(row, project, '实际收汇第 ' + (index + 1) + ' 行', issues);
  });
  for (const plan of plans) {
    const total = receipts
      .flatMap((row) => row.allocations ?? [])
      .filter((item) => item.planId === plan.id)
      .reduce((sum, item) => sum + cents(item.credit ?? item.amount), 0);
    if (total > cents(plan.amount)) issues.push('「' + plan.name + '」的累计分配超过应收金额，请调整对应到账分配。');
  }
  return issues;
}
const receiptPlanFingerprint = (plans) =>
  JSON.stringify(
    plans
      .filter((row) => row.managed)
      .map((row) => [
        row.id,
        row.name,
        row.amount,
        row.currency,
        row.month,
        row.terms,
        row.basisLabel,
        row.basisAmount,
        row.ratio
      ])
      .sort((a, b) => a[0].localeCompare(b[0]))
  );
export function receiptProgress(project) {
  const plans = deliveryPlanRows(project, 'receipts');
  const receipts = deliveryActualRows(project, 'receipts');
  const items = plans.map((plan) => {
    const entries = receipts
      .flatMap((row) => {
        if (!receiptHasMoney(row)) return [];
        const split = (row.allocations ?? []).find((item) => item.planId === plan.id);
        const amount = row.currency === plan.currency ? split?.amount : split?.credit;
        return positiveMoney(amount) && isMonth(row.month) ? [{ month: row.month, amount: cents(amount) }] : [];
      })
      .sort((a, b) => a.month.localeCompare(b.month));
    const received = entries.reduce((sum, item) => sum + item.amount, 0);
    const due = receiptHasMoney(plan) ? cents(plan.amount) : null;
    let accumulated = 0;
    const actual = due === null ? '' : (entries.find((item) => (accumulated += item.amount) >= due)?.month ?? '');
    return {
      plan,
      received: received / 100,
      balance: due === null ? null : Math.max(0, due - received) / 100,
      actual,
      lateBalance:
        due === null || !isMonth(plan.month)
          ? null
          : Math.max(
              0,
              due - entries.filter((item) => item.month <= plan.month).reduce((sum, item) => sum + item.amount, 0)
            ) / 100
    };
  });
  const settled = items.filter((item) => item.actual).length;
  const confirmed =
    project?.receiptPlanConfirmation === receiptPlanFingerprint(plans) &&
    items.length > 0 &&
    plans.every((row) => row.managed && receiptHasMoney(row));
  const complete = confirmed && settled === items.length;
  return {
    items,
    settled,
    confirmed,
    complete,
    month: complete
      ? items
          .map((item) => item.actual)
          .sort()
          .at(-1)
      : ''
  };
}
export function updateReceiptPlan(project, plans, settings = {}, today = nowMonth()) {
  if (!plans) return { project, issues: [] };
  const prior = deliveryPlanRows(project, 'receipts');
  const issues = [];
  if (new Set(plans.map((row) => row.id)).size !== plans.length) issues.push('收汇计划存在重复款项编号。');
  const changed = prior.filter((row) => {
    const fresh = plans.find((item) => item.id === row.id);
    return !fresh || Object.keys({ ...row, ...fresh }).some((key) => row[key] !== fresh[key]);
  });
  if (settings.invalid) issues.push('收汇计划设置格式无效。');
  const reason = typeof settings.reason === 'string' ? settings.reason.trim() : '';
  const added = plans.filter((row) => !prior.some((item) => item.id === row.id));
  const amendments = changed.length || (added.length && receiptProgress(project).confirmed);
  if (reason.length > 500) issues.push('收汇计划调整原因最多 500 字。');
  const next = {
    ...project,
    receiptPlanConfirmation: settings.confirmed && plans.length ? receiptPlanFingerprint(plans) : ''
  };
  if (settings.confirmed && (!plans.length || plans.some((row) => !row.managed || !receiptHasMoney(row))))
    issues.push('请先补齐各项应收金额和币种，再确认应收计划完整。');
  if (amendments) {
    next.receiptPlanChanges = [
      ...(project.receiptPlanChanges ?? []),
      {
        id: crypto.randomUUID(),
        month: today,
        reason,
        before: changed,
        after: plans.filter(
          (row) => !prior.some((item) => item.id === row.id) || changed.some((item) => item.id === row.id)
        )
      }
    ];
  }
  return { project: next, issues };
}
const moneyDigits = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
const plainMoneyDisplay = new Intl.NumberFormat('en-US', moneyDigits);
const currencyDisplay = new Map(
  [
    ['美元', 'USD'],
    ['欧元', 'EUR'],
    ['人民币', 'CNY']
  ].map(([label, currency]) => [
    label,
    new Intl.NumberFormat('en-US', { ...moneyDigits, style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
  ])
);
export function originalAmountLabel({ amount, currency }) {
  return Number.isFinite(amount) ? (currencyDisplay.get(currency) ?? plainMoneyDisplay).format(amount) : '';
}
export function validateDeliveryActuals(draft, project, today = nowMonth()) {
  const issues = [],
    deliveryActuals = {};
  for (const [kind, key] of Object.entries(deliveryActualKinds)) {
    if (!Object.hasOwn(draft, kind)) continue;
    deliveryActuals[kind] = [];
    for (const [index, row] of draft[kind].entries()) {
      const { id, name = '', month = '', ratio, planId, planReference, amount, currency, venue } = row;
      const managed = kind === 'receipts' && (row.managed || ratio == null || ratio === '');
      if (
        !name &&
        !month &&
        (ratio == null || ratio === '') &&
        (amount == null || amount === '') &&
        (!currency || (managed && !row.allocations?.length)) &&
        !venue
      )
        continue;
      const receipt = kind === 'receipts';
      const field = '实际' + (receipt ? '收汇' : nodeNames[key]) + '第 ' + (index + 1) + ' 行';
      if (
        !name ||
        name.length > 120 ||
        !isActualPeriod(month, today, !managed)
      ) {
        issues.push(
          field +
            '须填写' +
            (receipt ? '款项名称' : '批次名称') +
            (managed ? '和有效的到账年月。' : '和有效的实际年月或年份。')
        );
        continue;
      }
      const compare = (a, b) => a.localeCompare(b.slice(0, a.length));
      const signed = kind === 'training' ? project.nodes.filed : project.nodes.signed;
      const complete = key && project.nodes[key];
      if (signed && compare(month.slice(0, signed.length), signed) < 0)
        issues.push(field + (kind === 'training' ? '早于备案时间。' : '早于签约时间。'));
      if (complete && compare(month.slice(0, complete.length), complete) > 0)
        issues.push(field + '晚于整项完成时间。请核对整项完成年月。');
      if (project.nodes.close && knownDateBefore(project.nodes.close, month))
        issues.push(field + '晚于履约关闭时间。');
      const percentage = ratio == null || ratio === '' ? NaN : Number(ratio);
      if (receipt && !managed && (!Number.isFinite(percentage) || percentage <= 0 || percentage > 100)) {
        issues.push(field + '的收汇比例须大于 0 且不超过 100%。');
      }
      const converted = receipt ? actualUsd(row.usd,currency,field,issues) : {};
      if (managed) {
        if (!receiptHasMoney(row)) issues.push(field + '须填写大于 0 的实收金额和有效币种。');
        const allocations = validateReceiptAllocations(row, project, field, issues);
        deliveryActuals[kind].push({
          id: id || crypto.randomUUID(),
          name,
          month,
          managed: true,
          amount: cents(amount) / 100,
          currency,
          ...converted,
          allocations
        });
        continue;
      }
      if (kind === 'training') {
        if (!trainingVenues.includes(venue) && !(id?.startsWith('legacy-') && !venue))
          issues.push(field + '请选择在华培训或现场培训。');
      }
      const plan = plannedDeliveryRow(project, kind, { name, planId, planReference, venue });
      if (kind === 'training' && plan?.venue && plan.venue !== venue)
        issues.push(field + '的培训地点类型与关联计划不符。');
      const linkedId = planId || plan?.id;
      if (!receipt && linkedId && deliveryActuals[kind].some((row) => row.planId === linkedId)) {
        issues.push(field + '对应的计划已登记，请修改原实绩，或作为独立批次登记。');
      }
      deliveryActuals[kind].push({
        id: id || crypto.randomUUID(),
        name,
        month,
        ...(kind === 'training' && venue ? { venue } : {}),
        ...(receipt ? { ratio: percentage, ...converted, ...receiptMoney({ amount, currency }, field, issues) } : {}),
        ...(linkedId ? { planId: linkedId } : {})
      });
    }
  }
  if (deliveryActuals.factory?.length && project.optionalExecution?.factoryAcceptance === 'notApplicable')
    issues.push('工厂验收已设为不适用。请先在「里程碑计划 → 编辑执行计划」改为适用。');
  const combined = { ...project.deliveryActuals, ...deliveryActuals };
  if (deliveryActuals.training?.length && project.optionalExecution?.training === 'notApplicable')
    issues.push('培训已设为不适用，请先改为适用。');
  const stages = Object.keys(batchDeliveryNodes).filter((kind) => kind !== 'training');
  for (const [index, later] of stages.entries()) {
    for (const earlier of stages.slice(0, index)) {
      if (!Object.hasOwn(deliveryActuals, earlier) && !Object.hasOwn(deliveryActuals, later)) continue;
      for (const record of combined[later] ?? []) {
        const candidates = (combined[earlier] ?? []).filter(
          (row) => normalizeName(row.name) === normalizeName(record.name)
        );
        if (candidates.length === 1 && knownDateBefore(record.month, candidates[0].month)) {
          issues.push(
            '批次「' +
              record.name +
              '」的' +
              nodeNames[batchDeliveryNodes[later]] +
              '不能早于' +
              nodeNames[batchDeliveryNodes[earlier]] +
              '。'
          );
        }
      }
    }
  }
  return { issues, deliveryActuals };
}
const knownDateBefore = (a, b) => a.slice(0, b.length) < b.slice(0, a.length);
export function canEditDeliveryStage(project, kind) {
  const key = batchDeliveryNodes[kind];
  return (
    Boolean(key) &&
    nodeRecorded(project, 'signed') &&
    !nodeRecorded(project, 'terminate') &&
    !(kind === 'factory' && inactiveNode(project, key))
  );
}
// Validate both stages against the same draft, including simultaneous date corrections.
export function updateAcceptance(project,batches,first,last,today=nowMonth()) {
  const single = !deliveryPlanRows(project,'provisional').length && !batches.provisional.some(row=>row.month);
  if (single && !project.nodes.acceptance && !first) first=last;
  if (single && project.nodes.acceptance && project.nodes.acceptance===project.nodes.finalAcceptance &&
      first===project.nodes.acceptance && last && !project.deliveryActuals?.provisional?.length) first=last;
  const nodes = {...project.nodes};
  if (last) nodes.finalAcceptance=last;
  const draft = {...project,nodes,deliveryActuals:{...project.deliveryActuals,...batches}};
  const initial = updateDeliveryStage(draft,'provisional',first,batches.provisional,today);
  if (initial.issues.length) return initial;
  const combined = {...initial.project,nodes:{...project.nodes}};
  if (first) combined.nodes.acceptance=first;
  return updateDeliveryStage(combined,'finalAcceptance',last,batches.finalAcceptance,today);
}
export function updateDeliveryStage(project, kind, month, rows, today = nowMonth()) {
  const key = batchDeliveryNodes[kind];
  const label = nodeNames[key];
  if (!canEditDeliveryStage(project, kind)) return { issues: ['当前项目没有可编辑的交付节点。'] };
  const nodes = { ...project.nodes };
  if (nodes[key] && !month) return { issues: ['请填写更正后的' + label + '完成年月或年份。'] };
  if (month) {
    nodes[key] = month;
    if (
      !isActualPeriod(month, today, true) ||
      [nodes.filed, nodes.signed].some((bound) => bound && knownDateBefore(month, bound))
    ) {
      return {
        issues: [label + `完成时间须为 ${FIRST_ACTUAL_YEAR} 年起的有效年月或年份，在备案及签约后（可同月），且不得晚于当前月。`]
      };
    }
    const sequence = ['shipment', 'acceptance', 'finalAcceptance', 'close'];
    const index = sequence.indexOf(key);
    if (index > 0) {
      const predecessor = sequence[index - 1];
      if (
        (!project.nodes[key] && !nodeRecorded(project, predecessor) && !historyCovered(project, predecessor)) ||
        (nodes[predecessor] && knownDateBefore(month, nodes[predecessor]))
      )
        return { issues: [label + '须在' + nodeNames[predecessor] + '整项完成后登记，同月可以。'] };
    }
    for (const later of index < 0 ? ['close'] : sequence.slice(index + 1)) {
      if (nodes[later] && knownDateBefore(nodes[later], month))
        return { issues: [label + '完成时间不能晚于' + nodeNames[later] + '。'] };
    }
  }
  if (nodes.close && rows.some((row) => row.month && knownDateBefore(nodes.close, row.month))) {
    return { issues: [label + '的实际批次不能晚于履约关闭。'] };
  }
  const { issues, deliveryActuals } = validateDeliveryActuals({ [kind]: rows }, { ...project, nodes }, today);
  return issues.length
    ? { issues }
    : { issues, project: { ...project, nodes, deliveryActuals: { ...project.deliveryActuals, ...deliveryActuals } } };
}
export function validateDeliveryPlan(draft) {
  const issues = [],
    deliveryPlan = {};
  for (const [kind, label] of Object.entries(deliveryPlanKinds)) {
    if (!Object.hasOwn(draft, kind)) continue;
    deliveryPlan[kind] = [];
    for (const [index, row] of draft[kind].entries()) {
      const { id, name = '', month = '', ratio = '', amount, currency, venue } = row;
      if (
        !name &&
        !month &&
        ratio === '' &&
        (amount == null || amount === '') &&
        (!currency || kind === 'receipts') &&
        !row.basisAmount &&
        !row.basisLabel &&
        !row.terms &&
        !venue
      )
        continue;
      const entry = label + '第 ' + (index + 1) + ' 行';
      if (kind === 'receipts' && (row.managed || ratio === '')) {
        const { basisLabel = '', basisAmount = '', terms = '' } = row;
        const percentage = ratio === '' || ratio == null ? null : Number(ratio);
        const hasBasis = Boolean(basisLabel) || Boolean(basisAmount) || percentage !== null;
        const value = hasBasis ? cents((Number(basisAmount) * percentage) / 100) / 100 : Number(amount);
        if (!name || name.length > 120 || (month && !isMonth(month)))
          issues.push(entry + '须填写名称（最多 120 字）。如填写计划月，请使用有效年月。');
        if (String(terms).length > 500) issues.push(entry + '的付款条件最多 500 字。');
        if (
          hasBasis &&
          (!basisLabel ||
            String(basisLabel).length > 120 ||
            !positiveMoney(basisAmount) ||
            !Number.isFinite(percentage) ||
            percentage <= 0 ||
            percentage > 100)
        )
          issues.push(entry + '须填写计价基数名称、金额和大于 0 且不超过 100% 的比例。');
        if (!receiptHasMoney({ amount: value, currency }))
          issues.push(entry + '须填写大于 0 的应收金额和有效币种。');
        deliveryPlan[kind].push({
          id: id || crypto.randomUUID(),
          name,
          month,
          managed: true,
          amount: cents(value) / 100,
          currency,
          terms,
          ...(hasBasis ? { basisLabel, basisAmount: cents(basisAmount) / 100, ratio: percentage } : {})
        });
        continue;
      }
      if (!name || name.length > 120 || !isMonth(month))
        issues.push(entry + '须填写名称（最多 120 字）和有效的计划年月。');
      const percentage = ratio === '' ? NaN : Number(ratio);
      if (kind === 'receipts' && (!Number.isFinite(percentage) || percentage <= 0 || percentage > 100))
        issues.push(entry + '的收汇比例须大于 0 且不超过 100%。');
      if (kind === 'training' && !trainingVenues.includes(venue) && !(id?.startsWith('legacy-') && !venue))
        issues.push(entry + '请选择在华培训或现场培训。');
      deliveryPlan[kind].push({
        id: id || crypto.randomUUID(),
        name,
        month,
        ...(kind === 'training' && venue ? { venue } : {}),
        ...(kind === 'receipts' ? { ratio: percentage, ...receiptMoney(row, entry, issues) } : {})
      });
    }
  }
  return { issues, deliveryPlan };
}
export function syncDeliveryPlan(project) {
  const plan = { ...project.plan };
  for (const [kind, key] of Object.entries(batchDeliveryNodes)) {
    const months = (project.deliveryPlan?.[kind] ?? [])
      .map((row) => row.month)
      .filter(isMonth)
      .sort();
    if (months.length && project.optionalExecution?.[key] !== 'notApplicable') plan[key] = months.at(-1);
  }
  return { ...project, plan };
}
export function saveDeliveryPlan(project, edits) {
  if (!Object.keys(edits).length) return project;
  const updated = { ...project, deliveryPlan: { ...project.deliveryPlan, ...edits }, plan: { ...project.plan } };
  const expectedMonths = { ...project.history?.expectedMonths };
  for (const [kind, key] of Object.entries(batchDeliveryNodes)) {
    if (edits[kind]?.length !== 0) continue;
    delete updated.plan[key];
    delete expectedMonths[key];
    if (updated.history?.next === key) updated.history = { ...updated.history, next: '', nextDate: '' };
  }
  if (updated.history) updated.history = { ...updated.history, expectedMonths };
  return syncDeliveryPlan(updated);
}
export function updateOptionalExecution(project, drafts) {
  const issues = [];
  const optionalExecution = { ...project.optionalExecution };
  const plan = { ...project.plan };
  for (const key of optionalExecutionNodes.filter((key) => Object.hasOwn(drafts, key))) {
    const { status, month } = drafts[key];
    const label = nodeNames[key];
    if (status && !Object.hasOwn(optionalExecutionStates, status)) issues.push(label + '适用状态无效。');
    if (
      status === 'notApplicable' &&
      (project.nodes[key] || project.deliveryActuals?.[optionalBatchKind[key]]?.length)
    )
      issues.push(label + '已有实际记录，请保持适用。');
    if (status !== 'notApplicable' && month && !isMonth(month)) issues.push(label + '计划月份无效。');
    if (status) optionalExecution[key] = status;
    else delete optionalExecution[key];
    const batchMonth = project.deliveryPlan?.[optionalBatchKind[key]]
      ?.map((row) => row.month)
      .sort()
      .at(-1);
    if ((batchMonth || month) && status !== 'notApplicable') plan[key] = batchMonth || month;
    else delete plan[key];
  }
  return { issues, optionalExecution, plan };
}
export const canEditTraining = (project) => nodeRecorded(project, 'signed') && !nodeRecorded(project, 'terminate');
export function updateTraining(project, { actual, status, month, batches }, today = nowMonth()) {
  if (!canEditTraining(project)) return { issues: ['签约后可维护培训记录。'] };
  const { training: previous, ...nodes } = project.nodes;
  const before = (a, b) => a.slice(0, b.length) < b.slice(0, a.length);
  if (previous && !actual && !batches?.length)
    return { issues: ['请填写更正后的培训完成时间，或登记实际培训批次。'] };
  if (
    actual &&
    (!isActualPeriod(actual, today, true) ||
      (nodes.filed && before(actual, nodes.filed)) ||
      (nodes.close && before(nodes.close, actual)))
  ) {
    return { issues: [`培训完成时间应为 ${FIRST_ACTUAL_YEAR} 年起的有效年月或年份，且在备案后、不晚于当前或已记录的履约关闭时间。`] };
  }
  if (actual) nodes.training = actual;
  const records = batches
    ? validateDeliveryActuals(
        { training: batches },
        { ...project, nodes, optionalExecution: { ...project.optionalExecution, training: status } },
        today
      )
    : { issues: [], deliveryActuals: {} };
  if (records.issues.length) return { issues: records.issues };
  const deliveryActuals = { ...project.deliveryActuals, ...records.deliveryActuals };
  const settings = updateOptionalExecution({ ...project, nodes, deliveryActuals }, { training: { status, month } });
  if (settings.issues.length) return { issues: settings.issues };
  const updated = {
    ...project,
    nodes,
    optionalExecution: settings.optionalExecution,
    plan: settings.plan,
    ...(batches ? { deliveryActuals } : {})
  };
  if (project.history) {
    const { training: oldPlan, ...expectedMonths } = project.history.expectedMonths ?? {};
    updated.history = {
      ...project.history,
      expectedMonths,
      ...(project.history.next === 'training' ? { next: '', nextDate: '' } : {})
    };
  }
  return { issues: [], project: updated };
}
