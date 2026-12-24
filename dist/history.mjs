import { contractAt, priorEffectiveLimit, revisionIssues } from './revisions.mjs';
import { FIRST_ACTUAL_YEAR, isActualPeriod } from './catalog.mjs';
import { signingIssues, signingOrigin, firstRecordedNode, importedAfterEstimate, financialLabel, correctedFinancialIssues } from './finance.mjs';
import { readFinancialAmount, reviewFields } from './lifecycle.mjs';
import {
  departments,
  levels,
  businessCategories,
  currencies,
  nodeNames,
  chain,
  teamKeys,
  hasProjectTeams,
  isDate,
  isMonth,
  nowMonth,
  existingProject,
  existingOA,
  validateMemberRoster,
  lifecycleEntries,
  normalizeHistoricalFurthest,
  closed,
  nodeRecorded,
  historyCovered,
  inactiveNode,
  teamSkipped,
  deliveryNodes,
  projectNodeOrder,
  optionalExecutionNodes,
  updateOptionalExecution,
  validateDeliveryPlan,
  saveDeliveryPlan,
  batchDeliveryNodes,
  validateDeliveryActuals,
  validateEffectivenessEvents,
  formatEffectivenessEvents,
  readEffectivenessMoney,
  historicalOptionalMilestones,
  updateReceiptPlan,
  receiptAllocationIssues,
  updatePlanMonths,
  effectiveProjectPlan,
  canCorrectNode,
  correctNodes,
  correctedDateIssues
} from './model.mjs';

export const historyKinds = {
  A: 'OA已备案未签约',
  B: '已签约或正在执行',
  C: '已完成履约关闭'
};
export const historicalExecutionState = (value) => ({ 是: 'running', 履约工作已完成: 'finished' })[value] ?? '';
export const knownGaps = ['approved', 'estimate', 'transfer', 'budget', 'settlement', 'forecast', 'final'];
export const historicalNodes = [...chain, ...deliveryNodes];
const money = (value) => (value === '' || value == null ? null : Number(value));
const position = (key) => chain.indexOf(key);
const validMoney = (value) => Number.isFinite(value) && value >= 0;
const actualDate = (date) => /^20\d{2}$/.test(date) || isMonth(date);
const knownBefore = (a, b) => a.slice(0, Math.min(a.length, b.length)) < b.slice(0, Math.min(a.length, b.length));

export const historyMarketingNodes = chain.slice(0, position('transfer'));
export const historyApplicableNodes = (level) =>
  chain.filter(
    (key) =>
      key !== 'deliveryTeam' &&
      (key !== 'approved' || level !== '小额纯贸易') &&
      (key !== 'salesTeam' || hasProjectTeams(level))
  );
// Only restrict the first entry. A terminated project can have any marketing predecessor.
export function intakeNodes(level, route) {
  const nodes = historyApplicableNodes(level);
  const unsigned = key => historyMarketingNodes.includes(key) && !['signed','effective'].includes(key);
  if (route === 'A') return nodes.filter(unsigned);
  if (route === 'B') return nodes.filter(key => !unsigned(key));
  return nodes;
}
export function recordedHistoryFurthest(project) {
  const stored = normalizeHistoricalFurthest(project.history?.furthest, project.nodes, project.level);
  return project.nodes.terminate
    ? 'terminate'
    : (historyApplicableNodes(project.level).findLast((key) => key === stored || project.nodes[key]) ?? 'filed');
}

export const historyCanRecordDeliveryTeam = (furthest, level) =>
  hasProjectTeams(level) && furthest !== 'terminate' && position(furthest) >= position('signed');
export function historyReachedNodes(level, furthest, beforeTermination) {
  const earlier = furthest === 'terminate' ? beforeTermination : furthest === 'domestic' ? 'budget' : furthest;
  const reached = historyApplicableNodes(level).filter(
    (key) => key !== 'terminate' && position(key) <= position(earlier)
  );
  return furthest === 'terminate' ? [...reached, 'terminate'] : reached;
}

// The editable milestone, including the pre-termination position, drives the whole form.
export function historyFormStage(level, furthest, beforeTermination) {
  const reached = historyReachedNodes(level, furthest, beforeTermination);
  const signed = reached.includes('signed');
  const terminated = furthest === 'terminate';
  const kind = !furthest ? '' : terminated || furthest === 'close' ? 'C' : signed ? 'B' : 'A';
  return {
    reached, signed, kind,
    label: terminated ? '营销关闭（终止）' : historyKinds[kind] ?? '请选择最远已达节点',
    delivery: signed && !terminated,
    subcontracts: reached.includes('budget'),
    settlement: reached.includes('settlement')
  };
}

export const historyRosterLabels = {
  salesTeam: '推销项目组成员名单',
  deliveryTeam: '执行项目组成员名单',
  marketing: '项目营销主要成员名单',
  execution: '项目执行主要成员名单'
};

export function historyRosterKeys(level, furthest, beforeTermination, skipped = []) {
  const reached = historyReachedNodes(level, furthest, beforeTermination);
  const approved = reached.includes('approved');
  if (level === '一般项目')
    return [approved ? 'marketing' : '', reached.includes('transfer') ? 'execution' : ''].filter(Boolean);
  if (!hasProjectTeams(level)) return [];
  return [approved ? 'salesTeam' : '', historyCanRecordDeliveryTeam(furthest, level) ? 'deliveryTeam' : ''].filter(
    (key) => key && !skipped.includes(key)
  );
}

export const historyFinancialNodes = ['estimate', 'budget'];
export const historyDeliveryOrder = deliveryNodes;
export const historyPlanOrder = projectNodeOrder
  .flatMap((key) => {
    if (key === 'salesTeam' || key === 'terminate') return [];
    if (key === 'estimate') return [key, 'salesTeam'];
    return [key];
  })
  .concat('terminate');
export const historyFormPlanOrder = historyPlanOrder.filter(
  (key) =>
    ![
      'transfer',
      'budget',
      ...Object.values(batchDeliveryNodes).filter((node) => !optionalExecutionNodes.includes(node))
    ].includes(key)
);

export function historyPlanNodes(project, furthest, kind) {
  if (furthest === 'domestic') furthest = 'budget';
  if (position(furthest) < 0 || ['terminate', 'close'].includes(furthest) || kind === 'C') return [];
  const reached = historyReachedNodes(project.level, furthest);
  const timedDelivery = historyDeliveryOrder.filter((key) => key !== 'training');
  const delivered = timedDelivery.findLastIndex((key) => project.nodes[key]);
  return historyPlanOrder.filter(
    (key) =>
      !reached.includes(key) &&
      !project.nodes[key] &&
      project.teams?.[key]?.status !== 'established' &&
      !inactiveNode(project, key) &&
      !teamSkipped(project, key) &&
      !(
        key === 'terminate' &&
        (reached.includes('transfer') || kind === 'W' || ['running', 'finished'].includes(project.workState))
      ) &&
      !((kind === 'W' || project.workState === 'finished') && historyDeliveryOrder.includes(key)) &&
      !(timedDelivery.includes(key) && timedDelivery.indexOf(key) <= delivered)
  );
}

export function editableHistoryPlanNodes(project, furthest, kind, beforeTermination) {
  const reached = historyReachedNodes(project.level, furthest, beforeTermination);
  const editable = new Set(historyPlanNodes(project, furthest, kind));
  if (reached.includes('approved')) for (const key of historicalOptionalMilestones) editable.add(key);
  return [...editable];
}

export function validateHistorical(draft, existing, today = nowMonth()) {
  const errors = [],
    warnings = [];
  const mark = (field, message) => errors.push({ field, message });
  const { name, department, country, level, currency } = draft;
  const platform = draft.manual && (draft.previous ? draft.previous.history?.platformTransfer === true : draft.platformTransfer === true);
  const kind = draft.kind === 'W' ? 'B' : draft.kind;
  const workState =
    draft.kind === 'W' ? 'finished' : kind === 'B' ? historicalExecutionState(draft.executionKnown) : '';
  const businessCategory = draft.businessCategory ?? draft.previous?.businessCategory ?? '';
  const showTeams = hasProjectTeams(level);
  const teams = { ...(showTeams ? (draft.teams ?? {}) : (draft.previous?.teams ?? {})) };
  const nodes = Object.fromEntries(lifecycleEntries(draft.nodes));
  const furthest = normalizeHistoricalFurthest(draft.furthest, nodes, level);
  if (!showTeams) {
    if (teamKeys.some((key) => nodes[key] || draft.teams?.[key] || draft.furthest === key))
      warnings.push('项目组信息仅适用于重点项目。');
    for (const key of teamKeys) delete nodes[key];
  }
  const manual = draft.manual === true;
  if (manual && !draft.previous && draft.intakeRoute &&
      !intakeNodes(level,draft.intakeRoute).includes(furthest))
    mark('当前最远已达节点','所选节点与录入入口不符，请返回项目录入重新选择。');
  const previous = draft.previous;
  const changes = draft.editChanges;
  const changed = (...fields) => !changes || fields.some((field) => changes.has(field));
  const priorFurthest = previous ? recordedHistoryFurthest(previous) : '';
  const priorTermination =
    priorFurthest === 'terminate' ? historyMarketingNodes.findLast((key) => previous.nodes[key]) : '';
  const priorReached = previous ? historyReachedNodes(previous.level, priorFurthest, priorTermination) : [];
  if (manual && previous) {
    for (const [key, month] of lifecycleEntries(previous.nodes)) {
      if (
        month &&
        !nodes[key] &&
        chain.includes(key) &&
        key !== 'bid' &&
        key !== 'domestic' &&
        !(key === 'settlement' && draft.subcontractManagedSettlement)
      )
        mark(nodeNames[key], '已有完成日期。若需撤销节点，请先在项目详情退回节点。');
    }
  }
  const reviews = { ...draft.previous?.reviews };
  const incomplete = (manual ? (previous?.history?.incomplete ?? []) : (draft.incomplete ?? [])).filter(
    (key) => key !== 'domestic' && (!manual || (!nodes[key] && key !== furthest))
  );
  const reached = historyReachedNodes(level, furthest, draft.beforeTermination);
  const pendingTransfer = reached.includes('transfer') && furthest !== 'transfer' && !nodes.transfer;
  if (pendingTransfer) {
    if (!incomplete.includes('transfer')) incomplete.push('transfer');
    warnings.push('营销关闭（转执行）尚未登记，可日后填写。');
  }
  const signed = manual
    ? reached.includes('signed')
    : Boolean(nodes.signed || kind === 'B' || (furthest !== 'terminate' && position(furthest) >= position('signed')));
  const preserveContract =
    previous && signed === nodeRecorded(previous, 'signed') && !changed('actual', 'currency', 'usd');
  const terminated = Boolean(nodes.terminate || furthest === 'terminate');
  const completed = Boolean(nodes.close || furthest === 'close');
  const ended = terminated || completed;
  const actual = money(draft.actual),
    usd = money(draft.usd);
  if (!name) mark('项目名称', '请填写项目名称。');
  if ((!platform || department) && !departments.includes(department)) mark('地区部', '请选择有效的地区部。');
  if (!platform && !country) mark('国别', '请填写国别。');
  if ((!platform || level) && !levels.includes(level)) mark('项目级别', '请选择有效的项目级别。');
  if (businessCategory && !businessCategories.includes(businessCategory))
    mark('项目主业类别', '请选择有效的项目主业类别。');
  if (!Object.hasOwn(historyKinds, kind)) mark('录入时项目阶段', '请选择录入时的实际项目阶段。');
  if (!chain.includes(furthest)) mark('当前最远已达节点', '请选择已达节点。');
  if (name && existingProject(draft, existing)) mark('项目名称', '同一地区部已有同名项目，请核对台账。');
  if (existingOA(draft, existing)) mark('OA 备案编号', '同一地区部已登记此备案编号，请核对原项目。');
  if (level === '小额纯贸易' && (nodes.approved || furthest === 'approved')) mark('立项', '小额纯贸易项目不适用。');

  if (draft.rosters) {
    const skipped = teamKeys.filter((key) => teams[key]?.status === 'skipped');
    const beforeTermination = draft.beforeTermination ?? historyMarketingNodes.findLast((key) => nodes[key]);
    const allowed = historyRosterKeys(level, furthest, beforeTermination, skipped);
    for (const [key, roster] of Object.entries(draft.rosters)) {
      const label = historyRosterLabels[key];
      if (!label) continue;
      const members = roster.filter((member) => member.name || member.role);
      if (!allowed.includes(key)) {
        if (!manual && members.length) mark(label, '与项目级别、已达节点或项目组成立状态不符。');
        continue;
      }
      for (const issue of validateMemberRoster(members, false)) mark(label, issue);
      if (key === 'marketing') {
        if (members.length || reviews.approved?.marketingMembers)
          reviews.approved = { ...reviews.approved, marketingMembers: members };
      } else if (key === 'execution') {
        if (members.length || reviews.transfer?.executionMembers)
          reviews.transfer = { ...reviews.transfer, executionMembers: members };
      } else if (members.length || teams[key]) {
        const { reason, ...previousTeam } = teams[key] ?? {};
        teams[key] = { ...previousTeam, status: nodes[key] ? 'established' : 'pending', members };
      }
    }
  }
  if (manual || draft.financials) {
    for (const key of historyFinancialNodes) {
      if (!reached.includes(key) && !(nodes[key] && !manual)) {
        if (!manual && Object.values(draft.financials?.[key] ?? {}).some((value) => value !== '' && value != null)) {
          mark(nodeNames[key] + '信息', '达到该节点后才能填报。');
        }
        continue;
      }
      const wasReached = draft.previous && (nodeRecorded(draft.previous, key) || historyCovered(draft.previous, key));
      if (
        (wasReached || priorReached.includes(key)) &&
        changes &&
        ![...changes].some(
          (field) =>
            field.startsWith('history-' + key + '-') ||
            (field === 'review-budget-profitRateReason' && key === 'budget')
        )
      )
        continue;
      const draftReview = draft.financials?.[key] ?? {};
      const required = manual ? (!platform && !wasReached) || Number.isFinite(reviews[key]?.contractAmount) : key === 'estimate';
      const { record, issues } = readFinancialAmount(key, draftReview, reviews[key], { required });
      for (const [label, message] of issues) mark(financialLabel(nodeNames[key], label), message);
      const profitRate = money(draftReview.profitRate);
      if (Number.isFinite(profitRate)) record.profitRate = profitRate;
      else if ((!platform && !wasReached) || Number.isFinite(reviews[key]?.profitRate) || draftReview.profitRate) {
        mark(nodeNames[key] + '毛利率（%）', '请填写有效的毛利率。');
      }
      if (
        draft.supplemental &&
        key === 'budget' &&
        !Number.isFinite(record.contractAmount) &&
        !draftReview.contractCurrency
      ) {
        warnings.push('预算金额和币种待补。');
      }
      if (key === 'budget' && Object.hasOwn(draftReview, 'profitRateReason'))
        record.profitRateReason = draftReview.profitRateReason;
      if (Object.keys(record).length) reviews[key] = record;
    }
  }
  if (manual) {
    if (
      furthest === 'terminate' && (!platform || draft.beforeTermination) &&
      (!historyMarketingNodes.includes(draft.beforeTermination) ||
        !historyApplicableNodes(level).includes(draft.beforeTermination))
    ) {
      mark('终止前最远已达节点', '请选择终止前实际完成的最远节点。');
    }
    for (const key of reached) {
      if (platform && !nodes[key]) continue;
      if (
        key !== furthest &&
        key !== draft.beforeTermination &&
        teamKeys.includes(key) &&
        teams[key]?.status === 'skipped'
      )
        continue;
      if (key === 'transfer' && pendingTransfer) continue;
      if (key === 'forecast' && furthest !== key && !nodes[key]) continue;
      if (key === 'settlement' && (furthest !== key || draft.subcontractManagedSettlement) && !nodes[key]) continue;
      if (
        !nodes[key] &&
        priorReached.includes(key) &&
        !previous.nodes[key] &&
        (key !== furthest || furthest === priorFurthest)
      )
        continue;
      if (!actualDate(nodes[key] ?? '')) mark(nodeNames[key], '请填写完成年月（YYYY-MM）或年份（YYYY）。');
    }
    for (const key of chain) {
      if (!nodes[key] || reached.includes(key)) continue;
      if (key === 'deliveryTeam' && historyCanRecordDeliveryTeam(furthest, level)) {
        if (
          !nodes[key] &&
          draft.previous &&
          key !== furthest &&
          historyReachedNodes(level, draft.previous.history?.furthest, draft.beforeTermination).includes(key) &&
          !draft.previous.nodes[key]
        )
          continue;
        if (!actualDate(nodes[key] ?? '')) mark(nodeNames[key], '请填写完成年月（YYYY-MM）或年份（YYYY）。');
      } else mark(nodeNames[key], '请核对当前最远已达节点的选择。');
    }

  }

  for (const [key, date] of Object.entries(nodes)) {
    if (previous?.nodes[key] === date && previous.nodes.filed === nodes.filed) continue;
    if (!isActualPeriod(date, today, true))
      mark(nodeNames[key], `请输入 ${FIRST_ACTUAL_YEAR} 年起且不晚于当前月的年月或年份。`);
    else if (nodes.filed && knownBefore(date, nodes.filed)) mark(nodeNames[key], '完成时间不能早于备案。');
    const parallelMilestones =
      (key === 'transfer' && furthest === 'effective') ||
      (key === 'effective' && furthest === 'transfer') ||
      (key === 'deliveryTeam' && historyCanRecordDeliveryTeam(furthest, level));
    if (
      !parallelMilestones &&
      furthest !== 'terminate' &&
      key !== 'terminate' &&
      chain.includes(furthest) &&
      position(key) > position(furthest)
    )
      mark(nodeNames[key], '已达记录晚于当前最远节点，请核对。');
  }
  if (
    terminated &&
    (completed ||
      nodes.transfer ||
      chain.slice(position('deliveryTeam')).some((key) => nodes[key]) ||
      deliveryNodes.some((key) => nodes[key]))
  ) {
    mark('营销关闭（终止）', '终止与转入执行路径互斥。');
  }
  if ((terminated && furthest !== 'terminate') || (completed && furthest !== 'close'))
    mark('当前最远已达节点', '请选择对应的关闭节点。');
  if (kind === 'C' && !ended) mark('录入时项目阶段', '归档项目须达成营销终止或履约关闭。');
  if (ended && kind !== 'C') warnings.push('检测到关闭节点，项目阶段将按关闭节点显示。');
  if (!ended && ((kind === 'A' && signed) || (kind === 'B' && position(furthest) < position('signed'))))
    mark('录入时项目阶段', '请选择与签约状态一致的项目阶段。');
  if (!signed && deliveryNodes.some((key) => nodes[key])) mark('实际交付进度', '请先填写签约信息。');

  if (!preserveContract) {
    if (!manual && signed && !nodes.signed) mark('对外合同（签约）', '请填写实际签约时间。');
    if (((!manual && signed) || actual !== null) && !validMoney(actual))
      mark('实际签约金额', '请填写有效的非负金额。');
    if (((!manual && signed) || actual !== null || currency || usd !== null) && !currencies.includes(currency))
      mark('签约币种', '请填写美元、欧元或人民币，不会默认币种。');
    if (!signed && (actual !== null || usd !== null || currency))
      mark('实际签约金额', '未签约项目请清空签约金额和币种。');
    if (manual && signed && actual === null && draft.previous?.contract)
      mark('实际签约金额', '请填写有效的实际签约金额及币种。');
    if (manual && signed && actual === null) warnings.push('签约金额待补。金额补齐后才进入签约统计。');
    if (usd !== null && actual === null) mark('约合美元金额', '请先填写签约金额。');
    if (usd !== null && !validMoney(usd)) mark('约合美元金额', '请填写有效的非负金额。');
    if (signed && currencies.includes(currency) && currency !== '美元' && usd === null)
      mark('约合美元金额', '非美元合同须填写实际签约的约合美元金额。');
  }

  for (const key of teamKeys.filter((key) => showTeams && teams[key]?.status === 'skipped')) {
    if (nodes[key] || furthest === key) mark(nodeNames[key], '不成立与已达成记录互斥。');
    if (level === '重点项目' && !teams[key].reason) mark(nodeNames[key], '重点项目不成立时须填写原因。');
  }
  for (const node of incomplete) {
    if (!knownGaps.includes(node) || nodes[node] || furthest === node)
      mark(nodeNames[node] ?? '已达节点', '已达成与明确未办理不能同时登记。');
  }
  if (draft.next && draft.next !== 'domestic' && !historicalNodes.includes(draft.next))
    mark('下一待办节点', '请选择有效的节点。');
  if (draft.nextDate && !draft.next) mark('下一待办节点', '填写计划时间时须选择节点。');
  if (draft.nextDate && !isDate(draft.nextDate) && !isMonth(draft.nextDate))
    mark('下一节点计划完成日期', '请填写完整日期或年月。');
  const supplementalPlans = {};
  let effectivePlanMoney = previous?.effectivePlanMoney;
  let effectiveActualMoney = previous?.effectiveActualMoney;
  const approval = draft.approvalReview?.amount ?? draft.supplemental?.approval ?? {};
  const reachedApproval = level !== '小额纯贸易' && (Boolean(nodes.approved) || reached.includes('approved'));
  const estimateAtIntake = previous ? importedAfterEstimate(previous) : reached.includes('estimate');
  const crossingEstimate = reached.includes('estimate') && !priorReached.includes('estimate');
  const requiresApprovalMoney =
    !platform && reachedApproval &&
    !estimateAtIntake &&
    (!priorReached.includes('approved') || crossingEstimate ||
      (!priorReached.includes('estimate') && changed('approvalAmount', 'approvalCurrency', 'approvalUsd')));
  const approvalChanged = changed('approvalAmount', 'approvalCurrency', 'approvalUsd');
  if (requiresApprovalMoney || (approvalChanged && Object.values(approval).some(Boolean))) {
    const { record, issues } = readFinancialAmount(
      'estimate',
      approval,
      {},
      {
        required: true
      }
    );
    if (!reachedApproval) mark('立项预计签约金额', '仅适用于已立项项目。');
    for (const [label, message] of issues) mark(label === '币种' ? '立项预计签约币种' : '立项预计签约金额', message);
    const original = record.contractAmount,
      currency = record.contractCurrency,
      usd = record.contractAmountUsd;
    if (requiresApprovalMoney && Number.isFinite(original) && !Number.isFinite(usd))
      mark('立项预计签约折合美元金额', '尚未完成概算的非美元项目须填写折合美元金额。');
    if (original === 0 || usd === 0) mark('立项预计签约金额', '请填写大于 0 的金额。');
    if (!issues.length)
      reviews.approved = {
        ...reviews.approved,
        ...(Number.isFinite(original) ? { expectedAmount: original, expectedCurrency: currency } : {}),
        expectedAmountUsd: usd
      };
  }
  if (reachedApproval && draft.approvalReview) {
    const { initialTech, reference, tender, bidDeadline, amountApprovalMonth, amountApprovalReference } =
      draft.approvalReview;
    const options = reviewFields({ level }, 'approved').find(([name]) => name === 'initialTech')?.[2] ?? [];
    if (initialTech && !options.includes(initialTech)) mark('初步技术方案', '请选择有效的评审或免评结果。');
    if (tender && !['是', '否'].includes(tender)) mark('是否为投标项目', '请选择是或否。');
    if (tender === '是' && !isDate(bidDeadline)) mark('截标日期', '投标项目须填写有效的截标日期。');
    const fields = {
      ...(initialTech ? { initialTech } : {}),
      ...(reference ? { reference } : {}),
      ...(tender ? { tender: tender === '是', bidDeadline: tender === '是' ? bidDeadline : '' } : {})
    };
    if (
      amountApprovalMonth !== undefined &&
      (amountApprovalMonth !== reviews.approved?.amountApprovalMonth ||
        amountApprovalReference !== reviews.approved?.amountApprovalReference)
    ) {
      if (!isMonth(amountApprovalMonth) || amountApprovalMonth > today || !amountApprovalReference)
        mark('OA 批准年月', '请填写有效的 OA 批准年月及立项单号或材料索引。');
      Object.assign(fields, { amountApprovalMonth, amountApprovalReference });
    }
    if (Object.keys(fields).length) reviews.approved = { ...reviews.approved, ...fields };
  }
  if (draft.supplemental) {
    const { effectivePlan, plans } = draft.supplemental;
    const moneyIssues = [];
    if (effectivePlan.month) {
      if (!isMonth(effectivePlan.month)) mark('计划生效年月', '请填写有效的计划年月。');
      supplementalPlans.effective = effectivePlan.month;
    }
    if (effectivePlan.amount || effectivePlan.currency) {
      if (!effectivePlan.month) mark('计划生效年月', '填写生效计划金额时须同时登记计划年月。');
      effectivePlanMoney = readEffectivenessMoney(effectivePlan, '计划生效金额', moneyIssues);
    }
    for (const issue of moneyIssues) mark('生效金额', issue);
    for (const { key, month, label } of plans) {
      if (
        !historyPlanOrder.includes(key) ||
        key === 'effective' ||
        (Object.values(batchDeliveryNodes).includes(key) && key !== 'training') ||
        !isMonth(month) ||
        Object.hasOwn(supplementalPlans, key)
      ) {
        mark('其他节点计划', '请填写有效且不重复的「节点名称 | YYYY-MM」：' + label);
      } else supplementalPlans[key] = month;
    }
    if (
      draft.nextDate &&
      supplementalPlans[draft.next] &&
      supplementalPlans[draft.next] !== draft.nextDate.slice(0, 7)
    ) {
      mark('下一节点计划完成日期', '同一节点的计划月份须一致。');
    }
  }
  const effectiveActual = draft.effectiveActual ?? draft.supplemental?.effectiveActual;
  if ((!platform && draft.effectiveActual) || (effectiveActual && (effectiveActual.amount || effectiveActual.currency))) {
    if (!signed || !nodes.effective) mark('实际生效金额', '请先填写签约信息和实际生效时间。');
    const moneyIssues = [];
    effectiveActualMoney = readEffectivenessMoney(effectiveActual, '实际生效金额', moneyIssues);
    for (const issue of moneyIssues) mark('生效金额', issue);
  }
  const futureKeys = draft.planMonths
    ? []
    : manual && draft.futurePlans
      ? editableHistoryPlanNodes(
          {
            level,
            teams,
            nodes,
            plan: previous?.plan ?? {},
            subcontracts: previous?.subcontracts,
            workState,
            optionalExecution: { ...previous?.optionalExecution, ...draft.optionalExecution }
          },
          furthest,
          kind,
          draft.beforeTermination
        )
      : null;
  const editedPlanKeys = (futureKeys ?? []).filter(
    (key) =>
      (!draft.deliveryPlan || historyFormPlanOrder.includes(key)) &&
      (!historicalOptionalMilestones.includes(key) || Object.hasOwn(draft.futurePlans, key))
  );
  for (const key of editedPlanKeys) {
    const month = draft.futurePlans[key];
    if (month && !isMonth(month)) mark(nodeNames[key], '请填写有效的计划年月。');
  }
  const optionalDrafts = Object.fromEntries(
    optionalExecutionNodes.map((key) => [
      key,
      {
        status: draft.optionalExecution?.[key] ?? previous?.optionalExecution?.[key] ?? '',
        month: futureKeys?.includes(key)
          ? (draft.futurePlans[key] ?? '')
          : !futureKeys && manual && draft.optionalExecution
            ? (draft.expectedMonths?.[key] ?? '')
            : (supplementalPlans[key] ?? (previous ? effectiveProjectPlan(previous)[key] : '') ?? '')
      }
    ])
  );
  const optional = updateOptionalExecution(
    {
      nodes,
      plan: previous?.plan ?? {},
      optionalExecution: previous?.optionalExecution,
      deliveryActuals: previous?.deliveryActuals
    },
    optionalDrafts
  );
  for (const issue of optional.issues) mark('培训与工厂验收', issue);
  const detailedPlans = { ...draft.deliveryPlan };
  if (
    !signed &&
    detailedPlans.receipts?.some(
      (row) => row.name || row.month || row.ratio !== '' || Boolean(row.amount) || row.currency
    )
  )
    mark('收汇计划', '请先登记对外合同签约。');
  const details = validateDeliveryPlan(detailedPlans);
  const actualDetails = validateDeliveryActuals(
    draft.deliveryActuals ?? {},
    {
      nodes,
      plan: previous?.plan,
      deliveryPlan: { ...previous?.deliveryPlan, ...details.deliveryPlan },
      deliveryActuals: previous?.deliveryActuals,
      optionalExecution: optional.optionalExecution
    },
    today
  );
  for (const issue of actualDetails.issues) mark('实际交付进度', issue);
  if ((!signed || terminated) && Object.values(actualDetails.deliveryActuals).some((rows) => rows.length)) {
    mark('实际交付进度', '请先登记签约，并核对项目是否已营销终止。');
  }
  for (const issue of details.issues) mark('交付计划', issue);
  if (errors.length) return { errors, warnings };

  const legacyNodes = Object.fromEntries(
    ['bid', ...(!showTeams ? teamKeys : [])]
      .filter((key) => previous?.nodes[key])
      .map((key) => [key, previous.nodes[key]])
  );
  let project = {
    ...previous,
    id: draft.id,
    name,
    department,
    country,
    level,
    businessCategory,
    owner: draft.owner,
    manager: draft.manager,
    oaReference: draft.oaReference,
    nodes: { ...legacyNodes, ...nodes },
    teams,
    ...(Object.keys(reviews).length ? { reviews } : {}),
    contract: preserveContract
      ? previous.contract
      : signed && actual !== null
        ? { ...previous?.contract, amount: actual, currency, usd }
        : null,
    signingOrigin: previous ? signingOrigin(previous) : platform ? 'platform' :
      (['filing','A','B','C','platform'].includes(draft.signingOrigin) ? draft.signingOrigin : kind),
    intakeNode: previous ? firstRecordedNode(previous) : furthest,
    plan: {
      ...optional.plan,
      ...Object.fromEntries(
        Object.entries(supplementalPlans).filter(([key]) => !optionalExecutionNodes.includes(key))
      )
    },
    optionalExecution: optional.optionalExecution,
    sample: previous?.sample ?? false,
    ...(Object.keys(actualDetails.deliveryActuals).length
      ? { deliveryActuals: { ...previous?.deliveryActuals, ...actualDetails.deliveryActuals } }
      : {}),
    ...(effectivePlanMoney ? { effectivePlanMoney } : {}),
    workState: !ended ? workState : '',
    history: {
      ...previous?.history,
      ...(platform ? { platformTransfer: true } : {}),
      estimateAtIntake,
      signed,
      incomplete,
      furthest,
      addedMonth: previous?.history?.addedMonth ?? today,
      note: draft.note,
      blocker: draft.blocker,
      next: draft.next === 'domestic' ? '' : draft.next,
      nextDate: draft.next === 'domestic' ? '' : draft.nextDate,
      baseline: draft.baseline,
      ...(previous?.history?.originalContract !== undefined
        ? { originalContract: previous.history.originalContract }
        : {}),
      expectedMonths: Object.fromEntries(
        Object.entries(futureKeys ? (previous?.history?.expectedMonths ?? {}) : (draft.expectedMonths ?? {})).filter(
          ([key]) => !optionalExecutionNodes.includes(key) && !editedPlanKeys.includes(key)
        )
      )
    }
  };
  if(draft.contractRevisions)project.contractRevisions=draft.contractRevisions;
  for(const message of revisionIssues(project,today))mark('合同修订',message);
  if (nodes.effective && effectiveActualMoney) project.effectiveActualMoney = effectiveActualMoney;
  else delete project.effectiveActualMoney;
  const eventSource =
    draft.effectiveEvents ??
    draft.supplemental?.effectiveEvents ??
    (previous?.effectiveEvents ? formatEffectivenessEvents(previous.effectiveEvents) : '');
  if (previous?.effectiveEvents?.length && !eventSource && nodes.effective)
    mark('生效与撤销明细', '请保留至少一笔生效明细。');
  if (eventSource || previous?.effectiveEvents) {
    const result = validateEffectivenessEvents(project, eventSource, today);
    for (const issue of result.issues) mark('生效与撤销明细', issue);
    project.effectiveEvents = result.rows;
    if (result.rows.length) delete project.effectiveActualMoney;
  }
  if (project.effectiveActualMoney && nodes.effective &&
      (project.contractRevisions?.length || Number.isFinite(project.contract?.amount))) {
    const m=nodes.effective;
    const value=project.effectiveActualMoney.amount;
    if(project.effectiveActualMoney.currency!==project.contract?.currency||
      Math.round(value*100)>Math.max(Math.round(contractAt(project,m)*100),priorEffectiveLimit(project,m,0,value)))
      mark('实际生效金额','请按生效当月合同金额及签约币种核对，新增生效额请逐笔填写。');
  }
  if (manual) {
    const correctionRecords = Object.fromEntries(
      Object.entries(draft.nodeReviews ?? {})
        .filter(([key]) => canCorrectNode(project, key))
        .map(([key, review]) => [key, { month: nodes[key], review }])
    );
    if (Object.keys(correctionRecords).length) {
      const corrected = correctNodes(project, correctionRecords, today);
      for (const issue of corrected.issues) mark('节点记录', issue);
      if (corrected.project) project = corrected.project;
    }
    for (const issue of previous ? correctedFinancialIssues(previous, project, draft.adjustments?.estimate) : [])
      mark('节点记录', issue);
  }
  if (!previous)
    for (const issue of signingIssues(null, project, draft.adjustments?.estimate)) mark('实际签约金额', issue);
  if (draft.closureNote) {
    const key = nodes.terminate ? 'terminate' : nodes.close ? 'close' : '';
    if (!key) mark('合同叫停或终止原因', '请同时填写相应的关闭节点。');
    else
      project.reviews = { ...project.reviews, [key]: { ...project.reviews?.[key], closureNote: draft.closureNote } };
  }
  const old = previous?.history;
  if (old?.nextDate && !futureKeys && project.plan[old.next] === old.nextDate.slice(0, 7))
    delete project.plan[old.next];
  for (const key of editedPlanKeys.filter((key) => !optionalExecutionNodes.includes(key))) {
    const month = draft.futurePlans[key];
    if (month) project.plan[key] = month;
    else delete project.plan[key];
  }
  if (
    draft.next !== 'domestic' &&
    draft.nextDate &&
    !inactiveNode(project, draft.next) &&
    !teamSkipped(project, draft.next) &&
    (old?.next === draft.next ||
      (!closed(project) && !nodeRecorded(project, draft.next) && !historyCovered(project, draft.next)))
  ) {
    project.plan[draft.next] = draft.nextDate.slice(0, 7);
  }
  if (!nodes.filed) warnings.push('备案月份未记录，可后续填写。');
  const monthly = updatePlanMonths(project, draft.planMonths ?? {});
  for (const issue of monthly.issues) mark('里程碑计划', issue);
  const receiptUpdate = updateReceiptPlan(
    monthly.project,
    details.deliveryPlan.receipts,
    draft.receiptPlanSettings,
    today
  );
  if (!previous && draft.receiptPlanChanges?.length)
    receiptUpdate.project.receiptPlanChanges = draft.receiptPlanChanges;
  const updated = saveDeliveryPlan(receiptUpdate.project, details.deliveryPlan);
  for (const issue of correctedDateIssues(previous, updated, today))
    mark('节点记录', issue);
  const checkAllocation =
    !changes || Boolean(details.deliveryPlan.receipts || actualDetails.deliveryActuals.receipts);
  for (const issue of [...receiptUpdate.issues, ...(checkAllocation ? receiptAllocationIssues(updated) : [])])
    mark('收汇', issue);
  return errors.length ? { errors, warnings } : { errors, warnings, project: updated };
}
