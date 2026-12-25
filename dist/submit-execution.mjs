import {
  nowMonth,
  nodeRecorded,
  nodeNames,
  effectiveProjectPlan,
  batchDeliveryNodes,
  closed,
  hasProjectTeams,
  defaultTeam,
  applyProgress,
  updateSubcontracts,
  syncSubcontractSettlement,
  correctSubcontract,
  validateTeam,
  updateTraining,
  updateDeliveryStage, updateAcceptance
} from './model.mjs';
import { val } from './ui-fields.mjs';
import { readDeliveryPlans } from './ui-delivery.mjs';
import { getRoster } from './ui-teams.mjs';
import { formSubcontracts } from './ui-contracts.mjs';
import { canEnterDomestic } from './ui-progress.mjs';

export function submitExecution({ form, data, stored, projects, notify, commit, refreshProject, errors }) {
  if (form.id === 'correct-subcontract') {
    const { contracts, settlements } = formSubcontracts(form);
    const isSettlement = form.dataset.mode === 'settlement';
    const contract = contracts[0];
    const settlement = settlements[0]?.settlement;
    const result = correctSubcontract(
      stored,
      form.dataset.contractId,
      isSettlement ? settlement : contract && { ...contract, ...(settlement ? { settlement } : {}) },
      isSettlement
    );
    if (result.issues.length) {
      errors(form, result.issues);
      return;
    }
    if (commit(projects.map((p) => (p.id === stored.id ? result.project : p)))) {
      refreshProject(stored.id);
      notify('更正已保存。');
    }
    return;
  }
  if (form.id === 'shipment-edit' || form.id === 'acceptance-edit') {
    const shipment = form.id === 'shipment-edit';
    const kind = shipment ? 'shipments' : form.dataset.kind;
    const batches = readDeliveryPlans(data, true);
    const rows = batches[kind];
    if (!rows) return;
    const { project, issues } = kind === 'provisional'
      ? updateAcceptance(stored,batches,val(data,'actual-acceptance'),val(data,'actual-finalAcceptance'))
      : updateDeliveryStage(
      stored,
      kind,
      val(data, shipment ? 'shipment-completion' : 'acceptance-completion'),
      rows
    );
    if (issues.length) {
      errors(form, issues);
      return;
    }
    if (commit(projects.map((item) => (item.id === project.id ? project : item)))) {
      refreshProject(project.id);
      notify((kind==='provisional' ? '验收' : nodeNames[batchDeliveryNodes[kind]]) + '信息已保存。');
    }
    return;
  }
  if (form.id === 'training-edit') {
    const { project, issues } = updateTraining(stored, {
      actual: val(data, 'actual-training'),
      batches: readDeliveryPlans(data, true).training,
      status: val(data, 'optional-training'),
      month: data.has('expected-training')
        ? val(data, 'expected-training')
        : (effectiveProjectPlan(stored).training ?? '')
    });
    if (issues.length) {
      errors(form, issues);
      return;
    }
    if (commit(projects.map((item) => (item.id === project.id ? project : item)))) {
      refreshProject(project.id);
      notify('培训信息已保存。');
    }
    return;
  }
  if (form.id === 'team-edit') {
    const key = form.dataset.team;
    if (
      key === 'salesTeam'
        ? defaultTeam(stored, key).status !== 'established' || closed(stored)
        : !hasProjectTeams(stored.level)
    )
      return;
    const team = defaultTeam(stored, key);
    const skip = form.dataset.skip === 'true';
    const record = skip
      ? { status: 'skipped', reason: val(data, 'reason') }
      : { ...team, status: 'established', members: getRoster(form) };
    const issues = validateTeam(stored, key, record);
    if (issues.length) {
      errors(form, issues);
      return;
    }
    let p = { ...stored, teams: { ...stored.teams, [key]: record } };
    if (!skip && !nodeRecorded(stored, key)) {
      const result = applyProgress(stored, { [key]: val(data, 'month') }, {}, null, nowMonth(), {
        teams: { [key]: record }
      });
      if (result.issues.length) {
        errors(form, result.issues);
        return;
      }
      p = result.project;
    }
    if (commit(projects.map((item) => (item.id === p.id ? p : item)))) {
      refreshProject(p.id);
      notify('项目组信息已保存。');
    }
    return;
  }
  if (form.id === 'manage-contracts') {
    if (!canEnterDomestic(stored)) {
      errors(form, ['请先登记预算节点，再录入国内分包合同。']);
      return;
    }
    const { contracts, settlements } = formSubcontracts(form);
    if (!contracts.length && !settlements.length) {
      errors(form, ['请添加国内分包合同或竣工结算。']);
      return;
    }
    let p;
    if (closed(stored)) {
      const result = updateSubcontracts(stored, contracts, settlements, nowMonth(), true);
      if (result.issues.length) {
        errors(form, result.issues);
        return;
      }
      p = syncSubcontractSettlement({ ...stored, subcontracts: result.contracts });
    } else {
      const result = applyProgress(stored, {}, {}, null, nowMonth(), { contracts, settlements });
      if (result.issues.length) {
        errors(form, result.issues);
        return;
      }
      p = result.project;
    }
    if (commit(projects.map((item) => (item.id === p.id ? p : item)))) {
      refreshProject(p.id);
      notify('国内分包信息已保存。');
    }
    return;
  }
}
