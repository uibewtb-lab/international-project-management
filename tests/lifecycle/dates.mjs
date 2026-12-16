// Independent chronology oracle. Do not import the program's date-rule arrays.
import assert from 'node:assert/strict';
import {levels,nodeNames} from '../../dist/catalog.mjs';
import {correctedDateIssues,nodeDateConflicts} from '../../dist/corrections.mjs';
import {historyApplicableNodes,historyReachedNodes,validateHistorical} from '../../dist/history.mjs';
import {preflightHistory} from '../../dist/historical-xlsx.mjs';
const allowedBefore={
  filed:[],approved:[],salesTeam:['approved'],estimate:['approved'],
  signed:['approved','estimate'],effective:['signed'],transfer:['signed'],
  terminate:['approved','salesTeam','estimate','signed','effective'],deliveryTeam:[],
  budget:['approved','estimate','signed'],training:[],factoryAcceptance:['signed'],
  shipment:['signed'],acceptance:['signed','shipment'],finalAcceptance:['signed','shipment','acceptance'],
  settlement:['budget','transfer'],forecast:['approved','estimate','signed','budget','transfer'],
  final:['approved','estimate','signed','budget','transfer','forecast'],
  close:Object.keys(nodeNames).filter(k=>!['filed','close','terminate'].includes(k))
};
assert.deepEqual(Object.keys(nodeNames).sort(),Object.keys(allowedBefore).sort());
const stats={pair:0,edit:0,history:0,resave:0,excel:0,multi:0};
const today='2026-12';
const issue=(a,b)=>nodeNames[a]+'不能早于'+nodeNames[b]+'。';
const ordered=(a,b)=>a!==b&&(b==='filed'||allowedBefore[a].includes(b));
const pairs=[['2024-03','2024-04',true],['2024-04','2024-04',false],['2025-01','2024-12',false],
  ['2023-12','2024-01',true],['2023','2024-01',true],['2024','2024-12',false],
  ['2024-01','2024',false],['2024','2025',true],['','2025-03',false],['2023-01','',false]];
for(const level of levels){
  const keys=Object.keys(nodeNames).filter(k=>!(level==='小额纯贸易'&&k==='approved')&&
    !(level!=='重点项目'&&['salesTeam','deliveryTeam'].includes(k)));
  for(const a of keys)for(const b of keys){
    if(a===b)continue;
    for(const [end,start,reverse] of pairs){
      const project={level,nodes:{[a]:end,[b]:start}};
      const blocked=reverse&&ordered(a,b);
      for(const previous of [null,{nodes:{...project.nodes,[a]:'2020-10'}},{nodes:{...project.nodes,[b]:'2020-10'}}]){
        const errors=nodeDateConflicts(previous,project);
        assert.equal(errors.includes(issue(a,b)),blocked,JSON.stringify({a,b,end,start,errors}));
        stats.pair++;
      }
      assert.deepEqual(nodeDateConflicts(project,{...project,manager:'新负责人'}),[]);
      if(end&&start&&ordered(a,b)){
        for(const k of [a,b]){
          const previous={nodes:{...project.nodes,[k]:'2020-06'}};
          const next={...project,history:{furthest:'filed'}};
          // This path may treat transfer as a late historical supplement.
          if(b==='transfer'&&a!=='close')continue;
          assert.equal(correctedDateIssues(previous,next,today).includes(issue(a,b)),blocked);
          stats.edit++;
        }
      }
    }
  }
  for(const furthest of historyApplicableNodes(level)){
    if(furthest==='terminate')continue; // All termination prefixes exercised by browser.mjs.
    const reached=historyReachedNodes(level,furthest);
    const nodes=Object.fromEntries(reached.map(k=>[k,'2024-05']));
    const base={name:'日期验证',country:'示例国',department:'非洲一部',owner:'客户',manager:'甲',level,
      furthest,kind:furthest==='close'?'C':nodes.signed?'B':'A',nodes,
      approvalReview:nodes.approved?{amount:{contractAmount:'100',contractCurrency:'美元'}}:undefined,
      ...(nodes.signed?{actual:'100',currency:'美元'}:{})};
    const previous=validateHistorical(base,[],today).project;
    function verify(draft,block,label){
      const check=validateHistorical(draft,[],today);
      assert.equal(check.errors.length>0,block,JSON.stringify({label,level,furthest,errors:check.errors}));
      stats.history++;
      for(const entrySource of ['filing','history']){
        const original={...previous,entrySource};
        if(entrySource==='filing')delete original.history;
        const snapshot=structuredClone(original);
        const edit=validateHistorical({...draft,manual:true,previous:original},[],today);
        assert.equal(edit.errors.length>0,block,JSON.stringify({label,entrySource,level,furthest,errors:edit.errors}));
        assert.deepEqual(original,snapshot,'failed mutation guard');
        stats.resave++;
      }
      const excel=preflightHistory([{row:17,draft,formulas:[]}],[]);
      assert.equal(excel.accepted.length,block?0:1,label);
      assert.equal(excel.results[0].row,17);
      stats.excel++;
    }
    verify(base,false,'same month');
    for(const a of reached)for(const b of reached){
      if(!ordered(a,b)||(b==='transfer'&&a!=='close'))continue;
      for(const [key,value] of [[a,'2024-04'],[b,'2024-06']]){
        verify({...base,nodes:{...nodes,[key]:value}},true,a+'/'+b+'/'+key);
      }
    }
  }
  const both={level,nodes:{signed:'2024-08',budget:'2024-06',effective:'2024-05',forecast:'2025-01',final:'2024-12'}};
  const errors=correctedDateIssues({nodes:{}},both,today);
  for(const [a,b] of [['budget','signed'],['effective','signed'],['final','forecast']]){
    assert.ok(errors.includes(issue(a,b)));stats.multi++;
  }
  const late={level,history:{furthest:'final'},nodes:{transfer:'2025-07',final:'2025-03',close:'2025-05'}};
  assert.deepEqual(nodeDateConflicts(null,late),[issue('close','transfer')]);
}
console.log('Lifecycle dates',stats);
assert.deepEqual(stats,{pair:25620,edit:2800,history:859,resave:1718,excel:859,multi:9},'review coverage before changing baseline');
