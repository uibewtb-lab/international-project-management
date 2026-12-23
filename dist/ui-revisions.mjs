import { field, input, textArea, escape, action, select, moneyInput, moneyValue, val } from './ui-fields.mjs';
import { nowMonth } from './catalog.mjs';
import { contractAt, revisionWarning, budgetReview } from './revisions.mjs';

export function revisionRow(row = {}) {
  const id = row.id || crypto.randomUUID();
  const prefix = 'revision-' + id + '-';
  const yes = Boolean(row.delta);
  const choice = (value, checked) =>
    `<label class="check">${input(prefix + 'money', 'radio', value, 'required data-revision-choice' + (checked ? ' checked' : ''))}${value}</label>`;
  return `<div class="adjustment-row" data-revision-row>
    ${input('revisionId', 'hidden', id)}
    <div class="team-heading"><strong>修订协议 / 补充协议</strong>${row.id ? '' : action('移除本次修订', 'remove-revision')}</div>
    <div class="form-grid">
      ${field('协议签署年月', input(prefix + 'month', 'month', row.month, 'required max="' + nowMonth() + '"'))}
      <div class="field"><span>是否涉及金额调整</span><div class="actions">${choice('是', yes)}${choice('否', row.delta === 0)}</div></div>
    </div>
    <fieldset class="form-grid" data-revision-money${yes ? '' : ' hidden disabled'}>
      ${field('调整方向', select(prefix + 'direction', ['调增', '调减'], row.delta < 0 ? '调减' : '调增'))}
      ${field('调整金额（原签约币种）', moneyInput(prefix + 'amount', yes ? Math.abs(row.delta) : '', 'required min="0"'))}
    </fieldset>
    ${field('调整说明（必填）', textArea(prefix + 'note', row.note || ''), true)}
  </div>`;
}

export function revisionFields(p, editing = false) {
  const rows = p?.contractRevisions || [];
  const active = editing && rows.length;
  const review = editing && p ? budgetReview(p) : null;
  return `<div class="fieldset history-section" data-revisions>
    <label class="check"><input type="checkbox" name="reviseContract"${active ? ' checked' : ''}>办理合同修订</label>
    ${rows.length ? '<p>已登记 ' + rows.length + ' 次 · 保存前合同额 ' + contractAt(p).toFixed(2) + ' ' + escape(p.contract.currency) + '</p>' : ''}
    ${
      review?.pending
        ? `<p class="notice-block">${escape(review.message)}</p>
      <label class="check"><input name="budgetReviewed" type="checkbox">已核对，本次不需调整预算</label>
      ${field('核对依据（勾选时必填）', textArea('budgetReviewNote', ''), true)}`
        : ''
    }
    <fieldset class="history-stage" data-revision-editor${active ? '' : ' hidden disabled'}>
      <p>填写本次增减额，原签约金额保持不变。只改交付周期、付款比例等条款时选「否」。收汇可早于协议签署。</p>
      <div data-revision-list>${active ? rows.map(revisionRow).join('') : revisionRow()}</div>
      ${action('添加一次合同修订', 'add-revision')}
    </fieldset>
  </div>`;
}

export function readRevisions(data, p, editing = false) {
  if (!data.has('reviseContract')) return p?.contractRevisions;
  const currency = val(data, 'currency') || val(data, 'contractCurrency') || p?.contract?.currency;
  const rows = data.getAll('revisionId').map((id) => {
    const prefix = 'revision-' + id + '-';
    const amount = Number(moneyValue(data, prefix + 'amount'));
    const delta =
      val(data, prefix + 'money') === '否'
        ? 0
        : amount > 0
          ? amount * (val(data, prefix + 'direction') === '调减' ? -1 : 1)
          : NaN;
    const month = val(data, prefix + 'month');
    const previous = p?.contractRevisions?.find((r) => r.id === id);
    const oldEvents = p?.effectiveEvents?.length
      ? p.effectiveEvents
      : p?.effectiveActualMoney
        ? [{ month: p.nodes.effective, amount: p.effectiveActualMoney.amount }]
        : [];
    const priorEvents = previous?.month === month && previous.delta < 0 ? previous.priorEvents : oldEvents;
    return {
      id,
      month,
      currency: previous?.delta ? previous.currency : currency,
      delta,
      note: val(data, prefix + 'note'),
      ...(previous?.budgetChecks ? { budgetChecks: previous.budgetChecks } : {}),
      ...(delta < 0 && priorEvents?.some((e) => e.month === month) ? { priorEvents } : {})
    };
  });
  return editing ? rows : [...(p.contractRevisions || []), ...rows];
}

export function revisionSummary(p) {
  if (!p.contractRevisions?.length) return '';
  return `<section class="fieldset"><h3>对外合同修订</h3>
    <p>现行合同额 ${contractAt(p).toFixed(2)} ${escape(p.contract.currency)} · 原签约额按首次签约年度统计</p>
    <ol class="timeline">${p.contractRevisions.map((r) => `<li>${escape(r.month)} · ${r.delta ? (r.delta > 0 ? '调增 ' : '调减 ') + Math.abs(r.delta).toFixed(2) + ' ' + escape(r.currency) : '仅修订条款'} · ${escape(r.note)}</li>`).join('')}</ol>
    ${budgetReview(p) ? '<p class="notice-block">' + escape(budgetReview(p).message) + '</p>' : ''}
    ${revisionWarning(p) ? '<p class="validation">' + escape(revisionWarning(p)) + '</p>' : ''}</section>`;
}
