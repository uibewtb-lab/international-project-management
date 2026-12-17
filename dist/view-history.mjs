import {
  businessCategories,
  currencies,
  nodeRecorded,
  departments,
  levels,
  nodeNames,
  milestones,
  chain,
  closed,
  canCorrectNode,
  teamKeys,
  teamSkipped,
  historyCovered
} from './model.mjs';
import { escape, option, input, moneyInput, field, textArea, nodeOptions, choose } from './ui-fields.mjs';
import {
  adjustmentFields,
  lifecycleFields,
  financialInfo,
  effectiveMoneyFields,
  effectivenessFields
} from './ui-finance.mjs';
import {
  deliveryChoices,
  deliveryPlanFields,
  marketingPlanFields,
  executionPlanFields,
  deliveryPlanGroup
} from './ui-delivery.mjs';
import {
  historyKinds,
  recordedHistoryFurthest,
  historyMarketingNodes,
  historyApplicableNodes,
  historyReachedNodes,
  historyRosterKeys,
  historyRosterLabels
} from './history.mjs';
import { syncHistoryReachedForm } from './ui-history.mjs';
import { rosterFields, rosterHeading } from './ui-teams.mjs';
import { contractSections } from './ui-contracts.mjs';

export function renderHistoryManual({
  p,
  preset,
  dialog,
  rememberEditor,
  showEditor,
  editorValidation,
  historyPicker,
  syncHistoryPlans,
  syncHistoryContractForm,
  followUpFields,
  projectEditSections,
  details
}) {
  const nodes = p?.nodes ?? {};
  const furthest = p ? recordedHistoryFurthest(p) : ({ A: 'filed', B: 'signed', C: 'close' }[preset] ?? '');
  const kind = p ? (closed(p) ? 'C' : nodeRecorded(p, 'signed') ? 'B' : 'A') : preset;
  const years = 'placeholder="YYYY-MM 或 YYYY" maxlength="7"';
  const level = p?.level ?? '';
  const beforeTermination =
    furthest === 'terminate' ? ([...historyMarketingNodes].reverse().find((key) => nodes[key]) ?? 'filed') : '';
  const currency = (key, value) => choose(key, currencies, value);
  const reached = historyReachedNodes(level, furthest, beforeTermination);
  const signed = reached.includes('signed');
  const showExecution = signed && kind === 'B';
  const rosterKeys = historyRosterKeys(
    level,
    furthest,
    beforeTermination,
    teamKeys.filter((key) => p && teamSkipped(p, key))
  );
  const rosterSection = (key) => {
    const label = historyRosterLabels[key];
    const members =
      (key === 'marketing'
        ? p?.reviews?.approved?.marketingMembers
        : key === 'execution'
          ? p?.reviews?.transfer?.executionMembers
          : p?.teams?.[key]?.members) ?? [];
    const title = label + '（选填）';
    return `<fieldset class="fieldset" data-history-roster="${key}" aria-label="${escape(title)}"${rosterKeys.includes(key) ? '' : ' hidden disabled'}>
      ${rosterHeading(title, key, p)}${rosterFields(members, key)}
    </fieldset>`;
  };
  const financialSection = (key, date = '') => {
    const wasReached = p && (nodeRecorded(p, key) || historyCovered(p, key));
    const record = p?.reviews?.[key];
    if (p)
      return `<fieldset class="history-stage" data-history-financial="${key}"${reached.includes(key) ? '' : ' hidden disabled'}>
      ${lifecycleFields(p, key, true, false, 'history', date)}
      ${adjustmentFields(p, key, true)}
    </fieldset>`;
    return `<fieldset class="fieldset" data-history-financial="${key}"${reached.includes(key) ? '' : ' hidden disabled'}>
        <h3>${nodeNames[key]}信息</h3><div class="form-grid">
          ${date}
          ${financialInfo(
            key,
            'history',
            record,
            !wasReached || Number.isFinite(record?.contractAmount),
            !wasReached || Number.isFinite(record?.profitRate)
          )}
          ${key === 'budget' ? field('毛利率差异原因（选填）', textArea('review-budget-profitRateReason', record?.profitRateReason), true) : ''}
        </div>
        ${adjustmentFields(p, key, true)}
      </fieldset>`;
  };
  const reviewSection = (
    key,
    date
  ) => `<fieldset class="history-stage" data-history-review="${key}"${canCorrectNode(p, key) ? '' : ' hidden disabled'}>
      ${lifecycleFields(p, key, true, false, 'review', date)}
    </fieldset>`;
  const historyNodeDate = (key) => {
    const team = teamKeys.includes(key);
    return `<div data-history-node="${key}"${p && reached.includes(key) && !nodes[key] ? ' data-legacy-undated' : ''}${team ? ' class="history-team-node"' : ''}>
            <div data-history-date>${field(nodeNames[key] + '完成年月' + (key === 'forecast' ? '（最远节点为预决算时必填）' : key === 'deliveryTeam' ? '（选填）' : ''), input('actual-' + key, 'text', nodes[key], years + ' pattern="[0-9]{4}(-(0[1-9]|1[0-2]))?"'))}</div>
            ${
              team
                ? `<div data-history-reason>${field('不成立原因（必填）', input('reason-' + key, 'text', p?.teams?.[key]?.reason, 'maxlength="500"'))}</div>
              <label class="check history-team-skip"><input type="checkbox" name="skip-${key}"${p && teamSkipped(p, key) ? ' checked' : ''}>按规定不成立${key === 'salesTeam' ? '推销' : '执行'}项目组</label>`
                : ''
            }
          </div>`;
  };
  const approvalSection = (
    date
  ) => `<fieldset class="history-stage" data-history-approval${level && reached.includes('approved') ? '' : ' hidden disabled'}>
        ${lifecycleFields({ ...p, level: level === '重点项目' ? '重点项目' : '一般项目' }, 'approved', true, true, 'review', date)}
      </fieldset>`;
  const signingSection = (
    date = ''
  ) => `<section class="fieldset" data-history-signing${signed ? '' : ' hidden'}><h3>对外合同信息</h3><p>填写金额时必须选择币种。</p>
        <fieldset class="form-grid history-stage"${signed ? '' : ' disabled'}>
          ${date}
          ${field('实际签约金额（原币）', moneyInput('actual', p?.contract?.amount, 'min="0" step="any"'))}
          ${field('签约币种', currency('currency', p?.contract?.currency))}
          ${field('约合美元金额（非美元合同必填）', moneyInput('usd', p?.contract?.usd, 'min="0" step="any"' + (p?.contract?.currency && p.contract.currency !== '美元' && Number.isFinite(p.contract.usd) ? ' required' : '')))}
        </fieldset>
      </section>`;
  const effectiveSection = (
    date = ''
  ) => `<fieldset class="fieldset" data-history-financial="effective"${reached.includes('effective') ? '' : ' hidden disabled'}>
        <h3>生效详情</h3>
        ${date}
        ${effectiveMoneyFields(p?.effectiveActualMoney)}${effectivenessFields(p)}
      </fieldset>`;
  const historyNodeSection = (key) => {
    const date = historyNodeDate(key);
    if (key === 'settlement')
      return `<fieldset class="history-stage" id="history-subcontracts" hidden disabled>${contractSections(p ?? {}, date)}</fieldset>`;
    if (key === 'signed') return signingSection(date);
    if (key === 'effective') return effectiveSection(date);
    if (key === 'estimate' || key === 'budget') return financialSection(key, date);
    return `<section class="${key === 'approved' || key === 'transfer' || (p && ['terminate', 'forecast', 'final', 'close'].includes(key)) ? 'history-stage' : 'fieldset'}" data-history-node-card="${key}" hidden>
      ${
        key === 'approved'
          ? approvalSection(date) + rosterSection('marketing')
          : key === 'transfer'
            ? (p ? reviewSection(key, date) : `<div class="fieldset"><h3>${nodeNames[key]}</h3><div class="form-grid">${date}</div></div>`) +
              rosterSection('execution')
            : p && ['terminate', 'forecast', 'final', 'close'].includes(key)
              ? reviewSection(key, date)
              : `<h3>${nodeNames[key]}</h3><div class="form-grid">${date}</div>${teamKeys.includes(key) ? rosterSection(key) : ''}`
      }

    </section>`;
  };
  showEditor(
    p ? '编辑项目信息' : '逐条录入历史项目',
    p ? p.name : '已达节点按实际完成年月登记。签约金额可后续补录。',
    `
    <form id="history-manual" data-id="${escape(p?.id)}">
      ${editorValidation}
      <div class="form-grid">
        ${field('项目名称', input('name', 'text', p?.name, 'required maxlength="120"'), true)}
        ${field('地区部', choose('department', departments, p?.department, true))}
        ${field('国别', input('country', 'text', p?.country, 'required maxlength="60"'))}
        ${field('项目级别', choose('level', levels, p?.level, true))}
        ${field('项目主业类别', choose('businessCategory', businessCategories, p?.businessCategory))}
        ${field(
          p ? '当前项目阶段' : '补录时项目阶段',
          `<select name="kind" required>${option('', '请选择')}${Object.entries(historyKinds)
            .map(([key, label]) => option(key, label, kind))
            .join('')}</select>`
        )}
        <fieldset class="history-stage" data-history-execution${showExecution ? '' : ' hidden disabled'}>${field('实际是否已开始执行（选填）', choose('executionKnown', ['是', '否', '履约工作已完成'], p?.workState === 'finished' ? '履约工作已完成' : p?.workState === 'running' ? '是' : ''))}</fieldset>
        ${field('OA 备案编号', input('oaReference', 'text', p?.oaReference, 'maxlength="100"'))}
        ${field('业主／客户', input('owner', 'text', p?.owner, 'maxlength="120"'))}
        ${field('项目负责人', input('manager', 'text', p?.manager, 'maxlength="60"'))}
        ${field('当前最远已达节点', `<select name="furthest" required>${nodeOptions(historyApplicableNodes(level), furthest)}</select>`, true)}
        <div data-history-termination${furthest === 'terminate' ? '' : ' hidden'}>
          ${field(
            '终止前最远已达节点',
            `<select name="beforeTermination">${nodeOptions(
              historyMarketingNodes.filter((key) => historyApplicableNodes(level).includes(key)),
              beforeTermination
            )}</select>`
          )}
        </div>
      </div>
      <p>请在各节点卡片填写实际完成年月，如 2024-06。仅有年份的可填 YYYY。若已达后续节点、但 OA 尚未办理营销关闭（转执行），转执行年月可日后补录。</p>
      ${chain.map(historyNodeSection).join('')}
      <details class="fieldset history-section" style="scroll-margin-top: 110px" data-history-receipts${signed && furthest !== 'terminate' ? '' : ' hidden'}><summary>实际收汇</summary>
        <p>签约后可按实际情况补录收汇。保存后按应收款项的到账分配计算收汇进度和完成年月。</p>
        ${deliveryPlanFields(p, 'receipts', { actual: true })}
      </details>
      <details class="fieldset history-section" data-unified-history-plan><summary>里程碑计划</summary>
        <p>已有实际完成日期的节点也可补录原计划。</p>
        ${marketingPlanFields(p, milestones)}
        ${executionPlanFields(p, { mirrorChoices: !p, disabled: !signed || furthest === 'terminate' })}
      </details>
        ${
          p
            ? ''
            : `<details class="fieldset history-section" data-history-delivery>
          <summary>实际交付进度</summary>
          <p>按批次填写实际年月或年份。全部批次完成后，可登记整项完成时间。</p>
          <div class="form-grid">
            ${deliveryChoices(p)}
            ${deliveryPlanGroup(p, { actual: true, overall: true })}</div>
        </details>`
        }
      ${p ? projectEditSections(p, { inlinePlans: true }) : ''}
      ${followUpFields(p)}
    </form>`,
    p ? () => details(p) : historyPicker,
    'history-manual',
    p ? '保存修改' : '保存历史项目'
  );
  const form = dialog.querySelector('#history-manual');
  syncHistoryReachedForm(form);
  syncHistoryPlans(form, p);
  syncHistoryContractForm(form, p ?? {});
  rememberEditor();
}
