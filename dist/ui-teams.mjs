import { action, field, input, badge, escape } from './ui-fields.mjs';
import { teamKeys, defaultTeam, nodeNames, hasProjectTeams, teamSummary } from './model.mjs';
import { rowValue } from './ui-contracts.mjs';

export function memberRow(member = { name: '', role: '' }, historyRoster = '') {
  const prefix = historyRoster ? 'history-' + historyRoster + '-' : '';
  const attributes = historyRoster ? 'maxlength="60"' : 'required maxlength="60"';
  return `<div class="member-row">
    ${field('姓名', input(prefix + 'memberName', 'text', member.name, attributes))}
    ${field('角色', input(prefix + 'memberRole', 'text', member.role, attributes))}
    ${action('移除', 'remove-member')}
  </div>`;
}
export const pullableRosterKeys = [...teamKeys, 'marketing', 'execution'];
const pullRosterLabels = {
  salesTeam: '从推销项目组带入成员',
  deliveryTeam: '从执行项目组带入成员',
  marketing: '从项目营销主要成员名单带入成员',
  execution: '从项目执行主要成员名单带入成员'
};
export function rosterFields(members, historyRoster = '', teamKey = historyRoster) {
  const rows = (members.length ? members : [{}]).map((member) => memberRow(member, historyRoster)).join('');
  const team = pullableRosterKeys.includes(teamKey) ? teamKey : '';
  const source = otherProjectTeam(team);
  return `<div class="member-editor"${historyRoster ? ' data-roster-key="' + historyRoster + '"' : ''}${team ? ' data-roster-team="' + team + '"' : ''}>
    <div data-member-list>${rows}</div>
    <div class="actions">${action('添加成员', 'add-member')}${team ? action(pullRosterLabels[source], 'pull-team-members') : ''}</div>
  </div>`;
}
export function readNamedRoster(data, key) {
  const prefix = 'history-' + key + '-';
  if (!data.has(prefix + 'memberName')) return;
  const roles = data.getAll(prefix + 'memberRole');
  return data
    .getAll(prefix + 'memberName')
    .map((name, index) => ({ name: name.trim(), role: roles[index]?.trim() ?? '' }));
}
export function getRoster(scope, rosterKey = '') {
  const prefix = rosterKey ? 'history-' + rosterKey + '-' : '';
  return [...scope.querySelectorAll('.member-row')].map((row) => ({
    name: rowValue(row, prefix + 'memberName'),
    role: rowValue(row, prefix + 'memberRole')
  }));
}
export const otherProjectTeam = (team) =>
  ({ salesTeam: 'deliveryTeam', deliveryTeam: 'salesTeam', marketing: 'execution', execution: 'marketing' })[team] ?? '';
function teamStatusBadge(team) {
  return badge(
    team.status === 'established' ? '已成立' : team.status === 'skipped' ? '不成立' : '待决定',
    team.status === 'established' ? 'good' : ''
  );
}
export function rosterHeading(title, key, p) {
  const status = p && teamKeys.includes(key) ? teamStatusBadge(defaultTeam(p, key)) : '';
  return `<div class="team-heading"><h3>${escape(title)}</h3>${status}</div>`;
}
export function teamCards(p) {
  return (hasProjectTeams(p.level) ? teamKeys : ['salesTeam'])
    .map((key) => {
      const team = defaultTeam(p, key);
      const established = team.status === 'established';
      const members = team.members ?? [];
      const summary = key === 'deliveryTeam' && established && team.baseline ? teamSummary(team) : null;
      return `<div class="team-card"><div class="team-heading"><strong>${nodeNames[key]}</strong>${teamStatusBadge(team)}</div>
     ${members.length ? `<ul class="member-list">${members.map((m) => `<li><span>${escape(m.name)}</span><span>${escape(m.role)}</span></li>`).join('')}</ul>` : established ? '<p>尚未补录成员名单。</p>' : ''}
     ${team.reason ? `<p>原因：${escape(team.reason)}</p>` : ''}
     ${summary ? `<p>沿用 ${summary.inherited} 人 · 新增 ${summary.added} 人 · 调出 ${summary.removed} 人</p>` : ''}</div>`;
    })
    .join('');
}
