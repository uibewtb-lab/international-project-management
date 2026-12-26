import { fixedMoney, ungroupMoney } from './ui-fields.mjs';

// Validate the original separators before removing them. Never round unconfirmed digits.
export function formatMoneyControl(control, finish = false) {
  const raw = control.value.normalize('NFKC').trim().replace(/^[$¥€]\s*/, '');
  const plain = ungroupMoney(raw);
  const value = Number(plain);
  const min = Number(control.dataset.minAmount ?? 0);
  let error = '';
  if (control.value.trim()) {
    if (!/^-?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)$/.test(raw))
      error = '请用小数点和规范的千分位填写金额，例如 1234.56 或 1,234.56。';
    else if (/\.\d{3}/.test(raw))
      error = '金额最多两位小数，请核对后重新填写。';
    else if (!Number.isSafeInteger(Math.round(value * 100)) || fixedMoney.format(value).replaceAll(',','') !==
      (plain.startsWith('-') ? '-' : '') + (plain.split('.')[0].replace(/^-/,'').replace(/^0+(?=\d)/,'') || '0') +
      '.' + (plain.split('.')[1] || '').padEnd(2,'0'))
      error = '金额超出可精确保存的范围。';
    else if (value < min || (min >= 0 && raw.startsWith('-'))) error = '金额不得小于 ' + fixedMoney.format(min) + '。';
  }
  control.setCustomValidity(error);
  if (finish && !error) control.value = plain ? fixedMoney.format(Object.is(value, -0) ? 0 : value) : '';
}
