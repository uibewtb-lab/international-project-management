import assert from 'node:assert/strict';
import { nextStep, pending } from '../../dist/workflow.mjs';
import {readFileSync} from 'node:fs';
import {levels,currencies} from '../../dist/catalog.mjs';
import {correctedDateIssues,rollbackProgress} from '../../dist/corrections.mjs';
import {updateDeliveryStage,validateDeliveryActuals} from '../../dist/delivery.mjs';
import {annualActualTotals,signedTotals,validateEffectivenessEvents} from '../../dist/operations.mjs';
import {updateSubcontracts,syncSubcontractSettlement,correctSubcontract} from '../../dist/contracts.mjs';
import {settlementProgress} from '../../dist/project-state.mjs';
import {vendorTotals} from '../../dist/vendor-totals.mjs';
import {saveProjects,decodeProjects} from '../../dist/storage.mjs';
import {suggestAllocations,receiptBalances} from '../../dist/receipt-allocation.mjs';
import {projectPlanComparison,listAlerts} from '../../dist/comparison.mjs';
import {mergeFields} from '../../dist/backup-data.mjs';
import {preflightHistory} from '../../dist/historical-xlsx.mjs';
import {validateHistorical} from '../../dist/history.mjs';
import {applyProgress} from '../../dist/progress.mjs';
const sample=JSON.parse(readFileSync(new URL('sample.json',import.meta.url)));
const today='2026-12';
let stored;
const readBack=p=>{
  const store={setItem:(k,v)=>{stored=v;}};
  saveProjects(store,'test',[p]);
  return decodeProjects(stored)[0];
};
const failures=(r,expected)=>assert.equal(r.issues.length>0,expected,JSON.stringify(r.issues));
const count={contracts:0,delivery:0,finance:0,order:0};
function* orders(items){
  if(!items.length)yield [];
  for(const k of items)for(const rest of orders(items.filter(i=>i!==k)))yield [k,...rest];
}
for(const level of levels)for(const currency of currencies){
  const nodes={filed:'2021-01',approved:'2021-02',estimate:'2021-03',signed:'2021-04',
    effective:'2021-05',transfer:'2021-06',budget:'2021-08',forecast:'2022-02'};
  if(level==='小额纯贸易')delete nodes.approved;
  const contract={amount:100,currency,usd:currency==='美元'?100:120};
  const base={id:'t',level,name:'测试',country:'示例国',department:'非洲一部',nodes,plan:{},contract};
  for(const month of ['2022-01','2022-02','2022-03'])for(const historical of [true,false])
    for(const exempt of [false,true])for(const reverse of [false,true]){
      const rows=structuredClone(sample.subcontracts);
      rows.forEach(c=>{c.currency=currency;});
      const settlements=rows.map(({id,settlement},i)=>({id,settlement:{...settlement,month:i?month:'2022-01'}}));
      rows.forEach(c=>delete c.settlement);
      if(exempt){
        Object.assign(rows[0],{settlementMode:'exempt',settlementExemption:'测试依据'});
        settlements.shift();
      }
      if(reverse)settlements.reverse();
      let p=base;
      for(const [i,item] of settlements.entries()){
        const r=updateSubcontracts(p,i?[]:rows,[item],today,historical);
        failures(r,false);
        p=readBack(syncSubcontractSettlement({...p,subcontracts:r.contracts}));
        const done=i===settlements.length-1;
        assert.equal(settlementProgress(p).month,done?month:'');
        assert.equal(p.nodes.settlement,done?month:undefined);
        assert.equal(vendorTotals([p],{currency}).amounts.get(currency),2000);
        assert.equal(signedTotals([p]).signedUSD,contract.usd);
        assert.deepEqual(correctedDateIssues(null,p,today),[]);
      }
      const closed={...p,nodes:{...p.nodes,close:'2022-04'}};
      const id=rows[1].id;
      for(const [k,v,bad] of [['month','2022-05',true],['month','2022-04',false],
        ['month','2021-12',true],['balance',11,true],['amount',-1,true]]){
        failures(correctSubcontract(closed,id,{[k]:v},true,today),bad);
      }
      failures(correctSubcontract(p,id,{month:'2021-07'},false,today),true);
      assert.ok(correctedDateIssues(p,{...p,nodes:{...p.nodes,budget:'2021-11'}},today).length);
      assert.ok(correctedDateIssues(p,{...p,nodes:{...p.nodes,close:'2021-12'}},today).length);
      count.contracts++;
    }
  const full={...base,nodes:{...nodes,shipment:'2022-01',acceptance:'2022-03',finalAcceptance:'2022-05',close:'2022-06'}};
  for(const [kind,month,bad] of [['shipments','2022-04',true],['shipments','2022-03',false],
    ['provisional','2021-12',true],['provisional','2022-06',true],['provisional','2022-01',false],
    ['finalAcceptance','2022-02',true],['finalAcceptance','2022-07',true],['finalAcceptance','2022-06',false]]){
    failures(updateDeliveryStage(full,kind,month,[],today),bad);count.delivery++;
  }
  for(const kind of ['training','factory','shipments','provisional','finalAcceptance','receipts']){
    const row={name:'测试',month:'2021-03',currency,amount:10,venue:'在华培训'};
    failures(validateDeliveryActuals({[kind]:[row]},base,today),kind!=='training');
    const prior={...base,deliveryActuals:{[kind]:[{...row,month:'2022-08'}]}};
    assert.ok(correctedDateIssues(prior,{...prior,nodes:{...nodes,close:'2022-07'}},today).length);
    count.delivery++;
  }
  const {signed,effective,transfer,budget,forecast,...before}=nodes;
  const withoutEstimate={...base,nodes:before,contract:null};
  assert.match(applyProgress(withoutEstimate,{signed},base.plan,contract,today).issues.join(),/无法核验签约金额/);
  const start={...withoutEstimate,reviews:{estimate:{contractAmount:100,contractCurrency:currency}}};
  for(const usd of [undefined,0,100,-1]){
    const actual={...contract,usd};
    const invalid=usd===-1||(currency!=='美元'&&usd==null);
    failures(applyProgress(start,{signed},base.plan,actual,today),invalid);
    const draft={...base,nodes:{...before,signed},kind:'B',furthest:'signed',owner:'客户',manager:'甲',
      actual:'100',currency,usd:usd==null?'':String(usd)};
    assert.equal(validateHistorical(draft,[],today).errors.length>0,invalid);
    const sheet=preflightHistory([{row:9,draft,formulas:[]}],[]);
    assert.equal(sheet.accepted.length,invalid?0:1);
    assert.equal(sheet.results[0].row,9);
    count.finance++;
  }
  const rolled=rollbackProgress({...start,contract,nodes:{...before,signed}},'signed','更正');
  failures(rolled,false);
  assert.equal(signedTotals([rolled.project]).signedUSD,0);
  const again=applyProgress(rolled.project,{signed},base.plan,contract,today);
  failures(again,false);
  assert.equal(signedTotals([readBack(again.project)]).signedUSD,contract.usd);
  // Cross the order of plan, actuals, settlement, partial activation and metadata edit.
  const plans=[40,60].map((amount,i)=>({id:'p'+i,amount,currency,managed:true,name:'计划'+i,month:'2022-0'+(i+1)}));
  const receipts=[55,45].map((amount,i)=>({id:'r'+i,amount,currency,managed:true,name:'到账'+i,month:'2022-0'+(2*i+1),allocations:[]}));
  for(const sequence of orders(['plan','actual','settled','events','edit'])){
    let p=structuredClone(base);
    for(const operation of sequence){
      if(operation==='plan')p.deliveryPlan={receipts:structuredClone(plans)};
      if(operation==='actual')p.deliveryActuals={receipts:structuredClone(receipts)};
      if(operation==='settled')p.subcontracts=structuredClone(sample.subcontracts);
      if(operation==='events'){
        const result=validateEffectivenessEvents(p,'2021-05|生效|80\n2022-01|撤销|10',today);
        failures(result,false);p.effectiveEvents=result.rows;
      }
      if(operation==='edit')p=mergeFields(p,{manager:'乙'});
      if(p.deliveryPlan&&p.deliveryActuals){
        const rows=p.deliveryActuals.receipts;
        for(const {rowId,...part} of suggestAllocations(plans,rows))rows.find(r=>r.id===rowId).allocations.push(part);
        const balances=receiptBalances(plans,rows);
        assert.ok(!balances.invalid&&[...balances.due.values(),...balances.free.values()].every(v=>v===0));
      }
      p=readBack(p);
      assert.equal(signedTotals([p]).signedUSD,contract.usd);
    }
    const total=metric=>annualActualTotals([p],metric,2026).years.reduce((s,y)=>s+(y.totals[currency]||0),0);
    assert.equal(p.effectiveEvents.reduce((s,e)=>s+e.amount,0),70);
    // The trend begins in 2022. The 2021 activation is outside this series.
    assert.equal(total('effective'),-10);assert.equal(total('receipts'),100);
    assert.equal(p.manager,'乙');assert.equal(p.nodes.settlement,'2022-01');
    assert.deepEqual(projectPlanComparison(p,'2023-01').batches.filter(x=>x.deliveryKind==='receipts').map(x=>x.actual),['2022-01','2022-03']);
    assert.equal(listAlerts([{...p,nodes:{...p.nodes,close:'2023-02'}}],'2023-03-01').length,0);
    count.order++;
  }
}
assert.deepEqual(count,{contracts:216,delivery:126,finance:36,order:1080});

// 分包结算可从推进页办理，但不占用项目主待办。
for (const level of levels) {
  const nodes = Object.fromEntries(['filed','approved','salesTeam','estimate','signed','effective',
    'transfer','deliveryTeam','budget','shipment','acceptance'].map(k => [k,'2022-01']));
  const rows = sample.subcontracts.map(({settlement, ...c}) => c);
  for (const subcontracts of [[], rows, [sample.subcontracts[0],rows[1]], sample.subcontracts,
    rows.map(c => ({...c,settlementExemption:'制度免办'}))]) {
    const p = {level, nodes, subcontracts, plan:{}};
    assert.equal(nextStep(p),'预决算');
    if (subcontracts === rows) assert.ok(pending(p).includes('settlement'));
    const after = {...p,nodes:{...nodes,forecast:'2022-02'}};
    assert.equal(nextStep(after),'最终验收');
    assert.equal(nextStep({...after,workState:'finished'}),'最终验收');
    assert.equal(nextStep({...after,nodes:{...after.nodes,finalAcceptance:'2022-03',final:'2022-04'}}),'履约关闭');
    assert.equal(nextStep({...after,nodes:{...after.nodes,close:'2022-05'}}),'—');
  }
}
console.log('Lifecycle relations',count);
