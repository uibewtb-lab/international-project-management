import test from 'node:test';
import assert from 'node:assert/strict';
import { correctedFinancialIssues } from '../dist/finance.mjs';
import { projectFollowUp } from '../dist/follow-up.mjs';
import { decodeProjects, saveProjects } from '../dist/storage.mjs';
import { mergeFields, isProject, omitRetiredTracking } from '../dist/backup-data.mjs';
import { applyProgress, listAlerts, updateSubcontracts, syncSubcontractSettlement, settlementProgress, correctSubcontract } from '../dist/model.mjs';

const project = {
  id: 'x',
  name: '示例',
  department: '非洲一部',
  country: '示例国',
  level: '一般项目',
  nodes: {
    filed: '2025-01',
    approved: '2025-01',
    estimate: '2025-02',
    signed: '2025-03',
    effective: '2025-04',
    transfer: '2025-04',
    budget: '2025-05'
  },
  reviews: {},
  plan: {}
};

for (const [amount, count] of [
  [79.99, 1],
  [80, 0],
  [120, 0],
  [120.01, 1]
]) {
  test('F01 立项100，概算' + amount, () => {
    const reviews = {
      approved: { expectedAmount: 100, expectedCurrency: '美元' },
      estimate: { contractAmount: amount, contractCurrency: '美元' }
    };
    assert.equal(correctedFinancialIssues(null, { reviews }).length, count);
  });
}

test('F02 签约额与概算差异不触发立项浮动校验', () => {
  const reviews = { estimate: { contractAmount: 100, contractCurrency: '美元' } };
  assert.deepEqual(
    correctedFinancialIssues({ reviews }, { reviews, contract: { amount: 500, currency: '美元' } }),
    []
  );
});
test('F03 毛利率下调需要说明', () => {
  const reviews = { estimate: { profitRate: 20 }, budget: { profitRate: 15 } };
  assert.equal(correctedFinancialIssues(null, { reviews }).length, 1);
  reviews.budget.profitRateReason = '成本调整';
  assert.deepEqual(correctedFinancialIssues(null, { reviews }), []);
});
test('P01 分包未结算可登记公司预决算', () => {
  const subcontracts = [{ id: 's', vendor: '甲', title: '服务', month: '2025-06', amount: 100, currency: '人民币' }];
  const result = applyProgress({ ...project, subcontracts }, { forecast: '2025-08' }, {}, null, '2026-12', {
    reviews: { forecast: { overallAcceptance: '已确认' } }
  });
  assert.deepEqual(result.issues, []);
  assert.equal(result.project.nodes.forecast, '2025-08');
});
test('N01 新旧跟进事项同时保留，清空后不恢复旧值', () => {
  const history = { blocker: '旧', note: '说明' };
  const notes = projectFollowUp({ history, progressNotes: { blocker: '新' } });
  assert.equal(notes.blocker, '新\n旧');
  assert.equal(notes.issue, '说明');
  assert.equal(projectFollowUp({ history, progressNotes: { mergedLegacyNotes: true } }).blocker, '');
});
test('N02 旧记录没有更新月份时仍可排序', () => {
  const p = { ...project, progressNotes: { risk: '高' } };
  assert.ok(listAlerts([p, { ...p, id: 'y' }], '2026-12-01').length >= 2);
});
test('B01 备份校验与旧字段清理', () => {
  assert.ok(isProject(project));
  assert.ok(!isProject({ ...project, nodes: { filed: '2026-13' } }));
  assert.deepEqual(omitRetiredTracking({ ...project, acceptanceTracking: true }), project);
});
test('B02 同一合同合并保留原编号并映射导入编号', () => {
  const c = { vendor: '甲', title: '服务' };
  const ids = new Map();
  const merged = mergeFields([{ ...c, id: 'a' }], [{ ...c, id: 'b' }], 'subcontracts', ids);
  assert.deepEqual(merged, [{ ...c, id: 'a' }]);
  assert.equal(ids.get('b'), 'a');
});
test('S01 无效记录禁止覆盖，保存后可重读', () => {
  let raw = null;
  const store = {
    setItem: (_, data) => {
      raw = data;
    }
  };
  assert.throws(() => saveProjects(store, 'k', [{}]));
  assert.equal(raw, null);
  assert.throws(() => decodeProjects('{'));
  assert.deepEqual(saveProjects(store, 'k', [project]), decodeProjects(raw));
});

import { financialLabel } from '../dist/finance.mjs';
import { rollbackProgress } from '../dist/model.mjs';

test('F04 预算金额提示不重复节点名', () => {
  assert.equal(financialLabel('预算', '预算金额（原币）'), '预算金额（原币）');
  assert.equal(financialLabel('概算', '币种'), '概算币种');
});
test('P02 退回签约暂停计入合同并保留原记录', () => {
  const contract = { amount: 100, currency: '美元' };
  const original = {
    ...project,
    nodes: { filed: '2025-01', approved: '2025-02', estimate: '2025-03', signed: '2025-04' },
    contract
  };
  const result = rollbackProgress(original, 'signed', '更正');
  assert.equal(result.project.contract, null);
  assert.equal(result.project.nodes.signed, undefined);
  assert.deepEqual(result.project.nodeRollbacks.at(-1).contract, contract);
  assert.equal(original.nodes.signed, '2025-04');
});

import { isActualPeriod } from '../dist/catalog.mjs';
import { annualSignedTotals, signedTotals } from '../dist/operations.mjs';
import { validateHistorical } from '../dist/history.mjs';
import { correctedDateIssues } from '../dist/corrections.mjs';

test('实际日期从 2020 年到当月，历史记录允许只填年份', () => {
  const valid = value => isActualPeriod(value, '2026-12', true);
  for (const value of ['2019', '2019-12', '2021-13', '2027-01']) assert.equal(valid(value), false);
  for (const value of ['2020', '2020-01', '2021', '2026-12']) assert.equal(valid(value), true);
  assert.equal(isActualPeriod('2021', '2026-12'), false);
  assert.equal(isActualPeriod('2026-12', '2026-11'), false);
});

test('跨年补录、日期更正与年度签约统计', () => {
  const draft = {
    id:'abc', name:'示例', department:'非洲一部', country:'示例国', owner:'甲', manager:'乙',
    level:'一般项目', nodes:{filed:'2021-01',approved:'2021-02',estimate:'2022-01',signed:'2023-01'},
    manual:true, kind:'B', furthest:'signed', actual:'100', currency:'美元', usd:'',
    financials:{estimate:{contractAmount:100,contractCurrency:'美元',profitRate:10}}
  };
  const result = validateHistorical(draft, [], '2026-12');
  assert.deepEqual(result.errors, []);
  const current = result.project;
  const edit = filed => ({...current, nodes:{...current.nodes, filed}});
  assert.deepEqual(correctedDateIssues(current, edit('2020-01'), '2026-12'), []);
  for (const month of ['2019-12','2021-03']) assert.ok(correctedDateIssues(current, edit(month), '2026-12').length);
  const old = {...current,id:'old',nodes:{...current.nodes,estimate:'2021-03',signed:'2021-04'}};
  assert.equal(signedTotals([old,current]).signedUSD, 200);
  const {years} = annualSignedTotals([old,current],2026);
  assert.equal(years[0].year,2022);
  assert.equal(years[1].amount,100);
  assert.equal(years.reduce((sum,row)=>sum+row.amount,0),100);
});

import { nextStep, pending } from '../dist/workflow.mjs';

test('历史预决算不倒退到发货，缺失信息可补录且不生成实际日期', () => {
  const p = {
    history: { furthest: 'forecast' }, level: '一般项目', plan: {},
    nodes: { filed: '2021-01', approved: '2021-02', estimate: '2021-12',
      signed: '2023-04', effective: '2023-05', transfer: '2025-12', budget: '2023-08',
      factoryAcceptance: '2024-03', settlement: '2026-11', forecast: '2026-12' }
  };
  assert.equal(nextStep(p), '最终验收');
  assert.equal(nextStep({...p, history: {furthest: 'budget'}}), '最终验收');
  assert.equal(nextStep({...p, nodes: {...p.nodes, finalAcceptance: '2026-12'}}), '决算');
  assert.equal(nextStep({...p, entrySource: 'filing'}), '发货');
  assert.equal(nextStep({...p, history: undefined}), '发货');
  assert.ok(pending(p).includes('shipment'));
  assert.ok(!p.nodes.shipment && !p.nodes.acceptance);
});

import { suggestAllocations, receiptBalances } from '../dist/receipt-allocation.mjs';
test('分币种保留手工分配，金额精确到分，超额不跨币种', () => {
  const plans = ['美元','欧元','美元'].map((currency,i)=>({ id:'p'+i, currency, name:'阶段'+i, amount:10.01 }));
  const rows = [
    {id:'a',managed:true,currency:'美元',amount:25.01,allocations:[]},
    {id:'b',managed:true,currency:'美元',amount:9.99,allocations:[{planId:'p0',amount:9.99}]},
    {id:'c',managed:true,currency:'欧元',amount:0.01,allocations:[]}
  ];
  const changes=suggestAllocations(plans,rows);
  assert.deepEqual(changes.map(x=>[x.rowId,x.planId,x.amount]),[['a','p0',0.02],['a','p2',10.01],['c','p1',0.01]]);
  assert.equal(suggestAllocations(plans,rows,'a').length,2);
  for(const {rowId,...split} of changes) rows.find(r=>r.id===rowId).allocations.push(split);
  assert.deepEqual(suggestAllocations(plans,rows),[]);
  assert.equal(receiptBalances(plans,rows).free.get('a'),1498);
  rows[1].allocations[0].amount=11;
  assert.equal(suggestAllocations(plans,rows),null);
});

import { preflightHistory } from '../dist/historical-xlsx.mjs';
import { reviewFields } from '../dist/lifecycle.mjs';
import { nodeDateConflicts } from '../dist/corrections.mjs';
test('决算与预决算允许同月，支持双向更正和历史年份精度',()=>{
 const base={nodes:{forecast:'2024-03',final:'2024-04'}};
 for(const [forecast,final,blocked] of [['2024-05','2024-04',true],['2024-03','2024-02',true],['2024-04','2024-04',false],['2024-03','2024',false],['2024','2023',true]]){
   assert.equal(nodeDateConflicts(base,{nodes:{forecast,final}}).length,Number(blocked));
 }
 assert.deepEqual(nodeDateConflicts(null,{nodes:{signed:'2024-04',budget:'2024-05',effective:'2024-07',final:'2025-04',finalAcceptance:'2025-06'}}),[]);
});
test('无论质保状态，允许直接决算，跳过预决算后不回退待办',()=>{
 for(const warranty of ['已结束','不涉及运维质保']){
 const final=Object.fromEntries(reviewFields(project,'final').map(([key,,values])=>[key,values[0]]));
 const run=forecast=>applyProgress({...project,nodes:{...project.nodes,forecast}},{final:'2025-08'},{},null,'2026-12',{reviews:{final:{...final,warranty}}});
 for(const date of [undefined,'2025-07','2025-08']){
 const r=run(date);assert.deepEqual(r.issues,[]);assert.ok(!pending(r.project).includes('forecast'));
 }
 assert.ok(run('2025-09').issues.includes('决算不能早于预决算。'));
 }
});
test('Excel 预检允许跳过预决算并拒绝实际倒序',()=>{
 for(const level of ['一般项目','重点项目','小额纯贸易']){
 for(const forecast of ['', '2025-08','2025-09']){
 const nodes={...project.nodes, final:'2025-08'};
 if(level==='小额纯贸易')delete nodes.approved;
 if(forecast)nodes.forecast=forecast;
 const draft={...project,level,nodes,furthest:'final',kind:'B',owner:'客户',manager:'甲',actual:'100',currency:'美元'};
 const r=preflightHistory([{draft,row:2,formulas:[]}],[]);
 assert.equal(r.accepted.length,Number(forecast!=='2025-09'),JSON.stringify(r.results));
 if(forecast==='2025-09')assert.ok(r.results[0].errors.some(x=>x.message.includes('决算不能早于预决算')));
 }
 }
});

import { vendorTotals } from '../dist/vendor-totals.mjs';
test('分包按原币精确到分，已履约不扣减，缺失币种不计入', () => {
  const row = {vendor:'甲 公司',month:'2021-03',amount:0.1,currency:'人民币',status:'已履约',settlement:{amount:80}};
  const p = {id:'a',department:'非洲一部',subcontracts:[row,{...row,vendor:'甲公司',amount:0.2},{...row,currency:''}]};
  const r = vendorTotals([p,{...p,sample:true},{...p,department:'销售支持部'}]);
  assert.equal(r.vendors.length,1);
  assert.equal(r.amounts.get('人民币'),30);
  assert.equal(r.excluded,1);
  assert.equal(r.contracts,2);
});

import { historyRosterKeys } from '../dist/history.mjs';
test('一般项目转执行后支持项目执行主要成员名单，不影响项目组规则与备份合并', () => {
  assert.deepEqual(historyRosterKeys('一般项目', 'approved', ''), ['marketing']);
  assert.deepEqual(historyRosterKeys('一般项目', 'signed', ''), ['marketing']);
  assert.deepEqual(historyRosterKeys('一般项目', 'terminate', 'signed'), ['marketing']);
  assert.deepEqual(historyRosterKeys('一般项目', 'transfer', ''), ['marketing', 'execution']);
  assert.deepEqual(historyRosterKeys('一般项目', 'budget', ''), ['marketing', 'execution']);
  assert.deepEqual(historyRosterKeys('一般项目', 'close', ''), ['marketing', 'execution']);
  assert.deepEqual(historyRosterKeys('重点项目', 'budget', ''), ['salesTeam', 'deliveryTeam']);
  assert.deepEqual(historyRosterKeys('小额纯贸易', 'budget', ''), []);

  const base = {
    ...project,
    kind: 'B',
    furthest: 'budget',
    owner: '客户',
    manager: '甲',
    actual: '100',
    currency: '美元',
    manual: true,
    financials: {
      estimate: { contractAmount: '100', contractCurrency: '美元', profitRate: '15' },
      budget: { contractAmount: '100', contractCurrency: '美元', profitRate: '15' }
    },
    rosters: {
      marketing: [{ name: '张三', role: '项目经理' }, { name: '李四', role: '商务' }],
      execution: [{ name: '张三', role: '执行经理' }, { name: '王五', role: '技术负责' }]
    }
  };
  const saved = validateHistorical(base, [], '2026-12');
  assert.deepEqual(saved.errors, []);
  assert.deepEqual(saved.project.reviews.approved.marketingMembers, base.rosters.marketing);
  assert.deepEqual(saved.project.reviews.transfer.executionMembers, base.rosters.execution);
  assert.equal(saved.project.teams.deliveryTeam, undefined);
  assert.equal(saved.project.nodes.deliveryTeam, undefined);

  const partial = validateHistorical({ ...base, rosters: { execution: [{ name: '王五', role: '' }] } }, [], '2026-12');
  assert.ok(partial.errors.some((e) => e.field === '项目执行主要成员名单'));

  const dup = validateHistorical({ ...base, rosters: { execution: [{ name: '王五', role: '技术' }, { name: '王 五', role: '交付' }] } }, [], '2026-12');
  assert.ok(dup.errors.some((e) => e.field === '项目执行主要成员名单' && e.message.includes('不可重复')));

  const cleared = validateHistorical({ ...base, previous: saved.project, rosters: { execution: [] } }, [], '2026-12');
  assert.deepEqual(cleared.errors, []);
  assert.deepEqual(cleared.project.reviews.transfer.executionMembers, []);

  const merged = mergeFields(
    { reviews: { transfer: { executionMembers: [{ name: '王五', role: '技术' }] } } },
    { reviews: { transfer: { executionMembers: [{ name: '王 五', role: '技术负责' }, { name: '赵六', role: '现场' }] } } }
  );
  assert.deepEqual(merged.reviews.transfer.executionMembers, [
    { name: '王 五', role: '技术负责' },
    { name: '赵六', role: '现场' }
  ]);
});

test('分包竣工结算支持独立币种，未全结时结算节点保持待完成，全结后自动取最晚结算年月', () => {
  const base = {
    id: 'sub-curr-1',
    name: '分包独立币种测试',
    level: '一般项目',
    department: '非洲一部',
    country: '示例国',
    owner: '业主',
    manager: '甲',
    nodes: { filed: '2024-01', approved: '2024-02', estimate: '2024-03', signed: '2024-04', effective: '2024-05', transfer: '2024-06', budget: '2024-07' },
    plan: {},
    subcontracts: []
  };
  const added1 = updateSubcontracts(
    base,
    [
      { id: 'c1', vendor: '供应商A', title: 'HT-001', month: '2024-07', amount: 100, currency: '美元', content: '设备', status: '履约中', settlementMode: 'required', settlementExemption: '' }
    ],
    [
      { id: 'c1', settlement: { accepted: '2024-08-10', month: '2024-08', currency: '人民币', amount: 700, balance: 50, paid: false, conditionsConfirmed: true } }
    ],
    '2026-12',
    false
  );
  assert.deepEqual(added1.issues, []);
  assert.equal(added1.contracts[0].currency, '美元');
  assert.equal(added1.contracts[0].settlement.currency, '人民币');
  let p = syncSubcontractSettlement({ ...base, subcontracts: added1.contracts });
  assert.equal(p.nodes.settlement, '2024-08');

  // 新增第二份未结算分包后，竣工结算节点回退为待完成
  const added2 = updateSubcontracts(
    p,
    [
      { id: 'c2', vendor: '供应商B', title: 'HT-002', month: '2024-09', amount: 50, currency: '欧元', content: '运输', status: '履约中', settlementMode: 'required', settlementExemption: '' }
    ],
    [],
    '2026-12',
    false
  );
  assert.deepEqual(added2.issues, []);
  p = syncSubcontractSettlement({ ...p, subcontracts: added2.contracts });
  assert.equal(p.nodes.settlement, undefined);
  assert.deepEqual(settlementProgress(p), { total: 2, exempt: 0, settled: 1, month: '' });

  // 结算第二份分包（选用不同币种美元）后，自动取最晚结算年月 2024-10
  const settled2 = updateSubcontracts(
    p,
    [],
    [
      { id: 'c2', settlement: { accepted: '2024-10-05', month: '2024-10', currency: '美元', amount: 55, balance: 0, paid: true, conditionsConfirmed: true } }
    ],
    '2026-12',
    false
  );
  assert.deepEqual(settled2.issues, []);
  p = syncSubcontractSettlement({ ...p, subcontracts: settled2.contracts });
  assert.equal(p.nodes.settlement, '2024-10');
  assert.equal(p.subcontracts[1].settlement.currency, '美元');

  // 更正合同币种不再被锁死，且保留已有独立结算币种
  const corr = correctSubcontract(p, 'c1', { ...p.subcontracts[0], currency: '欧元' }, false, '2026-12');
  assert.deepEqual(corr.issues, []);
  assert.equal(corr.project.subcontracts[0].currency, '欧元');
  assert.equal(corr.project.subcontracts[0].settlement.currency, '人民币');

  // 非法结算币种被拦截
  const bad = correctSubcontract(p, 'c1', { ...p.subcontracts[0].settlement, currency: '日元' }, true, '2026-12');
  assert.ok(bad.issues.length > 0);
});

import { reviewSummary } from '../dist/ui-finance.mjs';
test('概算、预算及调整记录在详情与编辑页统一显示毛利率', () => {
  const adjustment = { month: '2025-09', amount: 100, currency: '美元' };
  for (const level of ['一般项目', '重点项目', '小额纯贸易']) {
    const project = { level, nodes: {estimate:'2025-01',budget:'2025-08'},
      reviews: {estimate:{profitRate:15.11},budget:{profitRate:15.08}},
      financialAdjustments: {estimate:{...adjustment,profitRate:0},budget:{...adjustment,profitRate:14.63}} };
    for (const edit of [false,true]) {
      const html = reviewSummary(project, edit);
      for (const value of [15.11,15.08,0,14.63]) assert.ok(html.includes('毛利率：'+value+'%'));
      assert.ok(!html.includes('毛利率（%）'));
    }
  }
});

import { receiptAllocationIssues, receiptProgress, updateReceiptPlan } from '../dist/delivery.mjs';
test('跨币种分别检查实收与应收余额，自动分配只补同币种', () => {
  const plans = [{id:'a', managed:true, amount:30, currency:'美元', name:'首款'}];
  const split = {planId:'a',amount:216,credit:30};
  const rows = [{id:'r', managed:true, month:'2025-01',currency:'人民币',amount:216,allocations:[split]}];
  const p = updateReceiptPlan({deliveryPlan:{receipts:plans},deliveryActuals:{receipts:rows}},plans,{confirmed:true}).project;
  assert.deepEqual(receiptAllocationIssues(p),[]);
  assert.equal(receiptProgress(p).month,'2025-01');
  assert.equal(receiptBalances(plans,rows).free.get('r'),0);
  split.credit=29;
  assert.equal(receiptProgress(p).items[0].balance,1);
  assert.deepEqual(suggestAllocations(plans,rows),[]);
  for (const [amount,credit] of [[216,31],[217,30],[216,0],[216,undefined]]) {
    Object.assign(split,{amount,credit});
    assert.ok(receiptAllocationIssues(p).length);
  }
});

test('备注仅按卡点或中高风险告警，不显示协调事项', () => {
  for (const risk of ['低','中','高']) for (const blocker of ['  ','待验收']) {
    for (const issue of ['', '协调事项样例']) {
      const alerts = listAlerts([{...project,progressNotes:{risk,blocker,issue,coordinate:'内部协调'}}])
        .filter(a => a.type === '项目风险' || a.type === '特殊事项');
      assert.equal(alerts.length, Number(risk !== '低' || Boolean(blocker.trim())));
      assert.doesNotMatch(JSON.stringify(alerts), /协调/);
    }
  }
  const old = {...project,history:{furthest:'signed',blocker:'需跟进',note:'内部协调'}};
  assert.ok(listAlerts([old]).some(a=>a.detail==='需跟进'));
  assert.ok(!listAlerts([{...old,progressNotes:{mergedLegacyNotes:true}}]).some(a=>a.detail==='需跟进'));
});

test('收汇计划改字和移除可不填原因，仍有修改前后记录', () => {
  const row = {id:'r',managed:true,name:'预付宽',currency:'美元',amount:100};
  const project = {deliveryPlan:{receipts:[row]}};
  for (const next of [[{...row,name:'预付款'}], []]) {
    const result = updateReceiptPlan(project,next);
    assert.deepEqual(result.issues,[]);
    assert.deepEqual(result.project.receiptPlanChanges[0].before,[row]);
    assert.deepEqual(result.project.receiptPlanChanges[0].after,next);
  }
});

import { levels, deliveryActualKinds } from '../dist/catalog.mjs';
import { validateDeliveryActuals } from '../dist/delivery.mjs';

const closeReview = {
  completion: '与业主、分包等责任方已签署权利义务终止协议',
  finalDone: '否', cashDone: '已确认', archive: '已确认'
};
const closeAt = (p, close) => applyProgress(p, { close }, {}, null, '2025-12', { reviews: { close: closeReview } });
for (const level of levels) {
  for (const kind of Object.keys(deliveryActualKinds)) {
    test(level + ' 履约关闭校验所有实绩批次 ' + kind, () => {
      const rows = ['2025-06', '2025-05'].map(month => ({ month }));
      const p = { ...project, level, deliveryActuals: { [kind]: rows } };
      assert.deepEqual(closeAt(p, '2025-06').issues, []);
      assert.match(closeAt(p, '2025-05').issues.join(), /履约关闭/);
      assert.equal(p.nodes.close, undefined);
    });
  }
}
const subcontract = { id:'sc', vendor:'甲', title:'合同', content:'服务', status:'履约中',
  currency:'人民币', amount:100, month:'2025-06' };
const archived = { ...project, nodes:{ ...project.nodes, close:'2025-05' } };
test('分包签约与履约关闭双向校验，允许同月及同年未知月份', () => {
  const add = month => updateSubcontracts(archived, [{ ...subcontract, month }], [], '2025-12', true);
  assert.match(add('2025-06').issues.join(), /履约关闭/);
  assert.deepEqual(add('2025-05').issues, []);
  assert.match(closeAt({ ...project, subcontracts:[subcontract] }, '2025-05').issues.join(), /履约关闭/);
  assert.deepEqual(nodeDateConflicts(project, { nodes:{close:'2025'}, subcontracts:[subcontract] }), []);
});
test('已关闭项目补录实际收汇不得晚于关闭', () => {
  const receipts = [{ name:'尾款', month:'2025-06', ratio:100 }];
  assert.match(validateDeliveryActuals({ receipts }, archived, '2025-12').issues.join(), /履约关闭/);
});

test('已关闭项目更正分包合同和新增结算均受关闭年月限制', () => {
  const row = { ...subcontract, month:'2025-05' };
  const p = { ...archived, subcontracts:[row] };
  assert.match(correctSubcontract(p, row.id, { month:'2025-06' }, false, '2025-12').issues.join(), /履约关闭/);
  const settlement = { accepted:'2025-05-01', month:'2025-06', amount:100, balance:0 };
  const result = updateSubcontracts(p, [], [{ id:row.id, settlement }], '2025-12', true);
  assert.match(result.issues.join(), /履约关闭/);
  assert.equal(result.contracts[0].settlement, undefined);
});

test('签约核验锁定首次入口，涵盖三类项目、边界、跨币种与重办', async () => {
  const { signingIssues, signingOrigin } = await import('../dist/finance.mjs');
  const { rollbackProgress } = await import('../dist/corrections.mjs');
  let signingBoundaries = 0;
  for (const level of ['一般项目','重点项目','小额纯贸易']) {
    for (const origin of ['filing','A','B','C','platform']) {
      const strict = ['filing','A'].includes(origin);
      const p = { ...project, level, signingOrigin: origin, intakeNode:'estimate',
        nodes:{filed:'2025-01',approved:'2025-01',estimate:'2025-02'},
        reviews:{estimate:{contractAmount:100,contractCurrency:'美元',contractAmountUsd:100}} };
      for (const amount of [79.99,80,100,120,120.01]) {
        const contract={amount,currency:'美元'};
        const signed={...p,nodes:{...p.nodes,signed:'2025-03'},contract};
        const reject = strict && (amount<80 || amount>120);
        const progress = applyProgress(p,{signed:'2025-03'},{},contract,'2025-12');
        assert.equal(progress.issues.some(i=>i.includes('20%')),reject);
        assert.equal(signingIssues(null,signed).length,Number(reject));
        assert.equal(correctedFinancialIssues({...signed,contract:{...contract,amount:100}},signed).length,Number(reject));
        assert.deepEqual(signingIssues(signed,{...signed,contractRevisions:[{delta:200}]}),[]);
        const back=rollbackProgress(signed,'signed').project;
        assert.equal(signingOrigin(back),origin);
        assert.equal(signingIssues(back,signed).length,Number(reject));
        assert.equal(signingIssues(p,{...signed,contract:{amount:50,currency:'欧元',usd:amount}}).length,Number(reject));
        signingBoundaries++;
      }
    }
  }
  assert.equal(signingBoundaries,75);
  console.log('Signing boundaries PASS',signingBoundaries);
  assert.equal(signingOrigin({intakeNode:'estimate',history:{furthest:'close'}}),'A');
  assert.equal(signingOrigin({intakeNode:'signed',history:{furthest:'filed'}}),'B');
  assert.equal(signingOrigin({history:{platformTransfer:true}}),'platform');
  const signed={nodes:{signed:'2025-04'},signingOrigin:'A',contract:{amount:150,currency:'美元'},
    reviews:{estimate:{contractAmount:100,contractCurrency:'美元'}}};
  const adjustment={month:'2025-04',amount:120,currency:'欧元',usd:150};
  assert.deepEqual(signingIssues(null,signed,[adjustment]),[]);
  assert.equal(signingIssues(null,signed,[{...adjustment,usd:undefined}]).length,1);
  assert.equal(signingIssues(null,signed,[{...adjustment,month:'2025-05'}]).length,1);
  assert.equal(signingIssues(null,signed,[adjustment,{...adjustment,usd:100}]).length,1);
  assert.equal(signingIssues(signed,{...signed,reviews:{estimate:{contractAmount:90,contractCurrency:'美元'}}}).length,1);
});

import { validateEffectivenessEvents } from '../dist/operations.mjs';
import { contractAt } from '../dist/revisions.mjs';
import { formatMoneyControl } from '../dist/money-input.mjs';
import { asDate, nowMonth } from '../dist/catalog.mjs';

test('139.0.2 首页原币、折美元与待补数量均排除示例', () => {
  const real = {department:'非洲一部', nodes:{signed:'2024'}, contract:{amount:100,currency:'欧元',usd:110}};
  const sample = {...real,sample:true};
  assert.deepEqual(signedTotals([real,sample,{...sample,contract:{currency:'欧元',amount:25}}]),
    {totals:{美元:0,欧元:100,人民币:0},signedUSD:110,pendingUSD:0});
});

const yearly = {
  nodes:{signed:'2024',effective:'2024',close:'2024'},
  contract:{amount:100,currency:'美元'},
  contractRevisions:[{month:'2024-06',delta:20}]
};
test('139.0.2 年份精度计入同年修订，已知月份不提前使用增额', () => {
  for (const [period,total] of [['2023',100],['2024',120],['2024-05',100],['2024-06',120],['2025',120]])
    assert.equal(contractAt(yearly,period),total);
});
test('139.0.2 年份精度生效、关闭、终止及首笔正向生效', () => {
  const check = (source,nodes=yearly.nodes) => validateEffectivenessEvents({...yearly,nodes},source,'2025-12').issues;
  for (const end of ['close','terminate']) {
    const nodes = {signed:'2024',effective:'2024',[end]:'2024'};
    assert.deepEqual(check('2024-01|生效|100\n2024-06|生效|20\n2024-12|撤销|10',nodes),[]);
    assert.deepEqual(check('2024-06|生效|120',nodes),[]);
    for (const source of ['2023-12|生效|100','2024-05|生效|101','2024-06|生效|120.01',
      '2024-06|生效|100\n2025-01|撤销|1','2024-07|撤销|1'])
      assert.ok(check(source,nodes).length,source);
  }
  assert.match(check('2024-06|生效|10',{...yearly.nodes,effective:'2024-05'}).join(),/首笔/);
  assert.match(check('2024-06|生效|10',{...yearly.nodes,signed:'2024-07'}).join(),/期间/);
  assert.match(check('2024-06|生效|10',{...yearly.nodes,close:'2024-05'}).join(),/期间/);
  assert.match(check('2024-06|生效|10',{signed:'2024'}).join(),/首笔/);
  assert.deepEqual(check('2024-06|生效|10',{signed:'2024-06',effective:'2024-06',close:'2024-06'}),[]);
});

test('139.0.2 非负金额拒绝负零，允许负数时负零规范化', () => {
  for (const [raw,min,expected] of [['-0','0'],['-0.0','0'],['-0.00','0'],['0','0','0.00'],
    ['-0','-1','0.00'],['-0.01','-1','-0.01']]) {
    const control={value:raw,dataset:{minAmount:min},setCustomValidity(msg){this.error=msg}};
    formatMoneyControl(control,true);
    assert.equal(Boolean(control.error),expected===undefined,raw);
    assert.equal(control.value,expected??raw);
  }
});

test('139.0.2 上海日期不依赖 ICU 本地化的月日年顺序', t => {
  assert.match(asDate(),/^\d{4}-\d{2}-\d{2}$/);
  assert.match(nowMonth(),/^\d{4}-\d{2}$/);
  const native=Intl.DateTimeFormat;
  t.mock.method(Intl,'DateTimeFormat',function(_locale,opts) {
    assert.equal(opts.timeZone,'Asia/Shanghai');
    const us=new native('en-US',opts);
    const rollover=new Date('2024-12-31T16:01:00Z');
    return {format:()=>us.format(rollover),formatToParts:()=>us.formatToParts(rollover)};
  });
  assert.equal(asDate(),'2025-01-01');
  assert.equal(nowMonth(),'2025-01');
});

import {actualUsd} from '../dist/operations.mjs';

test('139.0.3 逐笔生效与撤销按规范千分位读取两列金额', () => {
  const project = {nodes:{signed:'2024-01',effective:'2024-04'},contract:{amount:1000,currency:'欧元',usd:1100}};
  const result = validateEffectivenessEvents(project,'2024-04 | 生效 | 1,000 | 1,100\n2024-05 | 撤销 | 100 | 110.05');
  assert.deepEqual(result.issues,[]);
  assert.deepEqual(result.rows,[{month:'2024-04',amount:1000,usd:1100},{month:'2024-05',amount:-100,usd:110.05}]);
  const issues=[];
  assert.deepEqual(actualUsd(' 1,100.50 ','欧元','生效',issues),{usd:1100.5});
  assert.deepEqual(actualUsd('  ','欧元','生效',issues),{});
  assert.deepEqual(issues,[]);
});

test('139.0.3 原币和折合美元拒绝错误分组、科学记数和超精度金额', () => {
  const project = {nodes:{signed:'2024-01',effective:'2024-04'},contract:{amount:10000,currency:'欧元',usd:11000}};
  for(const invalid of ['1,,100','1,10','10,00','1e3','0x10','1.000','1,100.001','-1','0']) {
    for(const pair of [[invalid,'100'],['100',invalid]]) {
      const result=validateEffectivenessEvents(project,'2024-04 | 生效 | '+pair.join(' | '));
      assert.ok(result.issues.length,pair.join('|'));
    }
  }
});
