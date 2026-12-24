import {
  nodeRecorded,
  chain,
  defaultTeam,
  projectErrors,
  correctNodes,
  validateMemberRoster,
  validSignedContract
} from './model.mjs';
import { val } from './ui-fields.mjs';
import { historyRosterLabels } from './history.mjs';
import { readNamedRoster } from './ui-teams.mjs';

export function submitFiling({
  form,
  data,
  stored,
  projects,
  notify,
  commit,
  refreshProject,
  editableProjectRosters,
  editedFollowUp,
  extractPlan,
  errors,
  readContract,
  completedNodeDraft
}) {
  if (['new-project', 'edit-project'].includes(form.id)) {
    const records = stored
      ? Object.fromEntries(
          chain.filter((key) => data.has('actual-' + key)).map((key) => [key, completedNodeDraft(data, stored, key)])
        )
      : {};
    const corrected =
      stored && Object.keys(records).length ? correctNodes(stored, records) : { project: stored, issues: [] };
    if (corrected.issues.length) {
      errors(form, corrected.issues);
      return;
    }
    const initial = corrected.project ?? {
      id: crypto.randomUUID(),
      intakeNode: 'filed',
      signingOrigin: 'filing',
      level: val(data, 'level'),
      nodes: { filed: val(data, 'filed') },
      plan: extractPlan(data),
      contract: null,
      sample: false
    };
    const p = {
      ...initial,
      name: val(data, 'name'),
      department: val(data, 'department'),
      country: val(data, 'country'),
      owner: val(data, 'owner'),
      manager: val(data, 'manager'),
      oaReference: val(data, 'oaReference'),
      businessCategory: data.has('businessCategory')
        ? val(data, 'businessCategory')
        : (initial.businessCategory ?? '')
    };
    const issues = projectErrors(p, projects, { checkPlan: !stored });
    if (stored && nodeRecorded(stored, 'signed') && data.has('contractAmount') && !records.signed) {
      const contract = readContract(data);
      if ((contract || stored.contract) && !validSignedContract(contract))
        issues.push('请填写有效的实际签约金额及币种，非美元合同须填写约合美元金额。');
      else p.contract = contract;
    }
    if (stored)
      for (const key of editableProjectRosters(stored)) {
        const roster = readNamedRoster(data, key);
        if (!roster) continue;
        const record =
          key === 'marketing' ? p.reviews?.approved : key === 'execution' ? p.reviews?.transfer : defaultTeam(p, key);
        const previous =
          key === 'marketing'
            ? record?.marketingMembers
            : key === 'execution'
              ? record?.executionMembers
              : record.members;
        const members = roster.filter((member) => member.name || member.role);
        issues.push(
          ...validateMemberRoster(members, Boolean(previous?.length)).map(
            (issue) => historyRosterLabels[key] + '：' + issue
          )
        );
        if (!members.length && !previous) continue;
        if (key === 'marketing') p.reviews = { ...p.reviews, approved: { ...record, marketingMembers: members } };
        else if (key === 'execution') p.reviews = { ...p.reviews, transfer: { ...record, executionMembers: members } };
        else p.teams = { ...p.teams, [key]: { ...record, members } };
      }
    if (issues.length) {
      errors(form, issues);
      return;
    }
    const updated = editedFollowUp(data, p);
    if (commit(stored ? projects.map((item) => (item.id === p.id ? updated : item)) : [...projects, updated])) {
      refreshProject(p.id);
      notify(stored ? '项目信息已保存。' : '项目已备案。');
    }
    return;
  }
}
