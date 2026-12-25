import { singleAcceptance } from './delivery-rows.mjs';
import { revisionSummary } from './ui-revisions.mjs';
import {
  nodeRecorded,
  trackingStage,
  nextStep,
  signedAmountUSD,
  nodeNames,
  originalAmountLabel,
  chain,
  closed,
  hasProjectTeams,
  defaultTeam,
  settlementProgress,
  rollbackNode,
  workFinished
} from './model.mjs';
import { escape, badge, action } from './ui-fields.mjs';
import { reviewSummary, effectivenessSummary } from './ui-finance.mjs';
import {
  deliveryActualSummary,
  deliveryPlanSummary,
  canEditDeliveryActuals,
  deliveryTimelineOrder,
  receiptStatus,
  deliveryNodeStatus
} from './ui-delivery.mjs';
import { historicalNodes } from './history.mjs';
import { teamCards } from './ui-teams.mjs';
import { projectFollowUp } from './follow-up.mjs';

// Only move dated milestones. Undated items retain their workflow slots.
export function detailTimeline(p,showTeams) {
  const single = singleAcceptance(p);
  const keys = deliveryTimelineOrder.filter(key => key !== 'salesTeam' &&
    (showTeams || key !== 'deliveryTeam') && !(single && key==='acceptance'));
  const dated = keys.filter(key=>p.nodes[key]).sort((a,b)=>p.nodes[a].localeCompare(p.nodes[b]));
  let index=0;
  return keys.map(slot=>{
    const key = p.nodes[slot] ? dated[index++] : slot;
    const label = key==='receipts' ? '收汇' : single && key==='finalAcceptance' ? '验收' : nodeNames[key];
    return {key,label};
  });
}

export function renderDetails({ p, usdText, show, subcontractDetails }) {
  const notes = projectFollowUp(p);
  const followUp =
    p.progressNotes || notes.blocker || notes.issue
      ? [
          ['风险等级', notes.risk],
          ['当前卡点/风险', notes.blocker],
          ['特殊事项或需协调事项', notes.issue]
        ].filter(([, value]) => value)
      : [];
  const entries = [
    ['地区部', p.department],
    ['级别', p.level],
    ['国别', p.country],
    ['业主', p.owner],
    ['负责人', p.manager],
    ['备案月份', p.nodes.filed || '备案月份未记录'],
    ['下一待办', nextStep(p)],
    ['实际签约金额', p.contract ? originalAmountLabel(p.contract) : nodeRecorded(p, 'signed') ? '待补' : '—'],
    ['约合美元', nodeRecorded(p, 'signed') ? usdText(signedAmountUSD(p)) : '—'],
    ['项目阶段', trackingStage(p)],
    ['项目主业类别', p.businessCategory || '—'],
    ['OA 备案编号', p.oaReference || '—'],
    ...historicalNodes
      .slice(chain.length)
      .flatMap((key) =>
        p.history?.expectedMonths?.[key] ? [['预计' + nodeNames[key], p.history.expectedMonths[key]]] : []
      )
  ];
  const showTeams = hasProjectTeams(p.level);
  const allNodes = detailTimeline(p,showTeams);
  const { total, settled, exempt } = settlementProgress(p);
  show(
    p.name,
    p.sample ? '演示项目' : p.department,
    `
    <div class="actions">${closed(p) && !canEditDeliveryActuals(p) ? '' : action(closed(p) ? '登记交付记录' : '推进节点', 'progress', p.id, 'primary')}${rollbackNode(p) ? action('退回上一节点', 'rollback-progress', p.id) : ''}${!closed(p) && trackingStage(p) === '执行中' && !workFinished(p) ? action('标记履约工作已完成', 'mark-work-finished', p.id) : p.workState === 'finished' && !closed(p) && !nodeRecorded(p, 'final') ? action('恢复履约工作跟踪', 'resume-work', p.id) : ''}${action('编辑信息', 'edit', p.id)}${action('删除项目', 'delete-project', p.id, 'danger-outline')}</div>
    <dl class="facts">${entries.map(([k, v]) => `<div><dt>${k}</dt><dd>${escape(v)}</dd></div>`).join('')}</dl>
    ${deliveryPlanSummary(p)}
    ${revisionSummary(p)}
    ${effectivenessSummary(p)}
    ${deliveryActualSummary(p)}
    <div class="fieldset" data-project-node-chain><h3>节点链与交付记录</h3><ul class="timeline">${allNodes
      .map(
        ({key,label}, index) =>
          `<li data-delivery-node="${key}"><span class="num">${index + 1}</span><strong>${escape(label)}</strong>
      ${key === 'training' ? badge('可并行') : key === 'deliveryTeam' ? badge('可与生效并行') : ''}${key === 'receipts' ? receiptStatus(p) : deliveryNodeStatus(p, key)}
      ${key === 'effective' && p.nodes.effective && p.effectiveActualMoney ? badge('实际生效金额 ' + originalAmountLabel(p.effectiveActualMoney), 'info') : ''}
      ${key === 'settlement' && total ? badge('已结算 ' + settled + ' / ' + total + ' 份', settled === total ? 'good' : 'warn') : ''}</li>`
      )
      .join('')}</ul></div>
    ${showTeams || (p.level === '一般项目' && defaultTeam(p, 'salesTeam').status === 'established' && p.teams?.salesTeam?.members?.length) ? `<div class="fieldset"><h3>项目组</h3><div class="team-grid">${teamCards(p)}</div></div>` : ''}
    ${subcontractDetails(p)}
    ${
      p.nodeRollbacks?.length
        ? `<details class="fieldset"><summary>节点退回记录（${p.nodeRollbacks.length}）</summary><ul class="list">${p.nodeRollbacks
            .slice()
            .reverse()
            .map(
              (row) =>
                `<li><div><strong>${escape(nodeNames[row.key])}</strong><small>原完成月 ${escape(row.completed)} · 退回月 ${escape(row.month)}${row.reason ? ' · ' + escape(row.reason) : ''}</small></div></li>`
            )
            .join('')}</ul></details>`
        : ''
    }
    ${followUp.length ? `<section class="fieldset"><h3>备注</h3><dl class="facts follow-up-facts">${followUp.map(([label, value]) => `<div><dt>${label}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl></section>` : ''}
    ${reviewSummary(p)}`
  );
}
