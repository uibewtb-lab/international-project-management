import { teamKeys, hasProjectTeams, nodeRecorded, normalizeName } from './project-state.mjs';

export function validateTeam(p, key, record) {
  if (!teamKeys.includes(key)) return ['项目组类型无效。'];
  if (!hasProjectTeams(p.level) && !(key === 'salesTeam' && p.level === '一般项目' && nodeRecorded(p, key)))
    return ['当前项目级别不适用该项目组。'];
  if (record.status === 'skipped') {
    if (nodeRecorded(p, key)) return ['该项目组已经成立，可继续维护成员名单。'];
    return p.level === '重点项目' && !record.reason ? ['重点项目选择不成立时，必须填写原因。'] : [];
  }
  return validateMemberRoster(record.status === 'established' ? record.members : []);
}
export function validateMemberRoster(members, required = true) {
  if (
    !Array.isArray(members) ||
    (required && !members.length) ||
    members.some((member) => !member?.name?.trim() || !member?.role?.trim())
  ) {
    return [required ? '请录入至少一名成员，并填写姓名和角色。' : '已填写的成员请同时填写姓名和角色。'];
  }
  const names = members.map((member) => normalizeName(member.name));
  if (new Set(names).size !== names.length) return ['成员姓名不可重复。'];
  return [];
}
export function teamSummary(record) {
  const roster = new Set(record.members.map((m) => normalizeName(m.name)));
  const baseline = new Set((record.baseline ?? []).map((m) => normalizeName(m.name)));
  const inherited = [...roster].filter((name) => baseline.has(name)).length;
  return { inherited, added: roster.size - inherited, removed: baseline.size - inherited };
}
