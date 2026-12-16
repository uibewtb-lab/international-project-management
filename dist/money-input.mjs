import { fixedMoney, ungroupMoney } from './ui-fields.mjs';

export function formatMoneyControl(control, round = false, deleted = false) {
  const raw = control.value;
  const plain = ungroupMoney(raw);
  if (deleted && /^\.0{0,2}$/.test(plain)) {
    control.value = '';
    control.setCustomValidity('');
    return;
  }
  if (!plain) {
    control.setCustomValidity(raw.trim() ? '请输入有效金额。' : '');
    if (!raw.trim()) control.value = '';
    return;
  }
  const valid = /^(?:-?\d+(?:\.\d*)?|-?\.\d*|-)$/.test(plain);
  const value = Number(plain);
  if (!valid || (round && !Number.isFinite(value))) {
    control.setCustomValidity('请输入有效金额。');
    return;
  }

  const min = Number(control.dataset.minAmount ?? 0);
  control.setCustomValidity(
    !Number.isFinite(value) ? '请输入有效金额。' : value < min ? `金额不得小于 ${fixedMoney.format(min)}。` : ''
  );
  if (plain === '-') return;
  const position = control.selectionStart ?? raw.length;
  const prefix = ungroupMoney(raw.slice(0, position));
  const [integer, fraction = ''] = plain.split('.');
  const formatted = round
    ? fixedMoney.format(value)
    : (integer.startsWith('-') ? '-' : '') +
      (integer.replace(/^-/, '').replace(/^0+(?=\d)/, '') || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',') +
      '.' +
      fraction.slice(0, 2).padEnd(2, '0');
  if (raw === formatted) return;
  control.value = formatted;
  if (round) return;

  const dot = formatted.indexOf('.');
  if (prefix.includes('.')) {
    const cursor = dot + 1 + Math.min(prefix.split('.')[1].length, 2);
    control.setSelectionRange(cursor, cursor);
    return;
  }
  const followingDigits = raw
    .slice(position, raw.includes('.') ? raw.indexOf('.') : raw.length)
    .replace(/\D/g, '').length;
  let cursor = dot;
  let digits = followingDigits;
  while (cursor > 0 && digits > 0) {
    cursor--;
    if (/\d/.test(formatted[cursor])) digits--;
  }
  control.setSelectionRange(cursor, cursor);
}
