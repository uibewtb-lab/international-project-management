// 仅比较立项与概算。实际签约额不参与浮动校验。
export function estimateExceedsApproval(approval, estimate) {
  const comparableUSD = Number.isFinite(approval?.expectedAmountUsd) && Number.isFinite(estimate?.contractAmountUsd);
  const sameCurrency = approval?.expectedCurrency && approval.expectedCurrency === estimate?.contractCurrency;
  const baseline = comparableUSD ? approval.expectedAmountUsd : sameCurrency ? approval.expectedAmount : undefined;
  const amount = comparableUSD ? estimate.contractAmountUsd : sameCurrency ? estimate.contractAmount : undefined;
  return baseline > 0 && Number.isFinite(amount) && Math.abs(amount / baseline - 1) > 0.2 + Number.EPSILON;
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
    if (estimateExceedsApproval(approved, estimate))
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
