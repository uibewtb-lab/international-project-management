import { readRevisions } from './ui-revisions.mjs';
import { lifecycleReview, financialAmountFields } from './lifecycle.mjs';
import { teamKeys, historicalOptionalMilestones, optionalExecutionNodes } from './model.mjs';
import {
  historyMarketingNodes,
  historyApplicableNodes,
  intakeNodes,
  historyCanRecordDeliveryTeam,
  historyFormStage,
  historyRosterKeys,
  historicalNodes,
  historyDeliveryOrder,
  historyFormPlanOrder,
  historyRosterLabels,
  historyFinancialNodes
} from './history.mjs';
import { nodeOptions, val, moneyValue } from './ui-fields.mjs';
import { readReviewAmount, getReviews, readEffectivenessFields } from './ui-finance.mjs';
import { receiptPlanSettings, readDeliveryPlans, readMilestoneMonths } from './ui-delivery.mjs';
import { readNamedRoster } from './ui-teams.mjs';

export function syncHistoryReachedForm(form, levelChanged = false) {
  const platform = form.dataset?.platform === 'true';
  const { kind, level, furthest, beforeTermination } = form.elements;
  if (levelChanged) {
    const applicable = historyApplicableNodes(level.value);
    for (const [select, keys] of [
      [furthest, intakeNodes(level.value,form.dataset?.id ? undefined : form.dataset?.signingOrigin)],
      [beforeTermination, historyMarketingNodes.filter((key) => applicable.includes(key))]
    ]) {
      select.innerHTML = nodeOptions(keys, keys.includes(select.value) ? select.value : '');
    }
  }
  const terminated = furthest.value === 'terminate';
  form.querySelector('[data-history-termination]').hidden = !terminated;
  beforeTermination.disabled = !terminated;
  beforeTermination.required = terminated && !platform;
  const stage = historyFormStage(level.value, furthest.value, beforeTermination.value);
  const { reached } = stage;
  kind.value = stage.kind;
  form.querySelector('[data-stage-label]').value = stage.label;
  const approval = form.querySelector('[data-history-approval]');
  if (approval) {
    approval.hidden = approval.disabled = (!level.value && !platform) || !reached.includes('approved');
    const required = !platform && !form.dataset.id && !approval.disabled && !reached.includes('estimate');
    for (const key of ['approvalAmount', 'approvalCurrency', 'approvalUsd']) {
      const control = form.elements[key];
      if (control) control.required = required;
    }
    const route = approval.querySelector('[data-approval-route]');
    if (route) route.textContent = lifecycleReview({ level: level.value }, 'approved').hint;
  }
  const signed = reached.includes('signed');
  const signing = form.querySelector('[data-history-signing]');
  signing.hidden = !signed;
  signing.querySelector('fieldset').disabled = !signed;
  const execution = form.querySelector('[data-history-execution]');
  execution.hidden = execution.disabled = !signed || kind.value !== 'B';
  for (const section of form.querySelectorAll('[data-history-financial]')) {
    section.hidden = section.disabled = !reached.includes(section.dataset.historyFinancial);
  }
  for (const section of form.querySelectorAll('[data-history-review]')) {
    section.hidden = section.disabled = !reached.includes(section.dataset.historyReview);
  }
  const last = terminated ? beforeTermination.value : furthest.value;
  for (const row of form.querySelectorAll('[data-history-node]')) {
    const key = row.dataset.historyNode;
    const visible =
      key === 'deliveryTeam' ? historyCanRecordDeliveryTeam(furthest.value, level.value) : reached.includes(key);
    const month = form.elements['actual-' + key];
    const skip = form.elements['skip-' + key];
    if (skip) {
      skip.disabled = !visible || key === last;
      skip.closest('label').hidden = skip.disabled;
      const reason = form.elements['reason-' + key];
      reason.disabled = skip.disabled || !skip.checked;
      reason.required = !reason.disabled;
      row.querySelector('[data-history-reason]').hidden = reason.disabled;
    }
    const skipped = skip && !skip.disabled && skip.checked;
    row.hidden = !visible;
    const card = row.closest?.('[data-history-node-card]');
    if (card) card.hidden = !visible;
    row.querySelector('[data-history-date]').hidden = Boolean(skipped);
    month.disabled = !visible || Boolean(skipped);
    month.required =
      !platform &&
      !month.disabled &&
      !row.hasAttribute?.('data-legacy-undated') &&
      key !== 'deliveryTeam' &&
      (key !== 'settlement' || key === furthest.value) &&
      (key !== 'forecast' || key === furthest.value) &&
      (key !== 'transfer' || key === furthest.value);
  }
  const skipped = teamKeys.filter((key) => {
    const checkbox = form.elements['skip-' + key];
    return checkbox?.checked && !checkbox.disabled;
  });
  const rosterKeys = historyRosterKeys(level.value, furthest.value, beforeTermination.value, skipped);
  for (const section of form.querySelectorAll('[data-history-roster]')) {
    section.hidden = section.disabled = !rosterKeys.includes(section.dataset.historyRoster);
  }
}
export const projectIdentityFields = [
  'name',
  'department',
  'country',
  'owner',
  'manager',
  'oaReference',
  'businessCategory'
];
export function historyDraft(data, previous) {
  const keys = [
    'name',
    'department',
    'country',
    'level',
    'owner',
    'manager',
    'furthest',
    'beforeTermination',
    'next',
    'nextDate',
    'oaReference'
  ];
  const dates = (keys, prefix) =>
    Object.fromEntries(keys.map((key) => [key, val(data, prefix + key)]).filter(([, value]) => value));
  const teams = { ...previous?.teams };
  const { reached, kind } = historyFormStage(val(data, 'level'), val(data, 'furthest'), val(data, 'beforeTermination'));
  for (const key of teamKeys.filter((key) =>
    key === 'deliveryTeam'
      ? historyCanRecordDeliveryTeam(val(data, 'furthest'), val(data, 'level'))
      : reached.includes(key)
  )) {
    if (data.has('skip-' + key)) teams[key] = { status: 'skipped', reason: val(data, 'reason-' + key) };
    else if (teams[key]?.status === 'skipped') delete teams[key];
  }
  const rosters = Object.fromEntries(
    Object.keys(historyRosterLabels).flatMap((key) => {
      const members = readNamedRoster(data, key);
      return members ? [[key, members]] : [];
    })
  );
  const financials = Object.fromEntries(
    historyFinancialNodes
      .filter((key) => reached.includes(key))
      .map((key) => [
        key,
        {
          ...readReviewAmount(data, key, 'history'),
          profitRate: val(data, 'history-' + key + '-profitRate'),
          ...(key === 'budget' && data.has('review-budget-profitRateReason')
            ? { profitRateReason: val(data, 'review-budget-profitRateReason') }
            : {})
        }
      ])
  );
  const approvalReview =
    reached.includes('approved') && data.has('approvalAmount')
      ? {
          amount: {
            contractAmount: moneyValue(data, 'approvalAmount'),
            contractCurrency: val(data, 'approvalCurrency'),
            contractAmountUsd: moneyValue(data, 'approvalUsd')
          },
          initialTech: val(data, 'review-approved-initialTech'),
          reference: val(data, 'review-approved-reference'),
          tender: val(data, 'approvalTender'),
          bidDeadline: val(data, 'approvalBidDeadline'),
          ...(data.has('correctedApprovalMonth')
            ? {
                amountApprovalMonth: val(data, 'correctedApprovalMonth'),
                amountApprovalReference: val(data, 'correctedApprovalReference')
              }
            : {})
        }
      : undefined;
  const signed = reached.includes('signed');
  const contract = Object.fromEntries(
    ['actual', 'currency', 'usd'].map((key) => [
      key,
      signed ? (key === 'currency' ? val : moneyValue)(data, key) : ''
    ])
  );
  const planMonths = readMilestoneMonths(data);
  const unified = Object.keys(planMonths).length > 0;
  return {
    ...Object.fromEntries(keys.map((key) => [key, val(data, key)])),
    ...contract,
    ...(unified
      ? { planMonths, next: previous?.history?.next ?? '', nextDate: previous?.history?.nextDate ?? '' }
      : {}),
    businessCategory: data.has('businessCategory') ? val(data, 'businessCategory') : previous?.businessCategory,
    baseline: previous?.history?.baseline,
    blocker: previous?.history?.blocker,
    note: previous?.history?.note,
    kind,
    executionKnown: signed && kind === 'B' ? val(data, 'executionKnown') : '',
    id: previous?.id ?? crypto.randomUUID(),
    previous,
    teams,
    rosters,
    financials,
    approvalReview,
    manual: true,
    nodeReviews: previous
      ? Object.fromEntries(
          reached
            .filter((key) => key !== 'approved' && data.has('review-' + key + '-reference'))
            .map((key) => {
              const review = getReviews(data, previous, [key])[key];
              if (historyFinancialNodes.includes(key)) {
                for (const [name] of financialAmountFields(key)) delete review[name];
                delete review.profitRate;
              }
              return [key, review];
            })
        )
      : {},
    contractRevisions: readRevisions(data,previous,true),
    effectiveEvents: readEffectivenessFields(data),
    effectiveActual:
      data.has('effectiveActualAmount') && reached.includes('effective')
        ? {
            amount: moneyValue(data, 'effectiveActualAmount'),
            currency: val(data, 'effectiveActualCurrency'), usd: moneyValue(data,'effectiveActualUsd')
          }
        : undefined,
    nodes: {
      ...Object.fromEntries(
        historyDeliveryOrder.filter((key) => previous?.nodes?.[key]).map((key) => [key, previous.nodes[key]])
      ),
      ...dates(historicalNodes, 'actual-')
    },
    futurePlans: {
      ...dates(historyFormPlanOrder, 'future-'),
      ...Object.fromEntries(
        historicalOptionalMilestones
          .filter((key) => data.has('future-' + key))
          .map((key) => [key, val(data, 'future-' + key)])
      )
    },
    deliveryPlan: readDeliveryPlans(data),
    deliveryActuals: readDeliveryPlans(data, true),
    receiptPlanSettings: receiptPlanSettings(data),
    optionalExecution: {
      ...Object.fromEntries(
        optionalExecutionNodes
          .filter((key) => data.has('optional-' + key))
          .map((key) => [key, val(data, 'optional-' + key)])
      ),
      ...(data.has('plan-factory-applicability')
        ? { factoryAcceptance: val(data, 'plan-factory-applicability') }
        : {})
    }
  };
}
