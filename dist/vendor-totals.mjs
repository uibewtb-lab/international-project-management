import { currencies, isBusinessDepartment, isMonth } from './catalog.mjs';
import { normalizeName, subcontractList } from './project-state.mjs';

// Count signed subcontracts independently of the external contract and settlement.
export function vendorTotals(projects, filters = {}) {
  const groups = new Map();
  const years = new Set();
  const amounts = new Map(currencies.map(currency => [currency, 0]));
  const query = normalizeName(filters.query || '');
  let excluded = 0;
  for (const project of projects) {
    if (project.sample || !isBusinessDepartment(project.department)) continue;
    for (const contract of subcontractList(project)) {
      const month = String(contract.month || '');
      const year = month.slice(0, 4);
      const known = isMonth(month) || /^20\d\d$/.test(month);
      if (known) years.add(year);
      if (filters.department && project.department !== filters.department) continue;
      if (filters.category && project.businessCategory !== filters.category) continue;
      const name = String(contract.vendor || '').trim();
      const key = normalizeName(name);
      if (query && !key.includes(query)) continue;
      if (filters.year && known && filters.year !== year) continue;
      const cents = Math.round(contract.amount * 100);
      if (!known || !key || !amounts.has(contract.currency) || !Number.isFinite(contract.amount) ||
          contract.amount < 0 || !Number.isSafeInteger(cents)) {
        excluded++;
        continue;
      }
      const currency = contract.currency;
      amounts.set(currency, amounts.get(currency) + cents);
      if (!groups.has(currency)) groups.set(currency, new Map());
      const vendors = groups.get(currency);
      if (!vendors.has(key)) vendors.set(key, {name, cents:0, projects:new Set(), entries:[]});
      const vendor = vendors.get(key);
      vendor.cents += cents;
      vendor.projects.add(project.id);
      vendor.entries.push({project, contract, cents});
    }
  }
  const currency = amounts.has(filters.currency) ? filters.currency :
    ['人民币', ...currencies].find(c => groups.has(c)) || '人民币';
  const vendors = Array.from(groups.get(currency)?.values() ?? [])
    .sort((a,b) => b.cents - a.cents || a.name.localeCompare(b.name,'zh-CN'));
  const entries = vendors.flatMap(v => v.entries);
  return { years:[...years].sort().reverse(), amounts, currency, vendors, excluded,
    contracts:entries.length, projects:new Set(entries.map(e => e.project.id)).size };
}
