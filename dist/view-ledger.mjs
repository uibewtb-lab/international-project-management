import { contractSummary } from './ui-external.mjs';
import {
  nodeRecorded,
  trackingStage,
  nextStep,
  signedAmountUSD,
  trackingStages,
  departments,
  levels
} from './model.mjs';
import {
  escape,
  projectLink,
  empty,
  option,
  options,
  heading,
  displayStage,
  input,
  moneyInput
} from './ui-fields.mjs';

export function renderProjectPage({
  projects,
  projectFilterKeys,
  projectFilter,
  projectSort,
  allSorted,
  projectColumns,
  ledgerText,
  usdText
}) {
  const f = projectFilter;
  const visible = allSorted()
    .map((p) => ({ p, usd: signedAmountUSD(p), next: nextStep(p) }))
    .filter(({ p, usd, next }) => {
      const signed = nodeRecorded(p, 'signed');
      const amountState = !signed ? 'unsigned' : usd === null ? 'missing' : 'entered';
      return (
        (!f.department || p.department === f.department) &&
        (!f.stage || trackingStage(p) === f.stage) &&
        (!f.level || p.level === f.level) &&
        (!f.filed || p.nodes.filed?.startsWith(f.filed)) &&
        (!f.next || next === f.next) &&
        (!f.manager || p.manager === f.manager) &&
        (!f.amountState || amountState === f.amountState) &&
        (!f.minUSD || (usd !== null && usd >= Number(f.minUSD))) &&
        (!f.maxUSD || (usd !== null && usd <= Number(f.maxUSD))) &&
        [p.name, p.country, p.owner, p.manager, p.oaReference,...(p.external?.contracts||[]).map(c=>c.no)].join(' ').toLowerCase().includes(f.query.toLowerCase())
      );
    });
  const [, value] = projectColumns[projectSort.key];
  const sortValue = (row) =>
    projectSort.key === 'amount' ? row.usd : projectSort.key === 'next' ? row.next : value(row.p);
  visible.sort((left, right) => {
    const a = sortValue(left),
      b = sortValue(right);
    if (a == null || a === '') return b == null || b === '' ? 0 : 1;
    if (b == null || b === '') return -1;
    const comparison = typeof a === 'number' && typeof b === 'number' ? a - b : ledgerText.compare(a, b);
    return projectSort.direction === 'ascending' ? comparison : -comparison;
  });
  const distinct = (values, selected) => [...new Set([...values, selected].filter(Boolean))].sort(ledgerText.compare);
  const filterSelect = (name, label, values) =>
    `<select name="${name}" aria-label="${label}">${option('', label, f[name])}${options(values, f[name])}</select>`;
  const names = Object.entries(projectColumns)
    .map(([key, [label]]) => {
      const current = key === projectSort.key;
      const arrow = current ? (projectSort.direction === 'ascending' ? '↑' : '↓') : '↕';
      return `<th scope="col"${current ? ' aria-sort="' + projectSort.direction + '"' : ''}><button type="button" class="ledger-sort" data-action="ledger-sort" data-id="${key}">${label} <span aria-hidden="true">${arrow}</span></button></th>`;
    })
    .join('');
  const rows = visible
    .map(({ p, usd, next }) => {
      const subtitle = [p.country, p.oaReference ? 'OA ' + p.oaReference : '', p.sample ? '演示' : '']
        .filter(Boolean)
        .join(' · ');
      return `<tr><td>${projectLink(p)}${subtitle ? `<small>${escape(subtitle)}</small>` : ''}
    <a class="link-button project-matrix-link" href="#matrix?project=${encodeURIComponent(p.id)}" aria-label="查看${escape(p.name)}的计划矩阵">查看计划矩阵</a></td><td>${escape(p.department)}</td><td>${escape(p.level)}</td><td>${displayStage(p)}</td><td>${escape(p.nodes.filed || '备案月份未记录')}</td><td class="ledger-amount">${usdText(usd)}<small>${contractSummary(p)}</small></td><td>${escape(next)}</td><td>${escape(p.manager)}</td></tr>`;
    })
    .join('');
  return (
    heading('项目台账', '按当前阶段跟踪已录入的全部项目。') +
    `<section class="panel">
    <form id="project-filter" class="filters">
      <input name="query" aria-label="搜索项目" placeholder="搜索项目或 OA 备案编号" value="${escape(f.query)}">
      <select name="department" aria-label="地区部">${option('', '全部地区部', f.department)}${options(departments, f.department)}</select>
      <select name="stage" aria-label="项目阶段">${option('', '项目阶段', f.stage)}${options(trackingStages, f.stage)}</select>
      <button class="button" type="submit">筛选</button>
      <details class="ledger-filters"${projectFilterKeys.slice(3).some((key) => f[key]) ? ' open' : ''}>
        <summary>更多筛选</summary>
        <div class="ledger-filter-fields">
          ${filterSelect('level', '项目级别', levels)}
          ${input('filed', 'text', f.filed, 'aria-label="备案月份" placeholder="备案月份（YYYY-MM 或 YYYY）"')}
          ${filterSelect('next', '下一待办', distinct(projects.map(nextStep), f.next))}
          ${filterSelect(
            'manager',
            '负责人',
            distinct(
              projects.map((p) => p.manager),
              f.manager
            )
          )}
          <select name="amountState" aria-label="金额状态">${option('', '金额状态', f.amountState)}${option('unsigned', '未签约', f.amountState)}${option('entered', '已填美元金额', f.amountState)}${option('missing', '美元金额待补', f.amountState)}</select>
          ${moneyInput('minUSD', f.minUSD, 'aria-label="最低签约金额（美元）" placeholder="最低金额（美元）" min="0" step="any"')}
          ${moneyInput('maxUSD', f.maxUSD, 'aria-label="最高签约金额（美元）" placeholder="最高金额（美元）" min="0" step="any"')}
        </div>
      </details>
      <p class="validation" role="alert"></p>
    </form>
    ${rows ? `<div class="table-wrap ledger-table"><table class="table"><thead><tr>${names}</tr></thead><tbody>${rows}</tbody></table></div>` : empty(projects.length ? '没有符合条件的项目' : '台账为空', projects.length ? '调整筛选条件后再查看。' : '项目录入后会在这里显示。')}</section>`
  );
}
