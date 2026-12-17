import { deliveryPlanRows } from './model.mjs';
import { currentReceiptPlans, readDeliveryPlans, deliveryPlanRow } from './ui-delivery.mjs';

export function handleDeliveryAction({ button, p, projects }) {
  switch (button.dataset.action) {
    case 'edit-receipts': {
      const form = button.form;
      const editor = form.querySelector('[data-history-receipts]');
      if (editor.hidden) {
        window.alert('请先确认当前项目已签约且未营销终止。');
        break;
      }
      editor.open = true;

      editor.querySelector('summary').focus({ preventScroll: true });
      editor.scrollIntoView({ block: 'start' });
      break;
    }
    case 'convert-receipt': {
      const section = button.closest('[data-delivery-plan]');
      const row = button.closest('[data-receipt-id]');
      const actual = section.hasAttribute('data-actual-batches');
      const p = projects.find((item) => item.id === button.form.dataset.id);
      const value = readDeliveryPlans(new FormData(button.form), actual).receipts.find(
        (item) => item.id === row.dataset.receiptId
      );
      const plans = actual ? currentReceiptPlans(button.form, p) : [];
      const plan = plans.find((item) => item.id === value.planId);
      const allocations =
        plan && plan.currency === value.currency && Number(value.amount) > 0
          ? [{ planId: plan.id, amount: value.amount }]
          : [];
      row.outerHTML = deliveryPlanRow(
        'receipts',
        { ...value, managed: true, ratio: '', planId: '', allocations },
        actual
      );
      break;
    }
    case 'add-planned-actual':
    case 'add-delivery-plan':
    case 'remove-delivery-plan': {
      const section = button.closest('[data-delivery-plan]');
      const kind = section.dataset.deliveryPlan;
      const actual = section.hasAttribute('data-actual-batches');
      if (button.dataset.action !== 'remove-delivery-plan') {
        const target = section.querySelector('[data-delivery-rows]');
        let row = {};
        if (button.dataset.action === 'add-planned-actual') {
          const picker = section.querySelector('[data-plan-source]');
          const source = projects.find((item) => item.id === button.form.dataset.id);
          const plan = deliveryPlanRows(source, kind).find((entry) => entry.id === picker.value);
          if (!plan) {
            picker.focus();
            return;
          }
          const existing = [...target.querySelectorAll('input[name$="-planId"]')].find(
            (input) => input.value === plan.id
          );
          if (existing) {
            existing.closest('.delivery-plan-row').querySelector('input[name$="-month"]').focus();
            return;
          }
          row = { name: plan.name, ratio: plan.ratio, currency: plan.currency, planId: plan.id, venue: plan.venue };
          picker.value = '';
        }
        if (kind === 'receipts') {
          row.id = crypto.randomUUID();
          const signing = button.form.querySelector('[name=currency]:enabled, [name=contractCurrency]:enabled');
          row.currency ??= signing ? signing.value : projects.find(item => item.id === button.form.dataset.id)?.contract?.currency;
        }
        target.insertAdjacentHTML('beforeend', deliveryPlanRow(kind, row, actual));
        if (actual && kind === 'receipts') section.dataset.active = row.id;
        else target.lastElementChild.querySelector('input[type=text]').focus();
      } else {
        const row = button.closest('.delivery-plan-row');
        if (actual && kind === 'receipts') {
          const name = row.querySelector('[name$="-name"]').value || '未命名到账';
          if (!window.confirm('删除整笔「' + name + '」及其全部分配？合同应收计划会保留。')) break;
        }
        row.remove();
      }
      break;
    }
    default:
      return false;
  }
  return true;
}
