import { currencies, nowMonth, subcontractList, settlementProgress, isMonth } from './model.mjs';
import {
  escape,
  option,
  options,
  action,
  field,
  input,
  moneyInput,
  select,
  dateField,
  choose,
  ungroupMoney
} from './ui-fields.mjs';
import { syncProgressJump } from './ui-progress.mjs';

export function contractCard(p, month, vendor = '', record) {
  const vendors = [...new Set(subcontractList(p).map((c) => c.vendor))];
  const selected = record ? '' : vendors.includes(vendor) ? vendor : '';
  const exempt = Boolean(record?.settlementExemption);
  return `<div class="fieldset contract-draft" data-contract-id="${escape(record?.id ?? crypto.randomUUID())}"><div class="team-heading"><h3>分包合同</h3>${record ? '' : action('移除此合同', 'remove-contract')}</div><div class="form-grid">
    ${record ? input('vendorSelect', 'hidden', '') : field('分包商', `<select name="vendorSelect">${option('', '新增分包商', selected)}${options(vendors, selected)}</select>`)}
    <div data-vendor-input ${selected ? 'hidden' : ''}>${field(record ? '分包商' : '新分包商名称', input('vendor', 'text', record?.vendor ?? (selected ? '' : vendor), `required maxlength="120" ${selected ? 'disabled' : ''}`))}</div>
    ${field('合同名称／编号', input('title', 'text', record?.title, 'required maxlength="150"'))}
    ${field('签约年月', input('contractMonth', 'month', month, `required max="${nowMonth()}"`))}
    ${field('合同金额（原币）', moneyInput('amount', record?.amount, 'required min="0" step="0.01"'))}
    ${field('币种', `<select name="currency" required>${option('', '请选择币种')}${options(currencies, record?.currency)}</select>`)}
    ${field('供应设备／服务内容', input('content', 'text', record?.content, 'required maxlength="200"'), true)}
    ${field('竣工结算适用性', `<select name="settlementMode">${option('required', '需要竣工结算', exempt ? 'exempt' : 'required')}${option('exempt', '制度规定免办', exempt ? 'exempt' : 'required')}</select>`)}
    <div data-exemption${exempt ? '' : ' hidden'}>${field('免办制度依据', input('settlementExemption', 'text', record?.settlementExemption, (exempt ? 'required ' : 'disabled ') + 'maxlength="300"'))}</div>
    ${field('履约状态', select('status', ['待履约', '履约中', '已履约'], record?.status ?? '待履约'))}
  </div>${
    record
      ? ''
      : `<p class="validation" data-contract-validation role="alert"></p>
    <div class="actions">${p.id ? action('保存此合同', 'save-single-contract', p.id, 'primary') : ''}${action('同一分包商再加一份', 'add-same-vendor')}</div>`
  }</div>`;
}
export const contractChoice = (label, type, contract, p) =>
  `<button type="button" class="button" data-action="${type}" data-id="${escape(p.id)}" data-contract-id="${escape(contract.id)}">${label}</button>`;
export function settlementCard(contract, month, p, historical, record) {
  return `<div class="fieldset settlement-draft"><div class="team-heading"><h3 data-settlement-title>${escape(contract.vendor)} · ${escape(contract.title)}（${escape(contract.currency)}）</h3>${record ? '' : action('移除此结算', 'remove-settlement')}</div>
    ${input('settlementId', 'hidden', contract.id)}
    <div class="form-grid">
    ${dateField('验收日期', 'accepted', record?.accepted)}
    ${field('结算年月', input('settlementMonth', 'month', month, `required max="${nowMonth()}"`))}
    ${field('结算币种', `<select name="settlementCurrency" required>${option('', '请选择币种')}${options(currencies, record?.currency ?? contract.currency)}</select>`)}
    ${field('结算金额（原币）', moneyInput('settlementAmount', record?.amount, 'required min="0" step="0.01"'))}
    ${field('尾款金额（原币）', moneyInput('balance', record?.balance ?? '0', 'required min="0" step="0.01"'))}
    ${field('尾款是否已付', select('paid', ['否', '是'], record?.paid ? '是' : '否'))}
    ${
      historical
        ? ''
        : `<div class="field wide"><p>确认已交付验收合格，竣工资料已交付签认，服务已完成，适用的增补、奖扣和其他结算条件均已确认。</p>
    <p>${p.level === '重点项目' ? '重点项目结算书经地区部及主管领导审核，报专业委员会。' : '一般和小额纯贸易项目结算书经地区部、战略运营部、财务部门审核，报地区部主管领导。'}</p>
    ${field('合同结算条件及结算书审批', choose('conditionsConfirmed', ['已确认'], record?.conditionsConfirmed ? '已确认' : '', !record), true)}</div>`
    }
  </div></div>`;
}
export function vendorGroups(contracts, renderContract) {
  const groups = new Map();
  for (const contract of contracts) {
    if (!groups.has(contract.vendor)) groups.set(contract.vendor, []);
    groups.get(contract.vendor).push(contract);
  }
  return [...groups]
    .map(
      ([vendor, rows]) =>
        `<section class="vendor-group"><h4>${escape(vendor)}</h4><ul class="list contract-list">${rows.map(renderContract).join('')}</ul></section>`
    )
    .join('');
}
export function contractSections(p, settlementDate = '') {
  const { total, settled, exempt } = settlementProgress(p);
  return `<section class="fieldset" id="contract-section"><h3>国内分包合同台账</h3>
    <p>${total ? '已有 ' + total + ' 份分包合同。' : '每份合同单独填写分包商、合同名称或编号及签约年月。'}</p>
    <div data-contract-list></div>${action('添加一份分包合同', 'add-contract', p.id)}</section>
    <fieldset class="fieldset" id="settlement-section"><h3>按分包合同办理竣工结算</h3>${settlementDate}
    <p data-settlement-status>已结算 ${settled} / ${total} 份。${exempt ? '另有 ' + exempt + ' 份按制度免办。' : ''}选择对应合同，可分次结算。</p>
    <div data-settlement-choices></div><div data-settlement-list></div></fieldset>`;
}
export const rowValue = (row, name) => row.querySelector('[name="' + name + '"]').value.trim();
export const contractVendor = (row) => rowValue(row, 'vendorSelect') || rowValue(row, 'vendor');
export function readContractDraft(row) {
  const amount = ungroupMoney(rowValue(row, 'amount'));
  const settlementMode = rowValue(row, 'settlementMode');
  return {
    id: row.dataset.contractId,
    vendor: contractVendor(row),
    title: rowValue(row, 'title'),
    month: rowValue(row, 'contractMonth'),
    amount: amount === '' ? NaN : Number(amount),
    currency: rowValue(row, 'currency'),
    content: rowValue(row, 'content'),
    status: rowValue(row, 'status'),
    settlementMode,
    settlementExemption: settlementMode === 'exempt' ? rowValue(row, 'settlementExemption') : ''
  };
}
export function formSubcontracts(form) {
  const contracts = [...form.querySelectorAll('.contract-draft')].map(readContractDraft);
  const settlements = [...form.querySelectorAll('.settlement-draft')].map((row) => ({
    id: rowValue(row, 'settlementId'),
    settlement: {
      accepted: rowValue(row, 'accepted'),
      month: rowValue(row, 'settlementMonth'),
      currency: rowValue(row, 'settlementCurrency'),
      amount: Number(ungroupMoney(rowValue(row, 'settlementAmount'))),
      balance: Number(ungroupMoney(rowValue(row, 'balance'))),
      paid: rowValue(row, 'paid') === '是',
      conditionsConfirmed: row.querySelector('[name=conditionsConfirmed]')?.value === '已确认'
    }
  }));
  return { contracts, settlements };
}
function completeContractDrafts(form) {
  return formSubcontracts(form).contracts.filter((c) => c.vendor && c.title && isMonth(c.month) && c.currency);
}
export function contractChoices(p, form) {
  return [...subcontractList(p), ...completeContractDrafts(form)].filter(
    (c) => !c.settlement && !c.settlementExemption
  );
}
export function refreshSettlementChoices(p, form) {
  const target = form.querySelector('[data-settlement-choices]');
  if (!target) return;
  const contracts = contractChoices(p, form);
  if (form.id === 'progress') {
    const milestone = form.querySelector('[data-settlement-node]');
    if (milestone) {
      const checkbox = milestone.querySelector('input');
      const visible = contracts.length > 0;
      milestone.hidden = checkbox.disabled = !visible;
      if (!visible) checkbox.checked = false;
      syncProgressJump(checkbox);
    }
  }
  const selected = new Set();
  for (const row of form.querySelectorAll('.settlement-draft')) {
    const id = rowValue(row, 'settlementId');
    selected.add(id);
    const contract = contracts.find((c) => c.id === id);
    row.querySelector('[data-settlement-title]').textContent = contract
      ? contract.vendor + ' · ' + contract.title + '（' + contract.currency + '）'
      : '对应合同已移除，请移除此结算';
  }
  const unselected = contracts.filter((c) => !selected.has(c.id));
  const choicesKey = JSON.stringify([
    contracts.length,
    unselected.map((c) => [c.id, c.vendor, c.title, c.month, c.currency])
  ]);
  const prevKey = target.dataset ? target.dataset.choicesKey : target._choicesKey;
  if (prevKey !== choicesKey) {
    if (target.dataset) target.dataset.choicesKey = choicesKey;
    else target._choicesKey = choicesKey;
    target.innerHTML = unselected.length
      ? vendorGroups(
          unselected,
          (c) =>
            `<li><div><strong>${escape(c.title)}</strong><small>${escape(c.month)} · ${escape(c.currency)}</small></div>${contractChoice('填报此合同结算', 'pick-settlement', c, p)}</li>`
        )
      : `<p>${contracts.length ? '待结算合同均已加入本次填报。' : '暂无可选合同。请先录入分包合同的分包商、名称或编号、签约年月和币种。'}</p>`;
  }

  const allContracts = [...subcontractList(p), ...completeContractDrafts(form)];
  const draftSettlements = new Map(formSubcontracts(form).settlements.map((s) => [s.id, s.settlement]));
  const required = allContracts.filter((c) => !c.settlementExemption);
  const exemptCount = allContracts.length - required.length;
  const settledList = required.filter((c) => Boolean(c.settlement ?? draftSettlements.get(c.id)));
  const months = settledList
    .map((c) => (c.settlement ?? draftSettlements.get(c.id))?.month ?? '')
    .filter((m) => isMonth(m));
  const allSettled = required.length > 0 && settledList.length === required.length && months.length === required.length;
  const latestMonth = allSettled ? [...months].sort().at(-1) : '';
  const statusEl = form.querySelector('[data-settlement-status]');
  if (statusEl) {
    if (required.length) {
      statusEl.textContent = allSettled
        ? `已结算 ${settledList.length} / ${required.length} 份${exemptCount ? '（另有 ' + exemptCount + ' 份按制度免办）' : ''}，系统已自动取最晚分包结算年月 ${latestMonth}。`
        : `待完成：已结算 ${settledList.length} / ${required.length} 份${exemptCount ? '（另有 ' + exemptCount + ' 份按制度免办）' : ''}。全部应结分包完成结算后自动填入最晚结算年月。`;
    } else if (exemptCount) {
      statusEl.textContent = `全部 ${exemptCount} 份分包合同按制度免办竣工结算，无需填写完成年月。`;
    } else {
      statusEl.textContent = '已结算 0 / 0 份。未登记分包明细时，可补录历史结算年月。办理预决算无需先完成分包结算；登记分包后将自动按最晚分包结算年月同步。';
    }
  }
  const dateInput = form.elements?.['actual-settlement'];
  if (dateInput) {
    const preserveClosed = Boolean(p?.nodes?.close && p?.nodes?.settlement && !allSettled);
    if (allContracts.length > 0 && !preserveClosed) {
      dateInput.readOnly = true;
      dateInput.value = allSettled ? latestMonth : '';
      dateInput.placeholder = allSettled
        ? '自动取最晚分包结算年月'
        : required.length
          ? '待完成（已结算 ' + settledList.length + ' / ' + required.length + ' 份）'
          : '全部按制度免办（无需手填）';
    } else {
      dateInput.readOnly = false;
      dateInput.placeholder = 'YYYY-MM 或 YYYY';
    }
  }
}
export function appendContract(form, p, month, vendor = '') {
  const target = form.querySelector('[data-contract-list]');
  target.insertAdjacentHTML('beforeend', contractCard(p, month, vendor));
  return target.lastElementChild;
}
