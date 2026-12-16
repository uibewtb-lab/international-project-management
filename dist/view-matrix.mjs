import { FIRST_TREND_YEAR } from './catalog.mjs';
import { departments, asDate, isMonth, offsetMonth, projectPlanComparison } from './model.mjs';
import {
  deviationTypes,
  comparisonBadge,
  matrixPlans,
  matrixTenderEntry,
  matrixActuals,
  matrixDates
} from './ui-matrix.mjs';
import { escape, projectLink, empty, option, options, heading, input, action, field } from './ui-fields.mjs';

export function renderMatrix({
  projects,
  matrixMonth,
  matrixOnlyDeviations,
  matrixQuery,
  matrixDepartment,
  matrixProjectId,
  allSorted
}) {
  const today = asDate();
  const current = today.slice(0, 7);
  const selectedProject = projects.find((p) => p.id === matrixProjectId);
  const query = matrixQuery.normalize('NFKC').toLowerCase();
  const compared = allSorted()
    .filter(
      (p) =>
        (!matrixProjectId || p.id === matrixProjectId) &&
        (!matrixDepartment || p.department === matrixDepartment) &&
        (!query || p.name.normalize('NFKC').toLowerCase().includes(query))
    )
    .map((project) => {
      const comparison = projectPlanComparison(project, current);
      return {
        project,
        ...comparison,
        plans: matrixPlans(comparison),
        actuals: matrixActuals(project, comparison),
        tender: matrixTenderEntry(project, today)
      };
    });
  const dates = compared
    .flatMap(({ plans, actuals, tender }) => matrixDates({ plans: [...plans, ...tender], actuals }))
    .sort();
  const start = [`${FIRST_TREND_YEAR}-01`, matrixMonth, dates[0] ?? current].sort()[0];
  const end = [offsetMonth(current, 24), offsetMonth(matrixMonth, 4), offsetMonth(dates.at(-1) ?? current, 4)]
    .sort()
    .at(-1);
  const months = [];
  for (let month = start; month <= end; month = offsetMonth(month, 1)) months.push(month);
  const rows = compared
    .map(({ project: p, plans, actuals, tender }) => {
      const deviations = plans.filter((entry) => Object.hasOwn(deviationTypes, entry.kind));
      if (matrixOnlyDeviations && !deviations.length) return '';
      const cells = (records, fields, rowLabel) => {
        const byMonth = new Map();
        for (const entry of records)
          for (const [key, suffix] of fields) {
            const month = entry[key];
            if (!isMonth(month)) continue;
            const withBadge = key === 'actual' || (key === 'plan' && !isMonth(entry.actual));
            const name = entry.name + suffix;
            const title = [
              name,
              entry.deadline ? '截标日期 ' + entry.deadline : entry.plan && '计划／截止 ' + entry.plan,
              entry.actual && '实际 ' + entry.actual,
              entry.money,
              entry.label
            ]
              .filter(Boolean)
              .join(' · ');
            const baseline = key === 'actual' && entry.plan ? `<small>计划 ${escape(entry.plan)}</small>` : '';
            const item = `<div class="matrix-entry" title="${escape(title)}"><span>${escape(name)}</span>${withBadge ? comparisonBadge(entry) : ''}${baseline}${entry.deadline ? `<small>截标日期 ${escape(entry.deadline)}</small>` : ''}${entry.money ? `<small>金额 ${escape(entry.money)}</small>` : ''}</div>`;
            if (!byMonth.has(month)) byMonth.set(month, []);
            byMonth
              .get(month)
              .push({ name, item, highlighted: entry.highlighted, title: entry.deadline ? title : undefined });
          }
        return months
          .map((month) => {
            const occurrences = byMonth.get(month) ?? [];
            const details = occurrences.map(({ item }) => item).join('');
            const remaining = occurrences.length - 1;
            const label = remaining > 0 ? `另有 ${remaining} 个节点` : '查看节点明细';
            const content = details
              ? `<button class="matrix-month-trigger${occurrences[0].highlighted ? ' matrix-tender-soon' : ''}" type="button" aria-expanded="false"${occurrences[0].title ? ` title="${escape(occurrences[0].title)}"` : ''}
            aria-controls="matrix-hover-detail" aria-label="${escape(month + ' ' + rowLabel + ' ' + occurrences.length + ' 个节点，' + occurrences[0].name + '，' + label)}">
            <span class="matrix-month-name">${escape(occurrences[0].name)}</span>${remaining > 0 ? `<span class="matrix-month-count">+${remaining}</span>` : ''}
          </button><template>${details}</template>`
              : '';
            return `<td${month === current ? ' class="today"' : ''}>${content || '<span class="muted">—</span>'}</td>`;
          })
          .join('');
      };
      const hasBaseline = plans.some((entry) => isMonth(entry.plan));
      const summary = deviations.length
        ? `偏差 ${deviations.length}`
        : hasBaseline
          ? '无已确认偏差'
          : '未设置计划基准';
      const breakdown = Object.entries(deviationTypes)
        .map(([kind, label]) => {
          const count = deviations.filter((entry) => entry.kind === kind).length;
          return count ? `${label} ${count}` : '';
        })
        .filter(Boolean)
        .join(' · ');
      return `<tbody class="matrix-project"><tr class="matrix-plan-row"><td><div class="matrix-project-line">
      <span class="matrix-project-name" title="${escape(p.name)}">${projectLink(p)}</span>
      <button type="button" class="button matrix-comparison-button" data-action="matrix-comparison" data-id="${escape(p.id)}" title="查看偏差明细" aria-label="查看偏差明细">偏差明细</button>
      <small class="matrix-row-label">计划</small>
      </div></td>${cells([...tender, ...plans], [['plan', '']], '计划')}</tr>
      <tr class="matrix-actual-row"><td><div class="matrix-project-line">
      <small class="matrix-project-status${deviations.length ? ' has-deviations' : ''}" title="${escape(breakdown || summary)}">${summary}</small>
      <small class="matrix-row-label">实际</small></div></td>${cells(actuals, [['actual', '']], '实际完成')}</tr></tbody>`;
    })
    .join('');
  return (
    heading('计划矩阵', '按月对照计划与实际。将鼠标移到节点上可查看当月明细。') +
    `<section class="panel">
   <form id="matrix-filter" class="filters matrix-filters">
   ${field('项目名称', input('query', 'search', matrixQuery, 'placeholder="输入项目名称"'))}
   ${field('地区部', `<select name="department">${option('', '所有地区部', matrixDepartment)}${options(departments, matrixDepartment)}</select>`)}
   ${field('定位月份', input('month', 'month', matrixMonth, 'required'))}
   <label class="check matrix-deviations"><input type="checkbox" name="onlyDeviations"${matrixOnlyDeviations ? ' checked' : ''}><span>仅看有偏差的项目</span></label>
   <div class="actions"><button class="button primary" type="submit">应用筛选</button>${action('回到当前月', 'matrix-today')}
   ${matrixProjectId || matrixQuery || matrixDepartment || matrixOnlyDeviations ? action('清除筛选', 'matrix-clear') : ''}</div></form>
   ${selectedProject ? `<div class="panel-body matrix-selection">当前项目：<strong>${escape(selectedProject.name)}</strong></div>` : ''}
   ${
     rows
       ? `<div class="table-wrap matrix-timeline" id="matrix-table" tabindex="0" role="region" aria-label="计划矩阵时间轴，可左右滚动或拖动"><table class="table matrix" style="--matrix-month-count:${months.length}"><thead><tr><th>项目与偏差概况</th>${months.map((m) => `<th data-matrix-month="${m}"${m === current ? ' class="today"' : ''}>${m}</th>`).join('')}</tr></thead>${rows}</table></div><div id="matrix-hover-detail" class="matrix-hover-detail" hidden></div>`
       : empty(
           projects.length || matrixProjectId ? '没有符合条件的项目' : '暂无计划或实际记录',
           projects.length || matrixProjectId ? '请调整或清除筛选条件。' : '新项目备案后可在矩阵中查看。'
         )
   }</section>`
  );
}
