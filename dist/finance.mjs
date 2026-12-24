// The original route survives later changes to the furthest recorded milestone.
export function signingOrigin(p) {
  if (['filing','A','B','C','platform'].includes(p.signingOrigin)) return p.signingOrigin;
  if (p.history?.platformTransfer) return 'platform';
  const first = firstRecordedNode(p);
  if (['terminate','close'].includes(first)) return 'C';
  if (['signed','effective','transfer','deliveryTeam','budget','domestic','settlement','forecast','final'].includes(first)) return 'B';
  return first === 'filed' && !p.history ? 'filing' : 'A';
}

export function signingHint(origin) {
  return ['filing','A'].includes(origin)
    ? '<p>实际签约金额须在签约前最新获批概算的 80% 至 120% 以内（含边界）。同币种按原币，跨币种按折合美元核对。</p>' : '';
}

export function signingIssues(previous, project, adjustments) {
  if (!project.nodes?.signed || !['filing','A'].includes(signingOrigin(previous ?? project))) return [];
  const estimate = project.reviews?.estimate;
  const contract = project.contract;
  const changed = (a,b,keys) => keys.some(k => a?.[k] !== b?.[k]);
  if (previous?.nodes?.signed === project.nodes.signed &&
      !changed(previous.contract,contract,['amount','currency','usd']) &&
      !changed(previous.reviews?.estimate,estimate,['contractAmount','contractCurrency','contractAmountUsd'])) return [];
  const rows = adjustments === undefined ? adjustmentRows(project.financialAdjustments?.estimate)
    : Array.isArray(adjustments) ? adjustments : adjustments ? adjustmentRows(adjustments) : [];
  const latest = rows.filter(r => r.month?.slice(0, project.nodes.signed.length) <= project.nodes.signed).reduce((last,r) => !last || r.month >= last.month ? r : last, null);
  const basis = latest ?? { amount:estimate?.contractAmount, currency:estimate?.contractCurrency, usd:estimate?.contractAmountUsd };
  const same = basis.currency === contract?.currency;
  const comparable = r => same || r?.currency === '美元' ? r?.amount : r?.usd;
  const value = comparable(basis);
  const base = value == null || value === '' ? NaN : Number(value);
  const amount = comparable(contract);
  if (!Number.isFinite(base) || base <= 0 || !Number.isFinite(amount))
    return ['无法核验签约金额。请补齐有效的正数概算金额和实际签约金额，跨币种时请补齐双方折合美元金额。'];
  const unit = same ? basis.currency : '美元';
  const tolerance = Number.EPSILON * Math.max(amount,base) * 4;
  if (amount < base * 0.8 - tolerance || amount > base * 1.2 + tolerance)
    return ['对外签约金额较概算金额上下浮动超过 20%。' + (latest ? '最新调整后概算' : '概算') +
      base + ' ' + unit + '，实际签约 ' + amount + ' ' + unit + '。请核对签约金额或先办理概算调整。'];
  return [];
}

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

export function correctedFinancialIssues(previous, project, adjustments) {
  const issues = signingIssues(previous, project, adjustments);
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
