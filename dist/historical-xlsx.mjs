import { signingOrigin, adjustmentRows } from './finance.mjs';
import { projectFollowUp } from './follow-up.mjs';
import {
  validateFinancialAdjustments,
  nodeNames,
  chain,
  teamKeys,
  hasProjectTeams,
  isDate,
  isMonth,
  nodeRecorded,
  normalizeHistoricalFurthest,
  workFinished,
  trackingStage,
  optionalExecutionNodes,
  optionalExecutionState,
  pending,
  nextStep,
  signedAmountUSD,
  effectiveProjectPlan,
  batchDeliveryNodes,
  deliveryPlanRows,
  plannedDeliveryRow,
  receiptProgress,
  formatEffectivenessEvents
} from './model.mjs';
import { historyApplicableNodes, validateHistorical, historyRosterKeys, historyRosterLabels, historyMarketingNodes } from './history.mjs';

const MAX_FILE = 12 * 1024 * 1024,
  MAX_PART = 8 * 1024 * 1024,
  MAX_ROWS = 3000;
const decoder = new TextDecoder(),
  encoder = new TextEncoder();
const tags = (element, name) => Array.from(element.getElementsByTagNameNS('*', name));
const attr = (element, name) => element?.getAttribute(name) ?? '';
const clean = (value) => String(value ?? '').trim();
const norm = (value) => clean(value).normalize('NFKC').replaceAll('(原币)', '').replace(/\s+/g, '').replace(/\*$/, '');
async function openWorkbook(file) {
  if (!file.name.toLowerCase().endsWith('.xlsx')) throw Error('请选择 .xlsx 文件。');
  if (file.size > MAX_FILE) throw Error('文件超过 12 MB，请分批导入。');
  const buffer = await file.arrayBuffer(),
    bytes = new Uint8Array(buffer),
    view = new DataView(buffer);
  let end = bytes.length - 22;
  const lower = Math.max(0, bytes.length - 65557);
  while (
    end >= lower &&
    !(view.getUint32(end, true) === 0x06054b50 && end + 22 + view.getUint16(end + 20, true) === bytes.length)
  )
    end--;
  if (end < lower || view.getUint16(end + 4, true) || view.getUint16(end + 6, true))
    throw Error('无法读取工作簿，请重新另存为 .xlsx。');
  let cursor = view.getUint32(end + 16, true);
  const count = view.getUint16(end + 10, true),
    entries = new Map();
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || view.getUint32(cursor, true) !== 0x02014b50) throw Error('工作簿压缩目录无效。');
    const length = view.getUint16(cursor + 28, true);
    const path = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + length));
    entries.set(path, {
      directory: cursor,
      flags: view.getUint16(cursor + 8, true),
      method: view.getUint16(cursor + 10, true),
      size: view.getUint32(cursor + 24, true),
      compressed: view.getUint32(cursor + 20, true),
      offset: view.getUint32(cursor + 42, true)
    });
    cursor += 46 + length + view.getUint16(cursor + 30, true) + view.getUint16(cursor + 32, true);
  }
  async function readText(path, optional = false) {
    const entry = entries.get(path);
    if (!entry && optional) return null;
    if (!entry || entry.size > MAX_PART || entry.flags & 1 || ![0, 8].includes(entry.method))
      throw Error('工作簿缺少可读取的内容，或文件已加密。');
    const { offset } = entry;
    if (offset + 30 > end || view.getUint32(offset, true) !== 0x04034b50) throw Error('工作簿数据无效。');
    const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
    if (start + entry.compressed > end) throw Error('工作簿内容不完整。');
    let data = bytes.subarray(start, start + entry.compressed);
    if (entry.method === 8) {
      if (typeof DecompressionStream === 'undefined')
        throw Error('当前浏览器无法读取 Excel 压缩格式，请使用较新的浏览器。');
      const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      const chunks = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > entry.size || size > MAX_PART) {
          await reader.cancel();
          throw Error('工作簿内容过大。');
        }
        chunks.push(value);
      }
      data = new Uint8Array(await new Blob(chunks).arrayBuffer());
    }
    if (data.length !== entry.size) throw Error('工作簿内容不完整。');
    return decoder.decode(data);
  }
  async function read(path, optional = false) {
    const source = await readText(path, optional);
    if (source === null) return null;
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    if (doc.querySelector('parsererror')) throw Error('工作簿内容格式有误。');
    return doc;
  }
  const directoryOffset = view.getUint32(end + 16, true);
  return {
    read,
    readText,
    replace: (path, data) => replaceWorkbookPart(bytes, entries, directoryOffset, end, path, data)
  };
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function replaceWorkbookPart(bytes, entries, directoryOffset, end, path, data) {
  const replacement = entries.get(path);
  const source = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const directory = bytes.slice(directoryOffset, end);
  const index = new DataView(directory.buffer);
  const footer = bytes.slice(end);
  const parts = [];
  let offset = 0;
  const checksum = crc32(data);
  const ordered = [...entries.values()].sort((a, b) => a.offset - b.offset);
  for (const [i, entry] of ordered.entries()) {
    const central = entry.directory - directoryOffset;
    index.setUint32(central + 42, offset, true);
    if (entry === replacement) {
      const start =
        entry.offset + 30 + source.getUint16(entry.offset + 26, true) + source.getUint16(entry.offset + 28, true);
      const header = bytes.slice(entry.offset, start);
      const local = new DataView(header.buffer);
      const flags = entry.flags & ~8;
      local.setUint16(6, flags, true);
      local.setUint16(8, 0, true);
      local.setUint32(14, checksum, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      index.setUint16(central + 8, flags, true);
      index.setUint16(central + 10, 0, true);
      index.setUint32(central + 16, checksum, true);
      index.setUint32(central + 20, data.length, true);
      index.setUint32(central + 24, data.length, true);
      parts.push(header, data);
      offset += header.length + data.length;
    } else {
      const unchanged = bytes.subarray(entry.offset, ordered[i + 1]?.offset ?? directoryOffset);
      parts.push(unchanged);
      offset += unchanged.length;
    }
  }
  new DataView(footer.buffer).setUint32(16, offset, true);
  return new Blob([...parts, directory, footer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
}
function cellText(cell, strings) {
  const type = attr(cell, 't'),
    value = tags(cell, 'v')[0]?.textContent ?? '';
  if (type === 's') return strings[Number(value)] ?? '';
  if (type === 'inlineStr')
    return tags(cell, 't')
      .map((node) => node.textContent)
      .join('');
  return value;
}
function excelDate(value, day, mac) {
  if (!value || (!day && /^20\d{2}$/.test(value))) return value;
  if (/^\d{4,6}(?:\.\d+)?$/.test(value)) {
    const start = mac ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
    return new Date(start + Math.floor(Number(value)) * 86400000).toISOString().slice(0, day ? 10 : 7);
  }
  return !day && isDate(value) ? value.slice(0, 7) : value;
}
const financialFields = {
  estimateAmount: ['概算对外签约金额'],
  estimateCurrency: ['概算币种'],
  estimateRate: ['概算毛利率（%）'],
  budgetRate: ['预算毛利率（%）']
};
export const supplementalHistoryColumns = {
  estimateUsd: '概算折合美元金额',
  budgetAmount: '预算金额',
  budgetCurrency: '预算币种',
  budgetUsd: '预算折合美元金额',
  approvalAmount: '立项预计签约金额',
  approvalCurrency: '立项预计签约币种',
  approvalUsd: '立项预计签约折合美元金额',
  effectivePlanMonth: '计划生效年月',
  effectivePlanAmount: '计划生效金额',
  effectivePlanCurrency: '计划生效币种',
  effectiveActualAmount: '实际生效金额',
  effectiveActualCurrency: '实际生效币种',
  milestonePlans: '其他节点计划'
};
const planColumns = {
  training: '培训计划（分批）',
  factory: nodeNames.factoryAcceptance + '计划（分批）',
  shipments: '发货计划（分批）',
  receipts: '收汇计划（分期）',
  provisional: nodeNames.acceptance + '计划（分批）',
  finalAcceptance: nodeNames.finalAcceptance + '计划（分批）'
};
const actualColumns = {
  ...Object.fromEntries(
    Object.entries(batchDeliveryNodes).map(([kind, key]) => [kind, '实际' + nodeNames[key] + '（分批）'])
  ),
  receipts: '实际收汇（分期）'
};
const scheduleFields = (prefix, columns) =>
  Object.fromEntries(Object.entries(columns).map(([kind, title]) => [prefix + kind, [title]]));
const rosterColumns = Object.fromEntries(
  Object.entries(historyRosterLabels).map(([key, label]) => ['roster-' + key, [label]])
);
const adjustmentColumns = Object.fromEntries(
  ['estimate', 'budget'].flatMap((key) =>
    Object.entries({ month: 'OA年月', amount: '金额', currency: '币种', profitRate: '毛利率（%）' }).map(
      ([field, label]) => [key + 'Adjustment-' + field, [nodeNames[key] + '调整' + label]]
    )
  )
);
const fields = {
  ...adjustmentColumns,
  ...rosterColumns,
  signingOrigin: ['首次录入入口代码'],
  'estimateAdjustment-usd': ['概算调整折合美元金额'],
  revisions: ['对外合同修订明细'],
  effectiveActualUsd: ['实际生效折合美元金额'],
  effectiveEvents: ['生效与撤销明细'],
  closureNote: ['合同叫停或终止原因'],
  ...financialFields,
  ...Object.fromEntries(Object.entries(supplementalHistoryColumns).map(([key, label]) => [key, [label]])),
  ...scheduleFields('planSchedule-', planColumns),
  ...scheduleFields('actualSchedule-', actualColumns),
  name: ['项目名称'],
  department: ['地区部'],
  country: ['国别'],
  owner: ['业主/客户', '业主'],
  businessCategory: ['项目主业类别', '项目主页类别'],
  level: ['项目级别'],
  kind: ['录入时项目阶段', '补录时项目阶段', '历史分类'],
  executionKnown: ['执行实况'],
  furthest: ['当前最远已达节点'],
  oaReference: ['OA备案编号', '备案编号'],
  actual: ['实际签约金额(元)', '实际签约金额'],
  currency: ['签约币种', '实际签约币种'],
  usd: ['约合美元金额(元,手填)', '约合美元金额'],
  manager: ['项目负责人/项目经理'],
  blocker: ['当前卡点/风险'],
  next: ['下一待办节点'],
  nextDate: ['下一节点计划完成日期'],
  baseline: ['基线完整度'],
  note: ['备注']
};
const nodesByLabel = new Map(
  [...chain, ...optionalExecutionNodes, ...Object.values(batchDeliveryNodes)].map((key) => [
    norm(nodeNames[key]),
    key
  ])
);
for (const [label, key] of Object.entries({
  对外合同: 'signed',
  签约: 'signed',
  国内合同: 'domestic',
  '营销项目关闭(转执行)': 'transfer',
  '营销项目关闭(终止)': 'terminate',
  履约项目关闭: 'close',
  项目备案: 'filed',
  厂验: 'factoryAcceptance',
  '工厂验收（FAT）': 'factoryAcceptance'
}))
  nodesByLabel.set(norm(label), key);
for (const key of Object.values(batchDeliveryNodes))
  nodesByLabel.set(norm(nodeNames[key] + '整项完成年月或年份'), key);
const required = ['name', 'department', 'country', 'level', 'kind', 'furthest'];

async function historicalSheet(file) {
  const archive = await openWorkbook(file);
  const xml = archive.read;
  const [workbook, relations, shared] = await Promise.all([
    xml('xl/workbook.xml'),
    xml('xl/_rels/workbook.xml.rels'),
    xml('xl/sharedStrings.xml', true)
  ]);
  const sheet = tags(workbook, 'sheet').find((node) => ['项目导入', '历史项目导入'].includes(attr(node, 'name')));
  const id = sheet && Array.from(sheet.attributes).find((a) => a.localName === 'id' && a.prefix)?.value;
  const relation = id && tags(relations, 'Relationship').find((node) => attr(node, 'Id') === id);
  if (!relation || attr(relation, 'TargetMode') === 'External')
    throw Error('找不到「项目导入」工作表，请使用页面模板。');
  const path = new URL(attr(relation, 'Target'), 'https://template.invalid/xl/workbook.xml');
  if (path.origin !== 'https://template.invalid' || !path.pathname.startsWith('/xl/worksheets/'))
    throw Error('工作表路径无法识别。');
  const doc = await xml(path.pathname.slice(1));
  const strings = shared
    ? tags(shared, 'si').map((node) =>
        tags(node, 't')
          .map((value) => value.textContent)
          .join('')
      )
    : [];
  const mac = ['true', '1'].includes(attr(tags(workbook, 'workbookPr')[0], 'date1904'));
  const rows = tags(doc, 'row');
  const cells = (row) => new Map(tags(row, 'c').map((c) => [attr(c, 'r').replace(/[0-9]/g, ''), c]));
  const header = rows.find((row) =>
    Array.from(cells(row).values()).some((c) => norm(cellText(c, strings)) === '当前最远已达节点')
  );
  if (!header) throw Error('找不到模板表头，请保留原表列名。');
  const columns = new Map(Array.from(cells(header), ([col, c]) => [norm(cellText(c, strings)), col]));
  const fixed = Object.fromEntries(
    Object.entries(fields).map(([key, labels]) => [key, labels.map((name) => columns.get(norm(name))).find(Boolean)])
  );
  const financialKeys = Object.keys(financialFields);
  const hasFinancials = financialKeys.some((key) => fixed[key]);
  const requiredFields = hasFinancials ? [...required, ...financialKeys] : required;
  const absent = requiredFields.filter((key) => !fixed[key]);
  if (absent.length) throw Error('缺少模板表头：' + absent.map((key) => fields[key][0]).join('、'));
  const extraKeys = Object.keys(supplementalHistoryColumns);
  const hasSupplement = extraKeys.some((key) => fixed[key]);
  if (hasSupplement) {
    const missing = extraKeys.filter((key) => !fixed[key]);
    if (missing.length)
      throw Error('缺少新版模板表头：' + missing.map((key) => supplementalHistoryColumns[key]).join('、'));
  }
  const nodeCols = Object.fromEntries(
    Array.from(columns)
      .filter(([name]) => nodesByLabel.has(name) && nodesByLabel.get(name) !== 'domestic')
      .map(([name, col]) => [nodesByLabel.get(name), col])
  );
  return {
    archive,
    path: path.pathname.slice(1),
    rows,
    header,
    cells,
    strings,
    fixed,
    nodeCols,
    mac,
    hasFinancials,
    hasSupplement
  };
}

function percentageCellStyles(styles) {
  if (!styles) return new Set();
  const formats = new Set(['9', '10']);
  for (const format of tags(styles, 'numFmt')) {
    if (
      attr(format, 'formatCode')
        .replace(/"[^"]*"|\\./g, '')
        .includes('%')
    )
      formats.add(attr(format, 'numFmtId'));
  }
  const definitions = tags(styles, 'cellXfs')[0];
  return new Set(
    (definitions ? tags(definitions, 'xf') : []).flatMap((xf, index) =>
      formats.has(attr(xf, 'numFmtId')) ? [String(index)] : []
    )
  );
}
const planReferencePattern = /\s*[|｜]\s*关联计划\s*[|｜]\s*(.*)\s*[|｜]\s*(20[0-9]{2}-[01][0-9])$/;
const receiptMoneyPattern = /\s*[|｜]\s*金额\s*[|｜]([^|｜]*)[|｜]([^|｜]*)$/;
const receiptDetailPrefix = '收汇明细 | ';
const receiptSettingsPrefix = '收汇计划设置 | ';
function readReceiptDetail(json) {
  try {
    const record = JSON.parse(json);
    const { id, name, month, ratio, amount, currency, terms, basisLabel, basisAmount, allocations } = record;
    if (![id, name, month, currency].every((value) => typeof value === 'string')) throw Error();
    return {
      id,
      name,
      month,
      ratio,
      amount,
      currency,
      terms: typeof terms === 'string' ? terms : '',
      basisLabel: typeof basisLabel === 'string' ? basisLabel : '',
      basisAmount,
      allocations: Array.isArray(allocations) ? allocations.map(({ planId, amount, credit }) => ({ planId, amount, ...(credit != null ? {credit} : {}) })) : [],
      ...(record.usd != null ? {usd:record.usd} : {}),
      managed: record.managed !== false
    };
  } catch {
    return { name: '收汇明细格式无效', ratio: '', month: '', managed: true };
  }
}
function readReceiptSettings(text) {
  const line = text.split(/\r?\n/).find((entry) => entry.startsWith(receiptSettingsPrefix));
  if (!line) return {};
  try {
    const { confirmed, changes } = JSON.parse(line.slice(receiptSettingsPrefix.length));
    const validChange = (entry) =>
      entry &&
      typeof entry.id === 'string' &&
      isMonth(entry.month) &&
      typeof entry.reason === 'string' &&
      [entry.before, entry.after].every(
        (rows) => Array.isArray(rows) && rows.every((row) => row && typeof row.name === 'string')
      );
    if (typeof confirmed !== 'boolean' || !Array.isArray(changes) || !changes.every(validChange)) throw Error();
    return { receiptPlanSettings: { confirmed }, receiptPlanChanges: changes };
  } catch {
    return { receiptPlanSettings: { invalid: true } };
  }
}

const trainingBatchPrefix = '培训批次 | ';
function readTrainingBatch(line) {
  try {
    const { id, name, month, venue, planId } = JSON.parse(line.slice(trainingBatchPrefix.length));
    if (
      ![id, name, month].every((value) => typeof value === 'string') ||
      (venue != null && typeof venue !== 'string') ||
      (planId != null && typeof planId !== 'string')
    )
      throw Error();
    return { id, name, month, venue, planId };
  } catch {
    return { name: '培训批次格式无效', month: '' };
  }
}
function readReceiptInput(line, actual) {
  const parts = line.split(/[|｜]/).map(clean);
  if (parts.length < 5 || parts.length > (actual ? 7 : 9)) return { name: line, month: '', managed: true };
  const [, name, amount, currency, month, detail = '', basisLabel = '', basisAmount = '', ratio = ''] = parts;
  if (actual) {
    const allocations = detail
      ? detail.split('、').map((part) => {
          const [planName, amount] = part.split(/[=＝]/).map(clean);
          return { planName, amount };
        })
      : [];
    return { name, amount, currency, month, allocations, managed: true, usd: parts[6] };
  }
  return {
    name,
    amount,
    currency,
    month,
    terms: detail,
    basisLabel,
    basisAmount,
    ratio: ratio.replace(/[%％]$/, ''),
    managed: true
  };
}
function readSchedule(value, kind, actual) {
  const receipt = kind === 'receipts';
  return value
    .split(/\r?\n/)
    .map(clean)
    .filter((line) => line && !(receipt && line.startsWith(receiptSettingsPrefix)))
    .map((line) => {
      if (kind === 'training' && line.startsWith(trainingBatchPrefix)) return readTrainingBatch(line);
      if (kind === 'training') {
        const [venue, name, month, ...extra] = line.split(/[|｜]/).map(clean);
        return extra.length || !month ? { name: line, month: '' } : { venue, name, month };
      }
      if (receipt && new RegExp('^' + (actual ? '到账' : '应收') + '\\s*[|｜]').test(line))
        return readReceiptInput(line, actual);

      if (receipt && line.startsWith(receiptDetailPrefix))
        return readReceiptDetail(line.slice(receiptDetailPrefix.length));
      const reference = actual ? line.match(planReferencePattern) : null;
      const entry = reference ? line.slice(0, reference.index) : line;
      const pattern = receipt ? /^(.*)[|｜]([^|｜]*)[|｜]([^|｜]*)$/ : /^(.*)[|｜]([^|｜]*)$/;
      const money = receipt ? entry.match(receiptMoneyPattern) : null;
      const fields = (money ? entry.slice(0, money.index) : entry).match(pattern);
      if (!fields) return { name: line, month: '', ratio: '' };
      return {
        name: clean(fields[1]),
        month: clean(fields.at(-1)),
        ratio: receipt ? clean(fields[2]).replace(/[%％]$/, '') : '',
        ...(money ? { amount: clean(money[1]), currency: clean(money[2]) } : {}),
        ...(reference ? { planReference: [clean(reference[1]), reference[2]] } : {})
      };
    });
}
function writeSchedule(rows, kind, project) {
  return rows
    .map((row) => {
      if (kind === 'training') return trainingBatchPrefix + JSON.stringify(row);
      if (kind === 'receipts' && (row.managed || row.usd != null)) return receiptDetailPrefix + JSON.stringify({...row,managed:!!row.managed});
      const plan = project && row.planId ? plannedDeliveryRow(project, kind, row) : undefined;
      const matching = plan && plannedDeliveryRow(project, kind, { name: row.name });
      const reference = plan && matching?.id !== plan.id ? ['关联计划', plan.name, plan.month] : [];
      const money =
        kind === 'receipts' && (Number.isFinite(row.amount) || row.currency)
          ? ['金额', row.amount ?? '', row.currency ?? '']
          : [];
      return [row.name, ...(kind === 'receipts' ? [row.ratio] : []), row.month, ...money, ...reference].join(' | ');
    })
    .join('\n');
}
function workbookSchedules(values, prefix, columns) {
  return Object.fromEntries(
    Object.keys(columns)
      .filter((kind) => values[prefix + kind])
      .map((kind) => [kind, readSchedule(values[prefix + kind], kind, prefix === 'actualSchedule-')])
  );
}
function importedMilestonePlans(value) {
  return value
    .split(/\r?\n/)
    .map(clean)
    .filter(Boolean)
    .map((line) => {
      const [label, month, ...extra] = line.split(/[|｜]/).map(clean);
      return { key: extra.length ? undefined : nodesByLabel.get(norm(label)), month, label };
    })
    .filter((row) => row.key !== 'domestic');
}
function readRoster(value) {
  return value
    .split(/\r?\n/)
    .map(clean)
    .filter(Boolean)
    .map((line) => {
      const parts = line.match(/^((?:\\.|[^\\|｜])*)[|｜](.*)$/u);
      const unpack = (text) => clean(text).replace(/\\([\\|｜])/gu, '$1');
      return parts ? { name: unpack(parts[1]), role: unpack(parts[2]) } : { name: line, role: '' };
    });
}
function rosterMembers(p, key) {
  if (key === 'marketing') return p.reviews?.approved?.marketingMembers;
  if (key === 'execution') return p.reviews?.transfer?.executionMembers;
  return p.teams?.[key]?.members;
}
function writeRoster(members = []) {
  const pack = (text) => String(text ?? '').replace(/[\\|｜]/gu, '\\$&');
  return members.map(({ name, role }) => pack(name) + ' | ' + pack(role)).join('\n');
}
// Read the untrimmed cell so a blank first or last line still occupies its own revision.
function estimateUsdLines(raw) {
  if (!raw.trim()) return [];
  if (!raw.trim().startsWith('[')) return raw.split(/\r\n?|\n/).map(clean);
  try {
    const values = JSON.parse(raw);
    if (Array.isArray(values)) return values;
  } catch {
    // Surface a row error instead of aborting the whole workbook.
  }
  return null;
}

export async function readHistoricalWorkbook(file) {
  const { archive, rows, header, cells, strings, fixed, nodeCols, mac, hasFinancials, hasSupplement } =
    await historicalSheet(file);
  const percentStyles = hasFinancials ? percentageCellStyles(await archive.read('xl/styles.xml', true)) : new Set();
  const businessCols = [...Object.values(fixed), ...Object.values(nodeCols)];
  const result = [];
  for (const row of rows.slice(rows.indexOf(header) + 1)) {
    const entries = cells(row);
    const get = (col) => (entries.has(col) ? clean(cellText(entries.get(col), strings)) : '');
    const values = Object.fromEntries(Object.entries(fixed).map(([key, col]) => [key, get(col)]));
    if (hasFinancials) {
      for (const key of [
        'estimateRate',
        'budgetRate',
        'estimateAdjustment-profitRate',
        'budgetAdjustment-profitRate'
      ].filter((key) => Object.hasOwn(values, key))) {
        const cell = entries.get(fixed[key]);
        const value = values[key].normalize('NFKC');
        if (/^[-+]?\d+(?:\.\d+)?%$/.test(value)) values[key] = value.slice(0, -1);
        else if (
          value !== '' &&
          Number.isFinite(Number(value)) &&
          percentStyles.has(attr(cell, 's')) &&
          ['', 'n'].includes(attr(cell, 't'))
        )
          values[key] = String(Number((Number(value) * 100).toPrecision(15)));
      }
    }
    const dates = Object.fromEntries(
      Object.entries(nodeCols)
        .map(([key, col]) => [key, get(col)])
        .filter(([, value]) => value)
    );
    const formulas = businessCols.filter((col) => entries.has(col) && tags(entries.get(col), 'f').length);
    if (!Object.values(values).some(Boolean) && !Object.keys(dates).length && !formulas.length) continue;
    if (result.length >= MAX_ROWS) throw Error('每批最多 3,000 行，请拆成几个文件。');
    const nodes = {},
      teams = {},
      optionalExecution = {};
    for (const [key, value] of Object.entries(dates)) {
      if (teamKeys.includes(key) && value === '不成立') teams[key] = { status: 'skipped', reason: values.note };
      else if (optionalExecutionNodes.includes(key) && ['适用', '不适用'].includes(value)) {
        optionalExecution[key] = value === '适用' ? 'applicable' : 'notApplicable';
      } else nodes[key] = excelDate(value, false, mac);
    }
    const kind = values.kind.match(/^[ABCW](?=\s|[-－—]|$)/i)?.[0].toUpperCase() ?? values.kind;
    const furthest =
      norm(values.furthest) === '投标完成'
        ? normalizeHistoricalFurthest('bid', nodes, values.level)
        : (nodesByLabel.get(norm(values.furthest)) ?? '');
    const next = norm(values.next) === '投标完成' ? '' : (nodesByLabel.get(norm(values.next)) ?? values.next);
    const nextDate = norm(values.next) === '投标完成' ? '' : excelDate(values.nextDate, true, mac);
    const financials = hasFinancials
      ? {
          estimate: {
            contractAmount: values.estimateAmount,
            contractCurrency: values.estimateCurrency,
            profitRate: values.estimateRate,
            ...(hasSupplement ? { contractAmountUsd: values.estimateUsd } : {})
          },
          budget: {
            profitRate: values.budgetRate,
            ...(hasSupplement
              ? {
                  contractAmount: values.budgetAmount,
                  contractCurrency: values.budgetCurrency,
                  contractAmountUsd: values.budgetUsd
                }
              : {})
          }
        }
      : undefined;
    const supplemental = hasSupplement
      ? {
          approval: {
            contractAmount: values.approvalAmount,
            contractCurrency: values.approvalCurrency,
            contractAmountUsd: values.approvalUsd
          },
          effectivePlan: {
            month: excelDate(values.effectivePlanMonth, false, mac),
            amount: values.effectivePlanAmount,
            currency: values.effectivePlanCurrency
          },
          effectiveActual: { amount: values.effectiveActualAmount, currency: values.effectiveActualCurrency, usd: values.effectiveActualUsd },
          plans: importedMilestonePlans(values.milestonePlans)
        }
      : undefined;
    const deliveryPlan = workbookSchedules(values, 'planSchedule-', planColumns);
    const deliveryActuals = workbookSchedules(values, 'actualSchedule-', actualColumns);
    const rosters = Object.keys(historyRosterLabels).flatMap((key) => {
      const cell = values['roster-' + key];
      return cell ? [[key, readRoster(cell)]] : [];
    });
    const usdCell = entries.get(fixed['estimateAdjustment-usd']);
    const amounts = estimateUsdLines(usdCell ? cellText(usdCell, strings) : '');
    let adjustmentError = '';
    const adjustments = Object.fromEntries(
      ['estimate', 'budget'].flatMap((key) => {
        const record = Object.fromEntries(
          ['month', 'amount', 'currency', 'profitRate'].map((field) => [
            field,
            values[key + 'Adjustment-' + field] ?? ''
          ])
        );
        const columns = Object.entries(record).map(([name, cell]) => [name, cell.split(/\r?\n/).map(clean)]);
        const count = Object.values(record).some(Boolean) ? Math.max(...columns.map(([, lines]) => lines.length)) : 0;
        if (key === 'estimate') {
          if (!amounts || amounts.some(value => value != null &&
            (typeof value === 'string' ? !/^(?:\d+(?:\.\d*)?|\.\d+)?$/.test(value.trim()) :
              typeof value !== 'number' || !Number.isFinite(value) || value < 0))) {
            adjustmentError = '概算调整折合美元金额无效。';
          } else if (amounts.length && amounts.length !== count) {
            adjustmentError = '概算调整折合美元金额行数与调整次数不一致，请逐行核对，缺值保留空行。';
          }
        }
        if (!count) return [];
        const revisions = Array.from({length: count}, (_, i) => {
          const row = Object.fromEntries(columns.map(([name, lines]) => [name, lines[i] ?? '']));
          if (key === 'estimate' && !adjustmentError && amounts.length) row.usd = amounts[i] ?? '';
          row.month = excelDate(row.month, false, mac);
          row.profitRate = row.profitRate.replace(/[%％]$/, '');
          return row;
        });
        return [[key, revisions]];
      })
    );
    result.push({
      row: Number(attr(row, 'r')),
      formulas,
      adjustmentError,
      draft: {
        ...values,
        adjustments,
        ...readReceiptSettings(values['planSchedule-receipts'] ?? ''),
        rosters: Object.fromEntries(rosters),
        financials,
        supplemental,
        deliveryPlan,
        deliveryActuals,
        id: crypto.randomUUID(),
        kind,
        teams,
        nodes,
        optionalExecution,
        furthest: normalizeHistoricalFurthest(furthest, nodes, values.level),
        next: next === 'domestic' ? '' : next,
        nextDate: next === 'domestic' ? '' : nextDate,
        expectedMonths: {}
      }
    });
  }
  return result;
}

const xmlText = (value) =>
  String(value)
    .replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
const templateNodeLabel = (key) =>
  ({
    signed: '对外合同',
    transfer: '营销项目关闭（转执行）',
    terminate: '营销项目关闭（终止）',
    close: '履约项目关闭'
  })[key] ?? nodeNames[key];

function exportProjectCells(p, fixed, nodeCols) {
  const followUp = projectFollowUp(p);
  const history = p.history ?? p.intakeNotes ?? {};
  const signed = nodeRecorded(p, 'signed');
  const closed = p.nodes.terminate || p.nodes.close || ['terminate', 'close'].includes(history.furthest);
  const prior = normalizeHistoricalFurthest(history.furthest, p.nodes, p.level);
  const furthest = p.nodes.terminate
    ? 'terminate'
    : (historyApplicableNodes(p.level)
        .reverse()
        .find(
          (key) =>
            nodeCols[key] && (p.nodes[key] || prior === key)
        ) ?? (signed ? 'signed' : 'filed'));
  const steps = pending(p);
  const upcoming = nextStep(p);
  const next = [
    steps.find((key) => nodeNames[key] === upcoming),
    history.next,
    ...steps.filter((key) => p.plan[key])
  ].find((key) => key && nodeCols[key] && steps.includes(key));
  const nextDate = next && (p.plan[next] ?? (history.next === next ? history.nextDate : ''));
  const reasons = hasProjectTeams(p.level)
    ? teamKeys.flatMap((key) => {
        const team = p.teams?.[key];
        return team?.status === 'skipped' && team.reason ? [team.reason] : [];
      })
    : [];
  const plan = effectiveProjectPlan(p);
  const eligibleRosters = historyRosterKeys(
    p.level,
    furthest,
    historyMarketingNodes.findLast((key) => p.nodes[key]),
    teamKeys.filter((key) => p.teams?.[key]?.status === 'skipped')
  );
  const values = {
    ...Object.fromEntries(
      Object.entries(p.financialAdjustments ?? {}).flatMap(([key, record]) =>
        ['month', 'amount', 'currency', 'profitRate'].map(field => [
          key + 'Adjustment-' + field,
          record.earlier?.length ? adjustmentRows(record).map(row => row[field]).join('\n') : record[field]
        ])
      )
    ),
    ...Object.fromEntries(
      eligibleRosters.map((key) => [
        'roster-' + key,
        writeRoster(rosterMembers(p, key))
      ])
    ),
    approvalAmount: p.reviews?.approved?.expectedAmount,
    approvalCurrency: p.reviews?.approved?.expectedCurrency,
    approvalUsd: p.reviews?.approved?.expectedAmountUsd,
    estimateUsd: p.reviews?.estimate?.contractAmountUsd,
    budgetAmount: p.reviews?.budget?.contractAmount,
    budgetCurrency: p.reviews?.budget?.contractCurrency,
    budgetUsd: p.reviews?.budget?.contractAmountUsd,
    effectivePlanMonth: plan.effective,
    effectivePlanAmount: p.effectivePlanMoney?.amount,
    effectivePlanCurrency: p.effectivePlanMoney?.currency,
    closureNote: p.reviews?.[p.nodes.terminate ? 'terminate' : 'close']?.closureNote,
    signingOrigin: signingOrigin(p),
    'estimateAdjustment-usd': JSON.stringify(adjustmentRows(p.financialAdjustments?.estimate).map(r=>r.usd ?? null)),
    revisions: p.contractRevisions?.length ? JSON.stringify(p.contractRevisions) : '',
    effectiveEvents: formatEffectivenessEvents(p.effectiveEvents ?? []),
    effectiveActualUsd: p.effectiveActualMoney?.usd,
    effectiveActualAmount: p.effectiveActualMoney?.amount,
    effectiveActualCurrency: p.effectiveActualMoney?.currency,
    milestonePlans: Object.entries(plan)
      .filter(
        ([key, month]) =>
          nodeCols[key] &&
          key !== 'effective' &&
          (!Object.values(batchDeliveryNodes).includes(key) ||
            (key === 'factoryAcceptance' && !fixed['planSchedule-factory']) ||
            (key === 'training' && !fixed['planSchedule-training'])) &&
          isMonth(month)
      )
      .map(([key, month]) => templateNodeLabel(key) + ' | ' + month)
      .join('\n'),
    ...Object.fromEntries(
      Object.keys(planColumns).map((kind) => [
        'planSchedule-' + kind,
        [
          writeSchedule(kind === 'receipts' && !signed ? [] : deliveryPlanRows(p, kind), kind),
          kind === 'receipts' && signed && (receiptProgress(p).confirmed || p.receiptPlanChanges?.length)
            ? receiptSettingsPrefix +
              JSON.stringify({ confirmed: receiptProgress(p).confirmed, changes: p.receiptPlanChanges ?? [] })
            : ''
        ]
          .filter(Boolean)
          .join('\n')
      ])
    ),
    ...Object.fromEntries(
      Object.keys(actualColumns).map((kind) => [
        'actualSchedule-' + kind,
        writeSchedule(signed ? (p.deliveryActuals?.[kind] ?? []) : [], kind, p)
      ])
    ),
    name: p.name,
    department: p.department,
    country: p.country,
    owner: p.owner,
    level: p.level,
    manager: p.manager,
    businessCategory: p.businessCategory,
    kind: closed ? 'C-已结束归档' : signed ? 'B-已签约或正在执行' : 'A-未签约',
    executionKnown:
      signed && !closed ? (workFinished(p) ? '履约工作已完成' : trackingStage(p) === '执行中' ? '是' : '') : '',
    furthest: templateNodeLabel(furthest),
    oaReference: p.oaReference,
    actual: signed ? p.contract?.amount : null,
    currency: signed ? p.contract?.currency : '',
    usd: signed ? signedAmountUSD(p) : null,
    blocker: followUp.blocker,
    next: next ? templateNodeLabel(next) : '',
    nextDate: isMonth(nextDate) || isDate(nextDate) ? nextDate : '',
    baseline: history.baseline,
    estimateAmount: p.reviews?.estimate?.contractAmount,
    estimateCurrency: p.reviews?.estimate?.contractCurrency,
    estimateRate: Number.isFinite(p.reviews?.estimate?.profitRate) ? p.reviews.estimate.profitRate / 100 : null,
    budgetRate: Number.isFinite(p.reviews?.budget?.profitRate) ? p.reviews.budget.profitRate / 100 : null,
    note: [...new Set([followUp.issue, ...reasons].filter(Boolean))].join('\n')
  };
  const data = new Map();
  const add = (col, value) => {
    if (col && value !== null && value !== undefined && value !== '') data.set(col, value);
  };
  for (const [key, col] of Object.entries(fixed)) add(col, values[key]);
  for (const [key, col] of Object.entries(nodeCols)) {
    if (teamKeys.includes(key) && !hasProjectTeams(p.level)) continue;
    const status = optionalExecutionNodes.includes(key) ? optionalExecutionState(p, key) : '';
    add(
      col,
      p.nodes[key] ??
        (p.teams?.[key]?.status === 'skipped'
          ? '不成立'
          : ({ applicable: '适用', notApplicable: '不适用' }[status] ?? ''))
    );
  }
  return data;
}

const columnIndex = (col) => Array.from(col).reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0);
function populatedRow(source, row, values) {
  const cells = new Map(
    Array.from(source.matchAll(/<c\b[^>]*?\br="([A-Z]+)\d+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g), (match) => [
      match[1],
      match[0]
    ])
  );
  for (const [col, value] of values) {
    const style = cells.get(col)?.match(/\bs="(\d+)"/)?.[1];
    const start = `<c r="${col}${row}"${style ? ' s="' + style + '"' : ''}`;
    cells.set(
      col,
      typeof value === 'number' && Number.isFinite(value)
        ? `${start}><v>${value}</v></c>`
        : `${start} t="inlineStr"><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`
    );
  }
  return source.replace(
    /(<row\b[^>]*>)[\s\S]*(<\/row>)/,
    (_, open, close) =>
      open +
      [...cells]
        .sort(([a], [b]) => columnIndex(a) - columnIndex(b))
        .map(([, cell]) => cell)
        .join('') +
      close
  );
}

export async function writeHistoricalWorkbook(template, projects) {
  if (projects.length > MAX_ROWS) throw Error('批量导入模板每份最多支持 3,000 个项目。');
  const { archive, path, rows, header, cells, fixed, nodeCols } = await historicalSheet(template);
  const original = await archive.readText(path);
  const first = Number(attr(header, 'r')) + 1;
  const last = Math.max(...rows.map((row) => Number(attr(row, 'r'))));
  const samples = new Map(
    Array.from(original.matchAll(/<row r="(\d+)"[^>]*>[\s\S]*?<\/row>/g), (match) => [Number(match[1]), match[0]])
  );
  if (!samples.has(first)) throw Error('Excel 模板缺少可填报的明细行。');
  let rightmost = Math.max(...[...cells(header).keys()].map(columnIndex));
  const newHeaders = new Map();
  const columnName = (index) =>
    index <= 26
      ? String.fromCharCode(64 + index)
      : columnName(Math.floor((index - 1) / 26)) + columnName(((index - 1) % 26) + 1);
  for (const [kind, key, label, schedule] of ['factory', 'training'].flatMap((kind) => [
    [kind, 'planSchedule-' + kind, planColumns[kind], 'deliveryPlan'],
    [kind, 'actualSchedule-' + kind, actualColumns[kind], 'deliveryActuals']
  ])) {
    if (fixed[key] || !projects.some((project) => project[schedule]?.[kind]?.length)) continue;
    const col = columnName(++rightmost);
    fixed[key] = col;
    newHeaders.set(col, label);
  }
  for(const key of ['signingOrigin','estimateAdjustment-usd','effectiveActualUsd']) if(!fixed[key]){
    fixed[key]=columnName(++rightmost);
    newHeaders.set(fixed[key],fields[key][0]);
  }
  if(projects.some(p=>p.contractRevisions?.length)){
    if(projects.some(p=>JSON.stringify(p.contractRevisions||[]).length>32000))throw Error('合同修订明细超出 Excel 容量，请使用 JSON 备份。');
    if(!fixed.revisions){
      fixed.revisions=columnName(++rightmost);
      newHeaders.set(fixed.revisions,fields.revisions[0]);
    }
  }
  if (!fixed.effectiveEvents && projects.some((project) => project.effectiveEvents?.length)) {
    fixed.effectiveEvents = columnName(++rightmost);
    newHeaders.set(fixed.effectiveEvents, fields.effectiveEvents[0]);
  }
  if (
    !fixed.closureNote &&
    projects.some((project) => project.reviews?.terminate?.closureNote || project.reviews?.close?.closureNote)
  ) {
    fixed.closureNote = columnName(++rightmost);
    newHeaders.set(fixed.closureNote, fields.closureNote[0]);
  }
  for (const [key, label] of Object.entries(historyRosterLabels)) {
    const field = 'roster-' + key;
    if (fixed[field] || !projects.some(p => rosterMembers(p, key)?.length)) continue;
    fixed[field] = columnName(++rightmost);
    newHeaders.set(fixed[field], label);
  }
  const updated = projects.map((p, index) => {
    const row = first + index;
    const source =
      samples.get(row) ??
      samples
        .get(first)
        .replace(`r="${first}"`, `r="${row}"`)
        .replace(new RegExp(`\\b([A-Z]{1,3})${first}\\b`, 'g'), (_, col) => col + row);
    return populatedRow(source, row, exportProjectCells(p, fixed, nodeCols));
  });
  const lastUsed = first + projects.length - 1;
  let xml = original.replace(
    /<row r="(\d+)"[^>]*>[\s\S]*?<\/row>/g,
    (source, row) => updated[Number(row) - first] ?? source
  );
  if (newHeaders.size) {
    const row = first - 1;
    const source = samples.get(row);
    xml = xml
      .replace(source, () => populatedRow(source, row, newHeaders))
      .replace(
        /(<(?:dimension|autoFilter) ref="[^"]*?:)[A-Z]+(\d+")/g,
        (_, prefix, suffix) => prefix + columnName(rightmost) + suffix
      );
  }
  if (lastUsed > last) {
    xml = xml
      .replace('</sheetData>', () => updated.slice(last - first + 1).join('') + '</sheetData>')
      .replace(/(<dimension ref="[^"]*?:[A-Z]+)\d+/, (_, prefix) => prefix + lastUsed)
      .replace(/sqref="[^"]+"/g, (range) =>
        range.replace(new RegExp(`(:[A-Z]+)${last}(?= |")`, 'g'), (_, prefix) => prefix + lastUsed)
      );
  }
  xml = xml.replace(/(<autoFilter ref="[^"]*?:[A-Z]+)\d+/, (_, prefix) => prefix + Math.max(lastUsed, first - 1));
  const data = encoder.encode(xml);
  if (data.length > MAX_PART) throw Error('导出的 Excel 内容超过批量导入支持的大小。');
  return archive.replace(path, data);
}

export function preflightHistory(rows, projects) {
  const accepted = [];
  const results = rows.map(({ row, draft, formulas, adjustmentError }) => {
    if(draft.revisions){
      try{
        const rows=JSON.parse(draft.revisions);
        if(!Array.isArray(rows))throw Error();
        draft={...draft,contractRevisions:rows};
      }catch{
        return {row,name:draft.name,errors:[{field:'合同修订',message:'修订明细格式错误。'}],warnings:[]};
      }
    }
    const { errors, warnings, project } = validateHistorical(draft, [...projects, ...accepted]);
    if (adjustmentError) errors.push({ field: '概预算调整', message: adjustmentError });
    if (formulas.length)
      errors.push({ field: '业务数据', message: '请将公式粘贴为值后重导，涉及列 ' + formulas.join('、') + '。' });
    if (!errors.length) {
      const adjusted = validateFinancialAdjustments(project, draft.adjustments ?? {}, undefined, null);
      errors.push(...adjusted.issues.map((message) => ({ field: '概预算调整', message })));
      if (!errors.length) accepted.push(adjusted.project);
    }
    return { row, name: draft.name, businessCategory: draft.businessCategory, errors, warnings };
  });
  return { results, accepted };
}
