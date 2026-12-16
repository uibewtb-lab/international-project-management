import { optionalBatchKind } from './delivery-rows.mjs';

export const optionalExecutionStates = { applicable: '适用', notApplicable: '不适用' };
export const optionalExecutionChoice = (p, key) => p?.optionalExecution?.[key] ?? '';
export const optionalExecutionState = (p, key) =>
  p.nodes[key] || p.deliveryActuals?.[optionalBatchKind[key]]?.length
    ? 'applicable'
    : optionalExecutionChoice(p, key) || (p.plan[key] ? 'applicable' : '');
export const teamKeys = ['salesTeam', 'deliveryTeam'];
export const hasProjectTeams = (level) => level === '重点项目';
export const defaultTeam = (p, key) =>
  p.teams?.[key] ??
  (nodeRecorded(p, key)
    ? { status: 'established', members: [] }
    : { status: p.level === '重点项目' ? 'pending' : 'skipped', reason: '' });
export const teamSkipped = (p, key) =>
  hasProjectTeams(p.level) && teamKeys.includes(key) && defaultTeam(p, key).status === 'skipped';
export const subcontractList = (p) => p.subcontracts ?? [];
export function settlementProgress(p) {
  const contracts = subcontractList(p);
  const required = contracts.filter((c) => !c.settlementExemption);
  const settled = required.filter((c) => c.settlement);
  return {
    total: required.length,
    exempt: contracts.length - required.length,
    settled: settled.length,
    month:
      required.length && settled.length === required.length
        ? settled
            .map((c) => c.settlement.month)
            .sort()
            .at(-1)
        : ''
  };
}
export const normalizeName = (name) => name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
export const usesContractSettlement = (p, key) =>
  key === 'settlement' &&
  subcontractList(p).length > 0 &&
  !p.nodes.close &&
  !p.nodes.terminate &&
  !['close', 'terminate'].includes(p.history?.furthest);
export const nodeRecorded = (p, key) =>
  usesContractSettlement(p, key)
    ? Boolean(p.nodes.settlement && settlementProgress(p).month)
    : Boolean(p.nodes[key] || p.history?.furthest === key || (key === 'signed' && p.history?.signed));
export function precedesKnownDate(a, b) {
  const precision = Math.min(a.length, b.length);
  return a.slice(0, precision) < b.slice(0, precision);
}
