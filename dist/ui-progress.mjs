import {
  batchDeliveryNodes,
  subcontractList,
  nodeRecorded,
  historyCovered,
  nodeNames,
  nowMonth,
  isMonth,
  settlementProgress,
  deliveryActualKinds
} from './model.mjs';
import { escape, field, input } from './ui-fields.mjs';

export const hasBatchPlan = (p, key) =>
  Object.entries(batchDeliveryNodes).some(([kind, node]) => node === key && p.deliveryPlan?.[kind]?.length);
export const canEnterDomestic = (p) =>
  subcontractList(p).length > 0 ||
  Boolean(p.nodes.domestic) ||
  nodeRecorded(p, 'budget') ||
  historyCovered(p, 'budget');
export function progressOption(
  name,
  value,
  label,
  { hint = '', target = '', toggleTarget = false, completion = '', hidden = false, settlement = false } = {}
) {
  return `<div class="progress-option"${settlement ? ' data-settlement-node' : ''}${hidden ? ' hidden' : ''}>
    <label class="check"><input type="checkbox" name="${name}" value="${escape(value)}"
      ${target ? `aria-controls="${target}"` : ''}${toggleTarget ? ' aria-expanded="false"' : ''}${hidden ? ' disabled' : ''}>
      <span>${escape(label)}</span></label>
    ${
      target
        ? `<div class="progress-option-detail" hidden>
      <small class="progress-option-hint">${escape(hint)}</small>
      <button type="button" class="link-button progress-option-link" data-action="progress-jump"
        data-id="${target}" aria-label="去填报：${escape(label)}">去填报</button>
    </div>`
        : ''
    }
    ${completion}
  </div>`;
}
export function progressNodeField(p, key, label = nodeNames[key]) {
  if (key === 'settlement')
    return progressOption('node', key, label, {
      hint: '逐合同登记，系统汇总完成月',
      target: 'settlement-section',
      hidden: !settlementProgress(p).total,
      settlement: true
    });
  const completion = `<div class="progress-option-completion" data-completion="${key}" hidden>
    ${field(
      key === 'effective' ? '首次生效月份' : nodeNames[key] + '完成月份',
      input(
        'completed-' + key,
        'month',
        '',
        `min="${isMonth(p.nodes.filed) ? p.nodes.filed : ''}" max="${nowMonth()}" disabled`
      )
    )}
  </div>`;
  return progressOption('node', key, label, { completion });
}
export function syncProgressJump(checkbox) {
  const detail = checkbox.closest('.progress-option')?.querySelector('.progress-option-detail');
  if (detail) detail.hidden = !checkbox.checked;
}
export function toggleProgressBatch(form, checkbox) {
  const kind = checkbox.value;
  if (!Object.hasOwn(deliveryActualKinds, kind)) return;
  const card = form.querySelector('#progress-batch-' + kind);
  if (!card) return;
  card.hidden = card.disabled = !checkbox.checked;
  const group = card.closest?.('details');
  if (group && checkbox.checked) group.open = true;
  syncProgressJump(checkbox);
  checkbox.setAttribute('aria-expanded', String(checkbox.checked));
}
