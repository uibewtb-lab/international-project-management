// These entries record the outcome of the company's process, not an in-app approval.
export const reviewCurrencies = ['美元', '欧元', '人民币'];

export function financialAmountFields(key) {
  return [
    ['contractAmount', key === 'estimate' ? '对外签约金额（原币）' : '预算金额（原币）', { min: 0 }],
    ['contractCurrency', '币种', reviewCurrencies],
    ['contractAmountUsd', '折合美元金额（选填）', { min: 0 }]
  ];
}

const supplied = (value) => value != null && value !== '';
const nonnegative = (value) =>
  (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) &&
  Number.isFinite(Number(value)) &&
  Number(value) >= 0;

export function readFinancialAmount(key, draft, previous = {}, { required = false, requireUsd = false } = {}) {
  const fields = financialAmountFields(key);
  const issues = [];
  const { contractAmount: amount, contractCurrency: currency, contractAmountUsd: usd } = draft;
  const record = { ...previous };
  const hasOriginal = supplied(amount) || supplied(currency);
  if (required || hasOriginal) {
    if (!nonnegative(amount)) issues.push([fields[0][1], '请填写有效的非负金额。']);
    if (!reviewCurrencies.includes(currency)) issues.push([fields[1][1], '请选择有效的币种。']);
    if (!issues.length) {
      record.contractAmount = Number(amount);
      record.contractCurrency = currency;
    }
  }
  if (currency === '美元' && nonnegative(amount)) {
    record.contractAmountUsd = Number(amount);
  } else if (supplied(usd)) {
    if (nonnegative(usd)) record.contractAmountUsd = Number(usd);
    else issues.push([fields[2][1], '请填写有效的非负金额。']);
  } else if (requireUsd && reviewCurrencies.includes(currency)) {
    issues.push([fields[2][1], '请填写有效的非负金额，用于立项金额比对。']);
  } else if (Object.hasOwn(draft, 'contractAmountUsd') || previous.contractCurrency === '美元') {
    delete record.contractAmountUsd;
  }
  return { record, issues };
}

const confirmed = ['已确认'];
const withNA = ['已确认', '不适用'];
const submitted = ['已提交'];
const preliminary = ['评审通过', '销售支持部出具免评意见'];
const routeByLevel = (p, major, general) => (p.level === '重点项目' ? major : general);
const closureItems = [
  ['salesConclusion', '推销结算书、结算及支付均已完成'],
  ['summary', '推销总结已提交，商务与技术资料已归档'],
  ['bidGuarantee', '投标保函已撤销', withNA]
];
const techFields = (p, label, key) => (p.level === '小额纯贸易' ? [] : [[key, label, preliminary]]);
const internalRoute =
  '合同金额超过 1 亿美元的，专委会审议后报总经理办公会。未超过时，成立重点项目组且利润率低于 8% 的，也报总经理办公会；其余成立重点项目组的项目，以及未成立重点项目组且利润率低于 8% 的项目，报专业委员会。未成立重点项目组且利润率不低于 8% 的，由地区部主管领导审批，系统集成项目加签销售支持部主管领导。';

export function lifecycleReview(p, key) {
  switch (key) {
    case 'approved':
      return {
        hint: routeByLevel(
          p,
          '地区部主管领导审核后报国际业务专业委员会。',
          '销售支持部参与，财务、法律、战略运营审核，地区部主管领导审批；涉及技术方案时加签销售支持部主管领导。'
        ),
        fields: techFields(p, '初步技术方案评审或免评', 'initialTech')
      };
    case 'estimate':
      return {
        hint: internalRoute,
        fields: [
          ['profitRate', '毛利率（%）', {}],
          ['partnerCostReport', '潜在合作伙伴和成本分析报告', ['已提交']]
        ]
      };
    case 'budget':
      return {
        hint: internalRoute,
        fields: [
          ...techFields(p, '详细技术方案评审或免评', 'detailedTech'),
          ['procurementPlan', '采购计划', submitted],
          ['combinedPlan', '项目里程碑计划（含收汇计划）', submitted],
          ['profitRate', '毛利率（%）', {}]
        ]
      };
    case 'transfer':
    case 'terminate':
      return {
        hint: routeByLevel(
          p,
          '地区部与主管领导审核，国际业务专业委员会审议。',
          '销售支持部参与，财务和战略运营审核，地区部主管领导审批；一般项目涉及技术方案时加签销售支持部主管领导。'
        ),
        fields: [
          ...(key === 'transfer'
            ? [['handover', '已完成项目交底和资料交接']]
            : [['endReason', '推销终止原因', ['业主取消', '未中标', '经判断不再继续推销']]]),
          ...closureItems
        ]
      };
    case 'forecast':
      return {
        hint: '取得整体验收证书后，由战略运营部通知发起，财务部门编制项目预决算。',
        fields: [['overallAcceptance', '已取得整体验收证书']]
      };
    case 'final':
      return {
        hint: '财务部门编制项目决算报告。预决算可跳过。已填预决算时，决算不得早于预决算，可同月完成。',
        fields: [
          ['warranty', '运维或质保情况', ['已结束', '不涉及运维质保']],
          ['finalCertificate', '已取得业主最终验收证书'],
          ['assets', '项目资产处置完成', withNA],
          ['guarantees', '项目保函全部撤销', withNA],
          ['workDone', '合同工作完成，后续无费用发生']
        ]
      };
    case 'close':
      return {
        hint: routeByLevel(
          p,
          '沿用推销关闭审批流程，提交国际业务专业委员会。',
          '沿用推销关闭审批流程，由地区部主管领导审批；一般项目涉及技术方案时加签销售支持部主管领导。'
        ),
        fields: [
          [
            'completion',
            '履约关闭依据',
            ['合同工作完成、运维或质保已结束且已取得最终验收证书', '与业主、分包等责任方已签署权利义务终止协议']
          ],
          ['finalDone', '是否已完成决算', ['是', '否']],
          ['cashDone', '项目全部收款和付款已完成'],
          ['archive', '项目资料已归档']
        ]
      };
    default:
      return null;
  }
}
export function reviewFields(p, key) {
  return lifecycleReview(p, key)?.fields.map(([name, label, values]) => [name, label, values ?? confirmed]) ?? [];
}

export function reviewFieldValue(record, name) {
  if (
    name === 'combinedPlan' &&
    record[name] == null &&
    record.milestonePlan === '已提交' &&
    record.collectionPlan === '已提交'
  )
    return '已提交';
  return record[name];
}

export function validateReview(p, key, record, require, issues) {
  const fields = reviewFields(p, key);
  for (const [name, label, values] of fields) {
    const value = reviewFieldValue(record, name);
    if (Array.isArray(values)) {
      if (!values.includes(value)) issues.push('请核验「' + label + '」。');
    } else if (!Number.isFinite(value) || (values.min != null && value < values.min)) {
      issues.push('请填写有效的「' + label + '」。');
    }
  }
  if (key === 'close') {
    if (record.finalDone === '否' && !record.completion?.startsWith('与业主、分包等责任方已签署'))
      issues.push('请先完成决算，再办理履约关闭。');
    if (record.finalDone === '是') require('final');
  }
}
