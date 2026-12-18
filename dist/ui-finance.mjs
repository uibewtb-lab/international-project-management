import { importedAfterEstimate } from './finance.mjs';
import {
  currencies,
  nodeNames,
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

export function adjustmentFields(p, key, editing = false) {
  const record =
    p?.financialAdjustments?.[key] ??
    (!editing ? p?.nodeRollbacks?.findLast((row) => row.key === key)?.financialAdjustment : undefined);
  const active = editing && Boolean(record);
  const prefix = 'adjustment-' + key + '-';
  return `<div class="fieldset history-section">
    <h3>${nodeNames[key]}调整</h3>
    ${editing ? input(prefix + 'editable', 'hidden', 'yes') : ''}
    <label class="check"><input type="checkbox" name="${prefix}enabled" data-financial-adjustment="${key}"${active ? ' checked' : ''}>已办理${nodeNames[key]}调整</label>
    <fieldset class="form-grid history-stage" data-adjustment-fields${active ? '' : ' hidden disabled'}>
      ${field('OA 调整年月', input(prefix + 'month', 'month', record?.month, 'required max="' + nowMonth() + '"'))}
      ${field('调整后金额', moneyInput(prefix + 'amount', record?.amount, 'required min="0" step="any"'))}
      ${field('币种', choose(prefix + 'currency', currencies, record?.currency, true))}
      ${field('调整后毛利率（%）', input(prefix + 'profitRate', 'number', record?.profitRate, 'required step="any"'))}
    </fieldset>
  </div>`;
}
export function saveFinancialAdjustments(project, data, today = nowMonth()) {
  const draft = {};
  for (const key of historyFinancialNodes) {
    const prefix = 'adjustment-' + key + '-';
    if (data.has(prefix + 'enabled'))
      draft[key] = {
        month: val(data, prefix + 'month'),
        currency: val(data, prefix + 'currency'),
        amount: moneyValue(data, prefix + 'amount'),
        profitRate: val(data, prefix + 'profitRate')
      };
    else if (data.has(prefix + 'editable')) draft[key] = null;
  }
  return validateFinancialAdjustments(project, draft, today);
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
    ${historyEntry ? '<p>已立项、尚未完成概算时须填写立项预计签约金额。首次录入时已完成概算的项目可留空。</p>' : ''}
    <div class="form-grid">
    ${key === 'estimate' ? reviewMoneyControls(key, moneyPrefix, record, !correcting || Number.isFinite(record.contractAmount)) : ''}
    ${reviewFields(p, key)
      .map(([name, label, values]) => {
        const fieldName = (name === 'profitRate' ? moneyPrefix : 'review') + '-' + key + '-' + name;
        const value = reviewFieldValue(record, name);
        const control = Array.isArray(values)
          ? choose(fieldName, values, value, !correcting)
          : input(fieldName, 'number', value, (correcting ? '' : 'required ') + 'step="any"');
        return field(escape(label), control, key === 'approved' || (key === 'budget' && name === 'detailedTech'));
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
    ${key === 'budget' ? reviewMoneyControls(key, moneyPrefix, record, !correcting || Number.isFinite(record.contractAmount)) : ''}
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
      if (name === 'contractAmountUsd') return conversionField(fieldName, record.contractCurrency, value);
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
      )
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

export function reviewSummary(p, editable = false) {
  const entries = projectNodeOrder
    .filter((key) => Object.hasOwn(p.reviews ?? {}, key) && lifecycleReview(p, key))
    .map((key) => [key, p.reviews[key]]);
  const update =
    editable && canUpdateApprovalAmount(p)
      ? action(
          Number.isFinite(p.reviews?.approved?.expectedAmountUsd) ? '更新立项金额' : '补录立项金额',
          'approval-amount',
          p.id
        )
      : '';
  if (!entries.length && !update) return '';
  return `<section class="fieldset"><div class="team-heading"><h3>审批与条件核验记录</h3>${update}</div><ul class="list">${entries
    .map(
      ([key, record]) => `<li><div><strong>${escape(nodeNames[key])}</strong>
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
    ${p.financialAdjustments?.[key] ? ((adjustment) => `<small>${nodeNames[key]}调整 · ${escape(adjustment.month)} · ${originalAmountLabel(adjustment)} · ${profitRateText(adjustment.profitRate)}</small>`)(p.financialAdjustments[key]) : ''}
    ${record.closureNote ? `<small>终止说明：${escape(record.closureNote)}</small>` : ''}
    ${record.reference ? `<small>材料索引：${escape(record.reference)}</small>` : ''}
    ${key === 'approved' && Number.isFinite(record.expectedAmountUsd) ? `<small>预计签约金额：${dashboardMoney(record.expectedAmount ?? record.expectedAmountUsd, record.expectedCurrency ?? '美元')}${record.expectedCurrency && record.expectedCurrency !== '美元' ? ' · 折合 ' + dashboardMoney(record.expectedAmountUsd) : ''}</small>` : ''}
    ${key === 'approved' && typeof record.tender === 'boolean' ? `<small>投标项目：${record.tender ? '是 · 截标 ' + escape(record.bidDeadline) : '否'}</small>` : ''}
    ${key === 'approved' && record.marketingMembers?.length ? `<small>项目营销主要成员：${record.marketingMembers.map((member) => escape(member.name) + '（' + escape(member.role) + '）').join('、')}</small>` : ''}
    ${key === 'transfer' && record.executionMembers?.length ? `<small>项目执行主要成员：${record.executionMembers.map((member) => escape(member.name) + '（' + escape(member.role) + '）').join('、')}</small>` : ''}
    ${key === 'approved' && record.amountApprovalReference ? `<small>金额依据：${escape(record.amountApprovalMonth)} · ${escape(record.amountApprovalReference)}</small>` : ''}</div></li>`
    )
    .join('')}</ul></section>`;
}
export function effectiveMoneyFields(money = {}) {
  return `<div class="form-grid">
    ${field('实际生效金额', moneyInput('effectiveActualAmount', money.amount, 'min="0"'))}
    ${field('实际生效币种', choose('effectiveActualCurrency', currencies, money.currency))}
  </div>`;
}
export function effectivenessFields(p, includePrior = false) {
  const rows = p?.effectiveEvents ?? (includePrior && p?.nodes.effective ? effectivenessRows(p) : []);
  return `<div data-effective-editor>
    <p>部分生效或撤销时，按签约币种逐笔登记。填写明细后，驾驶舱按各笔实际月份统计。</p>
    <input type="hidden" name="effectiveEventEditor" value="1">
    <div data-effective-rows>${rows.map(effectivenessRow).join('')}</div>
    ${action('添加生效或撤销记录', 'add-effective-event', '')}
  </div>`;
}
export function effectivenessRow(row = {}) {
  return `<div class="form-grid section-gap" data-effective-row>
    ${field('实际年月', input('effectiveEventMonth', 'month', row.month, `max="${nowMonth()}"`))}
    ${field('类型', select('effectiveEventKind', ['生效', '撤销'], row.amount < 0 ? '撤销' : '生效'))}
    ${field('金额（签约币种）', moneyInput('effectiveEventAmount', row.amount == null ? '' : Math.abs(row.amount)))}
    <div class="actions">${action('移除', 'remove-effective-event', '')}</div>
  </div>`;
}
export function readEffectivenessFields(data) {
  if (!data.has('effectiveEventEditor')) return undefined;
  const amounts = data.getAll('effectiveEventAmount');
  const kinds = data.getAll('effectiveEventKind');
  return data
    .getAll('effectiveEventMonth')
    .flatMap((month, index) =>
      month || amounts[index] || kinds[index] === '撤销' ? [[month, kinds[index], amounts[index]].join(' | ')] : []
    )
    .join('\n');
}
export function effectivenessSummary(p) {
  if (!p.effectiveEvents?.length) return '';
  const net = p.effectiveEvents.reduce((sum, row) => sum + Math.round(row.amount * 100), 0);
  const contract = Math.round((p.contract?.amount ?? 0) * 100);
  const status = net === contract ? '全部生效' : net > 0 ? '部分生效' : '已撤销全部生效金额';
  return `<section class="fieldset"><h3>生效记录</h3>
    <p>${status} · 累计净生效 ${escape(originalAmountLabel({ amount: net / 100, currency: p.contract?.currency }))}
    · 合同金额与净生效额差额 ${escape(originalAmountLabel({ amount: (contract - net) / 100, currency: p.contract?.currency }))}</p>
    <ul class="timeline">${p.effectiveEvents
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
