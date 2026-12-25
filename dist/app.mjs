import { signingHint, signingOrigin } from './finance.mjs';
import { revisionFields, revisionRow } from './ui-revisions.mjs';
import { bindVendorPanel } from './view-vendors.mjs';
import { mountFormIndex } from "./form-index.mjs";
import { updateAllocationView } from './ui-allocation.mjs';
import { FIRST_ACTUAL_YEAR } from './catalog.mjs';
import { submitNode } from './submit-node.mjs';
import { submitFiling } from './submit-filing.mjs';
import { submitExecution } from './submit-execution.mjs';
import { handleDeliveryAction } from './actions-delivery.mjs';
import { handleContractAction } from './actions-contracts.mjs';
import { attachTimeline } from './matrix-timeline.mjs';
import { formatMoneyControl } from './money-input.mjs';
import { renderOverview } from './view-dashboard.mjs';
import { renderProjectPage } from './view-ledger.mjs';
import { renderMatrix } from './view-matrix.mjs';
import { renderHistoryManual } from './view-history.mjs';
import { renderProgressForm } from './view-progress.mjs';
import { renderDetails } from './view-details.mjs';
import { submitHistory } from './submit-history.mjs';
import { submitProgress } from './submit-progress.mjs';
import {
  businessCategories,
  signingDepartments,
  nowMonth,
  listAlerts,
  currencies,
  nodeRecorded,
  trackingStage,
  nextStep,
  signedAmountUSD,
  trackingStages,
  departments,
  levels,
  isMonth,
  projectPlanComparison,
  nodeNames,
  milestones,
  requiresMilestoneMonth,
  startedAfterFiling,
  effectiveProjectPlan,
  batchDeliveryNodes,
  originalAmountLabel,
  optionalExecutionStates,
  validateDeliveryPlan,
  saveDeliveryPlan,
  receiptProgress,
  updateReceiptPlan,
  receiptAllocationIssues,
  executionPlanIssues,
  updatePlanMonths,
  closed,
  teamKeys,
  teamSkipped,
  historyCovered,
  deliveryPlanRows,
  existingProject,
  existingOA,
  hasProjectTeams,
  defaultTeam,
  applyProgress,
  updateSubcontracts,
  syncSubcontractSettlement,
  subcontractList,
  settlementProgress,
  rollbackNode,
  optionalExecutionNodes,
  isDate,
  canUpdateApprovalAmount,
  demoProject,
  canEditTraining,
  canEditDeliveryStage
} from './model.mjs';
import { decodeProjects, saveProjects } from './storage.mjs';
import { matrixStartMonth, comparisonBadge } from './ui-matrix.mjs';
import {
  escape,
  dashboardMoney,
  badge,
  projectLink,
  empty,
  option,
  options,
  heading,
  input,
  moneyInput,
  ungroupMoney,
  action,
  field,
  conversionField,
  val,
  textArea,
  choose,
  select,
  moneyValue
} from './ui-fields.mjs';
import { writeHistoricalWorkbook, preflightHistory, readHistoricalWorkbook } from './historical-xlsx.mjs';
import {
  approvalMoneyFields,
  changeAdjustmentRows,
  lifecycleFields,
  reviewSummary,
  effectivenessRow, syncActualUsd,
  getReviews,
  readEffectivenessFields
} from './ui-finance.mjs';
import {
  optionalExecutionSelect,
  syncDeliveryChoice,
  deliveryPlanFields, acceptanceFields,
  receiptPlanSettings,
  readDeliveryPlans,
  readMilestoneMonths,
  marketingPlanFields,
  executionPlanFields,
  deliveryActualSummary,
  deliveryPlanSummary,
  canEditDeliveryActuals,
  updateReceiptAmount
} from './ui-delivery.mjs';
import {
  historyFormStage,
  historicalExecutionState,
  historyDeliveryOrder,
  historyFormPlanOrder,
  editableHistoryPlanNodes
} from './history.mjs';
import { syncHistoryReachedForm, projectIdentityFields } from './ui-history.mjs';
import { rosterFields, memberRow, getRoster, otherProjectTeam, pullableRosterKeys } from './ui-teams.mjs';
import {
  contractSections,
  readContractDraft,
  refreshSettlementChoices,
  settlementCard,
  contractChoices,
  appendContract,
  contractCard,
  contractChoice,
  vendorGroups
} from './ui-contracts.mjs';
import { canEnterDomestic, syncProgressJump, toggleProgressBatch } from './ui-progress.mjs';
import { projectFollowUp, reportedIssue } from './follow-up.mjs';
import { lifecycleReview } from './lifecycle.mjs';
import { installProjectBackup } from './backup.mjs';
const storageKey = 'intl-project-desk-v1';
const historicalTemplateURL = './historical-import-template.xlsx';
const pages = { overview: '驾驶舱', projects: '项目台账', matrix: '计划矩阵', alerts: '告警中心' };
const main = document.querySelector('#content');
const dialog = document.querySelector('#editor');
const dialogContent = document.querySelector('#dialog-content');
let projects = [];
let storageError = false;
let activePage = 'overview';
const vendorFilters = {};
let signingDepartment = '';
let signingBusinessCategory = '';
let operatingMetric = 'signed';
let operatingCurrency = '';
const operatingMetrics = { signed: '签约额', effective: '生效额', receipts: '收汇额' };
const signingCategoryOptions = ['', ...businessCategories];
const signingDepartmentOptions = ['', ...signingDepartments];
const projectFilterKeys = [
  'query',
  'department',
  'stage',
  'level',
  'filed',
  'next',
  'manager',
  'minUSD',
  'maxUSD',
  'amountState'
];
let projectFilter = Object.fromEntries(projectFilterKeys.map((key) => [key, '']));
let projectSort = { key: 'filed', direction: 'descending' };
let matrixMonth = nowMonth();
let matrixOnlyDeviations = false;
let matrixQuery = '';
let matrixDepartment = '';
let matrixProjectId = '';
let closeMatrixDetails = () => {};
let noticeTimer;
let stagedHistory;
let storageSnapshot;
let editorProject;
let sharedSession = false;
// Other tabs on the same origin serialize submissions where Web Locks are available.
if (typeof window.BroadcastChannel === 'function') {
  const channel = new window.BroadcastChannel(storageKey);
  channel.onmessage = event => {
    sharedSession = true;
    if (event.data === 'open') channel.postMessage('present');
  };
  channel.postMessage('open');
}
try {
  storageSnapshot = localStorage.getItem(storageKey);
  projects = decodeProjects(storageSnapshot);
} catch {
  projects = [];
  storageError = true;
}
function notify(message, error = false) {
  const notice = document.querySelector('#notice');
  notice.textContent = message;
  notice.classList.toggle('error', error);
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    notice.textContent = '';
  }, 4800);
}
function commit(next) {
  if (storageError) {
    notify('当前浏览器无法读取试用数据，请检查浏览器存储设置。', true);
    return false;
  }
  try {
    if (localStorage.getItem(storageKey) !== storageSnapshot) {
      window.alert('其他页面已更新台账。为避免覆盖，本次未保存，请刷新后重新核对。');
      return false;
    }
    projects = saveProjects(localStorage, storageKey, next);
    storageSnapshot = JSON.stringify(projects);
    return true;
  } catch {
    notify('保存失败。请检查浏览器是否允许存储，或是否还有可用空间。', true);
    return false;
  }
}
function allSorted() {
  return [...projects].sort((a, b) => (b.nodes.filed ?? '').localeCompare(a.nodes.filed ?? ''));
}
let editSectionParent;
function refreshProject(id) {
  render();
  const project = projects.find((p) => p.id === id);
  if (project) editSectionParent === id ? editProject(project) : details(project);
}
function render() {
  closeMatrixDetails();
  closeMatrixDetails = () => {};
  const [hash, query] = location.hash.slice(1).split('?');
  const previousPage = activePage;
  activePage = Object.hasOwn(pages, hash) ? hash : 'overview';
  const selectedId = activePage === 'matrix' ? (new URLSearchParams(query).get('project') ?? '') : '';
  if (selectedId && selectedId !== matrixProjectId) {
    const project = projects.find((p) => p.id === selectedId);
    matrixMonth = project ? matrixStartMonth(project) : nowMonth();
    clearMatrixFilters();
  } else if (activePage === 'matrix' && previousPage !== 'matrix' && !selectedId) {
    matrixMonth = nowMonth();
  }
  matrixProjectId = selectedId;
  for (const link of document.querySelectorAll('#nav a')) {
    if (link.hash === '#' + activePage) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  document.querySelector('#crumb').innerHTML = '<span>工作台 /</span>' + pages[activePage];
  document.querySelector('.topbar .actions').hidden = activePage !== 'projects';
  const alerts = listAlerts(projects);
  document.querySelector('#alert-count').textContent = alerts.filter((a) => a.active).length || '';
  const views = { overview, projects: projectPage, matrix, alerts: alertPage };
  main.innerHTML =
    (storageError ? '<p class="notice-block">浏览器存储不可用。请检查设置后刷新页面，再录入数据。</p>' : '') +
    views[activePage]();
  const panel = document.querySelector(".vendor-panel");
  if (activePage === "overview" && panel) bindVendorPanel(panel, projects, vendorFilters);
  const matrixContainer = document.querySelector('#matrix-table');
  if (activePage === 'matrix' && matrixContainer) setupMatrixTimeline(matrixContainer);
}
function overview() {
  return renderOverview({
    vendorFilters,
    projects,
    signingDepartment,
    signingBusinessCategory,
    operatingMetric,
    operatingCurrency,
    operatingMetrics,
    signingCategoryOptions,
    signingDepartmentOptions,
    allSorted
  });
}

async function exportProjects(button) {
  const records = allSorted().filter((p) => !p.sample);
  if (!records.length) {
    notify('暂无可导出的项目。');
    return;
  }
  button.disabled = true;
  try {
    let data;
    if (historicalTemplateURL.startsWith('data:')) {
      data = Uint8Array.from(atob(historicalTemplateURL.split(',')[1]), (char) => char.charCodeAt(0));
    } else {
      const response = await fetch(historicalTemplateURL);
      if (!response.ok) throw Error('无法读取项目 Excel 模板。');
      data = await response.arrayBuffer();
    }
    const file = await writeHistoricalWorkbook(new File([data], 'historical-import-template.xlsx'), records);
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = '国际项目台账-' + nowMonth() + '.xlsx';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('已导出 ' + records.length + ' 个项目。');
  } catch (error) {
    notify(error.message || 'Excel 导出失败，请重试。', true);
  } finally {
    button.disabled = false;
  }
}
const projectColumns = {
  name: ['项目名称', (p) => p.name],
  department: ['地区部', (p) => p.department],
  level: ['级别', (p) => p.level],
  stage: ['项目阶段', (p) => trackingStages.indexOf(trackingStage(p))],
  filed: ['备案月份', (p) => p.nodes.filed],
  amount: ['签约金额（美元）', signedAmountUSD],
  next: ['下一待办', nextStep],
  manager: ['负责人', (p) => p.manager]
};
const ledgerText = new Intl.Collator('zh-CN', { numeric: true });
const usdText = (usd) => (usd === null ? '待补' : dashboardMoney(usd));
function projectPage() {
  return renderProjectPage({
    projects,
    projectFilterKeys,
    projectFilter,
    projectSort,
    allSorted,
    projectColumns,
    ledgerText,
    usdText
  });
}

function clearMatrixFilters() {
  matrixQuery = '';
  matrixDepartment = '';
  matrixOnlyDeviations = false;
}
function setupMatrixTimeline(container) {
  closeMatrixDetails =
    attachTimeline(container, matrixMonth, (value) => {
      matrixMonth = value;
    }) ?? (() => {});
}

window.addEventListener('scroll', () => closeMatrixDetails(), { passive: true });
window.addEventListener('resize', () => closeMatrixDetails());
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeMatrixDetails();
});
function matrix() {
  return renderMatrix({
    projects,
    matrixMonth,
    matrixOnlyDeviations,
    matrixQuery,
    matrixDepartment,
    matrixProjectId,
    allSorted
  });
}

function matrixComparison(p) {
  const { milestones, batches } = projectPlanComparison(p);
  const rows = [...milestones.filter((entry) => !entry.hasBatches), ...batches];
  const details = rows
    .map(
      (
        entry
      ) => `<tr><td>${escape(entry.name)}${entry.money ? `<small>计划金额 ${escape(entry.money)}</small>` : ''}</td><td>${escape(entry.plan || '—')}</td><td>${escape(entry.actual || '—')}</td>
    <td>${comparisonBadge(entry) || '—'}</td></tr>`
    )
    .join('');
  show(
    '计划偏差明细',
    p.name,
    details
      ? `<div class="table-wrap"><table class="table matrix-detail"><thead><tr>
    <th>节点</th><th>计划月</th><th>实际月</th><th>偏差</th></tr></thead><tbody>${details}</tbody></table></div>`
      : '<p>登记计划月或实际完成月后可查看节点进展。</p>'
  );
}
function alertPage() {
  const alerts = listAlerts(projects);
  const rows = alerts
    .map((a) => {
      const project = projects.find((p) => p.id === a.id);
      return `<tr><td>${projectLink(project)}<small>${escape(project.department)}</small></td><td>${badge(a.type, a.active ? 'warn' : 'info')}</td><td>${escape(a.topic)}</td>
    <td>${escape(a.detail)}</td><td>${a.active ? '活动' : '历史'}</td></tr>`;
    })
    .join('');
  return (
    heading('告警中心', '跟踪计划逾期、当前卡点及中高风险。') +
    `<section class="panel"><div class="panel-head"><h2>项目告警</h2>${badge(alerts.filter((a) => a.active).length + ' 条活动告警')}</div>
    ${rows ? `<div class="table-wrap"><table class="table"><thead><tr><th>项目</th><th>告警类型</th><th>事项</th><th>触发依据</th><th>状态</th></tr></thead><tbody>${rows}</tbody></table></div>` : empty('暂无项目告警')}</section>`
  );
}
let returnFromDialog;
let originalEditorState = null;
let discardEdits;
const unsavedDialog = document.querySelector('#unsaved-changes');
const cancelButton = () => action('取消', 'cancel');
function editorState() {
  const form = dialogContent.querySelector('form');
  if (form?.tagName !== 'FORM') return null;
  const values = [...new FormData(form)].filter(([, value]) => typeof value === 'string');
  const files = [...form.querySelectorAll('input[type="file"]')].flatMap((picker) =>
    Array.from(picker.files ?? [], (file) => [picker.name, file.name, file.size, file.lastModified])
  );
  return JSON.stringify([values, files]);
}
function rememberEditor() {
  originalEditorState = editorState();
}
function editorHasChanges() {
  return originalEditorState !== null && editorState() !== originalEditorState;
}
function confirmDiscard(callback) {
  discardEdits = callback;
  if (!unsavedDialog.open) unsavedDialog.showModal();
}
function dismissDiscard() {
  discardEdits = undefined;
  unsavedDialog.close();
}
document.querySelector('#keep-editing').addEventListener('click', dismissDiscard);
document.querySelector('#discard-edits').addEventListener('click', () => {
  const discard = discardEdits;
  dismissDiscard();
  discard?.();
});
unsavedDialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  dismissDiscard();
});
function show(title, subtitle, markup, { footerCancel = false, onCancel, actions } = {}) {
  editSectionParent = undefined;
  returnFromDialog = onCancel;
  originalEditorState = null;
  dialogContent.innerHTML = `<header class="dialog-head"><div><h2 id="dialog-title">${escape(title)}</h2>${subtitle ? '<p>' + escape(subtitle) + '</p>' : ''}</div>${actions ?? (footerCancel ? '' : cancelButton())}</header><div class="dialog-body">${markup}</div>`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
function showEditor(title, subtitle, markup, onCancel, formId, submitLabel = '保存修改') {
  const parentScroll = dialog.scrollTop;
  const parent = dialogContent.querySelector('[data-project-edit-hub]')?.dataset?.projectEditHub;
  if (parent)
    onCancel = () => {
      const p = projects.find((item) => item.id === parent);
      if (p) editProject(p);
      else dialog.close();
    };
  const actions = formId
    ? `<div class="dialog-head-actions">${cancelButton()}<button class="button primary" type="submit" form="${formId}">${escape(submitLabel)}</button></div>`
    : undefined;
  show(title, subtitle, markup, {
    footerCancel: true,
    actions,
    onCancel:
      onCancel &&
      (() => {
        onCancel();
        dialog.scrollTop = parentScroll;
      })
  });
  editSectionParent = parent;
  const mounted = dialogContent.querySelector('form');
  editorProject = projects.find(item => item.id === mounted?.dataset?.id);
  if (mounted?.tagName === 'FORM') {
    syncActualUsd(mounted,editorProject);
    refreshBalances(mounted);
  }
  if (mounted?.tagName === "FORM") mountFormIndex(mounted, dialog);
  rememberEditor();
}
const editorValidation = '<p class="validation" data-edit-validation role="alert"></p>';
function leaveEditor() {
  if (returnFromDialog) returnFromDialog();
  else dialog.close();
}
function cancelDialog() {
  if (editorHasChanges()) confirmDiscard(leaveEditor);
  else leaveEditor();
}
dialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  cancelDialog();
});
function approvalAmountForm(p) {
  showEditor(
    '登记 OA 批准的立项金额',
    p.name,
    `<form id="approval-amount" data-id="${escape(p.id)}">${editorValidation}
    <p>请按已批准的 OA 立项材料填写金额。重新立项的项目，请在 OA 审批通过后填写新金额及审批依据。</p>
    <div class="form-grid">
    ${approvalMoneyFields(p.reviews?.approved ?? {})}
    ${field('OA 批准年月', input('month', 'month', '', 'required max="' + nowMonth() + '"'))}
    ${field('OA 立项单号或材料索引', input('reference', 'text', '', 'required maxlength="200"'), true)}
    </div></form>`,
    () => details(p),
    'approval-amount',
    '保存立项金额'
  );
}
function planFields(p, forApproval = false) {
  const plan = effectiveProjectPlan(p);
  const monthInput = (key) =>
    input('plan-' + key, 'month', plan[key], requiresMilestoneMonth(p, key) ? 'required' : '');
  const fields = milestones.map((key) => {
    const effectiveApproval = forApproval && key === 'effective';
    return field(nodeNames[key] + '计划月', monthInput(key), effectiveApproval);
  });
  return `<div class="fieldset" data-marketing-plan><h3>推销计划（至生效）</h3><p>填写概算、签约和生效的计划月份。</p><div class="form-grid">${fields.join('')}</div></div>`;
}
function historyPicker() {
  stagedHistory = undefined;
  const routes = [
    ['new', '新项目备案', '从备案开始，按实际进度逐步推进。', 'M5 3h10l4 4v14H5z M14 3v5h5 M9 14h6 M12 11v6'],
    ['A', '待签约项目录入', '已在 OA 备案，尚未签署对外合同。', 'M5 3h14v8 M5 3v18h7 M9 8h6 M9 12h3 M14 18l6-6 2 2-6 6-3 1z'],
    ['B', '执行及关闭项目录入', '已签约、正在执行、履约关闭或营销终止。', 'M3 6h7l2 2h9v12H3z M8 14l3 3 5-5'],
    ['platform', '转平台项目录入', '从旧 OA 转入，可先登记名称和当前节点。', 'M3 7h17l-4-4 M21 17H4l4 4']
  ];
  show(
    '项目录入',
    `请选择录入方式，支持 ${FIRST_ACTUAL_YEAR} 年起的项目。`,
    `<div class="history-modes">
    ${routes.map(([id,title,description,path]) => `<button type="button" class="entry-card" data-action="${id==='new'?'new':'history-manual'}" data-id="${id==='new'?'':id}">
      <span class="entry-icon"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg></span>
      <strong>${title}</strong><span class="entry-arrow" aria-hidden="true">→</span>
      <span class="entry-copy">${description}</span></button>`).join('')}
    </div>
    <div class="entry-files">${action('Excel 批量导入', 'history-xlsx')}
      <a href="${historicalTemplateURL}" download="historical-import-template.xlsx">下载导入模板</a>
    </div>`
  );
}
function trainingEditor(p) {
  showEditor(
    '编辑培训',
    p.name,
    `<form id="training-edit" data-id="${escape(p.id)}">${editorValidation}
    <section class="fieldset"><div class="form-grid">
      ${optionalExecutionSelect(p, 'training')}
      ${field(
        '培训实际完成年月或年份',
        input('actual-training', 'text', p.nodes.training, 'placeholder="YYYY-MM 或 YYYY" maxlength="7"'),
        true
      )}
    </div><p>分批培训时，可先登记完成的批次，全部完成后再填写整项完成时间。</p></section>${deliveryPlanFields(p, 'training', { actual: true, editCompletion: true })}</form>`,
    () => details(p),
    'training-edit',
    '保存培训信息'
  );
}
function deliveryStageEditor(p, kind) {
  if (kind === 'provisional' || kind === 'finalAcceptance') {
    showEditor('编辑实际验收',p.name,
      `<form id="acceptance-edit" data-id="${escape(p.id)}" data-kind="provisional">${editorValidation}
      ${acceptanceFields(p,{ actual:true, editCompletion:true })}</form>`,
      () => details(p),'acceptance-edit','保存验收信息');
    return;
  }
  const key = batchDeliveryNodes[kind];
  const shipment = kind === 'shipments';
  const title = '编辑' + nodeNames[key];
  showEditor(
    title,
    p.name,
    `<form id="${shipment ? 'shipment-edit' : 'acceptance-edit'}" data-id="${escape(p.id)}" data-kind="${kind}">${editorValidation}
    <p>按实际进度逐批登记。对应同一批设备时，请沿用各环节的批次名称。全部批次完成后，再填写整项完成时间。</p>
    <div class="form-grid section-gap">${field(
      '整项' + nodeNames[key] + '完成年月或年份',
      input(
        shipment ? 'shipment-completion' : 'acceptance-completion',
        'text',
        p.nodes[key],
        (p.nodes[key] ? 'required ' : '') + 'placeholder="YYYY-MM 或 YYYY" maxlength="7"'
      ),
      true
    )}</div>
    ${deliveryPlanFields(p, kind, { actual: true, editCompletion: true })}
    </form>`,
    () => details(p),
    shipment ? 'shipment-edit' : 'acceptance-edit',
    '保存' + nodeNames[key] + '信息'
  );
}
function refreshBalances(form, target, command) {
  updateAllocationView(form, projects.find(item => item.id === form.dataset.id), target, command);
}
function saveExecutionPlan(p, data, { required = false, checkAllocations = true } = {}) {
  const { issues, deliveryPlan } = validateDeliveryPlan(readDeliveryPlans(data));
  const monthly = updatePlanMonths(p, readMilestoneMonths(data));
  issues.push(...monthly.issues);
  let project = monthly.project;
  const optionalExecution = { ...project.optionalExecution };
  for (const [key, kind, name] of [
    ['training', 'training', 'optional-training'],
    ['factoryAcceptance', 'factory', 'plan-factory-applicability']
  ]) {
    if (!data.has(name)) continue;
    const choice = val(data,name);
    if (choice && !Object.hasOwn(optionalExecutionStates, choice)) issues.push('请选择有效的' + nodeNames[key] + '适用状态。');
    if (choice === 'notApplicable' && (project.nodes[key] || project.deliveryActuals?.[kind]?.length)) {
      issues.push(nodeNames[key] + '已有实际记录，请保持适用。');
    }
    if (choice) optionalExecution[key] = choice;
    else delete optionalExecution[key];
    if (choice === 'notApplicable') delete deliveryPlan[kind];
  }
  project = { ...project, optionalExecution };
  const receipt = updateReceiptPlan(project, deliveryPlan.receipts, receiptPlanSettings(data));
  project = saveDeliveryPlan(receipt.project, deliveryPlan);
  issues.push(...receipt.issues);
  if (checkAllocations) issues.push(...receiptAllocationIssues(project));
  if (required) issues.push(...executionPlanIssues(project));
  return { project, issues };
}
function milestonePlanEditor(p, front = false) {
  const section = front ? '推销计划' : '执行计划';
  showEditor(
    '编辑' + section,
    p.name,
    `<form id="${front ? 'front-plan' : 'delivery-plan'}" data-id="${escape(p.id)}">${editorValidation}
    ${front ? marketingPlanFields(p, milestones) : executionPlanFields(p)}
    </form>`,
    () => details(p),
    front ? 'front-plan' : 'delivery-plan',
    '保存' + section
  );
}
function historyManual(p = null, preset = '') {
  return renderHistoryManual({
    p,
    preset,
    dialog,
    rememberEditor,
    showEditor,
    editorValidation,
    historyPicker,
    syncHistoryPlans,
    syncHistoryContractForm,
    followUpFields,
    projectEditSections,
    details
  });
}

function syncHistoryPlans(form, p) {
  const { kind, level, furthest, beforeTermination } = form.elements;
  const canRecordDelivery = historyContractStage(form).delivery;
  const summary = form.querySelector('[data-edit-delivery]');
  if (summary) summary.hidden = !canRecordDelivery;
  const nodes = {};
  const teams = { ...p?.teams };
  const optionalExecution = { ...p?.optionalExecution };
  if (canRecordDelivery) {
    const teamDate = form.elements['actual-deliveryTeam'];
    if (teamDate && !teamDate.disabled && teamDate.value.trim()) nodes.deliveryTeam = teamDate.value.trim();
    const skipTeam = form.elements['skip-deliveryTeam'];
    if (skipTeam?.checked) teams.deliveryTeam = { status: 'skipped' };
    else if (skipTeam && teams.deliveryTeam?.status === 'skipped') delete teams.deliveryTeam;
    for (const key of historyDeliveryOrder) {
      const actual = form.elements['actual-' + key]?.value.trim() ?? p?.nodes?.[key];
      if (actual) nodes[key] = actual;
      const setting = form.elements['optional-' + key];
      if (setting) optionalExecution[key] = setting.value;
    }
  }
  const pending = editableHistoryPlanNodes(
    {
      level: level.value,
      nodes,
      plan: p?.plan ?? {},
      teams,
      optionalExecution,
      subcontracts: p?.subcontracts,
      workState: historicalExecutionState(form.elements.executionKnown?.value)
    },
    furthest.value,
    kind.value,
    beforeTermination.value
  );
  const delivery = form.querySelector('[data-history-delivery]');
  if (delivery) {
    delivery.hidden = !canRecordDelivery;
    for (const control of delivery.querySelectorAll('input,select')) control.disabled = !canRecordDelivery;
    const factory = delivery.querySelector('[data-delivery-plan="factory"]');
    const status = form.elements['plan-factory-applicability']?.value ?? optionalExecution.factoryAcceptance;
    if (factory) factory.hidden = factory.disabled = !canRecordDelivery || status === 'notApplicable';
    const training = delivery.querySelector('[data-delivery-plan="training"]');
    const trainingStatus = form.elements['optional-training']?.value ?? optionalExecution.training;
    if (training) training.hidden = training.disabled = !canRecordDelivery || trainingStatus === 'notApplicable';
    const plannedTraining = form.querySelector('[data-execution-plan] [data-delivery-plan="training"]');
    if (plannedTraining) plannedTraining.hidden = plannedTraining.disabled = trainingStatus === 'notApplicable';
  }
  const receiptSection = form.querySelector('[data-history-receipts]');
  if (receiptSection) {
    receiptSection.hidden = !canRecordDelivery;
    const editReceipts = form.querySelector('[data-action="edit-receipts"]');
    if (editReceipts) editReceipts.hidden = !canRecordDelivery;
    for (const card of receiptSection.querySelectorAll('fieldset')) card.disabled = !canRecordDelivery;
  }
  const unified = form.querySelector('[data-unified-history-plan]');
  const execution = form.querySelector('[data-execution-plan]');
  if (unified?.hasAttribute?.('data-unified-history-plan') && execution) {
    execution.hidden = execution.disabled = !canRecordDelivery;
    return;
  }
  const group = form.querySelector('[data-delivery-plan-group]');
  const visiblePlans = Object.keys(batchDeliveryNodes).filter(
    (type) =>
      type !== 'factory' &&
      (pending.includes(batchDeliveryNodes[type]) || (canRecordDelivery && deliveryPlanRows(p, type).length > 0))
  );
  if (group) {
    group.hidden = !visiblePlans.length;
    for (const card of group.querySelectorAll('[data-delivery-plan]')) {
      card.hidden = card.disabled = !visiblePlans.includes(card.dataset.deliveryPlan);
    }
  }
  form.querySelector('[data-history-plan-empty]').hidden =
    visiblePlans.length > 0 || pending.some((key) => historyFormPlanOrder.includes(key));
  for (const row of form.querySelectorAll('[data-history-plan]')) {
    row.hidden = !pending.includes(row.dataset.historyPlan);
    row.querySelector('input').disabled = row.hidden;
  }
}
function projectEditChanges(data) {
  if (originalEditorState === null) return null;
  const before = new URLSearchParams(JSON.parse(originalEditorState)[0]);
  return new Set(
    [...new Set([...before.keys(), ...data.keys()])].filter(
      (key) => JSON.stringify(before.getAll(key)) !== JSON.stringify(data.getAll(key))
    )
  );
}
function saveProjectBasicEdit(data, stored, changed) {
  const project = {
    ...stored,
    ...Object.fromEntries(projectIdentityFields.filter((key) => changed.has(key)).map((key) => [key, val(data, key)]))
  };
  const issues = [];
  if (project.history?.platformTransfer && !project.name) issues.push('请填写项目名称。');
  if (!project.history?.platformTransfer && (!project.name || !project.country || !departments.includes(project.department)))
    issues.push('请填写项目名称、国别和有效地区部。');
  if (project.businessCategory && !businessCategories.includes(project.businessCategory))
    issues.push('请选择有效的项目主业类别。');
  if ((changed.has('name') || changed.has('department')) && existingProject(project, projects))
    issues.push('同一地区部已有同名项目，请核对台账。');
  if ((changed.has('oaReference') || changed.has('department')) && existingOA(project, projects))
    issues.push('同一地区部已登记此备案编号，请核对台账。');
  return { project: [...changed].some(key => key.startsWith('edit-')) ? editedFollowUp(data, project) : project, issues };
}
function historyUpload() {
  stagedHistory = undefined;
  showEditor(
    'Excel 批量导入项目',
    '先下载模板，再预检并确认导入。',
    `
    <div class="actions history-back"><a class="button" href="${historicalTemplateURL}" download="historical-import-template.xlsx">下载 Excel 模板</a></div>
    <div class="notice-block">在「项目导入」工作表中一行填写一个项目。有实际签约金额时必须填签约币种。非美元合同的实际签约折算金额必填。已立项但尚未完成概算的项目须填写立项预计签约金额和美元口径。首次录入时已完成概算的项目可留空；概算和预算如使用其他币种，可补充折合美元金额。新版模板支持立项、概算、预算的金额和币种，生效计划和实绩，以及分批交付和分期收汇。填写概算或预算时按表内说明登记毛利率。毛利率请按百分数填写，如 10.63%。人员名单按项目级别和已达节点填写，每行一人，格式为「姓名 | 角色」。履约工作已完成但尚未关闭的项目请选择「B-已签约或正在执行」。项目主业类别可在模板下拉选择。</div>
    <form id="history-upload">${editorValidation}${field('上传已填写的 .xlsx 文件', `<input name="workbook" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required>`)}</form>
    <div id="history-preview" aria-live="polite"></div>`,
    historyPicker,
    'history-upload',
    '预检文件'
  );
}
function historyPreview(rows) {
  const result = preflightHistory(rows, projects);
  const { results, accepted } = result;
  const rejected = results.length - accepted.length;
  dialog.querySelector('#history-preview').innerHTML = `<section class="fieldset history-result">
    <div class="team-heading"><h3>预检结果</h3>${badge('可导入 ' + accepted.length + ' 行', accepted.length ? 'good' : '')} ${badge('有错误 ' + rejected + ' 行', rejected ? 'bad' : '')}</div>
    ${
      results.length
        ? `<div class="table-wrap"><table class="table preflight"><thead><tr><th>原表行号</th><th>项目</th><th>项目主业类别</th><th>校验结果</th></tr></thead><tbody>
    ${results
      .map(
        (
          row
        ) => `<tr><td>${row.row}</td><td>${escape(row.name || '—')}</td><td>${escape(row.businessCategory || '—')}</td><td>
      ${row.errors.length ? row.errors.map((err) => `<div class="validation">${escape(err.field)}：${escape(err.message)}</div>`).join('') : badge('通过', 'good')}
      ${row.warnings.map((w) => `<small>${escape(w)}</small>`).join('')}</td></tr>`
      )
      .join('')}
    </tbody></table></div>`
        : '<p>主表没有项目记录。请填表后重新上传。</p>'
    }
    ${accepted.length ? `<div class="dialog-actions"><span class="muted">${rejected ? '有错误的行会跳过，修正后可重新上传。' : ''}</span>${action('确认导入 ' + accepted.length + ' 个项目', 'history-confirm', '', 'primary')}</div>` : ''}</section>`;
  return result;
}
function contractFields(contract = null, required = false, origin) {
  return `<div class="fieldset" data-signing-card><h3>对外合同信息</h3>${signingHint(origin)}<div class="form-grid">
    ${field('实际签约金额', moneyInput('contractAmount', contract?.amount, `min="0" step="any" ${required ? 'required' : ''}`))}
    ${field('签约币种', `<select name="contractCurrency" ${required ? 'required' : ''}>${option('', '请选择', contract?.currency)}${options(currencies, contract?.currency)}</select>`)}
    ${conversionField('contractUsd', contract?.currency, contract?.usd, true)}
  </div></div>`;
}
function editableProjectRosters(p) {
  if (p.level === '一般项目')
    return [
      nodeRecorded(p, 'approved') ? 'marketing' : '',
      nodeRecorded(p, 'transfer') || historyCovered(p, 'transfer') ? 'execution' : ''
    ].filter(Boolean);
  return hasProjectTeams(p.level) ? teamKeys.filter((key) => defaultTeam(p, key).status === 'established') : [];
}
function newForm() {
  const p = {
    name: '',
    department: departments[0],
    country: '',
    owner: '',
    manager: '',
    level: levels[0],
    nodes: { filed: nowMonth() },
    plan: {}
  };
  showEditor(
    '新项目备案',
    '备案保存后可进入项目台账和节点链。',
    `<form id="new-project">${editorValidation}<div class="form-grid">
    ${field('项目名称', input('name', 'text', p.name, 'required maxlength="120"'), true)}
    ${field('地区部', select('department', departments, p.department))}${field('项目级别', select('level', levels, p.level))}
    ${field('国别', input('country', 'text', p.country, 'required maxlength="60"'))}${field('业主', input('owner', 'text', p.owner, 'required maxlength="120"'))}
    ${field('负责人', input('manager', 'text', p.manager, 'required maxlength="60"'))}${field('备案月份', input('filed', 'month', p.nodes.filed, `required max="${nowMonth()}"`))}
    ${field('项目主业类别', choose('businessCategory', businessCategories, p.businessCategory))}
    ${field('OA 备案编号', input('oaReference', 'text', p.oaReference, 'maxlength="100"'))}
    </div><div id="entry-plan">${p.level === '小额纯贸易' ? planFields(p) : ''}</div>
    ${followUpFields(p)}
    </form>`,
    historyPicker,
    'new-project',
    '保存项目'
  );
}
function pullTeamMembers(button) {
  const editor = button.closest('.member-editor');
  if (!editor || !pullableRosterKeys.includes(editor.dataset.rosterTeam)) return;
  const form = button.form;
  const sourceKey = otherProjectTeam(editor.dataset.rosterTeam);
  const sourceEditor = form.querySelector(`[data-roster-team="${sourceKey}"]`);
  const project = projects.find((item) => item.id === form.dataset.id);
  const savedSource = !project
    ? []
    : sourceKey === 'marketing'
      ? (project.reviews?.approved?.marketingMembers ?? [])
      : sourceKey === 'execution'
        ? (project.reviews?.transfer?.executionMembers ?? [])
        : (defaultTeam(project, sourceKey).members ?? []);
  const source =
    sourceEditor && !sourceEditor.closest('fieldset[disabled], [hidden]')
      ? getRoster(sourceEditor, sourceEditor.dataset.rosterKey)
      : savedSource;
  const normalize = (name) => name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  const current = getRoster(editor, editor.dataset.rosterKey);
  const names = new Set(current.map((member) => normalize(member.name)));
  const additions = [];
  for (const member of source) {
    const name = normalize(member.name);
    if (name && member.role && !names.has(name)) {
      names.add(name);
      additions.push(member);
    }
  }
  if (!additions.length) {
    notify(teamKeys.includes(sourceKey) ? '对方项目组暂无可带入的新成员。' : '对方成员名单暂无可带入的新成员。');
    return;
  }
  const rows = editor.querySelectorAll('.member-row');
  rows.forEach((row, index) => {
    if (!current[index].name && !current[index].role) row.remove();
  });
  const list = editor.querySelector('[data-member-list]');
  list.insertAdjacentHTML(
    'beforeend',
    additions.map((member) => memberRow(member, editor.dataset.rosterKey)).join('')
  );
  notify('已带入 ' + additions.length + ' 位成员，可逐人增删或调整角色。');
}
function teamEditor(p, key, skip = false) {
  const team = defaultTeam(p, key);
  const established = nodeRecorded(p, key);
  const execution = key === 'deliveryTeam';
  const roster =
    established || team.members?.length
      ? (team.members ?? [])
      : execution
        ? (defaultTeam(p, 'salesTeam').members ?? [])
        : [];
  const fields = skip
    ? field(
        '不成立原因' + (p.level === '重点项目' ? '（必填）' : ''),
        `<textarea name="reason" maxlength="500" ${p.level === '重点项目' ? 'required' : ''}>${escape(team.reason)}</textarea>`
      )
    : `${established ? '' : field('成立年月', input('month', 'month', nowMonth(), `required min="${isMonth(p.nodes.filed) ? p.nodes.filed : ''}" max="${nowMonth()}"`))}
    ${execution && !established && !team.members?.length && roster.length ? '<p class="muted team-note">已带入推销组成员，可以直接增减。</p>' : ''}${rosterFields(roster, '', key)}`;
  showEditor(
    skip ? '设为不成立' : established ? '编辑项目组成员' : nodeNames[key],
    p.name,
    `<form id="team-edit" data-id="${escape(p.id)}" data-team="${key}" data-skip="${skip}">${editorValidation}${fields}</form>`,
    () => details(p),
    'team-edit',
    '保存'
  );
}
function teamEditActions(p) {
  const inline = editableProjectRosters(p);
  const actions = [];
  const sales = defaultTeam(p, 'salesTeam');
  if (p.level === '一般项目' && sales.status === 'established' && !closed(p) && !inline.includes('salesTeam'))
    actions.push(action('编辑推销项目组成员', 'salesTeam-edit', p.id));
  if (hasProjectTeams(p.level) && !closed(p) && defaultTeam(p, 'deliveryTeam').status !== 'established') {
    if (nodeRecorded(p, 'signed') || historyCovered(p, 'signed'))
      actions.push(action('成立执行项目组', 'deliveryTeam-edit', p.id));
    const label = teamSkipped(p, 'deliveryTeam') ? '填写执行项目组不成立原因' : '设为不成立执行项目组';
    actions.push(action(label, 'deliveryTeam-skip', p.id));
  }
  return actions.length
    ? `<section class="fieldset"><h3>项目组操作</h3><div class="actions">${actions.join('')}</div></section>`
    : '';
}
function saveReceiptPlanRow(button) {
  const form = button.form;
  const section = button.closest('[data-delivery-plan]');
  const row = button.closest('[data-receipt-id]');
  const status = button.nextElementSibling;
  const show = message => { status.textContent = message; };
  const project = projects.find(item => item.id === form.dataset.id);
  const data = new FormData(form);
  const draft = readDeliveryPlans(data).receipts?.find(item => item.id === row.dataset.receiptId);
  if (!draft) return show('请先填写应收款项。');
  const { issues, deliveryPlan } = validateDeliveryPlan({ receipts: [draft] });
  if (issues.length) return show(issues.join(' ').replaceAll('收汇计划第 1 行', '本笔计划'));
  const entry = deliveryPlan.receipts[0];
  if (!entry) return show('请填写应收款项名称、金额和币种。');
  if (!project || !nodeRecorded(project, 'signed')) return show('本笔校验通过，尚未保存。请用右上角按钮随签约信息一起保存。');
  const plans = [...deliveryPlanRows(project, 'receipts')];
  const index = plans.findIndex(item => item.id === entry.id);
  if (index < 0) plans.push(entry);
  else plans[index] = entry;
  const result = updateReceiptPlan(project, plans, { reason: receiptPlanSettings(data).reason });
  if (result.issues.length) return show(result.issues.join(' '));
  const updated = saveDeliveryPlan(result.project, { receipts: plans });
  const errors = receiptAllocationIssues(updated);
  if (errors.length) return show(errors.join(' '));
  const confirmed = receiptProgress(project).confirmed;
  if (confirmed && receiptProgress({...updated, receiptPlanConfirmation:project.receiptPlanConfirmation}).confirmed)
    updated.receiptPlanConfirmation = project.receiptPlanConfirmation;
  if (!commit(projects.map(item => item.id === project.id ? updated : item))) return show('保存失败，请重试。');
  section.querySelector('[data-plan-reason]').hidden = false;
  const reset = confirmed && !updated.receiptPlanConfirmation;
  if (reset) form.elements['receipt-plan-confirmed'].checked = false;
  show(reset ? '此笔已保存，计划有变，请重新核对全部款项。' : '此笔计划已保存');
  render();
}
function saveSingleContract(button, p) {
  const form = button.form;
  const row = button.closest('.contract-draft');
  if (!p || !form || !row) return;
  const status = row.querySelector('[data-contract-validation]');
  if (!canEnterDomestic(p)) {
    status.textContent = '请先保存预算节点，再单独保存分包合同。';
    return;
  }
  const contract = readContractDraft(row);
  if (p.nodes.budget && contract.month && contract.month < p.nodes.budget) {
    status.textContent = '分包合同签约年月不得早于已保存的预算完成年月。';
    return;
  }
  const result = closed(p)
    ? updateSubcontracts(p, [contract], [], nowMonth(), true)
    : applyProgress(p, {}, {}, null, nowMonth(), { contracts: [contract] });
  if (result.issues.length) {
    status.textContent = result.issues.join(' ');
    return;
  }
  const updated = result.project ?? syncSubcontractSettlement({ ...p, subcontracts: result.contracts });
  if (!commit(projects.map((item) => (item.id === p.id ? updated : item)))) return;
  const saved = document.createElement('p');
  saved.className = 'section-gap';
  saved.setAttribute('role', 'status');
  saved.textContent = contract.vendor + ' · ' + contract.title + ' 已保存';
  row.replaceWith(saved);
  refreshSettlementChoices(updated, form);
  render();
  notify('分包合同已单独保存。');
}
function openSettlement(form, p, contract, month) {
  const target = form.querySelector('[data-settlement-list]');
  target.insertAdjacentHTML('beforeend', settlementCard(contract, month, p, form.id === 'history-manual'));
  refreshSettlementChoices(p, form);
  target.lastElementChild.querySelector('[name=accepted]').focus();
}
function manageContracts(p, mode = 'contract', contractId = '') {
  if (!canEnterDomestic(p)) return;
  const settling = mode === 'settlement';
  showEditor(
    settling ? '录入竣工结算' : '录入分包合同',
    p.name,
    `<form id="manage-contracts" data-id="${escape(p.id)}">${editorValidation}${contractSections(p)}</form>`,
    () => details(p),
    'manage-contracts',
    '保存'
  );
  const form = dialog.querySelector('#manage-contracts');
  if (!settling) appendContract(form, p, '').querySelector('select').focus();
  refreshSettlementChoices(p, form);
  if (settling) {
    form.querySelector('#contract-section').hidden = true;
    const contract = contractChoices(p, form).find((c) => c.id === contractId);
    if (contract) openSettlement(form, p, contract, nowMonth());
    else form.querySelector('#settlement-section').scrollIntoView({ block: 'nearest' });
  }
  rememberEditor();
}
function subcontractCorrectionEditor(p, id, isSettlement) {
  const contract = subcontractList(p).find((c) => c.id === id);
  if (!contract || (isSettlement && !contract.settlement)) return;
  const card = isSettlement
    ? settlementCard(contract, contract.settlement.month, p, false, contract.settlement)
    : contractCard(p, contract.month, contract.vendor, contract) +
      (contract.settlement
        ? '<p>合同币种与竣工结算币种独立管理，如需同步调整结算信息可在下方一并修改。</p>' +
          settlementCard(contract, contract.settlement.month, p, false, contract.settlement)
        : '');
  showEditor(
    isSettlement ? '更正竣工结算' : '更正分包合同',
    p.name,
    `<form id="correct-subcontract" data-id="${escape(p.id)}" data-contract-id="${escape(id)}" data-mode="${isSettlement ? 'settlement' : 'contract'}">${editorValidation}
    ${card}</form>`,
    () => details(p),
    'correct-subcontract',
    '保存更正'
  );
}
function subcontractDetails(p, editable = false, inlineEntry = false) {
  const contracts = subcontractList(p);
  if (!canEnterDomestic(p)) return '';
  const { total, settled, exempt } = settlementProgress(p);
  const details = vendorGroups(
    contracts,
    (c) => `<li class="subcontract-line"><div><strong>${escape(c.title)}</strong>
    <small>签约 ${escape(c.month)} · ${originalAmountLabel(c)} · ${escape(c.status)} · ${escape(c.content)}</small>
    ${c.settlement ? `<small>结算 ${escape(c.settlement.month)} · ${originalAmountLabel({ amount: c.settlement.amount, currency: c.settlement.currency ?? c.currency })} · 尾款 ${originalAmountLabel({ amount: c.settlement.balance, currency: c.settlement.currency ?? c.currency })} ${c.settlement.paid ? '（已付）' : '（未付）'}</small>` : ''}</div>
    ${c.settlement ? badge('已结算', 'good') : c.settlementExemption ? badge('按制度免办') : editable ? contractChoice('录入此合同结算', 'settlement-detail', c, p) : ''}
    ${
      editable
        ? `<div class="actions">${contractChoice('编辑分包合同', 'correct-contract', c, p)}
      ${c.settlement ? contractChoice('编辑结算', 'correct-settlement', c, p) : ''}</div>`
        : ''
    }
    ${c.settlementExemption ? `<small>${escape(c.settlementExemption)}</small>` : ''}</li>`
  );
  return `<section class="fieldset" id="project-subcontracts"><div class="team-heading"><h3>国内分包</h3><div class="actions">
    ${total ? badge('已结算 ' + settled + ' / ' + total + ' 份', settled === total ? 'good' : 'warn') : ''}
    ${editable && settled < total ? action('选择多份合同结算', 'settlement-detail', p.id) : ''}</div></div>
    ${details || '<p>尚未录入分包合同明细。</p>'}
    ${editable && !inlineEntry ? `<div class="actions">${action('录入分包合同', 'contract-detail', p.id)}</div>` : ''}</section>`;
}
function historyContractStage(form) {
  const { level, furthest, beforeTermination } = form.elements;
  return historyFormStage(level.value, furthest.value, beforeTermination.value);
}
function syncHistoryContractForm(form, p) {
  const wrapper = form.querySelector('#history-subcontracts');
  const stage = historyContractStage(form);
  if (stage.subcontracts && !wrapper.firstElementChild) {
    wrapper.innerHTML = contractSections(p);
  }
  if (!wrapper.firstElementChild) return;
  wrapper.hidden = wrapper.disabled = !stage.subcontracts;
  const settlement = wrapper.querySelector('#settlement-section');
  settlement.hidden = settlement.disabled = !stage.settlement;
  refreshSettlementChoices(p, form);
}
function editProject(p) {
  return historyManual(p);
}
function followUpFields(p, prefix = 'edit-') {
  const notes = projectFollowUp(p);
  return `<section class="fieldset" data-project-follow-up><h3>备注</h3><div class="form-grid">
    ${field('风险等级', select(prefix + 'risk', ['低', '中', '高'], notes.risk), true)}
    ${field('当前卡点/风险', textArea(prefix + 'blocker', notes.blocker))}
    ${field('特殊事项或需协调事项', textArea(prefix + 'issue', notes.issue))}
  </div></section>`;
}
function editedFollowUp(data, p) {
  const notes = p.progressNotes ?? {};
  const risk = val(data, 'edit-risk'),
    blocker = val(data, 'edit-blocker'),
    issue = val(data, 'edit-issue');
  if (
    !data.has('edit-risk') ||
    !['低', '中', '高'].includes(risk) ||
    (risk === (notes.risk ?? '低') &&
      blocker === (notes.blocker ?? '') &&
      issue === reportedIssue(notes) &&
      (notes.mergedLegacyNotes || (!(p.history ?? p.intakeNotes)?.note && !(p.history ?? p.intakeNotes)?.blocker)))
  )
    return p;
  const { coordinate, ...prior } = notes;
  return {
    ...p,
    progressNotes: { ...prior, risk, blocker, issue, mergedLegacyNotes: true, updatedMonth: nowMonth() }
  };
}
function projectEditSections(p, { inlinePlans = false, inlineActuals = false } = {}) {
  return `<div data-project-edit-hub="${escape(p.id)}" class="section-gap">
    ${inlinePlans ? '' : deliveryPlanSummary(p, true)}
    ${inlineActuals ? '' : deliveryActualSummary(p, true)}
    ${teamEditActions(p)}
    ${subcontractDetails(p, true, inlinePlans)}
    ${reviewSummary(p, true)}
  </div>`;
}
function details(p) {
  return renderDetails({ p, usdText, show, subcontractDetails });
}

function rollbackForm(p, key) {
  const effects = {
    signed: '原签约金额保留在退回记录中，暂停计入在手统计。',
    settlement: '最后完成月的分包结算将退回待办理，更早完成的结算继续保留。'
  };
  showEditor(
    '退回上一节点',
    p.name,
    `<form id="rollback-progress" data-id="${escape(p.id)}" data-node="${key}" data-completed="${escape(p.nodes[key])}">${editorValidation}
    <p>确认将「${escape(nodeNames[key])}」（${escape(p.nodes[key])}）恢复为待推进？原完成记录会保留，退回后可重新推进。</p>
    ${effects[key] ? `<p class="section-gap">${effects[key]}</p>` : ''}
    <div class="section-gap">${field('退回原因', input('reason', 'text', '', 'maxlength="200"'), true)}</div>
    </form>`,
    () => details(p),
    'rollback-progress',
    '确认退回'
  );
}
function progressForm(p, openReceipts = false, selectedNode = '') {
  return renderProgressForm({
    p,
    openReceipts,
    selectedNode,
    dialog,
    rememberEditor,
    showEditor,
    editorValidation,
    followUpFields,
    details
  });
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  if (button.dataset.action === 'add-revision') {
    button.closest('[data-revisions]').querySelector('[data-revision-list]').insertAdjacentHTML('beforeend',revisionRow());
    return;
  }
  if (button.dataset.action === 'remove-revision') {
    const group=button.closest('[data-revisions]');
    button.closest('[data-revision-row]').remove();
    syncActualUsd(group.closest('form'),editorProject);
    if(!group.querySelector('[data-revision-row]')){
      group.querySelector('[data-revision-list]').innerHTML=revisionRow();
      group.querySelector('[name=reviseContract]').click();
    }
    return;
  }
  if (button.dataset.action === 'increase-effective') {
    const form=button.form;
    const list=button.closest('[data-effective-editor]').querySelector('[data-effective-rows]');
    const amount=form.querySelector('[name=effectiveActualAmount]');
    if(!list.children.length && amount?.value){
      const month=form.querySelector('[name=actual-effective]')?.value || form.querySelector('[name=completed-effective]')?.value;
      list.insertAdjacentHTML('beforeend',effectivenessRow({month,amount:ungroupMoney(amount.value),usd:ungroupMoney(form.elements.effectiveActualUsd?.value)}));
    }
    list.insertAdjacentHTML('beforeend',effectivenessRow());
    syncActualUsd(form,editorProject);
    list.lastElementChild.querySelector('input').focus();
    return;
  }
  if (button.dataset.action === 'add-effective-event') {
    button
      .closest('[data-effective-editor]')
      .querySelector('[data-effective-rows]')
      .insertAdjacentHTML('beforeend', effectivenessRow());
    syncActualUsd(button.form,editorProject);
    return;
  }
  if (button.dataset.action === 'remove-effective-event') {
    const form = button.form;
    button.closest('[data-effective-row]').remove();
    syncActualUsd(form,editorProject);
    return;
  }
  if (button.dataset.action === 'save-receipt-plan') return saveReceiptPlanRow(button);
  if (button.dataset.action === 'progress-jump') {
    const target = document.getElementById(button.dataset.id);
    if (target && !target.hidden) {
      const group = target.closest('details');
      if (group) group.open = true;
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start' });
    }
    return;
  }
  if (button.dataset.action !== 'edit-receipts' && button.closest?.('[data-project-edit-hub]')?.dataset?.projectEditHub && editorHasChanges()) {
    confirmDiscard(() => {
      rememberEditor();
      handleProjectAction(button);
    });
    return;
  }
  handleProjectAction(button);
});
function handleProjectAction(button) {
  const p = projects.find((item) => item.id === button.dataset.id);
  if (['allocate-all', 'allocate-row', 'undo-allocation', 'pick-receipt', 'fill-due', 'clear-due'].includes(button.dataset.action)) {
    refreshBalances(button.form, button, button.dataset.action);
    return;
  }
  const deliveryForm = button.form;
  if (handleDeliveryAction({ button, p, projects })) {
    if (deliveryForm) refreshBalances(deliveryForm, button, button.dataset.action);
    return;
  }
  if (
    handleContractAction({
      button,
      p,
      projects,
      saveSingleContract,
      openSettlement,
      manageContracts,
      subcontractCorrectionEditor
    })
  )
    return;
  switch (button.dataset.action) {
    case 'add-adjustment':
    case 'remove-adjustment':
      changeAdjustmentRows(button);
      break;
    case 'pick-date': {
      const field = button.closest('[data-date-field]');
      const value = field.querySelector('input[type="text"]').value;
      const calendar = field.querySelector('[data-calendar]');
      calendar.value = isDate(value) ? value : '';
      try {
        calendar.showPicker();
      } catch {
        calendar.dataset.calendar = 'fallback';
        calendar.focus();
      }
      break;
    }
    case 'operating-metric':
    case 'operating-currency': {
      if (activePage !== 'overview') break;
      const selected = button.dataset.id;
      if (button.dataset.action === 'operating-metric') {
        if (!Object.hasOwn(operatingMetrics, selected) || selected === operatingMetric) break;
        operatingMetric = selected;
        operatingCurrency = '';
      } else {
        if (operatingMetric === 'signed' || (selected && !currencies.includes(selected)) || selected === operatingCurrency) break;
        operatingCurrency = selected;
      }
      render();
      main
        .querySelector(`[data-action="${button.dataset.action}"][data-id="${selected}"]`)
        ?.focus({ preventScroll: true });
      break;
    }
    case 'signing-department':
    case 'signing-business-category': {
      const index = Number(button.dataset.id);
      const byDepartment = button.dataset.action === 'signing-department';
      const selected = (byDepartment ? signingDepartmentOptions : signingCategoryOptions)[index];
      if (
        activePage !== 'overview' ||
        selected === undefined ||
        selected === (byDepartment ? signingDepartment : signingBusinessCategory)
      )
        break;
      if (byDepartment) signingDepartment = selected;
      else signingBusinessCategory = selected;
      render();
      main
        .querySelector(`[data-action="${button.dataset.action}"][data-id="${index}"]`)
        ?.focus({ preventScroll: true });
      break;
    }
    case 'export-projects':
      return exportProjects(button);
    case 'ledger-sort': {
      const key = button.dataset.id;
      if (!Object.hasOwn(projectColumns, key)) break;
      const ascending =
        projectSort.key === key ? projectSort.direction === 'descending' : key !== 'amount' && key !== 'filed';
      projectSort = { key, direction: ascending ? 'ascending' : 'descending' };
      render();
      main.querySelector(`[data-action="ledger-sort"][data-id="${key}"]`)?.focus();
      break;
    }
    case 'new':
      newForm();
      break;
    case 'cancel':
      cancelDialog();
      break;
    case 'detail':
      if (p) details(p);
      break;
    case 'rollback-progress': {
      const key = p && rollbackNode(p);
      if (key) rollbackForm(p, key);
      break;
    }
    case 'approval-amount':
      if (p && canUpdateApprovalAmount(p)) approvalAmountForm(p);
      break;
    case 'shipment-edit':
    case 'acceptance-factory':
    case 'acceptance-provisional':
    case 'acceptance-finalAcceptance': {
      const kind =
        button.dataset.action === 'shipment-edit' ? 'shipments' : button.dataset.action.slice('acceptance-'.length);
      if (p && canEditDeliveryStage(p, kind)) deliveryStageEditor(p, kind);
      break;
    }
    case 'training-edit':
      if (p && canEditTraining(p)) trainingEditor(p);
      break;
    case 'delete-project':
      if (!p) break;
      showEditor(
        '删除项目',
        p.name,
        `<p>删除后，该项目及其节点、计划、备注和分包记录将从当前浏览器移除，无法恢复。</p>
        <div class="dialog-actions">${cancelButton()}${action('确认删除', 'confirm-delete-project', p.id, 'danger')}</div>`,
        () => details(p)
      );
      dialogContent.querySelector('[data-action="cancel"]').focus();
      break;
    case 'confirm-delete-project':
      if (p && commit(projects.filter((item) => item.id !== p.id))) {
        dialog.close();
        location.hash = 'projects';
        render();
        notify('项目已删除。');
      }
      break;
    case 'edit':
      if (p) editProject(p);
      break;
    case 'history':
      historyPicker();
      break;
    case 'history-manual':
      historyManual(null, button.dataset.id);
      break;
    case 'mark-work-finished':
    case 'resume-work': {
      if (!p || closed(p)) break;
      const workState = button.dataset.action === 'mark-work-finished' ? 'finished' : 'running';
      const updated = { ...p, workState };
      if (commit(projects.map((item) => (item.id === p.id ? updated : item)))) {
        refreshProject(updated.id);
        notify(workState === 'finished' ? '已标记履约工作完成。项目仍在执行中。' : '已恢复履约工作跟踪。');
      }
      break;
    }
    case 'history-xlsx':
      historyUpload();
      break;
    case 'history-confirm': {
      if (!stagedHistory) break;
      const { accepted } = preflightHistory(stagedHistory.rows, projects);
      if (accepted.map((p) => p.id).join() !== stagedHistory.eligible) {
        historyPreview(stagedHistory.rows);
        stagedHistory.eligible = accepted.map((p) => p.id).join();
        notify('台账已变化，请重新核对预检结果。', true);
        break;
      }
      if (accepted.length && commit([...projects, ...accepted])) {
        stagedHistory = undefined;
        dialog.close();
        location.hash = 'projects';
        render();
        notify('已批量导入 ' + accepted.length + ' 个项目。');
      }
      break;
    }
    case 'salesTeam-edit':
      if (p && !closed(p) && defaultTeam(p, 'salesTeam').status === 'established') teamEditor(p, 'salesTeam');
      break;
    case 'deliveryTeam-edit':
    case 'deliveryTeam-skip': {
      const [key, mode] = button.dataset.action.split('-');
      if (p && hasProjectTeams(p.level)) teamEditor(p, key, mode === 'skip');
      break;
    }
    case 'front-plan-edit':
      if (p && (p.level === '小额纯贸易' || nodeRecorded(p, 'approved'))) milestonePlanEditor(p, true);
      break;
    case 'delivery-plan-edit':
      if (p && canEditDeliveryActuals(p)) milestonePlanEditor(p);
      break;

    case 'pull-team-members':
      pullTeamMembers(button);
      break;
    case 'add-member': {
      const editor = button.closest('.member-editor');
      editor
        .querySelector('[data-member-list]')
        .insertAdjacentHTML('beforeend', memberRow(undefined, editor.dataset.rosterKey));
      break;
    }
    case 'remove-member': {
      const row = button.closest('.member-row');
      if (row.parentElement.children.length > 1) row.remove();
      else
        row.querySelectorAll('input').forEach((field) => {
          field.value = '';
        });
      break;
    }

    case 'progress':
    case 'progress-receipts':
      if (p && (!closed(p) || canEditDeliveryActuals(p)))
        progressForm(p, button.dataset.action === 'progress-receipts');
      break;
    case 'demo':
      if (!projects.some((item) => item.sample) && commit([...projects, demoProject(crypto.randomUUID())])) {
        render();
        notify('已载入一个演示项目。');
      }
      break;
    case 'remove-demo':
      showEditor(
        '移除演示项目',
        '会一并移除该演示项目的计划和节点记录。',
        `<div class="dialog-actions">${cancelButton()}${action('确认移除', 'confirm-demo-removal', '', 'primary')}</div>`
      );
      break;
    case 'confirm-demo-removal':
      if (commit(projects.filter((item) => !item.sample))) {
        dialog.close();
        render();
        notify('演示项目已移除。');
      }
      break;
    case 'matrix-comparison':
      if (p) matrixComparison(p);
      break;
    case 'matrix-today':
      matrixMonth = nowMonth();
      render();
      break;
    case 'matrix-clear':
      clearMatrixFilters();
      if (matrixProjectId) location.hash = 'matrix';
      render();
      break;
  }
}

// Keep the entered precision visible until blur, including invalid paste data.
document.addEventListener('beforeinput', event => {
  const el = event.target;
  if (el.dataset?.money === undefined || event.isComposing || el.validity.customError ||
      !el.value.includes(',') || el.dataset.enteringMoney) return;
  const index = pos => el.value.slice(0,pos).replaceAll(',', '').length;
  const start = index(el.selectionStart), end = index(el.selectionEnd);
  el.value = el.value.replaceAll(',', '');
  el.setSelectionRange(start,end);
});
document.addEventListener('input', event => {
  if (event.target.dataset?.money !== undefined && !event.isComposing) {
    event.target.dataset.enteringMoney = 'yes';
    formatMoneyControl(event.target);
  }
});
document.addEventListener('focusout', event => {
  if (event.target.dataset?.money !== undefined) {
    formatMoneyControl(event.target, true);
    delete event.target.dataset.enteringMoney;
  }
});
dialog.addEventListener('input', (event) => {
  const control = event.target;
  if (control.form && (control.hasAttribute('data-actual-usd') || control.closest('[data-revisions]') ||
      ['actual-effective','completed-effective','effectiveEventAmount','effectiveActualAmount','actual','contractAmount','usd','contractUsd'].includes(control.name)))
    syncActualUsd(control.form,editorProject,control);
  const message = event.target.closest(".delivery-plan-row")?.querySelector(".plan-save small");
  if (message) message.textContent = "";
  if (['receipts-ratio', 'receipts-basisAmount', 'receipts-basisLabel'].includes(event.target.name))
    updateReceiptAmount(event.target.closest('[data-receipt-id]'));
  if (event.target.form && (['currency','actual','contractCurrency','contractAmount'].includes(event.target.name) || event.target.closest?.('[data-delivery-plan="receipts"]'))) refreshBalances(event.target.form, event.target, 'input');
  if (event.target.form && event.target.closest?.('.contract-draft, .settlement-draft'))
    refreshSettlementChoices(projects.find((item) => item.id === event.target.form.dataset.id) ?? {}, event.target.form);
});
dialog.addEventListener('change', (event) => {
  const inputElement = event.target;
  const form = inputElement.form;
  if (!form) return;
  if (inputElement.hasAttribute?.('data-acceptance-kind')) {
    for (const input of inputElement.closest('.delivery-plan-row').querySelectorAll('input[name]')) {
      input.name = input.name.replace(/^(actual-batch-)?(provisional|finalAcceptance)-/, (_,prefix) => (prefix ?? '')+inputElement.value+'-');
      if (input.name.endsWith('-planId')) input.value = '';
    }
    return;
  }
  if (inputElement.name==='reviseContract'||inputElement.hasAttribute?.('data-revision-choice')) {
    const toggle=inputElement.name==='reviseContract';
    const panel=toggle?inputElement.closest('[data-revisions]').querySelector('[data-revision-editor]')
      :inputElement.closest('[data-revision-row]').querySelector('[data-revision-money]');
    panel.hidden=panel.disabled=toggle?!inputElement.checked:inputElement.value!=='是';
    syncActualUsd(form,editorProject);
    return;
  }
  if (inputElement.dataset?.deliveryChoice) {
    syncDeliveryChoice(form, inputElement);
    if (form.id === 'history-manual') syncHistoryPlans(form, projects.find(item => item.id === form.dataset.id));
    return;
  }

  if (inputElement.dataset?.calendar !== undefined) {
    const date = inputElement.closest('[data-date-field]').querySelector('input[type="text"]');
    date.value = inputElement.value;
    if (inputElement.dataset.calendar === 'fallback') {
      inputElement.dataset.calendar = '';
      date.focus();
    }
    return;
  }
  if (form.id === 'new-project' && inputElement.name === 'level') {
    const data = new FormData(form);
    const plan = form.querySelector('#entry-plan');
    plan.innerHTML = inputElement.value === '小额纯贸易' ? planFields({ plan: extractPlan(data) }) : '';
  }
  if (form.id === 'history-upload' && inputElement.name === 'workbook') {
    stagedHistory = undefined;
    dialog.querySelector('#history-preview').textContent = '';
  }
  if (inputElement.dataset?.financialAdjustment) {
    const fields = inputElement.parentElement.nextElementSibling;
    fields.hidden = fields.disabled = !inputElement.checked;
  }
  const formProject = projects.find((item) => item.id === form.dataset.id) ?? {};
  const currencyName = inputElement.name;
  const conversionName = currencyName === 'contractCurrency' ? 'contractUsd'
    : currencyName === 'currency' && inputElement.matches('[data-history-signing] select[name="currency"]') ? 'usd'
    : /-contractCurrency$/.test(currencyName) ? currencyName.replace(/Currency$/, 'AmountUsd') : '';
  const conversion = conversionName && form.elements[conversionName];
  if (conversion) {
    const visible = Boolean(inputElement.value && inputElement.value !== '美元');
    conversion.closest('[data-conversion]').hidden = conversion.disabled = !visible;
    conversion.required = visible && ['usd', 'contractUsd'].includes(conversionName);
    if (!visible) conversion.value = '';
  }
  if (['fullEffective','currency','contractCurrency','effectiveActualCurrency','actual-batch-receipts-currency','furthest','node','effectiveFollowUp'].includes(currencyName))
    syncActualUsd(form,formProject,inputElement);
  if (inputElement.name === 'approvalCurrency' || inputElement.name === 'approvalTender') {
    const currency = inputElement.name === 'approvalCurrency';
    const group = form.querySelector(currency ? '[data-approval-usd]' : '[data-approval-deadline]');
    const show = currency
      ? Boolean(inputElement.value && inputElement.value !== '美元')
      : inputElement.value === '是';
    group.hidden = group.disabled = !show;
    if (currency && !show) form.elements.approvalUsd.value = '';
  }
  if (['approvalLevel', 'approvalTeam'].includes(inputElement.name)) {
    const major = form.elements.approvalLevel.value === '重点项目';
    const choice = form.elements.approvalTeam.value;
    for (const [selector, visible] of [
      ['[data-approval-team-choice]', major],
      ['[data-approval-roster]', major && choice === 'established'],
      ['[data-approval-no-team]', major && choice === 'skipped'],
      ['[data-approval-marketing]', !major]
    ]) {
      const group = form.querySelector(selector);
      group.hidden = group.disabled = !visible;
    }
    form.querySelector('[data-approval-route]').textContent = lifecycleReview(
      { ...formProject, level: form.elements.approvalLevel.value },
      'approved'
    ).hint;
  }
  if (form.id === 'history-manual') {
    if (
      ['kind', 'level', 'furthest', 'beforeTermination', ...teamKeys.map((key) => 'skip-' + key)].includes(
        inputElement.name
      )
    ) {
      syncHistoryReachedForm(form, inputElement.name === 'level');
    }
    if (
      [
        'kind',
        'level',
        'furthest',
        'beforeTermination',
        'executionKnown',
        'actual-deliveryTeam',
        'skip-deliveryTeam',
        ...historyDeliveryOrder.map((key) => 'actual-' + key),
        ...optionalExecutionNodes.map((key) => 'optional-' + key)
      ].includes(inputElement.name)
    )
      syncHistoryPlans(form, formProject);
    if (['level', 'furthest', 'beforeTermination', 'actual-settlement'].includes(inputElement.name)) {
      syncHistoryContractForm(form, formProject);
    }
  }
  if (inputElement.name === 'vendorSelect') {
    const field = inputElement.closest('.contract-draft').querySelector('[data-vendor-input]');
    field.hidden = Boolean(inputElement.value);
    field.querySelector('input').disabled = field.hidden;
  }
  if (inputElement.name === 'settlementMode') {
    const wrapper = inputElement.closest('.contract-draft').querySelector('[data-exemption]');
    wrapper.hidden = inputElement.value !== 'exempt';
    const field = wrapper.querySelector('input');
    field.required = !wrapper.hidden;
    field.disabled = wrapper.hidden;
  }
  if (inputElement.closest('.contract-draft, .settlement-draft')) refreshSettlementChoices(formProject, form);
  if (form.id === 'progress' && inputElement.name === 'node') {
    const p = projects.find((item) => item.id === form.dataset.id);
    const completion = form.querySelector('[data-completion="' + inputElement.value + '"]');
    if (completion) {
      completion.hidden = !inputElement.checked;
      const monthInput = completion.querySelector('input');
      monthInput.disabled = !inputElement.checked;
      monthInput.required = inputElement.checked;
      if (inputElement.checked && !monthInput.value) monthInput.value = nowMonth();
    }
    const key = inputElement.value;
    if (key === 'settlement') syncProgressJump(inputElement);
    if (key === 'effective') {
      const card = form.querySelector('#progress-effective');
      if (card) {
        card.hidden = card.disabled = !inputElement.checked;
        syncActualUsd(form,p);
      }
    }
    const lifecyclePanel = form.querySelector('[data-lifecycle="' + key + '"]');
    if (lifecyclePanel) lifecyclePanel.innerHTML = inputElement.checked ? lifecycleFields(p, key) : '';
    const teamPanel = form.querySelector('[data-team-panel="' + key + '"]');
    if (teamPanel) {
      const activeSales = form.querySelector('[data-approval-roster]:not([disabled]) .member-editor');
      const currentSales = activeSales ? getRoster(activeSales).filter((member) => member.name && member.role) : null;
      const recorded = p.teams?.[key]?.members;
      const inherited = key === 'deliveryTeam' ? (currentSales ?? defaultTeam(p, 'salesTeam').members ?? []) : [];
      const members = recorded?.length ? recorded : inherited;
      teamPanel.innerHTML = inputElement.checked
        ? `<section class="fieldset"><h3>${nodeNames[key]} · 成员名单</h3>
        ${!recorded?.length && inherited.length ? '<p>已带入推销组成员，可以直接增减。</p>' : ''}${rosterFields(members, '', key)}</section>`
        : '';
    }
    if (key === 'budget') {
      const executionPlan = form.querySelector('#progress-execution-plan');
      if (executionPlan)
        executionPlan.innerHTML = inputElement.checked ? executionPlanFields(p, { approval: !startedAfterFiling(p) }) : '';
      const section = form.querySelector('#progress-subcontracts');
      const visible = canEnterDomestic(p) || inputElement.checked;
      section.hidden = section.disabled = !visible;
      if (visible && !section.firstElementChild) section.innerHTML = contractSections(p);
      refreshSettlementChoices(p, form);
    }
    if (key === 'settlement' && inputElement.checked) refreshSettlementChoices(p, form);
    const plan = form.querySelector('#progress-plan');
    if (inputElement.value === 'approved') plan.innerHTML = inputElement.checked ? planFields(p, true) : '';
    const contract = form.querySelector('#progress-contract');
    if (inputElement.value === 'signed') {
      const previous = p.nodeRollbacks?.findLast((row) => row.key === 'signed')?.contract;
      contract.innerHTML = inputElement.checked ? contractFields(previous, true, signingOrigin(p)) + revisionFields({contractRevisions:p.nodeRollbacks?.findLast(r=>r.key==='signed')?.contractRevisions,contract:previous},true) : '';
    }
  }
  if (form.id === 'progress' && inputElement.name === 'effectiveFollowUp') {
    const card = form.querySelector('#progress-effective');
    card.hidden = card.disabled = !inputElement.checked;
    syncProgressJump(inputElement);
    inputElement.setAttribute('aria-expanded', String(inputElement.checked));
  }
  if (form.id === 'progress' && inputElement.name === 'batchNode') toggleProgressBatch(form, inputElement);
  if (form.tagName === 'FORM' && form.querySelector('[data-dues]')) refreshBalances(form);
});
const extractPlan = (data) =>
  Object.fromEntries(
    [...data].filter(([key]) => key.startsWith('plan-')).map(([key, value]) => [key.slice(5), value])
  );
function errors(form, issues) {
  const validation = form.querySelector('.validation');
  validation.textContent = issues.join(' ');
  if (issues.length && validation.hasAttribute?.('data-edit-validation')) dialog.scrollTop = 0;
}
function readContract(data) {
  const amount = moneyValue(data, 'contractAmount'),
    currency = val(data, 'contractCurrency'),
    usd = moneyValue(data, 'contractUsd');
  if (!amount && !currency && !usd) return null;
  return { amount: amount ? Number(amount) : NaN, currency, usd: usd && currency !== '美元' ? Number(usd) : null };
}
function completedNodeDraft(data, stored, key) {
  const review = getReviews(data, stored, [key])[key];
  const hasApprovalMoney = Boolean(
    val(data, 'approvalAmount') || val(data, 'approvalCurrency') || val(data, 'approvalUsd')
  );
  if (key === 'approved' && review) {
    if (!hasApprovalMoney)
      for (const name of ['expectedAmount', 'expectedCurrency', 'expectedAmountUsd']) delete review[name];
    if (review.tender === null) delete review.tender;
    if (data.has('correctedApprovalMonth')) {
      review.amountApprovalMonth = val(data, 'correctedApprovalMonth');
      review.amountApprovalReference = val(data, 'correctedApprovalReference');
    }
  }
  return {
    month: val(data, 'actual-' + key),
    ...(data.has('review-' + key + '-reference') ? { review, hasApprovalMoney } : {}),
    ...(key === 'signed' && data.has('contractAmount') ? { contract: readContract(data) } : {}),
    ...(key === 'effective' && data.has('effectiveEventEditor')
      ? { effectiveEvents: readEffectivenessFields(data) }
      : {}),
    ...(key === 'effective' && data.has('effectiveActualAmount')
      ? {
          effectiveMoney: {
            amount: moneyValue(data, 'effectiveActualAmount'),
            currency: val(data, 'effectiveActualCurrency'), usd: moneyValue(data,'effectiveActualUsd')
          }
        }
      : {}),
    ...(key === 'approved' && data.has('approvalTeamReason') ? { teamReason: val(data, 'approvalTeamReason') } : {})
  };
}
document.addEventListener('submit', async (event) => {
  const form = event.target;
  event.preventDefault();
  if (sharedSession && window.navigator?.locks && dialog.open) {
    return window.navigator.locks.request(storageKey, () => {
      if (form.isConnected && dialog.open) return submitForm(form);
    });
  }
  return submitForm(form);
});
async function submitForm(form) {
  const data = new FormData(form);
  if (form.id === 'project-filter') {
    const filters = Object.fromEntries(
      projectFilterKeys.map((key) => [key, (['minUSD', 'maxUSD'].includes(key) ? moneyValue : val)(data, key)])
    );
    if (filters.filed && !isMonth(filters.filed) && !/^20\d{2}$/.test(filters.filed)) {
      errors(form, ['备案月份请输入 YYYY-MM 或 YYYY。']);
      return;
    }
    if (filters.minUSD && filters.maxUSD && Number(filters.minUSD) > Number(filters.maxUSD)) {
      errors(form, ['最低签约金额不能高于最高签约金额。']);
      return;
    }
    projectFilter = filters;
    render();
    return;
  }
  if (form.id === 'matrix-filter') {
    const month = val(data, 'month');
    if (isMonth(month)) matrixMonth = month;
    matrixQuery = val(data, 'query');
    matrixDepartment = val(data, 'department');
    matrixOnlyDeviations = data.has('onlyDeviations');
    if (matrixProjectId && (matrixQuery || matrixDepartment)) location.hash = 'matrix';
    render();
    return;
  }
  const stored = projects.find((p) => p.id === form.dataset.id);
  if (editorProject && form.dataset.id === editorProject.id &&
      JSON.stringify(stored) !== JSON.stringify(editorProject)) {
    // Simple identity edits are applied to the latest record, not the stale form.
    const changes = form.id === 'history-manual' && projectEditChanges(data);
    if (!stored || !changes || ![...changes].every(key =>
      projectIdentityFields.includes(key) && editorProject[key] === stored[key])) {
      window.alert('其他页面已修改或删除此项目。本次未保存，请保留需要的内容，取消后重新打开项目核对。');
      return;
    }
  }
  if (['rollback-progress', 'approval-amount', 'delivery-plan', 'front-plan'].includes(form.id))
    return submitNode({ form, data, stored, projects, notify, commit, refreshProject, saveExecutionPlan, errors });

  if (form.id === 'history-manual') {
    return submitHistory({
      form,
      data,
      stored,
      projects,
      notify,
      commit,
      refreshProject,
      projectEditChanges,
      saveProjectBasicEdit,
      historyContractStage,
      editedFollowUp,
      errors
    });

    return;
  }
  if (form.id === 'history-upload') {
    stagedHistory = undefined;
    dialog.querySelector('#history-preview').textContent = '';
    const submit = dialogContent.querySelector('[type=submit][form=history-upload]');
    const picker = form.elements.workbook;
    submit.disabled = true;
    picker.disabled = true;
    errors(form, []);
    try {
      const rows = await readHistoricalWorkbook(data.get('workbook'));
      if (form.isConnected && dialog.open) {
        const { accepted } = historyPreview(rows);
        stagedHistory = { rows, eligible: accepted.map((p) => p.id).join() };
      }
    } catch (error) {
      if (form.isConnected && dialog.open) errors(form, [error.message || '读取失败，请重新保存为 .xlsx 后上传。']);
    } finally {
      submit.disabled = false;
      picker.disabled = false;
    }
    return;
  }
  if (['new-project', 'edit-project'].includes(form.id))
    return submitFiling({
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
    });

  if (!stored) return;
  if (
    [
      'correct-subcontract',
      'shipment-edit',
      'acceptance-edit',
      'training-edit',
      'team-edit',
      'manage-contracts'
    ].includes(form.id)
  )
    return submitExecution({ form, data, stored, projects, notify, commit, refreshProject, errors });

  if (form.id !== 'progress') return;
  return submitProgress({
    form,
    data,
    stored,
    projects,
    notify,
    commit,
    refreshProject,
    saveExecutionPlan,
    extractPlan,
    errors,
    readContract
  });
}
window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
});
window.addEventListener('storage', (event) => {
  if (event.key !== storageKey && event.key !== null) return;
  try {
    const raw = localStorage.getItem(storageKey);
    if (storageSnapshot === raw) return;
    projects = decodeProjects(raw);
    storageSnapshot = raw;
    if (dialog.open && !editorHasChanges()) dialog.close();
    render();
  } catch {
    notify('另一个页面的保存记录暂时无法读取。', true);
  }
});
render();
installProjectBackup({ getProjects: () => projects, save: commit, refresh: render, notice: notify, confirmDiscard });
