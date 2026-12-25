import { revisionFields } from './ui-revisions.mjs';
import {
  nodeRecorded,
  nextStep,
  nodeNames,
  closed,
  hasProjectTeams,
  inactiveNode,
  pending,
  optionalExecutionNodes
} from './model.mjs';
import { escape } from './ui-fields.mjs';
import { adjustmentFields, effectivenessDetails } from './ui-finance.mjs';
import { deliveryPlanFields, deliveryPlanGroup, deliveryTimelineOrder, progressBatchKind } from './ui-delivery.mjs';
import { historyFinancialNodes } from './history.mjs';
import { contractSections, refreshSettlementChoices } from './ui-contracts.mjs';
import { canEnterDomestic, progressOption, progressNodeField } from './ui-progress.mjs';
import { lifecycleReview } from './lifecycle.mjs';

export function renderProgressForm({
  p,
  openReceipts,
  selectedNode,
  dialog,
  rememberEditor,
  showEditor,
  editorValidation,
  followUpFields,
  details
}) {
  const pendingNodes = closed(p) ? [] : pending(p);
  const showContracts = !closed(p) && canEnterDomestic(p);
  const signed = nodeRecorded(p, 'signed');
  showEditor(
    closed(p) ? '登记交付记录' : '推进项目节点',
    p.name,
    `<form id="progress" data-id="${escape(p.id)}">${editorValidation}
    <div class="fieldset"><h3>${closed(p) ? '登记交付记录' : '本次推进与进展登记'}</h3>
    ${closed(p) ? '' : `<p>建议先办 ${escape(nextStep(p))}。有单一完成时间的节点可在此填写年月。分批或分笔进展在对应详情中登记。</p>`}
    <div class="form-grid progress-node-list">${deliveryTimelineOrder
      .map((key) => {
        const kind = progressBatchKind[key];
        if (key === 'effective' && p.nodes.effective && !closed(p))
          return progressOption('effectiveFollowUp', key, '增加合同生效额或撤销', {
            hint: '逐笔登记生效或撤销金额',
            target: 'progress-effective',
            toggleTarget: true
          });
        if (kind === 'finalAcceptance') return '';
        if (kind) {
          if (optionalExecutionNodes.includes(key) && inactiveNode(p, key)) return '';
          const hint = key === 'receipts' ? '逐笔登记到账，系统汇总完成月' : '按批次登记，全部完成后填写整项完成月';
          return progressOption('batchNode', kind, key === 'acceptance' ? '验收' : key === 'receipts' ? '收汇' : nodeNames[key], {
            hint,
            target: 'progress-batch-' + kind,
            toggleTarget: true
          });
        }
        return pendingNodes.includes(key) ? progressNodeField(p, key) : '';
      })
      .join('')}</div></div>
    ${deliveryTimelineOrder
      .map((key) => {
        const kind = progressBatchKind[key];
        if (kind) {
          const settings = { hidden:true, actual:true, progress:true, pendingNodes, requiresSigning:!signed };
          if (kind === 'receipts') return `<details class="fieldset history-section" data-progress-receipts>
            <summary>实际收汇</summary>${deliveryPlanFields(p, kind, settings)}
          </details>`;
          if (kind !== 'training') return '';
          return `<details class="fieldset history-section" data-progress-delivery>
            <summary>实际交付进度</summary>
            <p>按批次填写实际年月或年份。全部批次完成后，可登记整项完成时间。</p>
            ${deliveryPlanGroup(p, { ...settings, hidden:false, hideCards:true, excludeReceipts:true })}
          </details>`;
        }
        if (key === 'signed') return '<div id="progress-contract"></div>' + (signed && !closed(p) ? revisionFields(p) : '');
        if (key === 'effective')
          return !closed(p) && (pendingNodes.includes(key) || p.nodes.effective) ? effectivenessDetails(p) : '';
        if (key === 'deliveryTeam')
          return hasProjectTeams(p.level) ? '<div data-team-panel="deliveryTeam"></div>' : '';
        if (key === 'budget')
          return `<div data-lifecycle="budget"></div><div id="progress-execution-plan"></div><fieldset id="progress-subcontracts"${showContracts ? '' : ' hidden disabled'}>${showContracts ? contractSections(p) : ''}</fieldset>`;
        if (!pendingNodes.includes(key) || !lifecycleReview(p, key)) return '';
        return `<div data-lifecycle="${key}"></div>${key === 'approved' ? '<div id="progress-plan"></div>' : ''}`;
      })
      .join('')}
    ${
      closed(p)
        ? ''
        : historyFinancialNodes
            .filter((key) => nodeRecorded(p, key) && !pendingNodes.includes(key))
            .map((key) => adjustmentFields(p, key))
            .join('')
    }
    ${closed(p) ? '' : followUpFields(p, '')}
    </form>`,
    () => details(p),
    'progress',
    closed(p) ? '保存交付记录' : '保存项目进展'
  );
  if (showContracts) refreshSettlementChoices(p, dialog.querySelector('#progress'));
  const form = dialog.querySelector('#progress');
  const kind = openReceipts ? 'receipts' : progressBatchKind[selectedNode === 'finalAcceptance' ? 'acceptance' : selectedNode];
  if (kind) form.querySelector(`[name="batchNode"][value="${kind}"]`)?.click();
  if (selectedNode) {
    const checkbox = form.querySelector(`[name="node"][value="${selectedNode}"]`);
    // A selected batch opens its records without asserting whole-node completion.
    if (!kind) checkbox?.click();
    const target = kind ? form.querySelector(`[name="batchNode"][value="${kind}"]`) : checkbox;
    target?.focus();
  }
  rememberEditor();
}
