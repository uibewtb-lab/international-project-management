import {
  kinds,
  steps,
  terms,
  allocation,
  current,
  activeEvents,
  latestPlans,
  exceptions,
  outstanding,
  counted,
  exposure
} from './external.mjs';
import { escape, options, option, projectLink } from './ui-fields.mjs';
import { currencies, asDate } from './catalog.mjs';

const list = (rows, fn) => rows.map(fn).join('');
const fmt = (n) => (Number.isFinite(n) ? n.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '—');
const textTerms = (obj) =>
  Object.entries(obj)
    .map(([k, v]) => escape(k) + ' ' + escape(v))
    .join(' · ');
const showDate = (d) => escape(d || '—');
function button(p, name, id = '', label = name) {
  return `<button type="button" class="button" data-action="external" data-id="${escape(p.id)}" data-mode="${name}" data-contract="${escape(id)}">${label}</button>`;
}
export function contractSummary(p) {
  if (!p.external) return '';
  const totals = {};
  for (const row of counted(p)) {
    const c = current(row);
    const t = (totals[c.currency] ??= { amount: 0, up: 0, down: 0 });
    for (const k of Object.keys(t)) t[k] += c[k];
  }
  return (
    list(
      Object.entries(totals),
      ([currency, t]) =>
        `现行 ${fmt(t.amount)} ${escape(currency)} · 累计调增 ${fmt(t.up)} / 调减 ${fmt(t.down)} `
    ) +
    '待终验 ' +
    outstanding(p).length +
    ' 份'
  );
}
function plans(c, onlyDeviations) {
  return list(latestPlans(c), (r) => {
    const fact = activeEvents(c).find(
      (e) =>
        !e.plan &&
        (r.step === '交货期'
          ? e.step === '发货'
          : e.batch === r.batch && e.step === (r.step === '应收' ? '收汇' : r.step))
    );
    if (onlyDeviations && (fact ? fact.date === r.date : r.date >= asDate())) return '';
    const deviation =
      fact && fact.date.length === 10 && r.original.length === 10
        ? (Date.parse(fact.date) - Date.parse(r.original)) / 86400000 + ' 天'
        : '—';
    return `<tr><td>${escape(c.no)}</td><td>${escape(r.step)} · ${escape(r.batch)}</td><td>${showDate(r.original)}</td><td>${showDate(r.date)}</td><td>${showDate(fact?.date)}</td><td>${deviation}</td></tr>`;
  });
}
export function contractMatrix(projects, onlyDeviations) {
  const rows = list(
    projects.filter((p) => p.external),
    (p) => {
      const body = list(p.external.contracts, (c) => plans(c, onlyDeviations));
      return body
        ? `<h3>${projectLink(p)}</h3><div class="ext-scroll"><table><thead><tr><th>合同</th><th>节点 / 批次</th><th>原计划</th><th>现计划</th><th>实际</th><th>较原计划</th></tr></thead><tbody>${body}</tbody></table></div>`
        : '';
    }
  );
  return rows ? ' <section class="panel section-gap"><h2>对外合同计划矩阵</h2>' + rows + '</section>' : '';
}
export function contractCard(p) {
  const x = p.external,
    rows = x?.contracts || [];
  const locked = p.nodes.close || p.nodes.terminate;
  function item(c) {
    const live = current(c),
      a = allocation(p, c),
      events = activeEvents(c);
    const scope = c.comparison;
    const history = list(
      c.changes,
      (r) =>
        `<li><strong>${escape(r.no)} · ${r.revoked ? '已撤销' : r.date <= asDate() ? '已生效' : '待生效'}</strong> 签署 ${showDate(r.signed)} · 生效 ${showDate(r.date)} · ${escape(r.reason)}<br>登记时金额 ${fmt(r.before.amount)} → ${fmt(r.after.amount)} · 增减 ${fmt(r.delta)}<br>${textTerms(r.before.terms)} → ${textTerms(r.after.terms)} ${r.revoked ? escape(r.revoked.reason) : ''}</li>`
    );
    return `<details class="ext-row" open><summary>${escape(c.kind)} · ${escape(c.no)}　${fmt(live.amount)} ${escape(c.currency)}　${c.ended ? '已终止' : events.some((e) => !e.plan && e.step === '终验') ? '已终验' : '跟踪中'}</summary>
  <p>签约 ${showDate(c.signed)} · 原额 ${fmt(c.amount)} · 调增 ${fmt(live.up)} · 调减 ${fmt(live.down)} · 折美元 ${fmt(c.currency === '美元' ? live.amount : live.usd)}</p>
  <p>批次 ${escape(c.batch)} · 概算 ${escape(c.estimate)} · 预算 ${escape(c.budget)} · 交付物 ${escape(c.scope)} · 批次 / 概算 ${fmt(scope.total)} / ${fmt(scope.target)} ${escape(scope.currency)}</p>
  <p>${textTerms(live.terms)}</p>
  <p>净生效 ${fmt(exposure(p, c, '生效'))} · 已收汇 ${fmt(exposure(p, c, '收汇'))} · 应收计划 ${fmt(exposure(p, c, '应收'))}</p>
  ${!c.parent ? `<p>累计执行 ${fmt(a.used)} ${escape(a.currency)} · 剩余额度 ${fmt(a.left)}　${list(a.ratios, ([no, n]) => escape(no) + ' ' + (n == null ? '—' : n + '%') + ' ')}</p>` : ''}
  <p>${list(
    (p.subcontracts || []).filter((v) => x.links[v.id] === c.id),
    (v) => '关联分包 ' + escape(v.title) + ' '
  )}</p>
  ${locked ? '' : `<div class="actions">${!c.parent && !c.ended ? button(p, '执行', c.id, '新增执行合同') : ''}${button(p, '变更', c.id, '合同变更')}${c.changes.some((r) => !r.revoked) ? button(p, '撤销', c.id, '撤销变更') : ''}${button(p, '履约', c.id, '计划与实绩')}${events.length ? button(p, '退回', c.id, '退回记录') : ''}${p.subcontracts?.length ? button(p, '分包', c.id, '关联分包') : ''}${kinds.slice(2).includes(c.kind) && !c.ended ? button(p, '终止', c.id, '终止框架') : ''}</div>`}
  <details><summary>原始条款及历史 · ${c.changes.length} 份协议 / ${c.events.length} 条履约记录</summary><p>${textTerms(c.terms)}</p><ol>${history}${list(c.events, (e) => `<li>${showDate(e.date)} ${e.undo ? '退回 ' + escape(c.events.find((r) => r.id === e.undo)?.batch) : escape(e.step) + ' ' + escape(e.batch) + (e.plan ? ' 计划' : ' 实际') + ' ' + fmt(e.amount)} ${escape(e.reason)}</li>`)}</ol></details>
  ${list(
    rows.filter((r) => r.parent === c.id),
    item
  )}</details>`;
  }
  return `<section class="fieldset ext"><h3>对外合同管理</h3><p>${x ? contractSummary(p) + '。已在合同内登记的生效和收汇请勿在项目级重复录入。' : '普通单合同可继续使用原流程。'}</p>
 ${locked ? '' : `<div class="actions">${button(p, '签约', '', x ? '新增主合同' : p.nodes.signed ? '纳入合同管理' : '登记对外合同')}${x ? button(p, '概算', '', '新增概算') : ''}</div>`}
 ${list(exceptions(p), (r) => `<p class="validation">${escape(r.no)} · ${r.type} · 差额 ${fmt(r.diff)} ${escape(r.currency)} · ${r.task}</p>`)}
 ${list(
   rows.filter((r) => !r.parent),
   item
 )}
 ${x ? `<details><summary>概算审批、核验与异常处理记录</summary><ol>${list(x.estimates, (r) => `<li>${escape(r.id)} ${showDate(r.date)} ${fmt(r.amount)} ${escape(r.currency)} ${escape(r.reason)} ${escape(r.approval)}</li>`)}${list(x.audit, (r) => `<li>${escape([r.date, r.action, r.no, r.type, r.diff, r.reason, r.ref].filter(Boolean).join(' · '))}</li>`)}</ol></details>` : ''}</section>`;
}
export function externalForm(p, mode, id) {
  const x = p.external,
    c = x?.contracts.find((r) => r.id === id);
  const input = (label, key, value = '', type = 'text', required = true) =>
    `<label>${label}<input name="${key}" type="${type}" value="${escape(value)}" ${required ? 'required' : ''} ${type === 'number' ? 'step="0.01"' : ''}></label>`;
  const select = (label, key, html) =>
    `<label>${label}<select required name="${key}">${html}</select></label>`;
  const currency = select('币种', 'currency', options(currencies, c?.currency || p.contract?.currency));
  const amount =
    input('金额（无金额框架留空）', 'amount', !x ? p.contract?.amount : '', 'number', false) +
    input('折美元（非美元必填）', 'usd', !x ? p.contract?.usd : '', 'number', false);
  const reason = input('原因 / 核验依据', 'reason');
  const when = (label) => input(label, 'date', '', 'date');
  const signed = input(
    '签署日期',
    'signed',
    !x && p.nodes.signed?.length === 10 ? p.nodes.signed : '',
    'date'
  );
  const clauses = list(terms, (t) =>
    input(t, 'term-' + t, '', ['交货期', '有效期'].includes(t) ? 'date' : 'text', false)
  );
  let fields = '';
  if (['签约', '执行'].includes(mode)) {
    fields =
      (c
        ? `<label class="wide">同批合同每行一份，格式为 编号|金额|折美元（美元可省略最后一项）<textarea name="lines" rows="4" required></textarea></label>`
        : select('合同类型', 'kind', options(kinds)) + input('合同编号', 'no') + amount) +
      currency +
      signed +
      input('签约批次', 'batch') +
      select('概算', 'estimate', options(['原概算', ...(x?.estimates || []).map((r) => r.id)])) +
      input('预算编号（共用时填相同编号）', 'budget', '项目预算') +
      select(
        '交付物及立项范围人工核验',
        'scope',
        option('', '请选择') + options(['一致', '既定分期', '范围变化'])
      ) +
      (c ? select('是否仅签所选概算的一部分', 'partial', options(['否', '是'])) : '') +
      clauses;
  } else if (mode === '概算')
    fields =
      input('概算审批编号', 'no') +
      when('审批日期') +
      currency +
      amount +
      reason +
      input('重新立项编号（如适用）', 'approval', '', 'text', false) +
      '<label><input type="checkbox" name="full">整项概算，按原立项浮动规则核验</label>';
  else if (mode === '变更')
    fields =
      input('变更协议编号', 'no') +
      signed +
      when('生效日期') +
      reason +
      input('金额增减（调减填负数）', 'delta', '', 'number', false) +
      input('折美元增减', 'usdDelta', '', 'number', false) +
      clauses;
  else if (mode === '履约')
    fields =
      select('节点', 'step', options(steps)) +
      input('批次（修订计划沿用原批次）', 'batch', '第一批') +
      when('计划或实际日期') +
      input('金额（合同原币）', 'amount', '', 'number', false) +
      input('备注 / 负数原因', 'reason', '', 'text', false) +
      '<label><input type="checkbox" name="plan">计划记录（应收自动计为计划）</label>';
  else if (mode === '撤销')
    fields = select('变更协议', 'no', options(c.changes.filter((r) => !r.revoked).map((r) => r.no))) + reason;
  else if (mode === '退回')
    fields =
      select(
        '退回记录',
        'event',
        list(activeEvents(c), (r) =>
          option(r.id, [r.date, r.step, r.batch, r.plan ? '计划' : '实际', r.amount].join(' '))
        )
      ) + reason;
  else if (mode === '分包')
    fields = select(
      '分包合同',
      'vendor',
      list(p.subcontracts, (v) => option(v.id, v.vendor + ' · ' + v.title))
    );
  else fields = when('终止日期') + reason;
  return `<form id="external-form" data-id="${escape(p.id)}"><p class="validation" role="alert" data-edit-validation></p><input type="hidden" name="action" value="${mode}"><input type="hidden" name="contractId" value="${escape(id)}"><div class="ext-grid">${fields}</div></form>`;
}
