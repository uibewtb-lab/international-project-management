import { originalAmountLabel, closed, trackingStage, nodeNames } from './model.mjs';

export const escape = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]
  );
export const fixedMoney = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const dashboardMoney = (value, currency = '美元') => originalAmountLabel({ amount: value, currency });
export const ungroupMoney = (value) =>
  String(value ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/^[$¥€]\s*/, '')
    .replace(/[,\s]/g, '');
export const option = (value, label = value, selected = '') =>
  `<option value="${escape(value)}"${value === selected ? ' selected' : ''}>${escape(label)}</option>`;
export const options = (values, selected = '') => values.map((value) => option(value, value, selected)).join('');
export const badge = (text, kind = '') => `<span class="badge ${kind}">${escape(text)}</span>`;
export const action = (label, type, id = '', kind = '') =>
  `<button type="button" class="button ${kind}" data-action="${type}" data-id="${escape(id)}">${label}</button>`;
export const projectLink = (p) =>
  `<button type="button" class="link-button" data-action="detail" data-id="${escape(p.id)}">${escape(p.name)}</button>`;
export const heading = (title, description, controls = '') =>
  `<section class="page-head"><div><h1>${title}</h1><p>${description}</p></div>${controls}</section>`;
export const empty = (title, copy = '', controls = '') =>
  `<div class="empty"><div class="empty-icon" aria-hidden="true">▤</div><h3>${title}</h3>${copy ? '<p>' + copy + '</p>' : ''}${controls}</div>`;
export const displayStage = (p) => badge(trackingStage(p), closed(p) ? '' : 'good');
// Only the paired currency controls this amount. Disabled inputs are omitted from FormData.
export function conversionField(name, currency, value, required = false, wide = false) {
  const visible = Boolean(currency && currency !== '美元');
  return `<label class="field${wide ? ' wide' : ''}" data-conversion${visible ? '' : ' hidden'}><span>折合美元金额</span>${
    moneyInput(name, visible ? value : '', 'min="0" step="any"' + (visible ? (required ? ' required' : '') : ' disabled'))
  }</label>`;
}
export const field = (title, control, wide = false) =>
  `<label class="field${wide ? ' wide' : ''}"><span>${title}</span>${control}</label>`;
export const input = (name, type, value = '', extra = '') =>
  `<input name="${name}" type="${type}" value="${escape(value)}" ${extra}>`;
export function moneyInput(name, value = '', extra = '') {
  return input(
    name,
    'text',
    value == null || value === '' ? '' : fixedMoney.format(Number(value)),
    'inputmode="decimal" data-money ' +
      extra.replace(/\bmin="/g, 'data-min-amount="').replace(/\bstep="[^"]*"\s*/g, '')
  );
}
export function dateField(title, name, value) {
  return `<div class="field" data-date-field>
    <label class="field"><span>${title}</span>${input(name, 'text', value, 'required maxlength="10" placeholder="年-月-日" pattern="20[0-9]{2}-[0-9]{2}-[0-9]{2}" title="请按 YYYY-MM-DD 格式填写"')}</label>
    <button class="button" type="button" data-action="pick-date" aria-label="用日历选择${title}">日历</button>
    <input type="date" data-calendar tabindex="-1" aria-label="选择${title}">
  </div>`;
}
export const select = (name, values, value = '', extra = '') =>
  `<select name="${name}" ${extra}>${options(values, value)}</select>`;
export const textArea = (name, value = '') => `<textarea name="${name}">${escape(value)}</textarea>`;
export const nodeOptions = (keys, selected) =>
  option('', '请选择', selected) + keys.map((key) => option(key, nodeNames[key], selected)).join('');
export const choose = (name, values, selected, required = false) =>
  `<select name="${name}" ${required ? 'required' : ''}>${option('', '请选择', selected)}${options(values, selected)}</select>`;
export const val = (data, key) => String(data.get(key) ?? '').trim();
export const moneyValue = (data, key) => ungroupMoney(val(data, key));
