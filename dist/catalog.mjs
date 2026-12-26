import { reviewCurrencies } from './lifecycle.mjs';

export const departments = [
  '非洲一部',
  '非洲二部',
  '欧亚部',
  '拉美部',
  '亚洲部',
  '特定市场部',
  '售后运维部',
  '销售支持部'
];
export const isBusinessDepartment = (department) => department !== '销售支持部';
export const signingDepartments = departments.filter(isBusinessDepartment);
export const levels = ['一般项目', '重点项目', '小额纯贸易'];
export const businessCategories = ['防务电子', '信息工程', '网络安全', '其他'];
export const currencies = reviewCurrencies;
export const nodeNames = {
  filed: '备案',
  approved: '立项',
  salesTeam: '成立推销项目组',
  estimate: '概算',
  signed: '对外合同（签约）',
  effective: '生效',
  transfer: '营销关闭（转执行）',
  terminate: '营销关闭（终止）',
  deliveryTeam: '成立执行项目组',
  budget: '预算',
  settlement: '竣工结算',
  forecast: '预决算',
  final: '决算',
  close: '履约关闭',
  shipment: '发货',
  acceptance: '临时验收／功能验收',
  finalAcceptance: '最终验收',
  factoryAcceptance: '工厂验收',
  training: '培训'
};
export const optionalExecutionNodes = ['factoryAcceptance', 'training'];
export const deliveryNodes = ['training', 'factoryAcceptance', 'shipment', 'acceptance', 'finalAcceptance'];
export const chain = Object.keys(nodeNames).filter((key) => !deliveryNodes.includes(key));
export const projectNodeOrder = chain.flatMap((key) => {
  if (key === 'budget') return [key, ...deliveryNodes.slice(0, -1)];
  if (key === 'final') return ['finalAcceptance', key];
  return [key];
});
export const batchDeliveryNodes = {
  training: 'training',
  factory: 'factoryAcceptance',
  shipments: 'shipment',
  provisional: 'acceptance',
  finalAcceptance: 'finalAcceptance'
};
export const deliveryActualKinds = { ...batchDeliveryNodes, receipts: null };
export const deliveryPlanKinds = {
  training: '培训计划',
  factory: nodeNames.factoryAcceptance + '计划',
  shipments: '发货计划',
  receipts: '收汇计划',
  provisional: nodeNames.acceptance + '计划',
  finalAcceptance: nodeNames.finalAcceptance + '计划'
};
export const trainingVenues = ['在华培训', '现场培训'];
export const deliveryBatchLabel = (row) => [row.venue, row.name].filter(Boolean).join(' · ');
export const asDate = () => {
  const formatter = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Shanghai'
  });
  const parts = Object.fromEntries(formatter.formatToParts(new Date()).map(({type, value}) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};
export const nowMonth = () => asDate().slice(0, 7);
export const isMonth = (value) => /^20\d\d-(0[1-9]|1[0-2])$/.test(value);
export const isDate = (value) =>
  /^20\d\d-\d\d-\d\d$/.test(value) &&
  !Number.isNaN(Date.parse(value + 'T00:00:00Z')) &&
  new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
export const monthNumber = (value) => Number(value.slice(0, 4)) * 12 + Number(value.slice(5, 7)) - 1;
export function offsetMonth(month, count) {
  const index = monthNumber(month) + count;
  return Math.floor(index / 12) + '-' + String((index % 12) + 1).padStart(2, '0');
}

// 实际进度的录入范围独立于驾驶舱的年度展示区间。计划日期允许在未来。
export const FIRST_ACTUAL_YEAR = 2020;
export const FIRST_TREND_YEAR = 2022;

export function isActualPeriod(value, today = nowMonth(), allowYear = false) {
  if (typeof value !== 'string') return false;
  if (!isMonth(value) && !(allowYear && /^20[0-9]{2}$/.test(value))) return false;
  return Number(value.slice(0, 4)) >= FIRST_ACTUAL_YEAR && value <= today;
}
