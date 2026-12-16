import { vendorTotals } from './vendor-totals.mjs';
import { signingDepartments, businessCategories } from './catalog.mjs';
import { escape, projectLink, dashboardMoney, options, empty } from './ui-fields.mjs';

function results(data) {
  const {amounts, currency, vendors, projects, contracts, excluded} = data;
  const total = amounts.get(currency);
  const money = cents => dashboardMoney(cents / 100, currency);
  const tabs = ['人民币','美元','欧元'].map(c => `<button type="button" data-vendor-currency="${c}" aria-pressed="${c === currency}">
    <span>${c}签约额</span><strong>${dashboardMoney(amounts.get(c) / 100, c)}</strong></button>`).join('');
  const rows = vendors.map((v,i) => {
    const percent = total ? v.cents * 100 / total : 0;
    return `<details><summary>
      <span class="vendor-name">${i+1}. ${escape(v.name)}</span>
      <span>${v.projects.size} 个项目 · ${v.entries.length} 份合同</span>
      <span class="vendor-share"><i><b style="width:${percent}%"></b></i>${total ? percent.toFixed(1)+'%' : '—'}</span>
      <strong>${money(v.cents)}</strong></summary>
      ${v.entries.sort((a,b)=>String(b.contract.month).localeCompare(String(a.contract.month))).map(({project,contract,cents}) =>
        `<div class="vendor-detail">${projectLink(project)}<span>${escape(contract.title)}</span><span>${escape(contract.month)}</span><strong>${money(cents)}</strong></div>`
      ).join('')}</details>`;
  }).join('');
  return `<div class="vendor-tabs">${tabs}</div>
    <div class="vendor-info"><strong>${currency} · ${vendors.length} 家单位 · ${projects} 个项目 · ${contracts} 份合同</strong>
      <small>占比按筛选后同币种签约额计算，展开单位查看合同</small></div>
    ${excluded ? `<p class="notice-block">另有 ${excluded} 份合同信息不完整或无效，未计入统计。</p>` : ''}
    <div class="vendor-list">${rows || empty('当前筛选条件下暂无'+currency+'分包合同')}</div>`;
}

export function vendorPanel(projects, filters) {
  const data = vendorTotals(projects,filters);
  const select = (name,title,values) => `<select data-filter="${name}" aria-label="${title}"><option value="">${title}</option>${options(values,filters[name])}</select>`;
  return `<details class="panel section-gap vendor-panel" aria-label="分包单位签约额">
    <summary><h2>分包单位签约额</h2></summary>
    <p>按分包合同签约年月和原币统计，含已履约合同，不含样例项目和销售支持部。</p>
    <div class="vendor-filters">${select('year','全部签约年度',data.years)}${select('department','全部地区部',signingDepartments)}
    ${select('category','全部主业类别',businessCategories)}<input type="search" data-filter="query" aria-label="搜索分包单位" placeholder="搜索分包单位" value="${escape(filters.query)}">
    <button type="button" class="button" data-vendor-reset>重置</button></div>
    <div data-vendor-results>${results(data)}</div></details>`;
}

export function bindVendorPanel(panel, projects, filters) {
  const refresh = () => {
    panel.querySelector('[data-vendor-results]').innerHTML = results(vendorTotals(projects,filters));
  };
  panel.addEventListener('input', ({target}) => {
    if (!target.dataset.filter) return;
    filters[target.dataset.filter] = target.value;
    refresh();
  });
  panel.addEventListener('click', ({target}) => {
    const tab = target.closest('[data-vendor-currency]');
    if (tab) filters.currency = tab.dataset.vendorCurrency;
    else if (target.closest('[data-vendor-reset]')) {
      for (const key of Object.keys(filters)) delete filters[key];
      for (const control of panel.querySelectorAll('[data-filter]')) control.value = '';
    } else return;
    refresh();
  });
}
