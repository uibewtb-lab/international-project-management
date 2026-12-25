import { singleAcceptance } from './delivery-rows.mjs';
import { historicalExecutionGap } from './workflow.mjs';
import {
  nodeNames,
  optionalExecutionStates,
  optionalExecutionChoice,
  originalAmountLabel,
  currencies,
  trainingVenues,
  batchDeliveryNodes,
  deliveryPlanKinds,
  deliveryPlanRows,
  deliveryActualRows,
  receiptProgress,
  deliveryBatchLabel,
  deliveryActualKinds,
  effectiveProjectPlan,
  milestones,
  teamKeys,
  hasProjectTeams,
  lifecycleEntries,
  optionalExecutionState,
  executionPlanMonths,
  nodeRecorded,
  closed,
  canEditTraining,
  canEditDeliveryStage,
  projectNodeOrder,
  projectPlanComparison,
  inactiveNode,
  teamSkipped,
  historyCovered,
  historicalTransferPending,
  optionalExecutionNodes
} from './model.mjs';
import { option, field, escape, action, moneyInput, val, input, choose, ungroupMoney, badge } from './ui-fields.mjs';
import { progressNodeField } from './ui-progress.mjs';
import { receiptDistribution } from './ui-matrix.mjs';

export function optionalExecutionSelect(p, key) {
  const status = optionalExecutionChoice(p, key);
  return field(
    nodeNames[key] + '是否适用',
    `<select name="optional-${key}">
    ${option('', '待确认', status)}${Object.entries(optionalExecutionStates)
      .map(([value, label]) => option(value, label, status))
      .join('')}
    </select>`
  );
}
export function receiptAllocationFields(id, { planId, amount, credit }) {
  return `<span data-split>${input('receipt-allocation-plan-' + id, 'hidden', planId)}
    ${input('receipt-allocation-credit-' + id, 'hidden', credit)}
    ${input('receipt-allocation-amount-' + id, 'hidden', amount)}</span>`;
}
export function receiptPlanSettings(data) {
  return { confirmed: data.has('receipt-plan-confirmed'), reason: val(data, 'receipt-plan-reason') };
}
const acceptanceKinds = ['provisional', 'finalAcceptance'];
const acceptanceRows = (p,actual) => acceptanceKinds.flatMap(kind =>
  (actual ? p?.deliveryActuals?.[kind] ?? [] : deliveryPlanRows(p,kind)).map(row => ({kind,row}))
).sort((a,b) => String(a.row.month ?? '').localeCompare(String(b.row.month ?? '')));

export function acceptanceFields(p, {actual=false, progress=false, pendingNodes=[], hidden=false, overall=false, editCompletion=false, requiresSigning=false}={}) {
  const title = actual ? '实际验收' : '验收计划';
  const plans = actual ? acceptanceRows(p,false) : [];
  const prefix = actual ? 'actual-batch-' : '';
  const completion = acceptanceKinds.map(kind => {
    const key = batchDeliveryNodes[kind];
    const label = key === 'acceptance' ? '临验／功能验收完成' : '终验或一次验收完成';
    if (progress) return pendingNodes.includes(key) ? progressNodeField(p,key,label)
      : p.nodes[key] ? '<p>'+label+' · '+escape(p.nodes[key])+'</p>' : '';
    if (!overall && !editCompletion) return '';
    return field(label+'年月或年份', input('actual-'+key,'text',p?.nodes?.[key],
      (editCompletion && p.nodes[key] ? 'required ' : '')+'placeholder="YYYY-MM 或 YYYY" maxlength="7"'));
  }).join('');
  return `<fieldset class="fieldset delivery-plan acceptance-card" data-delivery-plan="provisional" aria-label="${title}"
    ${progress ? 'id="progress-batch-provisional"' : ''} ${actual ? 'data-actual-batches' : ''} ${hidden ? 'hidden disabled' : ''}>
    <h3>${title}</h3>
    <p>仅验收一次时选「一次验收／终验」。分阶段时分别添加批次，同批次可沿用相同名称。</p>
    ${requiresSigning ? '<p>请与对外签约一并保存。</p>' : ''}
    ${acceptanceKinds.map(k=>input('record-'+prefix+k,'hidden','1')).join('')}
    <div data-delivery-rows>${acceptanceRows(p,actual).map(({kind,row})=>deliveryPlanRow(kind,row,actual)).join('')}</div>
    ${plans.length ? `<div class="delivery-plan-lookup"><label class="field"><span>关联计划</span><select data-plan-source>
      ${option('','选择验收批次')}${plans.map(({kind,row})=>option(JSON.stringify([kind,row.id]),nodeNames[batchDeliveryNodes[kind]]+' · '+row.name+' · '+row.month)).join('')}
      </select></label>${action('带入','add-planned-actual','provisional')}</div>` : ''}
    <div class="actions delivery-plan-actions section-gap">${action('添加一批验收','add-delivery-plan','provisional')}</div>
    ${completion ? '<p>仅一次验收且没有单独临验计划或实绩时，填写终验完成时间即可。分阶段验收请分别登记。</p><div class="form-grid">'+completion+'</div>' : ''}
  </fieldset>`;
}

export function deliveryPlanRow(kind, row = {}, actual = false) {
  const receipt = kind === 'receipts';
  const name = (actual ? 'actual-batch-' : '') + kind;
  const legacy = receipt && row.ratio != null && !row.managed;
  return `<div class="delivery-plan-row ${receipt ? 'receipts' : 'batch'}" ${receipt ? `data-receipt-id="${escape(row.id)}"` : ''}>
    ${input(name + '-id', 'hidden', row.id)}
    ${actual ? input(name + '-planId', 'hidden', row.planId) : ''}
    ${receipt ? input(name + '-managed', 'hidden', legacy ? '' : '1') : ''}
    ${field(receipt ? (actual ? '到账记录名称' : '应收款项名称') : '批次名称', input(name + '-name', 'text', row.name, `maxlength="120" placeholder="${receipt ? '如设备预付款或培训费' : kind === 'training' ? '如操作培训、维修培训' : '如第 1 批'}"`))}
    ${acceptanceKinds.includes(kind) ? field('验收阶段',`<select data-acceptance-kind>${option('provisional','临验／功能验收',kind)}${option('finalAcceptance','一次验收／终验',kind)}</select>`) : ''}
    ${kind === 'training' ? field('培训地点类型', choose(name + '-venue', trainingVenues, row.venue)) : ''}
    ${legacy ? input(name + '-ratio', 'hidden', row.ratio) : ''}
    ${field(
      receipt ? (actual ? '到账年月' : '计划收汇月') : actual ? '实际年月或年份' : '计划年月',
      input(
        name + '-month',
        actual ? 'text' : 'month',
        row.month,
        actual
          ? receipt && !legacy
            ? 'placeholder="YYYY-MM" maxlength="7"'
            : 'placeholder="YYYY-MM 或 YYYY" maxlength="7"'
          : ''
      )
    )}
    ${
      receipt
        ? field(
            actual ? '实收金额' : '应收金额',
            moneyInput(name + '-amount', row.amount, row.basisLabel && !actual ? 'min="0" readonly' : 'min="0"')
          ) + field(legacy ? '币种（旧记录）' : '币种', choose(name + '-currency', currencies, row.currency)) +
          (actual ? '<label class="field" ' + (!row.currency || row.currency === '美元' ? 'hidden' : '') + '><span>实际到账折合美元金额</span>' +
            moneyInput(name + '-usd',row.usd,'data-actual-usd') + '</label>' : '')
        : ''
    }
    ${
      receipt && !actual && !legacy
        ? `<div class="wide">${field('付款条件', input(name + '-terms', 'text', row.terms, 'maxlength="500" placeholder="如培训完成后付款"'))}</div>
      <details class="wide"${row.basisLabel ? ' open' : ''}><summary>按计价基数和比例计算（可选）</summary>
        <div class="form-grid section-gap">
          ${field('计价基数名称', input(name + '-basisLabel', 'text', row.basisLabel, 'maxlength="120" placeholder="如设备款"'), true)}
          ${field('计价基数金额', moneyInput(name + '-basisAmount', row.basisAmount, 'min="0"'))}
          ${field('计价比例（%）', input(name + '-ratio', 'number', row.ratio, 'step="any" max="100"'))}
        </div></details>`
        : receipt
          ? input(name + '-terms', 'hidden', row.terms) +
            input(name + '-basisLabel', 'hidden', '') +
            input(name + '-basisAmount', 'hidden', '') +
            (legacy ? '' : input(name + '-ratio', 'hidden', ''))
          : ''
    }
    ${
      receipt && actual && !legacy
        ? `<div class="wide receipt-match">
          <div hidden data-receipt-allocations>${(row.allocations ?? []).map(split => receiptAllocationFields(row.id, split)).join('')}</div>
          <div class="match-totals" data-totals></div>
          <div class="match-head"><strong>合同应收对照</strong>${action('分配本笔余额','allocate-row')}</div>
          <div data-match-table></div></div>`
        : ''
    }
    ${receipt && !actual && !legacy ? `<div class="wide actions plan-save">
      ${action('保存此笔计划', 'save-receipt-plan', '', 'primary')}
      <small role="status"></small></div>` : ''}
    ${legacy ? `<div class="wide"><small>旧版比例记录 · ${escape(row.ratio)}%</small> ${action('转为按金额跟踪', 'convert-receipt')}</div>` : ''}
    ${receipt && actual ? '<div class="wide delete-payment">' + action('删除整笔到账', 'remove-delivery-plan', kind) + '</div>' : action('移除', 'remove-delivery-plan', kind)}
  </div>`;
}
export function deliveryPlanFields(
  p,
  kind,
  settings = {}
) {
  if (kind === 'finalAcceptance') return '';
  if (kind === 'provisional') return acceptanceFields(p,settings);
  const {
    hidden = false,
    actual = false,
    overall = false,
    progress = false,
    editCompletion = false,
    pendingNodes = [],
    requiresSigning = false
  } = settings;
  const rows = actual
    ? progress || editCompletion
      ? (p.deliveryActuals?.[kind] ?? [])
      : deliveryActualRows(p, kind)
    : deliveryPlanRows(p, kind);
  const receipt = kind === 'receipts';
  const key = batchDeliveryNodes[kind];
  const title = actual ? '实际' + (receipt ? '收汇' : nodeNames[key]) : deliveryPlanKinds[kind];
  const planned = actual && (progress || receipt || editCompletion) ? deliveryPlanRows(p, kind) : [];
  const addLabel = receipt
    ? actual
      ? '添加一笔实收'
      : '添加一笔收汇'
    : '添加一批' + (kind === 'provisional' ? '临时/功能验收' : nodeNames[key]);
  return `<fieldset class="fieldset delivery-plan"${progress ? ` id="progress-batch-${kind}"` : ''} aria-label="${escape(title)}" data-delivery-plan="${kind}"${actual ? ' data-actual-batches' : ''}${hidden ? ' hidden disabled' : ''}>
    <h3>${escape(title)}</h3>
    ${receipt ? `<p>${actual ? '非美元到账请填写实际折合美元金额，留空暂不计入折美元汇总。选择到账记录，对照应收款填写分配金额。自动分配按合同顺序匹配同币种余额，保留已有分配。' : '按合同条款逐项登记应收。固定金额可直接输入，按比例计价时填写基数和比例。计划月可后补。'}</p>` : ''}
    ${receipt && !actual && (!p?.id || !p.nodes?.signed) ? '<small>首次登记签约时，计划随整张表保存。签约信息保存后可逐笔保存。</small>' : ''}
    ${requiresSigning ? '<p>尚未签约。可先填写实绩，并与「对外合同（签约）」一并保存。</p>' : ''}
    ${input('record-' + (actual ? 'actual-batch-' : '') + kind, 'hidden', '1')}
    ${receipt && actual ? '<div class="receipt-work"><nav data-dues aria-label="切换到账记录"></nav>' : ''}
    <div data-delivery-rows>${rows.map((row) => deliveryPlanRow(kind, row, actual)).join('')}</div>
    ${receipt && actual ? '</div>' : ''}
    ${
      planned.length && !receipt
        ? `<div class="delivery-plan-lookup">
      <label class="field"><span>关联计划</span><select data-plan-source>${option('', '选择计划批次或款项')}${planned
        .map((row) => option(row.id, deliveryBatchLabel(row) + ' · ' + row.month))
        .join('')}</select></label>
      ${action('带入', 'add-planned-actual', kind)}
    </div>`
        : ''
    }
    <div class="actions delivery-plan-actions section-gap">
      ${action(addLabel, 'add-delivery-plan', kind)}
      ${receipt && actual ? action('分配全部到账余额', 'allocate-all') + '<button type="button" class="button" data-action="undo-allocation" hidden>撤销上次分配</button>' : ''}
    </div>
    ${receipt && actual ? '<small data-allocation-message role="status"></small>' : ''}
    ${
      receipt && !actual
        ? `<div class="section-gap" data-plan-reason${rows.length ? '' : ' hidden'}>${field('收汇计划调整原因（可留空）', input('receipt-plan-reason', 'text', '', 'maxlength="500"'))}</div>
      <p data-plan-total role="status"></p>
      <label class="check section-gap"><input type="checkbox" name="receipt-plan-confirmed"${receiptProgress(p).confirmed ? ' checked' : ''}>已录全合同约定的所有应收款项</label>
      <small>分批录入时可先不勾选。全部录完后勾选并保存整张表，所有款项分配收齐后才显示收汇完成。</small>`
        : ''
    }
    ${
      progress && key && pendingNodes.includes(key)
        ? `<div class="section-gap">${progressNodeField(p, key, '整项完成')}</div>`
        : progress && key && p.nodes[key]
          ? `<p class="section-gap">整项完成 · ${escape(p.nodes[key])}</p>`
          : ''
    }
    ${
      overall
        ? `<div class="section-gap">${field(
            '整项完成年月或年份',
            input('actual-' + key, 'text', p?.nodes?.[key], 'placeholder="YYYY-MM 或 YYYY" maxlength="7"')
          )}</div>`
        : ''
    }
  </fieldset>`;
}
export function deliveryPlanGroup(p, settings = {}) {
  const kinds = Object.keys(settings.actual ? batchDeliveryNodes : deliveryPlanKinds).filter(
    (kind) =>
      (!settings.excludeReceipts || kind !== 'receipts') &&
      (!settings.excludeFactory || kind !== 'factory') &&
      (settings.actual || kind !== 'factory' || p?.optionalExecution?.factoryAcceptance !== 'notApplicable')
  );
  return `<div class="delivery-plan-group wide"${settings.actual ? '' : ' data-delivery-plan-group'}${settings.hidden ? ' hidden' : ''}>
    ${kinds.map((kind) => deliveryPlanFields(p, kind, settings.hideCards ? { ...settings, hidden:true } : settings)).join('')}
  </div>`;
}
export function readDeliveryPlans(data, actual = false) {
  const prefix = actual ? 'actual-batch-' : '';
  const kinds = actual ? deliveryActualKinds : deliveryPlanKinds;
  const result = {};
  for (const kind of Object.keys(kinds)) {
    const field = prefix + kind;
    if (!data.has('record-' + field)) continue;
    const ids = data.getAll(field + '-id'),
      names = data.getAll(field + '-name'),
      months = data.getAll(field + '-month'),
      ratios = data.getAll(field + '-ratio'),
      linked = data.getAll(field + '-planId');
    const converted = data.getAll(field + '-usd');
    const amounts = data.getAll(field + '-amount'),
      currencies = data.getAll(field + '-currency'),
      venues = data.getAll(field + '-venue');
    const managed = data.getAll(field + '-managed'),
      terms = data.getAll(field + '-terms'),
      basisNames = data.getAll(field + '-basisLabel'),
      basisAmounts = data.getAll(field + '-basisAmount');
    result[kind] = names.map((name, index) => ({
      id: ids[index],
      name: name.trim(),
      month: String(months[index] ?? '').trim(),
      ratio: ratios[index] ?? '',
      planId: linked[index] || undefined,
      amount: ungroupMoney(amounts[index]),
      currency: currencies[index] ?? '',
      ...(actual && kind === 'receipts' && converted[index] ? {usd:ungroupMoney(converted[index])} : {}),
      ...(kind === 'training' ? { venue: venues[index] ?? '' } : {}),
      ...(kind === 'receipts' && managed[index]
        ? {
            managed: true,
            terms: String(terms[index] ?? '').trim(),
            basisLabel: String(basisNames[index] ?? '').trim(),
            basisAmount: ungroupMoney(basisAmounts[index]),
            ...(actual
              ? {
                  allocations: data.getAll('receipt-allocation-plan-' + ids[index]).map((planId, i) => ({
                    planId,
                    credit: ungroupMoney(data.getAll('receipt-allocation-credit-' + ids[index])[i]),
                    amount: ungroupMoney(data.getAll('receipt-allocation-amount-' + ids[index])[i])
                  }))
                }
              : {})
          }
        : {})
    }));
  }
  return result;
}
export function currentReceiptPlans(form, p) {
  const card = form.querySelector('[data-delivery-plan="receipts"]:not([data-actual-batches])');
  if (!card || card.disabled) return deliveryPlanRows(p, 'receipts');
  return (readDeliveryPlans(new FormData(form)).receipts ?? []).filter((row) => row.name);
}
export function updateReceiptAmount(row) {
  const basis = Number(ungroupMoney(row.querySelector('[name=receipts-basisAmount]').value));
  const ratio = Number(row.querySelector('[name=receipts-ratio]').value);
  const amount = row.querySelector('[name=receipts-amount]');
  const calculating = Boolean(row.querySelector('[name=receipts-basisLabel]').value || basis || ratio);
  const previouslyCalculated = amount.readOnly;
  amount.readOnly = calculating;
  if (calculating || previouslyCalculated)
    amount.value =
      calculating && basis > 0 && ratio > 0
        ? (Math.round(basis * ratio) / 100).toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
          })
        : '';
}
export function marketingPlanFields(p, keys) {
  return `<fieldset class="fieldset" data-marketing-plan>
    <h3>推销计划（至生效）</h3>
    ${milestoneMonthFields(p, keys)}
  </fieldset>`;
}
export function milestoneMonthFields(p, keys) {
  const plan = p ? effectiveProjectPlan(p) : {};
  return `<div class="form-grid">${keys.map((key) => field(nodeNames[key] + '计划月', input('milestone-' + key, 'month', plan[key]))).join('')}</div>`;
}
const executionPlanOrder = [...Object.keys(batchDeliveryNodes), 'receipts'];

// When the actual section is also present it owns the submitted values.
export function deliveryChoices(p, mirror = false) {
  return [['training','optional-training'],['factoryAcceptance','plan-factory-applicability']].map(([key,name]) => {
    const status = key === 'training' ? optionalExecutionChoice(p,key) : p ? optionalExecutionState(p,key) : '';
    const choices = Object.entries(optionalExecutionStates).map(([value,label]) => option(value,label,status)).join('');
    const attr = mirror ? 'data-mirror="' + name + '"' : 'name="' + name + '"';
    return field(nodeNames[key] + '是否适用',
      `<select data-delivery-choice="${key}" ${attr}>${option('', '待确认', status)}${choices}</select>`);
  }).join('');
}
export function syncDeliveryChoice(form, control) {
  const key = control.dataset.deliveryChoice;
  for (const peer of form.querySelectorAll('[data-delivery-choice="' + key + '"]')) peer.value = control.value;
  const kind = key === 'training' ? 'training' : 'factory';
  const plan = form.querySelector('[data-execution-plan] [data-delivery-plan="' + kind + '"]');
  if (plan) plan.hidden = plan.disabled = control.value === 'notApplicable';
}
export function executionPlanFields(p, { approval = false, disabled = false, mirrorChoices = false } = {}) {
  const legacy = p
    ? lifecycleEntries(effectiveProjectPlan(p))
        .map(([key]) => key)
        .filter(
          (key) =>
            !milestones.includes(key) &&
            !Object.values(batchDeliveryNodes).includes(key) &&
            (!teamKeys.includes(key) || hasProjectTeams(p.level))
        )
    : [];
  const supplements = [...new Set([...executionPlanMonths, ...legacy])];
  const status = p ? optionalExecutionState(p, 'factoryAcceptance') : '';
  return `<fieldset class="fieldset" data-execution-plan${disabled ? ' hidden disabled' : ''}>
    <h3>执行计划（至最终验收）</h3>
    <p>${approval ? '按预算审批材料填写发货、收汇及验收计划。收汇日期未定时可先填付款条件。' : '交付可按批次登记，收汇可按款项登记。'}</p>
    <div class="form-grid">${deliveryChoices(p, mirrorChoices)}</div>
    <div class="delivery-plan-group section-gap" data-delivery-plan-group>
      ${executionPlanOrder.map((kind) => deliveryPlanFields(p, kind, { hidden: (kind === 'factory' && status === 'notApplicable') || (kind === 'training' && p?.optionalExecution?.training === 'notApplicable') })).join('')}
    </div>
    <details class="section-gap"><summary>补充节点计划</summary>${milestoneMonthFields(p, supplements)}</details>
  </fieldset>`;
}
export function readMilestoneMonths(data) {
  return Object.fromEntries(
    Object.keys(nodeNames)
      .filter((key) => !Object.values(batchDeliveryNodes).includes(key) && data.has('milestone-' + key))
      .map((key) => [key, val(data, 'milestone-' + key)])
  );
}
export function canEditDeliveryActuals(p) {
  return nodeRecorded(p, 'signed') && !nodeRecorded(p, 'terminate');
}
function deliveryCardActions(p, key, kind) {
  if (key === 'receipts')
    return canEditDeliveryActuals(p) ? action('编辑收汇', 'edit-receipts', p.id) : '';
  return key === 'training'
    ? canEditTraining(p)
      ? action('编辑培训', 'training-edit', p.id)
      : ''
    : canEditDeliveryStage(p, kind)
      ? action('编辑' + nodeNames[key], key === 'shipment' ? 'shipment-edit' : 'acceptance-' + kind, p.id)
      : '';
}
export function deliveryActualSummary(p, editable = false) {
  const cards = deliveryTimelineOrder
    .filter((key) => key === 'training' || progressBatchKind[key])
    .map((key) => {
      if (key === 'finalAcceptance') return '';
      if (key === 'acceptance') {
        const rows = acceptanceRows(p,true);
        const allowed = canEditDeliveryStage(p,'provisional');
        if (!allowed && !rows.length && !p.nodes.acceptance && !p.nodes.finalAcceptance) return '';
        return `<section class="fieldset delivery-detail-card" data-delivery-detail="acceptance">
          <div class="team-heading delivery-detail-heading"><h4>实际验收</h4>${editable && allowed ? action('编辑验收','acceptance-provisional',p.id) : ''}</div>
          <div class="delivery-detail-status">${singleAcceptance(p) ? '验收完成' : '临验／功能验收 '+deliveryNodeStatus(p,'acceptance')+'　终验'} ${deliveryNodeStatus(p,'finalAcceptance')}</div>
          <ul class="timeline">${rows.map(({kind,row})=>`<li><strong>${escape(row.name)}</strong>${nodeNames[batchDeliveryNodes[kind]]} · ${escape(row.month)}</li>`).join('')}</ul></section>`;
      }
      const kind = progressBatchKind[key];
      const receipt = key === 'receipts';
      const rows = p.deliveryActuals?.[kind] ?? [];
      const available = deliveryCardActions(p, key, kind);
      const actions = editable ? available : '';
      if (!available && !rows.length && !p.nodes[key] && !nodeRecorded(p, 'signed')) return '';
      const title = receipt ? '实际收汇' : key === 'training' ? '培训' : '实际' + nodeNames[key];
      const status = receipt ? receiptStatus(p) : deliveryNodeStatus(p, key);
      const planned = key === 'training' || key === 'factoryAcceptance' ? effectiveProjectPlan(p)[key] : '';
      return `<section class="fieldset delivery-detail-card" data-delivery-detail="${key}">
      <div class="team-heading delivery-detail-heading"><h4>${escape(title)}</h4>${actions ? `<div class="actions">${actions}</div>` : ''}</div>
      <div class="delivery-detail-status">${status}${planned ? badge('计划月 ' + planned) : ''}</div>
      ${
        rows.length
          ? `<ul class="timeline">${rows
              .map(
                (row) =>
                  `<li><strong>${escape(deliveryBatchLabel(row))}</strong>${receipt && !row.managed ? badge(escape(row.ratio) + '%') : ''}${receipt && originalAmountLabel(row) ? '<span>' + escape(originalAmountLabel(row)) + '</span>' : ''}${receipt && row.currency && row.currency !== '美元' ? '<small>' + (row.usd ? '折合美元 ' + escape(row.usd.toFixed(2)) : '折合美元金额待填') + '</small>' : ''}${escape(row.month)}${receipt && row.managed ? '<small>' + escape(receiptDistribution(p, row)) + '</small>' : ''}</li>`
              )
              .join('')}</ul>`
          : ''
      }
    </section>`;
    })
    .join('');
  if (editable && cards) return `<details class="fieldset history-section" data-edit-delivery><summary>实际交付进度</summary>${cards}</details>`;
  return cards ? `<section class="fieldset"><h3>实际交付进度</h3>${cards}</section>` : '';
}
export function deliveryPlanSummary(p, editable = false) {
  const receiptItems = new Map(receiptProgress(p).items.map((item) => [item.plan.id, item]));
  const groups = executionPlanOrder
    .filter(kind=>kind!=='finalAcceptance')
    .map((kind) => [kind, kind==='provisional' ? acceptanceRows(p,false).map(({kind,row})=>({...row,name:nodeNames[batchDeliveryNodes[kind]]+' · '+row.name})) : deliveryPlanRows(p, kind)])
    .filter(([, rows]) => rows.length);
  const plan = effectiveProjectPlan(p);
  const line = (key, month) =>
    `<li><strong>${escape(nodeNames[key])}</strong>${
      key === 'effective' && p.effectivePlanMoney
        ? '<span>预计生效金额 ' + escape(originalAmountLabel(p.effectivePlanMoney)) + '</span>'
        : ''
    }${escape(month)}</li>`;
  const front = milestones
    .filter((key) => plan[key])
    .map((key) => line(key, plan[key]))
    .join('');
  const extra = lifecycleEntries(plan)
    .filter(
      ([key]) =>
        !milestones.includes(key) &&
        !Object.values(batchDeliveryNodes).includes(key) &&
        (!teamKeys.includes(key) || hasProjectTeams(p.level))
    )
    .sort(([a], [b]) => projectNodeOrder.indexOf(a) - projectNodeOrder.indexOf(b))
    .map(([key, month]) => line(key, month))
    .join('');
  const frontWritable = editable && (p.level === '小额纯贸易' || nodeRecorded(p, 'approved'));
  return `<section class="fieldset" data-project-milestone-plan><h3>项目里程碑计划</h3>
    <section class="fieldset delivery-detail-card" data-plan-stage="front"><div class="team-heading"><h4>推销计划（至生效）</h4>
    ${frontWritable ? action('编辑推销计划', 'front-plan-edit', p.id) : ''}</div>
    ${front ? `<ul class="timeline">${front}</ul>` : '<p>尚未录入推销计划。</p>'}</section>
    <section class="fieldset delivery-detail-card" data-plan-stage="execution"><div class="team-heading"><h4>执行计划（至最终验收）</h4>
    ${editable && canEditDeliveryActuals(p) ? action('编辑执行计划', 'delivery-plan-edit', p.id) : ''}</div>
    ${groups
      .map(
        ([kind, rows]) =>
          `<h4>${kind==='provisional' ? '验收计划' : deliveryPlanKinds[kind]}</h4><ul class="timeline">${rows
            .map(
              (row) =>
                `<li><strong>${escape(deliveryBatchLabel(row))}</strong>${kind === 'receipts' && !row.managed ? badge(escape(row.ratio) + '%') : ''}${kind === 'receipts' && originalAmountLabel(row) ? '<span>' + escape(originalAmountLabel(row)) + '</span>' : ''}${escape(row.month || '待定计划月')}${kind === 'receipts' && row.terms ? '<small>' + escape(row.terms) + '</small>' : ''}
      ${kind === 'receipts' && row.basisLabel ? '<small>' + escape([row.basisLabel, originalAmountLabel({ amount: row.basisAmount, currency: row.currency })].join(' · ')) + ' × ' + escape(row.ratio) + '%</small>' : ''}
      ${
        kind === 'receipts' && row.managed
          ? '<small>' +
            escape(
              receiptItems.get(row.id)?.actual
                ? '结清年月 ' + receiptItems.get(row.id).actual
                : '待收 ' + originalAmountLabel({ amount: receiptItems.get(row.id)?.balance, currency: row.currency })
            ) +
            '</small>'
          : ''
      }</li>`
            )
            .join('')}</ul>`
      )
      .join('')}
    ${
      p.receiptPlanChanges?.length
        ? `<details><summary>收汇计划调整记录</summary><ul class="timeline">${p.receiptPlanChanges
            .map(
              (entry) =>
                `<li><strong>${escape(entry.month)}</strong> ${escape(entry.reason)}
      <span>原计划 ${entry.before.map((row) => escape([row.name, originalAmountLabel(row), row.month].filter(Boolean).join(' · '))).join('；')}</span>
      <span>调整后 ${entry.after.map((row) => escape([row.name, originalAmountLabel(row), row.month].filter(Boolean).join(' · '))).join('；') || '已移除'}</span></li>`
            )
            .join('')}</ul></details>`
        : ''
    }
    ${optionalExecutionState(p, 'factoryAcceptance') === 'notApplicable' ? '<p>工厂验收不适用。</p>' : ''}
    ${groups.length ? '' : '<p>尚未录入发货、收汇或验收计划。</p>'}
    ${extra ? `<h4>补充节点</h4><ul class="timeline">${extra}</ul>` : ''}</section></section>`;
}
export const deliveryTimelineOrder = projectNodeOrder.flatMap((key) =>
  key === 'shipment' ? [key, 'receipts'] : [key]
);
export const progressBatchKind = Object.fromEntries(
  Object.entries(batchDeliveryNodes)
    .map(([kind, key]) => [key, kind])
    .concat([['receipts', 'receipts']])
);
export function receiptStatus(p) {
  const { items, settled, confirmed, complete, month } = receiptProgress(p);
  const planned = items.length;
  const recorded = p.deliveryActuals?.receipts?.length ?? 0;
  const received = items.some((item) => item.plan.managed)
    ? settled
    : projectPlanComparison(p).batches.filter((row) => row.deliveryKind === 'receipts' && row.actual).length;
  const status = nodeRecorded(p, 'terminate')
    ? '已终止'
    : !nodeRecorded(p, 'signed')
      ? '待签约'
      : complete
        ? `已完成 · ${month}`
        : planned
          ? `已收齐 ${received}/${planned} 笔${confirmed ? '' : ' · 计划待核对'}`
          : recorded
            ? `已登记 ${recorded} 笔 · 计划待核对`
            : '待登记';
  return badge('按合同分期') + badge(status, complete ? 'good' : '');
}
export function deliveryNodeStatus(p, key) {
  if (!inactiveNode(p, key) && historicalExecutionGap(p, key)) return badge('记录不全');
  return p.nodes[key]
    ? badge(p.nodes[key], 'good')
    : inactiveNode(p, key)
      ? badge('不适用')
      : teamSkipped(p, key)
        ? badge('不成立')
        : key === 'transfer' && historicalTransferPending(p)
          ? badge('未登记 · 待完善', 'warn')
          : nodeRecorded(p, key)
            ? badge('已达成 · 时间未记录', 'good')
            : historyCovered(p, key)
              ? badge('时间未记录')
              : p.history?.incomplete?.includes(key) && !closed(p)
                ? badge('未办理', 'warn')
                : badge(
                    closed(p)
                      ? '已关闭'
                      : optionalExecutionNodes.includes(key) && !optionalExecutionState(p, key)
                        ? '待确认'
                        : '待推进'
                  );
}
