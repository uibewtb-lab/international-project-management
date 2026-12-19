import { contractSummary } from './ui-external.mjs';
import { vendorPanel } from './view-vendors.mjs';
import {
  nowMonth,
  listAlerts,
  currencies,
  nodeRecorded,
  signedTotals,
  trackingStage,
  annualSignedTotals,
  annualActualTotals
} from './model.mjs';
import { escape, dashboardMoney, badge, projectLink, empty } from './ui-fields.mjs';

export function renderOverview({
  projects,
  vendorFilters = {},
  signingDepartment,
  signingBusinessCategory,
  operatingMetric,
  operatingCurrency,
  operatingMetrics,
  signingCategoryOptions,
  signingDepartmentOptions,
  allSorted
}) {
  function overview() {
    const alerts = listAlerts(projects).filter((a) => a.active);
    const executing = projects.filter((p) => trackingStage(p) === '执行中').length;
    const { totals, signedUSD, pendingUSD } = signedTotals(projects);
    const projectRows = allSorted()
      .slice(0, 5)
      .map((p) => {
        if(p.external)return `<li><div>${projectLink(p)}<small>${contractSummary(p)}</small></div></li>`;
        const { amount, currency } = p.contract ?? {};
        const signingAmount =
          nodeRecorded(p, 'signed') && currencies.includes(currency) && Number.isFinite(amount) && amount >= 0
            ? dashboardMoney(amount, currency)
            : '';
        const info = [p.department, trackingStage(p), signingAmount].filter(Boolean).join(' · ');
        return `<li><div>${projectLink(p)}<small>${escape(info)}</small></div></li>`;
      })
      .join('');
    const alertRows = alerts
      .slice(0, 4)
      .map((a) => {
        const p = projects.find((p) => p.id === a.id);
        return `<li><div>${projectLink(p)}<small>${escape(a.topic)} · ${escape(a.detail)}</small></div>${badge(a.type, 'warn')}</li>`;
      })
      .join('');
    return `<div class="overview-cards"><section class="hero"><div class="hero-copy"><div class="hero-sub">${escape(nowMonth().replace('-', ' 年 '))} 月 · 项目驾驶舱</div><h1>国际项目动态管理</h1>
    <p>从备案、立项到合同履约，按计划跟踪每个项目的实际进展。</p>
    </div><div class="rings" aria-hidden="true"><i></i><i></i><i></i></div></section>
    <section class="metrics" aria-label="项目汇总">
    ${[
      ['在册项目', projects.length, '含备案未签约及已关闭项目'],
      ['执行中', executing, '含履约工作已完成但尚未关闭的项目'],
      ['活动告警', alerts.length, '进度与项目风险']
    ]
      .map(
        ([label, value, detail]) =>
          `<div class="metric"><span>${label}</span><strong>${value}</strong><small>${detail}</small></div>`
      )
      .join('')}
    </section>
    <section class="panel section-gap amount-panel" aria-label="合同金额">
      <div><h2>已签约合同总额（约合美元）</h2><strong>${dashboardMoney(signedUSD)}</strong><small>${pendingUSD ? '有 ' + pendingUSD + ' 个已签约项目待补美元金额' : '美元合同计原币，其他币种计已填折算金额'}</small></div>
      <div><h2>实际签约额</h2><div class="currency-totals">${currencies.map((currency) => `<div><small>${currency}</small><strong>${dashboardMoney(totals[currency], currency)}</strong></div>`).join('')}</div></div>
    </section>
    ${projects.some(p=>p.external)?'<section class="panel section-gap"><h2>在手合同与变更</h2>'+projects.filter(p=>p.external&&!p.nodes.close&&!p.nodes.terminate).map(p=>'<p>'+projectLink(p)+' · '+contractSummary(p)+'</p>').join('')+'</section>':''}
    ${annualOperatingData(projects)}
    ${vendorPanel(projects, vendorFilters)}
    <div class="split section-gap"><section class="panel dashboard-ledger"><div class="panel-head"><h2>项目台账</h2><a class="link-button" href="#projects">查看全部</a></div>
    ${projects.length ? `<ul class="list">${projectRows}</ul>` : empty('暂无项目')}
    </section>
    <section class="panel"><div class="panel-head"><h2>活动告警</h2><a class="link-button" href="#alerts">告警中心</a></div>
    ${alertRows ? `<ul class="list">${alertRows}</ul>` : empty('当前没有活动告警')}
    </section></div></div>`;
  }
  function annualOperatingData(records) {
    const metric = operatingMetrics[operatingMetric];
    const filtered = records.filter(
      (project) =>
        (!signingDepartment || project.department === signingDepartment) &&
        (!signingBusinessCategory || project.businessCategory === signingBusinessCategory)
    );
    const signed = operatingMetric === 'signed';
    const summarize = (projects) =>
      signed ? annualSignedTotals(projects) : annualActualTotals(projects, operatingMetric);
    const totals = summarize(records);
    const summary = signingDepartment || signingBusinessCategory ? summarize(filtered) : totals;
    const currency = signed
      ? '美元'
      : operatingCurrency ||
        currencies.find((label) => summary.years.some((row) => Object.hasOwn(row.totals, label))) ||
        '美元';
    const dashboardYears = (rows) =>
      signed ? rows : rows.map((row) => ({ ...row, amount: row.totals[currency] ?? 0 }));
    const { missingYear } = summary;
    const years = dashboardYears(summary.years);
    const range = dashboardYears(totals.years).map((entry) => entry.amount);
    const largest = Math.max(0, ...range.map(Math.abs));
    const divisor = largest >= 10000 ? 10000 : 1;
    const unit = (divisor === 1 ? '' : '万') + currency;
    const format = (value) => dashboardMoney(value, currency);
    const chartNumber = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const ideal = Math.max(1, largest / divisor) / 4;
    const magnitude = 10 ** Math.floor(Math.log10(ideal));
    const tick = [1, 2, 2.5, 5, 10].find((value) => value >= ideal / magnitude) * magnitude;
    const top = 46,
      bottom = 252,
      left = 112,
      right = 920;
    const positiveTicks = largest === 0 ? 4 : Math.ceil(Math.max(0, ...range) / divisor / tick);
    const negativeTicks = Math.ceil(-Math.min(0, ...range) / divisor / tick);
    const tickCount = positiveTicks + negativeTicks;
    const y = (value) => bottom - ((value / tick + negativeTicks) / tickCount) * (bottom - top);
    const baseline = y(0);
    const slot = (right - left) / Math.max(1, years.length);
    const width = Math.min(64, slot * 0.52);
    const points = years.map((entry, index) => ({
      ...entry,
      x: left + slot * (index + 0.5),
      y: y(entry.amount / divisor)
    }));
    const scales = Array.from({ length: tickCount + 1 }, (_, index) => {
      const amount = (index - negativeTicks) * tick,
        height = y(amount);
      return `<line class="signing-grid" x1="${left}" x2="${right}" y1="${height}" y2="${height}"/>
      <text class="signing-axis" x="${left - 12}" y="${height + 4}" text-anchor="end">${chartNumber.format(amount)}</text>`;
    }).join('');
    const countUnit = operatingMetric === 'receipts' ? ' 笔收汇' : ' 个项目';
    const labels = points.map(
      (entry) =>
        `${entry.year} 年 ${format(entry.amount)}${
          entry.pending ? '，' + entry.pending + countUnit + (signed ? '金额待补' : '待补金额或币种') : ''
        }`
    );
    const pending = years.reduce((count, entry) => count + entry.pending, 0);
    const notes = [
      pending ? `${pending}${countUnit}${signed ? '待补美元金额' : '待补金额或币种'}` : '',
      missingYear
        ? `${missingYear}${countUnit}缺${signed ? '签约' : operatingMetric === 'effective' ? '生效' : '收汇'}年份`
        : ''
    ].filter(Boolean);
    const metricTabs = Object.entries(operatingMetrics)
      .map(
        ([key, label]) =>
          `<button type="button" class="signing-tab" data-action="operating-metric" data-id="${key}"
      aria-pressed="${key === operatingMetric}">${label}</button>`
      )
      .join('');
    const currencyTabs = currencies
      .map(
        (label) =>
          `<button type="button" class="signing-tab" data-action="operating-currency" data-id="${label}"
      aria-pressed="${label === currency}">${label}</button>`
      )
      .join('');
    const tabs = signingDepartmentOptions
      .map(
        (department, index) =>
          `<button type="button" class="signing-tab" data-action="signing-department" data-id="${index}"
      aria-pressed="${department === signingDepartment}">${escape(department || '全部地区部')}</button>`
      )
      .join('');
    const categoryTabs = signingCategoryOptions
      .map(
        (category, index) =>
          `<button type="button" class="signing-tab" data-action="signing-business-category" data-id="${index}"
      aria-pressed="${category === signingBusinessCategory}">${escape(category || '全部主业类别')}</button>`
      )
      .join('');
    return `<section class="panel section-gap signing-panel" aria-labelledby="annual-signings-title">
    <div class="panel-head"><h2 id="annual-signings-title">年度经营数据</h2></div>
    <div class="signing-tabs" role="group" aria-label="经营指标">${metricTabs}</div>
    <div class="signing-tabs" role="group" aria-label="按地区部筛选${metric}">${tabs}</div>
    <div class="signing-tabs" role="group" aria-label="按项目主业类别筛选${metric}">${categoryTabs}</div>
    ${signed ? '' : `<div class="signing-tabs" role="group" aria-label="按币种筛选${metric}">${currencyTabs}</div>`}
    <div class="signing-chart" tabindex="0" aria-label="年度${metric}图表">
      <svg viewBox="0 0 940 300" role="img" aria-label="${escape([metric, currency, signingDepartment || '全部地区部', signingBusinessCategory || '全部主业类别', ...labels].join(' · '))}">
        <text class="signing-axis" x="${left}" y="19">${unit}</text>${scales}
        ${points.map((entry) => `<rect class="signing-bar" x="${entry.x - width / 2}" y="${Math.min(baseline, entry.y)}" width="${width}" height="${Math.abs(baseline - entry.y)}" rx="3"/>`).join('')}
        <polyline class="signing-line" points="${points.map((entry) => entry.x + ',' + entry.y).join(' ')}"/>
        ${points
          .map(
            (entry, index) => `<g class="signing-point">
          <title>${escape(labels[index])}</title>
          <rect x="${entry.x - slot / 2}" y="${top - 12}" width="${slot}" height="${bottom - top + 49}" fill="transparent"/>
          <circle cx="${entry.x}" cy="${entry.y}" r="4.5"/>
          <text class="signing-value" x="${entry.x}" y="${entry.y - 12}" text-anchor="middle">${chartNumber.format(entry.amount / divisor)} ${unit}</text>
          <text class="signing-axis" x="${entry.x}" y="${bottom + 27}" text-anchor="middle">${entry.year}</text>
        </g>`
          )
          .join('')}
      </svg>
    </div>
    ${operatingMetric === 'effective' ? '<p class="signing-note">按实际生效月份计入，撤销金额在撤销月份扣减。</p>' : ''}
    ${notes.length ? `<p class="signing-note">未计入图表 · ${notes.join('、')}</p>` : ''}
  </section>`;
  }
  return overview();
}
