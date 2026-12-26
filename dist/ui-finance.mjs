import { readRevisions } from './ui-revisions.mjs';
import { budgetReview, contractAt } from './revisions.mjs';
import { adjustmentRows, importedAfterEstimate } from './finance.mjs';
import {
  currencies,
  nodeNames,
  nodeRecorded,
  historyCovered,
  nowMonth,
  validateFinancialAdjustments,
  inactiveNode,
  projectNodeOrder,
  canUpdateApprovalAmount,
  originalAmountLabel,
  effectivenessRows
} from './model.mjs';
import {
  field,
  conversionField,
  input,
  moneyInput,
  choose,
  val,
  moneyValue,
  ungroupMoney, fixedMoney,
  escape,
  dashboardMoney,
  dateField,
  select,
  textArea,
  action
} from './ui-fields.mjs';
import { historyFinancialNodes } from './history.mjs';
import { lifecycleReview, reviewFields, reviewFieldValue, financialAmountFields } from './lifecycle.mjs';
import { rosterFields } from './ui-teams.mjs';

function adjustmentRow(key, record = {}) {
  const prefix = 'adjustment-' + key + '-';
  return `<div class="adjustment-row">
    <div class="team-heading"><strong>${nodeNames[key]}调整</strong>${action('移除本次调整', 'remove-adjustment')}</div>
    <div class="form-grid">
      ${field('OA 调整年月', input(prefix + 'month', 'month', record.month, 'required max="' + nowMonth() + '"'), true)}
      ${field('调整后金额', moneyInput(prefix + 'amount', record.amount, 'required min="0" step="any"'))}
      ${field('币种', choose(prefix + 'currency', currencies, record.currency, true))}
      ${key === 'estimate' ? field('调整后折合美元金额（跨币种签约时填写）', moneyInput(prefix + 'usd', record.usd, 'min="0" step="any"'),true) : ''}
      ${field('调整后毛利率（%）', input(prefix + 'profitRate', 'number', record.profitRate, 'required step="any"'), true)}
    </div>
  </div>`;
}

export function changeAdjustmentRows(button) {
  const group = button.closest('[data-adjustment-fields]');
  const list = group.querySelector('[data-adjustment-list]');
  if (button.dataset.action === 'add-adjustment') {
    const last = list.lastElementChild;
    const empty = group.hasAttribute('data-append-budget') && last &&
      [...last.querySelectorAll('input,select')].every(control => !control.value);
    if (!empty) list.insertAdjacentHTML('beforeend', adjustmentRow(group.dataset.adjustmentFields));
    list.lastElementChild.querySelector('input').focus();
  } else {
    button.closest('.adjustment-row').remove();
  }
}

export function adjustmentFields(p, key, editing = false) {
  if (key === 'estimate' && p && (nodeRecorded(p, 'signed') || historyCovered(p, 'signed')))
    return '';
  const record = p?.financialAdjustments?.[key] ??
    (!editing ? p?.nodeRollbacks?.findLast((row) => row.key === key)?.financialAdjustment : undefined);
  const active = editing && Boolean(record);
  const prefix = 'adjustment-' + key + '-';
  const append = key === 'budget' && !editing && Boolean(p?.financialAdjustments?.budget);
  const rows = record && !append ? adjustmentRows(record) : [{}];
  const review = key === 'budget' && p ? budgetReview(p) : null;
  const history = append ? adjustmentRows(record).map((r, i) =>
    '<li>第 ' + (i+1) + ' 次 · ' + escape(r.month) + ' · ' + escape(originalAmountLabel(r)) +
    ' · 毛利率 ' + escape(r.profitRate) + '%</li>').join('') : '';
  return `<div class="fieldset history-section">
    <h3>${nodeNames[key]}调整</h3>
    ${key === 'estimate' && !p ? '<p>仅填写签约前的概算调整。同月请确认调整在签约前已获批。</p>' : ''}
    ${review?.pending ? '<p class="notice-block">' + escape(review.message) + ' 预算调整获批后，请登记 OA 调整年月和调整后总金额。</p>' : ''}
    ${append ? '<p>已批预算调整只读，以下追加新审批。更正原记录请使用编辑信息。</p><ol>'+history+'</ol>' : ''}
    ${editing ? input(prefix + 'editable', 'hidden', 'yes') : ''}
    <label class="check"><input type="checkbox" name="${prefix}enabled" data-financial-adjustment="${key}"${active ? ' checked' : ''}>已办理${nodeNames[key]}调整</label>
    <fieldset class="history-stage" data-adjustment-fields="${key}"${append ? ' data-append-budget' : ''}${active ? '' : ' hidden disabled'}>
      <div data-adjustment-list>${rows.map(row => adjustmentRow(key, row)).join('')}</div>
      ${action('添加一次' + nodeNames[key] + '调整', 'add-adjustment')}
    </fieldset>
  </div>`;
}
export function adjustmentDraft(data, key) {
  const prefix = 'adjustment-' + key + '-';
  if (!data.has(prefix + 'enabled')) return data.has(prefix + 'editable') ? null : undefined;
  const values = field => data.getAll(prefix + field);
  const currency = values('currency'), amount = values('amount'), rate = values('profitRate'), usd = values('usd');
  return values('month').map((month, i) => ({
    month, currency: currency[i], amount: ungroupMoney(amount[i]), profitRate: rate[i],
    ...(usd[i] && currency[i] !== '美元' ? {usd:ungroupMoney(usd[i])} : {})
  }));
}
export function saveFinancialAdjustments(project, data, today = nowMonth(), previous = project) {
  const draft = {};
  for (const key of historyFinancialNodes) {
    const prefix = 'adjustment-' + key + '-';
    if (data.has(prefix + 'enabled')) {
      draft[key] = adjustmentDraft(data,key);
      if (key === 'budget' && !data.has(prefix + 'editable')) {
        if (!draft[key].length) return {project, issues:['请填写新增预算调整审批，或取消勾选。']};
        draft[key] = [...adjustmentRows(project.financialAdjustments?.budget), ...draft[key]];
      }
    } else if (data.has(prefix + 'editable')) draft[key] = null;
  }
  return validateFinancialAdjustments(project, draft, today, previous);
}
export function lifecycleFields(p, key, correcting = false, historyEntry = false, moneyPrefix = 'review', date = '') {
  const review = lifecycleReview(p, key);
  if (!review) return '';
  const record = p.reviews?.[key] ?? p.nodeRollbacks?.findLast((row) => row.key === key)?.review ?? {};
  const salesTeam = p.teams?.salesTeam ?? p.nodeRollbacks?.findLast((row) => row.key === 'approved')?.team;
  const major = p.level === '重点项目';
  const teamChoice = salesTeam?.status;
  const baseline = p.reviews?.approved?.expectedAmountUsd;
  const estimateHint =
    key === 'estimate' && !inactiveNode(p, 'approved') && !importedAfterEstimate(p)
      ? `<p>${Number.isFinite(baseline) ? '当前立项预计签约金额：' + dashboardMoney(baseline) + '。' : '当前暂无可显示的立项折合美元金额。'}概算金额可在立项金额上下 20% 内浮动。有可比金额时系统核查浮动比例。非美元金额可补充折合美元金额。</p>`
      : '';
  const estimateRate = p.reviews?.estimate?.profitRate;
  const budgetHint =
    key === 'budget'
      ? `<p>${
          Number.isFinite(estimateRate)
            ? '当前概算' + profitRateText(estimateRate) + '。'
            : '当前项目尚无已登记的概算毛利率，待有概算数据后方可比较。'
        }预算毛利率原则上不得低于概算，低于时须说明差异原因。</p><p>请确认以下两项计划均已提交至战略运营部（《国际项目管理办法》第三十五条第（一）项）。</p>`
      : '';
  return `<section class="fieldset"><h3>${escape(nodeNames[key])} · 条件核验</h3>${date}<p${key === 'approved' ? ' data-approval-route' : ''}>${escape(review.hint)}</p>${estimateHint}${budgetHint}
    ${historyEntry && !p.history?.platformTransfer ? '<p>已立项、尚未完成概算时须填写立项预计签约金额。首次录入时已完成概算的项目可留空。</p>' : ''}
    <div class="form-grid">
    ${reviewFields(p, key)
      .filter(([name]) => name !== 'profitRate')
      .map(([name, label, values]) => {
        const fieldName = 'review-' + key + '-' + name;
        const value = reviewFieldValue(record, name);
        const control = Array.isArray(values)
          ? choose(fieldName, values, value, !correcting)
          : input(fieldName, 'number', value, (correcting ? '' : 'required ') + 'step="any"');
        return field(escape(label), control, key === 'approved' || name === 'partnerCostReport' || name === 'detailedTech');
      })
      .join('')}
    ${
      key === 'approved'
        ? `
    ${
      correcting
        ? ''
        : `${field('立项项目级别', select('approvalLevel', ['重点项目', '一般项目'], p.level, 'required'))}
    <fieldset class="field" data-approval-team-choice ${major ? '' : 'hidden disabled'}><legend>成立推销项目组</legend>
      <div class="actions"><label class="check"><input type="radio" name="approvalTeam" value="established" required${teamChoice === 'established' ? ' checked' : ''}>是</label>
      <label class="check"><input type="radio" name="approvalTeam" value="skipped" required${teamChoice === 'skipped' ? ' checked' : ''}>否</label></div>
    </fieldset>
    <fieldset class="field wide" data-approval-roster ${major && teamChoice === 'established' ? '' : 'hidden disabled'}><legend>推销项目组成员名单</legend>${rosterFields(salesTeam?.members ?? [], '', 'salesTeam')}</fieldset>
    <fieldset class="field wide" data-approval-no-team ${major && teamChoice === 'skipped' ? '' : 'hidden disabled'}>${field('不成立原因', input('approvalTeamReason', 'text', salesTeam?.reason, 'required maxlength="500"'))}</fieldset>
    <fieldset class="field wide" data-approval-marketing ${major ? 'hidden disabled' : ''}><legend>项目营销主要成员名单</legend>${rosterFields(record.marketingMembers ?? [])}</fieldset>`
    }
    ${correcting && !historyEntry && major && teamChoice === 'skipped' ? field('不成立原因', input('approvalTeamReason', 'text', salesTeam.reason, 'required maxlength="500"')) : ''}
    ${approvalMoneyFields(record, !correcting)}
    ${
      correcting && (record.amountApprovalMonth || record.amountApprovalReference)
        ? `
      ${field('OA 批准年月', input('correctedApprovalMonth', 'month', record.amountApprovalMonth, 'max="' + nowMonth() + '"'))}
      ${field('OA 立项单号或材料索引', input('correctedApprovalReference', 'text', record.amountApprovalReference, 'maxlength="200"'))}`
        : ''
    }
    ${field('是否为投标项目', choose('approvalTender', ['是', '否'], record.tender === true ? '是' : record.tender === false ? '否' : '', !correcting))}
    <fieldset class="field" data-approval-deadline ${record.tender ? '' : 'hidden disabled'}>${dateField('截标日期', 'approvalBidDeadline', record.bidDeadline)}</fieldset>`
        : ''
    }
    ${key === 'estimate' || key === 'budget'
      ? financialInfo(key, moneyPrefix, record, !correcting || Number.isFinite(record.contractAmount), !correcting)
      : ''}
    ${key === 'budget' ? field('毛利率差异原因（低于概算时必填）', textArea('review-budget-profitRateReason', record.profitRateReason), true) : ''}
    ${
      ['terminate', 'close'].includes(key)
        ? field('合同叫停或终止原因', textArea('review-' + key + '-closureNote', record.closureNote), true)
        : ''
    }
    ${field('审批或材料索引', input('review-' + key + '-reference', 'text', record.reference, 'maxlength="200"'), true)}
  </div>${!correcting && historyFinancialNodes.includes(key) ? adjustmentFields(p, key) : ''}</section>`;
}
function reviewMoneyControls(key, prefix, record, required) {
  return financialAmountFields(key)
    .map(([name, label, rules]) => {
      const fieldName = prefix + '-' + key + '-' + name;
      const value = record[name];
      if (name === 'contractAmountUsd') return conversionField(fieldName, record.contractCurrency, value, false, true);
      return field(
        label,
        Array.isArray(rules)
          ? choose(fieldName, rules, value, required)
          : moneyInput(fieldName, value, 'min="0"' + (required && name === 'contractAmount' ? ' required' : ''))
      );
    })
    .join('');
}
export function readReviewAmount(data, key, prefix) {
  return Object.fromEntries(
    financialAmountFields(key).map(([name, , rules]) => {
      const fieldName = prefix + '-' + key + '-' + name;
      return [name, (Array.isArray(rules) ? val : moneyValue)(data, fieldName)];
    })
  );
}
export function financialInfo(key, prefix, record = {}, required = false, profitRequired = required) {
  return (
    reviewMoneyControls(key, prefix, record, required) +
    field(
      '毛利率（%）',
      input(
        prefix + '-' + key + '-profitRate',
        'number',
        record.profitRate,
        'step="any"' + (profitRequired ? ' required' : '')
      ),
      true
    )
  );
}
export function approvalMoneyFields(record, required = true) {
  const currency = record.expectedCurrency ?? (Number.isFinite(record.expectedAmountUsd) ? '美元' : '');
  return `${field('预计签约金额', moneyInput('approvalAmount', record.expectedAmount ?? record.expectedAmountUsd, (required ? 'required ' : '') + 'min="0.01" step="any"'))}
    ${field('币种', choose('approvalCurrency', currencies, currency, required))}
    <fieldset class="field" data-approval-usd ${currency && currency !== '美元' ? '' : 'hidden disabled'}>${field('折合美元金额', moneyInput('approvalUsd', currency === '美元' ? '' : record.expectedAmountUsd, 'min="0.01" step="any"' + (required ? ' required' : '')))}</fieldset>`;
}
export function readApprovalMoney(data) {
  const amount = moneyValue(data, 'approvalAmount'),
    usd = moneyValue(data, 'approvalUsd'),
    currency = val(data, 'approvalCurrency');
  const original = amount === '' ? null : Number(amount);
  return {
    expectedAmount: original,
    expectedCurrency: currency,
    expectedAmountUsd: currency === '美元' ? original : usd === '' ? null : Number(usd)
  };
}
export function getReviews(data, p, keys) {
  return Object.fromEntries(
    keys
      .filter((key) => lifecycleReview(p, key))
      .map((key) => [
        key,
        Object.fromEntries([
          ...reviewFields(p, key).map(([name, , values]) => {
            const fieldName = 'review-' + key + '-' + name;
            const value = val(data, fieldName);
            return [name, Array.isArray(values) || value === '' ? value : Number(value)];
          }),
          ['reference', val(data, 'review-' + key + '-reference')],
          ...(historyFinancialNodes.includes(key) ? Object.entries(readReviewAmount(data, key, 'review')) : []),
          ...(['terminate', 'close'].includes(key)
            ? [['closureNote', val(data, 'review-' + key + '-closureNote')]]
            : []),
          ...(key === 'budget' ? [['profitRateReason', val(data, 'review-budget-profitRateReason')]] : []),
          ...(key === 'approved'
            ? Object.entries({
                ...readApprovalMoney(data),
                tender:
                  val(data, 'approvalTender') === '是' ? true : val(data, 'approvalTender') === '否' ? false : null,
                bidDeadline: val(data, 'approvalBidDeadline')
              })
            : [])
        ])
      ])
  );
}
function profitRateText(value) {
  return value == null || value === '' ? '' : '毛利率：' + escape(value) + '%';
}

function externalContractSummary(p) {
  const contract = p.contract ?? {};
  const details = [
    '签约年月：' + escape(p.nodes.signed || '待完善'),
    '实际签约金额：' + (originalAmountLabel(contract) || '待完善'),
    '签约币种：' + escape(contract.currency || '待完善'),
    contract.currency !== '美元' && Number.isFinite(contract.usd) ? '折合美元金额：' + dashboardMoney(contract.usd) : '',
    p.nodes.effective ? '生效年月：' + escape(p.nodes.effective) : ''
  ];
  return `<small>${details.filter(Boolean).join(' · ')}</small>`;
}

export function reviewSummary(p, editable = false) {
  const entries = projectNodeOrder
    .filter((key) => key === 'signed' ? nodeRecorded(p, key) || Boolean(p.contract)
      : (Object.hasOwn(p.reviews ?? {}, key) || p.financialAdjustments?.[key]) && lifecycleReview(p, key))
    .map((key) => [key, p.reviews?.[key] ?? {}]);
  const update =
    editable && canUpdateApprovalAmount(p)
      ? action(
          Number.isFinite(p.reviews?.approved?.expectedAmountUsd) ? '更新立项金额' : '填写立项金额',
          'approval-amount',
          p.id
        )
      : '';
  const events = [];
  function add(key, month, title, details) {
    events.push({ month: month || '', rank: projectNodeOrder.indexOf(key), title, details });
  }
  for (const [key, record] of entries) {
    add(key, p.nodes[key], nodeNames[key], key === 'signed' ? externalContractSummary(p) : `
    ${
      historyFinancialNodes.includes(key)
        ? `<small>${[
            Number.isFinite(record.contractAmount) && currencies.includes(record.contractCurrency)
              ? financialAmountFields(key)[0][1] +
                '：' +
                originalAmountLabel({ amount: record.contractAmount, currency: record.contractCurrency })
              : '',
            Number.isFinite(record.contractAmountUsd) && record.contractCurrency !== '美元'
              ? (key === 'estimate' ? '对外签约金额' : '预算金额') +
                '（折合美元）：' +
                dashboardMoney(record.contractAmountUsd)
              : ''
          ]
            .filter(Boolean)
            .join(' · ')}</small>`
        : ''
    }
    <small>${reviewFields(p, key)
      .map(([name, label]) => {
        const value = reviewFieldValue(record, name);
        if (name === 'profitRate') return profitRateText(value);
        return value != null && value !== '' ? `${escape(label)}：${escape(value)}` : '';
      })
      .filter(Boolean)
      .join(' · ')}</small>
    ${key === 'budget' && record.profitRateReason ? `<small>毛利率差异原因：${escape(record.profitRateReason)}</small>` : ''}
    ${record.closureNote ? `<small>终止说明：${escape(record.closureNote)}</small>` : ''}
    ${record.reference ? `<small>材料索引：${escape(record.reference)}</small>` : ''}
    ${key === 'approved' && !record.amountApprovalMonth && Number.isFinite(record.expectedAmountUsd) ? `<small>预计签约金额：${dashboardMoney(record.expectedAmount ?? record.expectedAmountUsd, record.expectedCurrency ?? '美元')}${record.expectedCurrency && record.expectedCurrency !== '美元' ? ' · 折合 ' + dashboardMoney(record.expectedAmountUsd) : ''}</small>` : ''}
    ${key === 'approved' && typeof record.tender === 'boolean' ? `<small>投标项目：${record.tender ? '是 · 截标 ' + escape(record.bidDeadline) : '否'}</small>` : ''}
    ${key === 'approved' && record.marketingMembers?.length ? `<small>项目营销主要成员：${record.marketingMembers.map((member) => escape(member.name) + '（' + escape(member.role) + '）').join('、')}</small>` : ''}
    ${key === 'transfer' && record.executionMembers?.length ? `<small>项目执行主要成员：${record.executionMembers.map((member) => escape(member.name) + '（' + escape(member.role) + '）').join('、')}</small>` : ''}
    `);
    let previous = { amount: record.contractAmount, currency: record.contractCurrency, profitRate: record.profitRate };
    adjustmentRows(p.financialAdjustments?.[key]).forEach((row, i) => {
      const describe = (r) => [originalAmountLabel(r), profitRateText(r.profitRate)].filter(Boolean).join(' · ');
      add(key, row.month, `第 ${i + 1} 次${nodeNames[key]}调整`,
        `<small>调整前 ${describe(previous) || '待完善'} → 调整后 ${describe(row)}</small>`);
      previous = row;
    });
  }
  const approval = p.reviews?.approved;
  if (approval?.amountApprovalMonth) {
    const amounts = [...(approval.amountHistory ?? []), {
      month: approval.amountApprovalMonth, reference: approval.amountApprovalReference,
      originalAmount: approval.expectedAmount, originalCurrency: approval.expectedCurrency, amount: approval.expectedAmountUsd
    }];
    amounts.forEach((row, i) => add('approved', row.month, i ? `第 ${i} 次立项金额更新` : '立项金额核准',
      `<small>预计签约金额：${dashboardMoney(row.originalAmount ?? row.amount, row.originalCurrency ?? '美元')}
      ${row.originalCurrency && row.originalCurrency !== '美元' ? ' · 折合 ' + dashboardMoney(row.amount) : ''}
      · 金额依据：${escape(row.reference || '待完善')}</small>`));
  }
  const money = (amount, currency = p.contract?.currency) => originalAmountLabel({ amount, currency });
  let balance = Math.round((p.contract?.amount ?? 0) * 100);
  p.contractRevisions?.forEach((row, i) => {
    const before = balance;
    balance += Math.round(row.delta * 100);
    const label = `第 ${i + 1} 次合同修订`;
    const change = row.delta ? (row.delta > 0 ? '调增 ' : '调减 ') + money(Math.abs(row.delta)) : '仅修订条款，金额不变';
    add('signed', row.month, label,
      `<small>${change} · 修订前 ${money(before / 100)} → 修订后 ${money(balance / 100)}</small><small>调整说明：${escape(row.note)}</small>`);
    row.budgetChecks?.forEach((check) => {
      let basis = '';
      try {
        const [, , , current, unit, month, budget, currency, adjusted] = JSON.parse(check.basis);
        basis = `合同额 ${money(current, unit)} · ${escape(month)} ${adjusted ? '调整预算' : '原预算'} ${money(budget, currency)}`;
      } catch { /* 旧记录仍显示核对说明 */ }
      add('budget', check.month, '预算核对 · ' + label,
        `<small>${basis}</small><small>无需调整预算：${escape(check.note)}</small>`);
    });
  });
  let net = 0;
  effectivenessRows(p).forEach((row, i) => {
    net += Math.round(row.amount * 100);
    add('effective', row.month, row.amount < 0 ? '撤销生效额' : i ? '增加合同生效额' : '合同首次生效',
      `<small>${money(Math.abs(row.amount))}${row.usd ? ' · 折合美元 ' + row.usd.toFixed(2) : ''} · 累计净生效 ${money(net / 100)}</small>`);
  });
  const plan = (rows) => rows.map((r) => escape([r.name, originalAmountLabel(r), r.month].filter(Boolean).join(' · '))).join('；');
  p.receiptPlanChanges?.forEach((row, i) => add('budget', row.month, `第 ${i + 1} 次收汇计划调整`,
    `<small>原计划 ${plan(row.before)} → 调整后 ${plan(row.after) || '已移除'}</small><small>调整原因：${escape(row.reason)}</small>`));
  if (!events.length && !update) return '';
  events.sort((a, b) => (a.month || '9999-99').localeCompare(b.month || '9999-99') || a.rank - b.rank);
  return `<section class="fieldset" data-review-history><div class="team-heading"><h3>审批与条件核验记录</h3>${update}</div>
    <small>按业务年月从早到晚排列，同月按业务节点及同类记录顺序展示。</small>
    <ol class="list">${events.map((e) => `<li><div><strong>${escape(e.title)}</strong> · ${escape(e.month || '年月待补')}${e.details}</div></li>`).join('')}</ol></section>`;
}
const beforeFull = new WeakMap();

function syncFullEffective(form, project, currency, signedAmount) {
  const check = form.elements?.fullEffective;
  if (!check) return;
  const group = form.querySelector('[data-full-effective]');
  const amount = form.elements.effectiveActualAmount;
  const unit = form.elements.effectiveActualCurrency;
  const usd = form.elements.effectiveActualUsd;
  const split = !!form.querySelector('[data-effective-row]');
  group.disabled = group.hidden = split;
  check.disabled = split;
  if (split) check.checked = false;
  const active = check.checked;
  for (const button of form.querySelectorAll('[data-action=increase-effective],[data-action=add-effective-event]'))
    button.disabled = active;
  amount.readOnly = active;
  unit.required = active;
  for (const option of unit.options) option.disabled = active && option.value !== currency;
  check.setCustomValidity('');
  if (!active) {
    const prior = beforeFull.get(check);
    if (prior) {
      amount.value = prior.amount;
      unit.value = prior.unit;
      usd.value = prior.usd;
      usd.dataset.unit = prior.unit;
      usd.dataset.manual = prior.manual;
      usd.dataset.recalculate = prior.recalculate;
      amount.setCustomValidity(prior.amountError);
      usd.setCustomValidity(prior.usdError);
      beforeFull.delete(check);
    }
    return;
  }
  if (!beforeFull.has(check)) {
    beforeFull.set(check,{amount:amount.value,unit:unit.value,usd:usd.value,
      manual:usd.dataset.manual || '',recalculate:usd.dataset.recalculate || '',
      amountError:amount.validationMessage,usdError:usd.validationMessage});
    delete usd.dataset.manual;
    usd.dataset.recalculate = 'yes';
    usd.setCustomValidity('');
    amount.setCustomValidity('');
  }
  const month = (form.elements['actual-effective'] || form.elements['completed-effective'])?.value || nowMonth();
  const contractRevisions = readRevisions(new FormData(form),project,form.id==='history-manual');
  const total = contractAt({contract:{amount:signedAmount},contractRevisions},month);
  const previousAmount = amount.value;
  if (!currency || !(signedAmount>0) || !(total>0) || !Number.isFinite(total)) {
    check.setCustomValidity('请先核对签约金额、币种及生效当月的合同修订。');
    amount.value = '';
  } else amount.value = fixedMoney.format(total);
  if (amount.value !== previousAmount) {
    delete usd.dataset.manual;
    usd.dataset.recalculate = 'yes';
  }
  unit.value = currency || '';
}

export function syncActualUsd(form, project, target) {
  const field = name => form.querySelector('[name="'+name+'"]:enabled');
  const contract = project?.contract;
  const currency = (field('currency') || field('contractCurrency'))?.value ?? contract?.currency;
  const number = el => Number(ungroupMoney(el?.value));
  const original = field('actual') || field('contractAmount');
  const converted = field('usd') || field('contractUsd');
  const signedAmount = original ? number(original) : contract?.amount;
  const signedUsd = converted ? number(converted) : contract?.usd;
  syncFullEffective(form,project,currency,signedAmount);
  const priorEvents = project?.nodes ? effectivenessRows(project) : [];
  const eventRows = Array.from(form.querySelectorAll('[data-effective-row]'));
  for (const usd of form.querySelectorAll('[data-actual-usd]')) {
    const row = usd.closest('[data-effective-row], [data-receipt-id], [data-full-effective]');
    const receipt = row.hasAttribute('data-receipt-id');
    const selector = row.querySelector('[name=effectiveActualCurrency], [name=actual-batch-receipts-currency]');
    const unit = selector ? selector.value : currency;
    const amount = row.querySelector('[name=effectiveEventAmount], [name=effectiveActualAmount]');
    const visible = !!unit && unit !== '美元';
    usd.closest('label').hidden = !visible;
    const prior = selector ? project?.effectiveActualMoney : priorEvents[eventRows.indexOf(row)];
    const unchanged = !receipt && prior && Math.abs(prior.amount) === number(amount) &&
      (selector ? prior.currency : contract?.currency) === unit && !prior.usd && !usd.defaultValue;
    usd.required = visible && !receipt && number(amount)>0 &&
      (!unchanged || form.elements.fullEffective?.checked || usd.dataset.recalculate || usd.dataset.manual);

    if (!visible || (usd.dataset.unit && usd.dataset.unit !== unit)) {
      usd.value = '';
      usd.setCustomValidity('');
      delete usd.dataset.manual;
    }
    usd.dataset.unit = unit || '';
    if (!visible || receipt) continue;
    if (usd === target) usd.dataset.manual = 'yes';
    const currentAmount = String(number(amount));
    if ((target === amount && usd.dataset.sourceAmount !== currentAmount) ||
        (target === selector && number(amount) > 0)) {
      delete usd.dataset.manual;
      usd.dataset.recalculate = 'yes';
      usd.setCustomValidity('');
    }
    usd.dataset.sourceAmount = currentAmount;
    if (target === usd || target === amount) usd.required = number(amount)>0;
    if (usd.dataset.manual || !usd.dataset.recalculate) continue;
    const value = number(amount) === signedAmount ? signedUsd : number(amount) * signedUsd / signedAmount;
    usd.value = unit === currency && Number.isFinite(value) && value >= 0.005 ? fixedMoney.format(value) : '';
  }
}

export function effectiveMoneyFields(money = {}) {
  return `<label class="check full-effective"><input type="checkbox" name="fullEffective">全额生效</label>
    <fieldset class="form-grid" data-full-effective>
    ${field('实际生效金额', moneyInput('effectiveActualAmount', money.amount, 'min="0"'))}
    ${field('实际生效币种', choose('effectiveActualCurrency', currencies, money.currency))}
    ${field('折合美元生效金额（必填，可修改）', moneyInput('effectiveActualUsd', money.usd, 'data-actual-usd'))}
  </fieldset>`;
}
export function effectivenessFields(p, includePrior = false) {
  const rows = p?.effectiveEvents ?? (includePrior && p?.nodes.effective ? effectivenessRows(p) : []);
  return `<div data-effective-editor>
    <p>部分生效或撤销时，按签约币种逐笔登记。增加合同生效额时保留原生效记录，累计净额不得超过该月修订后的合同额。填写明细后，驾驶舱按各笔实际月份统计。非美元生效按签约比例预填，请确认折合美元金额。撤销填正数。</p>
    <input type="hidden" name="effectiveEventEditor" value="1">
    <div data-effective-rows>${rows.map(effectivenessRow).join('')}</div>
    <div class="actions">${action('增加合同生效额', 'increase-effective', '')}
    ${action('逐笔登记生效或撤销', 'add-effective-event', '')}</div>
  </div>`;
}
export function effectivenessRow(row = {}) {
  return `<div class="form-grid section-gap" data-effective-row>
    ${field('实际年月', input('effectiveEventMonth', 'month', row.month, `max="${nowMonth()}"`))}
    ${field('类型', select('effectiveEventKind', ['生效', '撤销'], row.amount < 0 ? '撤销' : '生效'))}
    ${field('金额（签约币种）', moneyInput('effectiveEventAmount', row.amount == null ? '' : Math.abs(row.amount)))}
    ${field('折合美元生效金额（必填，可修改）', moneyInput('effectiveEventUsd', row.usd, 'data-actual-usd'))}
    <div class="actions">${action('移除', 'remove-effective-event', '')}</div>
  </div>`;
}
export function readEffectivenessFields(data) {
  if (!data.has('effectiveEventEditor')) return undefined;
  const amounts = data.getAll('effectiveEventAmount');
  const kinds = data.getAll('effectiveEventKind');
  const usd = data.getAll('effectiveEventUsd').map(ungroupMoney);
  return data
    .getAll('effectiveEventMonth')
    .flatMap((month, index) =>
      month || amounts[index] || usd[index] || kinds[index] === '撤销' ? [[month, kinds[index], amounts[index], ...(usd[index] ? [usd[index]] : [])].join(' | ')] : []
    )
    .join('\n');
}
export function effectivenessSummary(p) {
  if (!p.effectiveEvents?.length && !(p.contractRevisions?.length && p.effectiveActualMoney)) return '';
  const net = effectivenessRows(p).reduce((sum, row) => sum + Math.round(row.amount * 100), 0);
  const contract = Math.round(contractAt(p) * 100);
  const status = net > contract ? '净生效超额' : net === contract ? '全部生效' : net > 0 ? '部分生效' : '已撤销全部生效金额';
  return `<section class="fieldset"><h3>生效记录</h3>
    <p>${status} · 累计净生效 ${escape(originalAmountLabel({ amount: net / 100, currency: p.contract?.currency }))}
    · 合同金额与净生效额差额 ${escape(originalAmountLabel({ amount: (contract - net) / 100, currency: p.contract?.currency }))}</p>
    <ul class="timeline">${effectivenessRows(p)
      .map(
        (row) =>
          `<li>${escape(
            row.month +
              ' · ' +
              (row.amount < 0 ? '撤销' : '生效') +
              ' · ' +
              originalAmountLabel({ amount: Math.abs(row.amount), currency: p.contract?.currency })
          )}</li>`
      )
      .join('')}</ul></section>`;
}
export function effectivenessDetails(p) {
  const priorMoney =
    p.effectiveActualMoney ?? p.nodeRollbacks?.findLast((row) => row.key === 'effective')?.effectiveActualMoney;
  return `<fieldset class="fieldset" id="progress-effective" hidden disabled aria-label="生效详情">
    <h3>生效详情</h3>
    ${p.nodes.effective ? '' : effectiveMoneyFields(priorMoney)}
    ${effectivenessFields(p.nodes.effective ? p : { ...p, effectiveEvents: p.nodeRollbacks?.findLast((row) => row.key === 'effective')?.effectiveEvents }, true)}
  </fieldset>`;
}
