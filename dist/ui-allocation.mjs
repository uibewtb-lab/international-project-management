import { receiptBalances, suggestAllocations } from './receipt-allocation.mjs';
import { currentReceiptPlans, readDeliveryPlans, receiptAllocationFields } from './ui-delivery.mjs';
import { escape, fixedMoney, ungroupMoney } from './ui-fields.mjs';

const money = value => fixedMoney.format(value / 100);
const cents = value => Math.round(Number(value || 0) * 100);
const undo = new WeakMap();
const section = '[data-actual-batches][data-delivery-plan="receipts"]';

// Named fields store only real allocations. Empty comparison cells never enter a submission.
function writeSplit(el, planId, value) {
  const container = el.querySelector('[data-receipt-allocations]');
  const split = [...container.children].find(item => item.firstElementChild.value === planId);
  if (value === '') return split?.remove();
  if (split) {
    split.lastElementChild.value = value;
    return split;
  }
  container.insertAdjacentHTML('beforeend', receiptAllocationFields(el.dataset.receiptId, { planId, amount:value }));
  return container.lastElementChild;
}

function comparison(el, row, plans, due) {
  const table = el.querySelector('[data-match-table]');
  const visible = plans.filter(p => p.currency === row.currency && row.currency);
  for (const split of row.allocations) {
    if (!visible.some(p => p.id === split.planId))
      visible.push({id:split.planId, name:'原应收款已移除或币种不符'});
  }
  const signature = JSON.stringify(visible.map(p => [p.id,p.name,p.amount,p.month,p.currency]));
  if (signature !== table.dataset.signature) {
    table.dataset.signature = signature;
    table.innerHTML = visible.length ? `<div class="due-line due-titles"><span>应收款项</span><span>其他到账已分配</span><span>本笔分配</span><span>剩余应收</span></div>` +
      visible.map(p => `<div class="due-line" data-due="${escape(p.id)}">
        <div><b>${escape(p.name)}</b><small>${escape(p.month || '月份待定')}</small><small>应收 ${p.amount ? money(cents(p.amount)) : '待核对'}</small></div>
        <div><small>其他到账已分配</small><span data-other></span></div>
        <div><small>本笔分配</small><input type="text" inputmode="decimal" data-money data-share placeholder="0.00" aria-label="${escape(p.name)}本笔分配">
        <button type="button" data-action="fill-due">填入可分配额</button><button type="button" data-action="clear-due">清空本行</button></div>
        <div><small>剩余应收</small><strong data-left></strong></div></div>`).join('') :
      '<p>' + (row.currency ? '暂无同币种应收计划，可先保存到账。' : '请选择到账币种，查看对应的合同应收款。') + '</p>';
  }
  for (const line of table.querySelectorAll('[data-due]')) {
    const id = line.dataset.due;
    const plan = visible.find(p => p.id === id);
    const split = row.allocations.find(a => a.planId === id);
    const amount = cents(split?.amount);
    const left = due.get(id);
    const field = line.querySelector('[data-share]');
    if (document.activeElement !== field) field.value = split ? money(amount) : '';
    line.querySelector('[data-other]').textContent = plan.amount ? money(cents(plan.amount) - left - amount) : '—';
    line.querySelector('[data-left]').textContent = plan.amount ? money(left) : '—';
    line.querySelector('[data-action=clear-due]').hidden = !split;
    line.querySelector('[data-action=fill-due]').hidden = !!split;
    line.querySelector('[data-action=fill-due]').disabled = !plan.amount || left <= 0;
    line.classList.toggle('matched',!!split);
    line.classList.toggle('overdue-amount',left < 0 || !plan.amount);
  }
}

export function updateAllocationView(form, project, target, command) {
  const card = form?.querySelector(section);
  if (!card || card.matches(':disabled')) return;
  const elements = new Map([...card.querySelectorAll('[data-receipt-id]')].map(el => [el.dataset.receiptId, el]));
  if (command === 'pick-receipt') card.dataset.active = target.dataset.id;
  if (!elements.has(card.dataset.active)) card.dataset.active = elements.keys().next().value ?? '';
  const active = card.dataset.active;
  const el = elements.get(active);
  const planId = target?.closest('[data-due]')?.dataset.due;
  if (command === 'input' && target.hasAttribute('data-share'))
    writeSplit(el,planId,ungroupMoney(target.value));
  if (command === 'clear-due') writeSplit(el,planId,'');
  if (command === 'undo-allocation') {
    for (const item of undo.get(card) ?? []) item.remove();
    undo.delete(card);
  }
  const plans = currentReceiptPlans(form,project);
  const rows = readDeliveryPlans(new FormData(form),true).receipts ?? [];
  const {due,free,invalid} = receiptBalances(plans,rows);
  const note = card.querySelector('[data-allocation-message]');
  note.textContent = invalid ? '请核对超额、币种不符或无效的分配。' : '';
  if (command === 'fill-due') {
    const value = Math.min(due.get(planId),free.get(active));
    if (value > 0) writeSplit(el,planId,value/100);
    else { note.textContent = '本笔没有可分配余额。'; return; }
    return updateAllocationView(form,project);
  }
  if (command === 'allocate-all' || command === 'allocate-row') {
    const changes = suggestAllocations(plans,rows,command === 'allocate-row' ? active : undefined);
    if (!changes) return;
    if (!changes.length) { note.textContent = '没有可新增的同币种分配。'; return; }
    undo.set(card,changes.map(c => writeSplit(elements.get(c.rowId),c.planId,c.amount)));
    updateAllocationView(form,project);
    note.textContent = '已新增 ' + changes.length + ' 项分配，核对后保存。';
    return;
  }
  const nav = card.querySelector('[data-dues]');
  const list = rows.map((r,i) => `<button type="button" data-action="pick-receipt" data-id="${escape(r.id)}" aria-pressed="${active===r.id}">
    <b>${i+1}. ${escape(r.name || '新到账')}</b><span>${escape(r.month || '待填月份')} · ${escape(r.currency)}</span>
    <b>${money(cents(r.amount))}</b><small>${!r.managed ? '旧版比例记录' : free.get(r.id) === 0 && r.amount ? '已分配完' : '待分配 '+money(free.get(r.id))}</small></button>`).join('') || '<p>暂无到账记录</p>';
  if (nav.dataset.signature !== list) { nav.innerHTML = list; nav.dataset.signature = list; }
  for (const [id,item] of elements) item.hidden = id !== active;
  const row = rows.find(r => r.id === active);
  if (row?.managed) {
    const left = free.get(active);
    const total = cents(row.amount);
    el.querySelector('[data-totals]').innerHTML = `<span>本笔实收 · ${escape(row.currency)}<b>${money(total)}</b></span>
      <span>已分配<b>${money(total-left)}</b></span><span data-free>${left<0?'超额':'待分配'}<b>${money(Math.abs(left))}</b></span>`;
    comparison(el,row,plans,due);
  }
  if (command === 'add-delivery-plan' && target.closest(section)) el?.querySelector('input[type=text]')?.focus();
  card.querySelector('[data-action=undo-allocation]').hidden = !undo.get(card)?.some(item => item.isConnected);
}
