import { syncDeliveryPlan, syncSubcontractSettlement } from './model.mjs';

function normalizeProject(project) {
  const { expected, originalCurrency, ...record } = project;
  return syncSubcontractSettlement(syncDeliveryPlan(record));
}

function normalizeAll(records) {
  if (!Array.isArray(records) || !records.every((p) => p?.id && p.nodes && p.plan)) {
    throw new Error('INVALID_PROJECT_COLLECTION');
  }
  return records.map(normalizeProject);
}

export function decodeProjects(raw) {
  return normalizeAll(JSON.parse(raw ?? '[]'));
}

export function saveProjects(storage, key, next) {
  const records = normalizeAll(next);
  storage.setItem(key, JSON.stringify(records));
  return records;
}
