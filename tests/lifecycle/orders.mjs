// Traverse every enabled edge. Only merge prefixes after comparing actual domain state.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {applyProgress} from '../../dist/progress.mjs';
import {rollbackProgress,rollbackNode,correctedDateIssues} from '../../dist/corrections.mjs';
import {pending} from '../../dist/workflow.mjs';
import {decodeProjects} from '../../dist/storage.mjs';
import {levels} from '../../dist/catalog.mjs';
const sample=JSON.parse(readFileSync(new URL('sample.json',import.meta.url)));
const {plan,contract,reviews,teams,effectiveActualMoney,subcontracts}=sample;
const today='2026-12';
const canonical=p=>JSON.parse(JSON.stringify(p));
function advance(p,key) {
  const changes={},extra={reviews,teams,marketingMembers:teams.salesTeam.members};
  if(key==='contracts') extra.contracts=subcontracts.map(({settlement,...row})=>row);
  else if(key.startsWith('settle-')) {
    const {id,settlement}=subcontracts[Number(key.at(-1))];
    extra.settlements=[{id,settlement}];
  } else {
    changes[key]=key==='terminate'?'2022-05':sample.nodes[key];
    if(key==='effective')extra.effectiveActualMoney=effectiveActualMoney;
  }
  const r=applyProgress(p,changes,plan,contract,today,extra);
  assert.deepEqual(r.issues,[],[p.level,key,Object.keys(p.nodes),r.issues].join(' '));
  return canonical(r.project);
}
const totals={states:0,edges:0,paths:0,terminated:0,undo:0};
const reprocessed=new Set();
function explore(level,skipForecast,training,factory) {
  // Fixed business profile. Prerequisites constrain this scenario, not arbitrary user input.
  const deps={
    approved:[],estimate:['approved'],signed:['estimate'],effective:['signed'],transfer:['signed'],
    deliveryTeam:['transfer'],budget:['signed'],contracts:['budget'],
    'settle-0':['contracts','transfer'],'settle-1':['contracts','transfer'],
    training:['signed'],factoryAcceptance:['signed'],shipment:['signed'],acceptance:['shipment'],
    finalAcceptance:['acceptance'],forecast:['transfer','budget'],final:['transfer','budget','forecast']
  };
  if(level==='小额纯贸易'){delete deps.approved;deps.estimate=[];}
  if(level!=='重点项目')delete deps.deliveryTeam;
  if(skipForecast){delete deps.forecast;deps.final.pop();}
  if(!training)delete deps.training;
  if(!factory)delete deps.factoryAcceptance;
  deps.close=Object.keys(deps);
  const keys=Object.keys(deps);
  const bits=Object.fromEntries(keys.map((k,i)=>[k,1<<i]));
  const required=keys.map(k=>deps[k].reduce((m,a)=>m|bits[a],0));
  const states=new Map();
  function walk(mask,p) {
    const known=states.get(mask);
    if(known){
      assert.deepEqual(p,known.p,'order-dependent result '+level+' '+mask);
      return known.paths;
    }
    totals.states++;
    const start=JSON.stringify(p);
    const [saved]=decodeProjects('['+start+']');
    assert.deepEqual(canonical(saved),p);
    if(mask===2**keys.length-1){
      assert.ok(p.nodes.close && p.nodes.settlement);
      assert.deepEqual(pending(p),[]);
      assert.equal(Boolean(p.nodes.forecast),!skipForecast);
      states.set(mask,{p,paths:1});
      return 1;
    }
    let paths=0;
    for(const [i,key] of keys.entries()){
      if(mask&bits[key] || (mask&required[i])!==required[i])continue;
      const next=advance(p,key);
      assert.equal(JSON.stringify(p),start,'mutated previous project');
      if(key.startsWith('settle-')){
        assert.ok(next.subcontracts[Number(key.at(-1))].settlement);
        assert.equal(Boolean(next.nodes.settlement),next.subcontracts.every(c=>c.settlement));
      } else if(key==='contracts') assert.equal(next.subcontracts.length,2);
      else assert.equal(next.nodes[key],sample.nodes[key]);
      assert.deepEqual(correctedDateIssues(p,next,today),[]);
      totals.edges++;
      paths+=walk(mask|bits[key],next);
      const undo=key.startsWith('settle-')?'settlement':key;
      const label=level+':'+undo;
      if(!reprocessed.has(label)&&rollbackNode(next)===undo){
        const back=rollbackProgress(next,undo,'测试退回');
        assert.deepEqual(back.issues,[]);
        assert.ok(!back.project.nodes[undo]);
        let again=back.project;
        if(undo==='settlement'){
          for(const [i,c] of again.subcontracts.entries())if(!c.settlement)again=advance(again,'settle-'+i);
        } else again=advance(again,key);
        assert.deepEqual(again.nodes,next.nodes);
        reprocessed.add(label);totals.undo++;
      }
    }
    assert.ok(Number.isSafeInteger(paths)&&paths>0);
    states.set(mask,{p,paths});
    return paths;
  }
  const initial={level,id:'demo',nodes:{filed:'2020-12'},plan:{},department:'非洲一部',optionalExecution:{
    training:training?'applicable':'notApplicable',factoryAcceptance:factory?'applicable':'notApplicable'}};
  totals.paths+=walk(0,initial);
  if(!skipForecast&&training&&factory){
    let p=initial;
    for(const k of ['filed','approved','estimate','signed','effective']){
      if(k==='approved'&&!deps.approved)continue;
      if(k!=='filed')p=advance(p,k);
      const ended=advance(p,'terminate');
      assert.deepEqual(pending(ended),[]);
      const back=rollbackProgress(ended,'terminate','复核');
      assert.deepEqual(advance(back.project,'terminate').nodes,ended.nodes);
      totals.terminated++;
    }
    for(const k of keys.filter(k=>!['contracts','settle-0','settle-1'].includes(k)).concat('settlement'))
      assert.ok(reprocessed.has(level+':'+k),'missing rollback '+k);
  }
}
for(const level of levels)for(const skip of [false,true])for(const training of [true,false])for(const factory of [true,false])
  explore(level,skip,training,factory);
console.log('Lifecycle graph',totals);
assert.deepEqual(totals,{states:9160,edges:33676,paths:189757920,terminated:14,undo:45},'review graph coverage before changing baseline');
