// 仅比较立项与概算。实际签约额不参与浮动校验。
export function estimateExceedsApproval(approval, estimate) {
  const comparableUSD = Number.isFinite(approval?.expectedAmountUsd) && Number.isFinite(estimate?.contractAmountUsd);
  const sameCurrency = approval?.expectedCurrency && approval.expectedCurrency === estimate?.contractCurrency;
  const baseline = comparableUSD ? approval.expectedAmountUsd : sameCurrency ? approval.expectedAmount : undefined;
  const amount = comparableUSD ? estimate.contractAmountUsd : sameCurrency ? estimate.contractAmount : undefined;
  return baseline > 0 && Number.isFinite(amount) && Math.abs(amount / baseline - 1) > 0.2 + Number.EPSILON;
}

// Older backups predate intakeNode. Consult the legacy source marker only during fallback.
export function firstRecordedNode(project) {
  return project.intakeNode ?? (project.entrySource === 'filing' ? 'filed' : project.history?.furthest ?? 'filed');
}

// Lock the original intake decision. Older backups only retain the last saved history marker.
export function importedAfterEstimate(p) {
  if (!p?.history || firstRecordedNode(p) === 'filed') return false;
  if (typeof p.history.estimateAtIntake === 'boolean') return p.history.estimateAtIntake;
  const key = firstRecordedNode(p);
  if (key === 'terminate') return Boolean(p.nodes?.estimate);
  return ['estimate','signed','effective','transfer','deliveryTeam','budget','domestic','settlement','forecast','final','close'].includes(key);
}

export function correctedFinancialIssues(previous, project) {
  const issues = [];
  const { approved, estimate, budget } = project.reviews ?? {};
  const prior = previous?.reviews ?? {};
  if (
    ['expectedAmount', 'expectedCurrency', 'expectedAmountUsd'].some(
      (key) => approved?.[key] !== prior.approved?.[key]
    ) ||
    ['contractAmount', 'contractCurrency', 'contractAmountUsd'].some(
      (key) => estimate?.[key] !== prior.estimate?.[key]
    )
  ) {
    if (project.level !== '小额纯贸易' && !importedAfterEstimate(project) && estimateExceedsApproval(approved, estimate))
      issues.push('概算金额较立项预计签约金额浮动超过 20%。请核对 OA 批准的立项金额和概算记录。');
  }
  if (
    (budget?.profitRate !== prior.budget?.profitRate ||
      estimate?.profitRate !== prior.estimate?.profitRate ||
      (budget?.profitRateReason ?? '') !== (prior.budget?.profitRateReason ?? '')) &&
    Number.isFinite(budget?.profitRate) &&
    Number.isFinite(estimate?.profitRate) &&
    budget.profitRate < estimate.profitRate &&
    !budget.profitRateReason?.trim()
  )
    issues.push('预算毛利率低于概算毛利率，请在预算记录填写差异原因。');
  return issues;
}

export function financialLabel(node, label) {
  return label.startsWith(node) ? label : node + label;
}

// Legacy records contain only the latest adjustment. Earlier revisions are flat, oldest first.
export function adjustmentRows(record) {
  if (!record) return [];
  const { earlier = [], ...latest } = record;
  return [...earlier, latest];
}
