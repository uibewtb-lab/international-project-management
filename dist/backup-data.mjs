import { signingOrigin } from './finance.mjs';
import { revisionIssues } from './revisions.mjs';
const validMonth = (value) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(value);
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
function itemKey(item, path) {
  if (!object(item)) return undefined;
  if (path === 'subcontracts' && hasText(item.vendor) && hasText(item.title))
    return JSON.stringify([normalizeBackupName(item.vendor), normalizeBackupName(item.title)]);
  if (path === 'deliveryPlan.receipts' && item.managed) return undefined;
  if (path === 'deliveryActuals.receipts' && item.managed) return undefined;
  if (
    /^delivery(Plan|Actuals)\.(training|factory|shipments|receipts|provisional|finalAcceptance)$/.test(path) &&
    hasText(item.name) &&
    hasText(item.month)
  )
    return JSON.stringify([normalizeBackupName(item.name), item.month, item.venue ?? '']);
  if (/\.(members|marketingMembers|executionMembers|baseline)$/.test(path) && hasText(item.name))
    return normalizeBackupName(item.name);
  return undefined;
}
export function mergeFields(existing, incoming, path = '', contractIds = new Map()) {
  if (existing === undefined) return incoming;
  if (path === 'signingOrigin') return existing;
  if (path === 'effectiveEvents') return incoming;
  if (path === 'receiptPlanConfirmation') return incoming;
  if (incoming == null || (typeof incoming === 'string' && !incoming.trim())) return existing;
  if (path.endsWith('.allocations')) return incoming;
  if (Array.isArray(incoming)) {
    if (!Array.isArray(existing)) return incoming;
    const combined = [...existing];
    for (const item of incoming) {
      const key = itemKey(item, path);
      const index = combined.findIndex(
        (other) =>
          (object(item) && object(other) && hasText(item.id) && item.id === other.id) ||
          (key !== undefined && key === itemKey(other, path)) ||
          JSON.stringify(item) === JSON.stringify(other)
      );
      if (index < 0) combined.push(item);
      else if (object(item)) {
        const prior = combined[index];
        if (path === 'subcontracts' && prior.id !== item.id) contractIds.set(item.id, prior.id);
        const receiptRow = path === 'deliveryPlan.receipts' || path === 'deliveryActuals.receipts';
        combined[index] =
          receiptRow && (item.managed || prior.managed)
            ? { ...(item.managed ? item : prior) }
            : mergeFields(prior, item, path, contractIds);
        if (hasText(prior.id)) combined[index].id = prior.id;
      }
    }
    return combined;
  }
  if (!object(incoming)) return incoming;
  const merged = object(existing) ? { ...existing } : {};
  for (const [key, value] of Object.entries(incoming)) {
    const next = mergeFields(merged[key], value, path ? path + '.' + key : key, contractIds);
    if (next !== undefined) merged[key] = next;
  }
  if (!path && existing?.nodes && incoming.signingOrigin) merged.signingOrigin = signingOrigin(existing);
  // Currency conversions belong to the amount and currency used to calculate them.
  if (
    ['contract','effectiveActualMoney','deliveryActuals.receipts'].includes(path) &&
    (merged.amount !== existing?.amount || merged.currency !== existing?.currency) &&
    incoming.usd == null
  ) {
    if (path === 'contract') merged.usd = null; else delete merged.usd;
  }
  if (
    (path === 'reviews.estimate' || path === 'reviews.budget') &&
    (merged.contractAmount !== existing?.contractAmount || merged.contractCurrency !== existing?.contractCurrency) &&
    incoming.contractAmountUsd == null
  ) {
    if (merged.contractCurrency === '美元') merged.contractAmountUsd = merged.contractAmount;
    else delete merged.contractAmountUsd;
  }
  return merged;
}
const knownDate = (value) => typeof value === 'string' && (validMonth(value) || /^20\d{2}$/.test(value));
export const hasText = (value) => typeof value === 'string' && value.trim().length > 0;
export function omitRetiredTracking(project) {
  const { acceptanceTracking, ...active } = project;
  if (Array.isArray(active.nodeRollbacks))
    active.nodeRollbacks = active.nodeRollbacks.map((entry) => {
      if (!object(entry)) return entry;
      const { acceptanceTracking, ...record } = entry;
      return record;
    });
  return active;
}
const validUsd = row => row.usd == null || (row.currency !== '美元' && Number.isFinite(row.usd) &&
  row.usd > 0 && Number.isSafeInteger(Math.round(row.usd*100)) && Math.round(row.usd*100)/100 === row.usd);
const isDeliverySchedule = (data, actual) =>
  object(data) &&
  ['training', 'factory', 'shipments', 'receipts', 'provisional', 'finalAcceptance'].every(
    (kind) =>
      data[kind] == null ||
      (Array.isArray(data[kind]) &&
        data[kind].every(
          (row) =>
            object(row) &&
            [row.id, row.name].every(hasText) &&
            (kind !== 'training' || !row.venue || ['在华培训', '现场培训'].includes(row.venue)) &&
            (actual
              ? knownDate(row.month)
              : validMonth(row.month) || (kind === 'receipts' && row.managed && row.month === '')) &&
            (kind !== 'receipts' ||
              (validUsd(row) && (row.managed
                ? Number.isFinite(row.amount) &&
                  row.amount > 0 &&
                  ['美元', '欧元', '人民币'].includes(row.currency) &&
                  (!actual ||
                    (validMonth(row.month) &&
                      Array.isArray(row.allocations) &&
                      row.allocations.every(
                        (split) =>
                          object(split) && hasText(split.planId) && Number.isFinite(split.amount) && split.amount > 0 &&
                          (split.credit == null || (Number.isFinite(split.credit) && split.credit > 0))
                      )))
                : Number.isFinite(row.ratio) && row.ratio > 0 && row.ratio <= 100) &&
                (row.amount == null || (Number.isFinite(row.amount) && row.amount > 0)) &&
                (!row.currency || ['美元', '欧元', '人民币'].includes(row.currency))))
        ))
  );

export const isProject = (p) =>
  object(p) &&
  (!p.contractRevisions || (p.nodes && !revisionIssues(p).length)) &&
  [p.id, p.name].every(hasText) &&
  [p.department, p.country, p.level].every(value => hasText(value) || (p.history?.platformTransfer === true && value === '')) &&
  object(p.nodes) &&
  Object.values(p.nodes).every(knownDate) &&
  object(p.plan) &&
  Object.values(p.plan).every(validMonth) &&
  (p.progressNotes == null ||
    (object(p.progressNotes) &&
      validMonth(p.progressNotes.updatedMonth) &&
      ['低', '中', '高'].includes(p.progressNotes.risk) &&
      [p.progressNotes.blocker, p.progressNotes.issue].every((value) => typeof value === 'string') &&
      [p.progressNotes.coordinate, p.progressNotes.amountNote].every(
        (value) => value === undefined || typeof value === 'string'
      ))) &&
  (p.effectiveEvents == null ||
    (Array.isArray(p.effectiveEvents) &&
      p.effectiveEvents.every(
        (row) => object(row) && validUsd(row) && validMonth(row.month) && Number.isFinite(row.amount) && row.amount !== 0
      ))) &&
  [p.effectivePlanMoney, p.effectiveActualMoney].every(
    (money) =>
      money == null ||
      (object(money) && validUsd(money) &&
        Number.isFinite(money.amount) &&
        money.amount > 0 &&
        ['美元', '欧元', '人民币'].includes(money.currency))
  ) &&
  (p.receiptPlanChanges == null ||
    (Array.isArray(p.receiptPlanChanges) &&
      p.receiptPlanChanges.every(
        (entry) =>
          object(entry) &&
          hasText(entry.id) &&
          validMonth(entry.month) &&
          typeof entry.reason === 'string' &&
          [entry.before, entry.after].every(
            (rows) => Array.isArray(rows) && rows.every((row) => object(row) && hasText(row.name))
          )
      ))) &&
  (p.deliveryPlan == null || isDeliverySchedule(p.deliveryPlan, false)) &&
  (p.deliveryActuals == null || isDeliverySchedule(p.deliveryActuals, true)) &&
  (p.history == null || object(p.history)) &&
  (p.reviews == null || object(p.reviews)) &&
  (p.subcontracts == null ||
    (Array.isArray(p.subcontracts) &&
      p.subcontracts.every(
        (c) =>
          object(c) &&
          [c.id, c.vendor, c.title, c.currency].every(hasText) &&
          validMonth(c.month) &&
          (c.settlement == null || (object(c.settlement) && validMonth(c.settlement.month)))
      )));

export const normalizeBackupName = (value) => value.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
