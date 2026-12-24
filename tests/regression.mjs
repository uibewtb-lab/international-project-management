import vm from 'node:vm';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

class XMLNode {
 constructor(value){Object.assign(this,value);this.children=value.children.map(x=>new XMLNode(x));}
 getAttribute(name){return this.attributes.find(x=>x.name===name)?.value??null;}
 getElementsByTagNameNS(_,name){return this.children.flatMap(n=>[...(n.name===name?[n]:[]),...n.getElementsByTagNameNS(_,name)]);}
 querySelector(name){return this.getElementsByTagNameNS('*',name)[0];}
}
globalThis.DOMParser=class {
 parseFromString(text){
  const parsed=execFileSync(process.env.PYTHON||'python3',['-c',`
from lxml import etree
import sys,json
def convert(e):
 attrs=[dict(name=k,localName=etree.QName(k).localname,prefix=next((p for p,u in e.nsmap.items() if p and u==etree.QName(k).namespace),None),value=v) for k,v in e.attrib.items()]
 return dict(name=etree.QName(e).localname,attributes=attrs,textContent=''.join(e.itertext()),children=[convert(c) for c in e if isinstance(c.tag,str)])
print(json.dumps(dict(name='doc',attributes=[],textContent='',children=[convert(etree.fromstring(sys.stdin.buffer.read()))])))
`],{input:text,maxBuffer:15*1024*1024});
  return new XMLNode(JSON.parse(parsed));
 }
};

const handlers={};
const html=fs.readFileSync('build/package/Open-Offline.html','utf8');
const bundle=html.match(/<script>\n([\s\S]*?)<\/script>/)[1];
const cells=new Map();
const element=key=>{
 if(!cells.has(key)){
  cells.set(key,{innerHTML:'',textContent:'',addEventListener(type,cb){handlers[key+':'+type]=cb;},
   showModal(){this.open=true;},close(){this.open=false;},contains(node){return Boolean(node.inDialog);},focus(){},scrollIntoView(){},querySelector:element,querySelectorAll:()=>[],classList:{toggle(){}}});
 }
 return cells.get(key);
};
const form=element('#history-manual');
form.dataset={id:'test'};
form.elements={kind:{value:'B'},level:{value:'一般项目'},furthest:{value:'signed'},beforeTermination:{value:''},
 'actual-domestic':{value:''},'actual-settlement':{value:''}};
let selectedDownload;
const stored=new Map();
const sandbox={
 TextDecoder, TextEncoder, URL, URLSearchParams, Blob, File, atob, DecompressionStream, DOMParser, crypto, setTimeout, clearTimeout,
 FormData:class {constructor(form) {
  const values=new Map(Object.entries(form.values));
  values.getAll=key=>Array.isArray(values.get(key))?values.get(key):values.has(key)?[values.get(key)]:[];
  return values;
 }},
 window:{addEventListener(type,handler){handlers['window:'+type]=handler;},scrollTo(){},confirm:()=>true},
 location:{value:'',get hash(){return this.value;},set hash(value){this.value=value&&!value.startsWith('#')?'#'+value:value;}},
 localStorage:{getItem:key=>stored.get(key)??null,setItem:(key,value)=>stored.set(key,value)},
 document:{querySelector:element,querySelectorAll:()=>[],getElementById:id=>element('#'+id),
  addEventListener:(key,val)=>{handlers[key]=val;},
  body:{append(){}},createElement(){return {click(){selectedDownload=this;},remove(){}};}}
};
const context=vm.createContext(sandbox);
function start(){ vm.runInContext(bundle.replace(/installProjectBackup\(\{\s*getProjects:/, 'globalThis.editQA={saveProjectBasicEdit,progressOption:offlineModules["ui-progress.mjs"].progressOption,syncProgressJump,toggleProgressBatch,details,editProject,progressForm,historyManual,newForm,historyUpload,approvalAmountForm,trainingEditor,deliveryStageEditor,milestonePlanEditor,teamEditor,subcontractCorrectionEditor,rollbackForm}; installProjectBackup({getProjects:')+`
  globalThis.models=offlineModules['model.mjs'];
  globalThis.history=offlineModules['history.mjs'];
  globalThis.lifecycle=offlineModules['lifecycle.mjs'];
  globalThis.workbook=offlineModules['historical-xlsx.mjs'];
 `,context); }
start();
const render=sandbox.editQA;
const M=sandbox.models;
const base={id:'test',name:'测试项目',level:'重点项目',department:'非洲一部',country:'示例国',owner:'甲',manager:'乙',nodes:{filed:'2025-01',approved:'2025-01',estimate:'2025-01',signed:'2025-02',effective:'2025-03',budget:'2025-04'},plan:{},reviews:{approved:{},budget:{}},teams:{salesTeam:{status:'established',members:[{name:'甲',role:'负责人'}]}},subcontracts:[{id:'sub-1',vendor:'示例供应商',title:'合同编号',currency:'人民币',month:'2025-04',status:'履约中',amount:20}],contract:{currency:'美元',amount:10}};
for(const p of [base,{...base,history:{furthest:'budget',signed:true}}, {...base,level:'小额纯贸易'}, {...base,nodes:{filed:'2025-01'}}]){
 render.details(p);
 const detail=element('#dialog-content').innerHTML;
 assert.match(detail,/data-action="edit"/);
 assert.doesNotMatch(detail.slice(detail.indexOf('<dl class="facts">')),/data-action=/);
 render.editProject(p);
 const markup=element('#dialog-content').innerHTML;
 assert.match(markup,/data-project-edit-hub="test"/);
 assert.match(markup,/name="edit-risk"/);
 assert.match(markup,/data-action="correct-contract"/);
 assert.match(markup,/data-unified-history-plan/);
}
console.log('Passed read-only detail cards and edit placement by source, level and stage.');
stored.set('intl-project-desk-v1',JSON.stringify([base]));
handlers['window:storage']({key:'intl-project-desk-v1',newValue:stored.get('intl-project-desk-v1')});
const rendered=element('#dialog-content');
const normalQuery=rendered.querySelector;
rendered.querySelector=selector=>selector==='[data-project-edit-hub]'?(rendered.innerHTML.includes('data-project-edit-hub="test"')?{dataset:{projectEditHub:'test'}}:null):normalQuery(selector);
const open=(action,extras={})=>handlers.click({target:{closest:()=>({dataset:{action,id:'test',...extras}})}});
open('edit');
open('correct-contract',{contractId:'sub-1'});
assert.match(rendered.innerHTML,/id="correct-subcontract"/);
open('cancel');
assert.match(rendered.innerHTML,/data-project-edit-hub="test"/);
open('cancel');
assert.doesNotMatch(rendered.innerHTML,/data-project-edit-hub/);
open('edit');
await handlers.submit({preventDefault(){},target:{id:'edit-project',dataset:{id:'test'},querySelector:element,values:{
 name:base.name,department:base.department,country:base.country,owner:base.owner,manager:base.manager,
 'edit-risk':'高','edit-issue':'测试跟进'
}}});
assert.equal(JSON.parse(stored.get('intl-project-desk-v1'))[0].progressNotes.issue,'测试跟进');
console.log('Passed contract subeditor cancel back to edit page and saving follow-up notes.');
for(const [project,id] of [[base,'history-manual'],[{...base,history:{furthest:'budget',signed:true}},'history-manual']]){
 render.editProject(project);
 const html=rendered.innerHTML;
 const header=html.split('</header>')[0];
 assert.match(header,/data-action="cancel"/);
 assert.ok(header.includes('type="submit" form="'+id+'">保存修改'));
 assert.ok(html.includes('<form id="'+id+'"'));
 assert.equal((html.match(/保存修改/g)||[]).length,1);
 assert.match(html,/data-edit-validation role="alert"/);
}
console.log('Passed sticky header action binding for both edit forms.');
const teamProject={...base,teams:{...base.teams,deliveryTeam:{status:'established',members:[{name:'执行成员',role:'经理'}]}},nodes:{...base.nodes,deliveryTeam:'2025-03'}};
for(const p of [teamProject,{...teamProject,history:{furthest:'budget',signed:true}}]){
 render.details(p);
 assert.match(rendered.innerHTML,/class="member-list"/);
 assert.match(rendered.innerHTML,/执行成员/);
 render.editProject(p);
 assert.match(rendered.innerHTML,/执行项目组成员名单[\s\S]*?已成立/);
 assert.equal((rendered.innerHTML.match(/执行成员/g)||[]).length,1);
 assert.doesNotMatch(rendered.innerHTML,/class="member-list"|项目组管理/);
}
render.editProject(base);
assert.match(rendered.innerHTML,/data-action="deliveryTeam-edit"/);
assert.match(rendered.innerHTML,/data-action="deliveryTeam-skip"/);
console.log('Passed team roster badges, read-only detail summary, and formation controls.');
const visible={...base,nodes:{...base.nodes,approved:'2025-01'},plan:{}};
const candidates=[
 ['progress',()=>render.progressForm({...visible,nodes:{filed:'2025-01'}})],
 ['history-manual',()=>render.historyManual(null,'B')],
 ['new-project',()=>render.newForm()],
 ['history-upload',()=>render.historyUpload()],
 ['approval-amount',()=>render.approvalAmountForm(visible)],
 ['training-edit',()=>render.trainingEditor(visible)],
 ['shipment-edit',()=>render.deliveryStageEditor(visible,'shipments')],
 ['acceptance-edit',()=>render.deliveryStageEditor(visible,'provisional')],
 ['front-plan',()=>render.milestonePlanEditor(visible,true)],
 ['delivery-plan',()=>render.milestonePlanEditor(visible)],
 ['team-edit',()=>render.teamEditor(visible,'salesTeam')],
 ['correct-subcontract',()=>render.subcontractCorrectionEditor(visible,'sub-1',false)],
 ['rollback-progress',()=>render.rollbackForm(visible,'budget')]
];
for(const [id,show] of candidates){
 show();
 const html=rendered.innerHTML, [head,body]=html.split('</header>');
 assert.ok(head.includes('type="submit" form="'+id+'"'),id);
 assert.match(head,/data-action="cancel"/,id);
 assert.doesNotMatch(body,/type="submit"|class="dialog-actions"/,id);
 assert.match(body,/data-edit-validation role="alert"/,id);
}
console.log('Verified '+(candidates.length+2)+' form variants with a single header submit and cancel.');
const {progressOption,syncProgressJump,toggleProgressBatch}=sandbox.editQA;
for(const [name,value,target] of [['batchNode','shipments','progress-batch-shipments'],['node','settlement','settlement-section'],['effectiveFollowUp','effective','progress-effective']]){
 const html=progressOption(name,value,'节点名称',{hint:'填写说明',target});
 assert.match(html,/<div class="progress-option-detail" hidden>\s*<small[^>]*>填写说明<\/small>\s*<button/);
 const detail={hidden:true};
 const checkbox={value,checked:false,closest:s=>s==='.progress-option'?{querySelector:()=>detail}:null,setAttribute(){}};
 const card={hidden:true,disabled:true};
 const update=()=>name==='batchNode'?toggleProgressBatch({querySelector:()=>card},checkbox):syncProgressJump(checkbox);
 for(const state of [true,false]){
  checkbox.checked=state;update();
  assert.equal(detail.hidden,!state);
  if(name==='batchNode') assert.equal(card.hidden,!state);
 }
}
console.log('Instructions and shortcut expand and collapse as a single unit.');
for(const p of [{...base,nodes:{filed:'2025-01'}},{...base,history:{furthest:'budget',signed:true}}]){
 render.editProject(p);
 const markup=element('#dialog-content').innerHTML;
 const lastCard=markup.match(/<section class="fieldset" data-project-follow-up><h3>备注<\/h3>[\s\S]*?<\/section>\s*<\/form>/);
 assert.ok(lastCard, 'Follow-up must be the last card in both edit forms');
 assert.match(markup,/<select name="furthest" required>/);
 assert.match(markup,/<form id="history-manual"/);
}
const historical={...base,owner:'',manager:'',nodes:{filed:'2023',signed:'2024-01'},
 history:{signed:true,furthest:'signed',incomplete:['estimate'],expectedMonths:{},note:'原备注'},
 contract:{currency:'欧元',amount:100,usd:null}};
const simple=sandbox.editQA.saveProjectBasicEdit(
 new Map([['edit-risk','中'],['edit-blocker','旧项目跟进'],['edit-issue','']]),historical,new Set(['edit-risk','edit-blocker']));
assert.equal(simple.issues.length,0);
assert.equal(simple.project.nodes.filed,'2023');
assert.equal(simple.project.contract.usd,null);
assert.deepEqual(simple.project.history,historical.history);
const H=sandbox.history;
const filed={...base,id:'filed',level:'一般项目',nodes:{filed:'2025-01'},contract:null,teams:{},reviews:{},subcontracts:[]};
const draft={...filed,previous:filed,kind:'A',furthest:'filed',manual:true,nodes:{...filed.nodes},
 actual:'',currency:'',usd:'',editChanges:new Set(['milestone-estimate']),planMonths:{estimate:'2025-03'}};
const supplemented=H.validateHistorical(draft,[]);
assert.equal(supplemented.errors.length,0,JSON.stringify(supplemented.errors));
assert.equal(supplemented.project.intakeNode,'filed');
assert.equal(M.startedAfterFiling(supplemented.project),false);
assert.equal(supplemented.project.plan.estimate,'2025-03');
const signedDraft={...historical,previous:historical,kind:'B',furthest:'signed',manual:true,
 actual:'100',currency:'欧元',usd:'',editChanges:new Set(['milestone-effective']),planMonths:{effective:'2025-04'}};
const signed=H.validateHistorical(signedDraft,[]);
assert.equal(signed.errors.length,0,JSON.stringify(signed.errors));
assert.equal(signed.project.contract.usd,null);
assert.deepEqual(Array.from(signed.project.history.incomplete),['estimate']);
const moneyChanged=H.validateHistorical({...signedDraft,actual:'110',editChanges:new Set(['actual'])},[]);
assert.ok(moneyChanged.errors.some(i=>i.field==='约合美元金额'));
const hiddenNode=H.validateHistorical({...signedDraft,kind:'A',furthest:'filed',nodes:{filed:'2023'},editChanges:new Set(['furthest'])},[]);
assert.ok(hiddenNode.errors.some(i=>i.message.includes('已有完成日期')));
console.log('Unified editor, legacy date and contract retention, source marker, and node deletion guard passed.');
const early = {...base, nodes:{...base.nodes, deliveryTeam:'2025-01'}};
assert.deepEqual(Array.from(M.correctedDateIssues(base,early)),[]);
assert.ok(M.correctedDateIssues(early,{...early,nodes:{...early.nodes,deliveryTeam:'2024-12'}}).length);
for (const previous of [undefined,base,{...base,history:{furthest:'budget',signed:true}}]) {
 for(const furthest of previous?['budget']:['signed','budget']){
  const draft={...early,previous,manual:true,kind:'B',furthest,actual:'3355000',currency:'美元',usd:'',nodes:{...early.nodes,salesTeam:'2025-01'},financials:{estimate:{contractAmount:3355000,contractCurrency:'美元',profitRate:10},budget:{contractAmount:3355000,contractCurrency:'美元',profitRate:10}}};
  if(furthest==='signed'){delete draft.nodes.effective;delete draft.nodes.budget;delete draft.financials.budget;}
  const checked=H.validateHistorical(draft,[]);
  assert.equal(checked.errors.length,0,JSON.stringify(checked.errors));
  assert.equal(M.signedAmountUSD(checked.project),3355000);
  if(!previous){
   const batch=sandbox.workbook.preflightHistory([{row:2,draft:{...draft,manual:false},formulas:[]}],[]);
   assert.equal(batch.accepted.length,1,JSON.stringify(batch.results));
  }
  assert.ok(H.validateHistorical({...draft,currency:'人民币'},[]).errors.some(x=>x.field==='约合美元金额'));
 }
}
for(const project of [base,{...base,history:{furthest:'budget',signed:true}}]){
 const members=['项目经理','技术经理','商务经理'].map(role=>({name:role,role}));
 const result=M.applyProgress(project,{deliveryTeam:'2025-01'},{},null,'2026-12',{
  teams:{deliveryTeam:{status:'established',members}}
 });
 assert.equal(result.issues.length,0,JSON.stringify(result.issues));
}
const formMock={querySelector:()=>null,querySelectorAll:()=>[],id:'history-manual',dataset:{},elements:{usd:{required:false,closest:()=>({})}}};
const changeCurrency=(value,external)=>handlers['#editor:change']({target:{
 name:'currency',value,form:formMock,matches:selector=>external&&selector==='[data-history-signing] select[name="currency"]',
 closest:selector=>selector==='form'?formMock:null
}});
changeCurrency('美元',true);
changeCurrency('人民币',false);
assert.equal(formMock.elements.usd.required,false);
changeCurrency('欧元',true);
changeCurrency('美元',false);
assert.equal(formMock.elements.usd.required,true);
console.log('Both regressions passed across history intake, edit, progress, and Excel validation.');
for(const kind of ['A','B','C']){
 render.historyManual(null,kind);
 const html=rendered.innerHTML;
 assert.doesNotMatch(html,/<h3>已达节点完成年月/);
 for(const node of ['estimate','effective','budget']) assert.match(html,new RegExp('data-history-financial="'+node+'"[\\s\\S]*?name="actual-'+node+'"'));
 assert.match(html,/id="settlement-section"[\s\S]*?name="actual-settlement"/);
}
for(const level of ['重点项目','一般项目','小额纯贸易']){
 for(const history of [undefined,{furthest:'budget',signed:true}]){
  render.editProject({...base,level,history});
  const html=rendered.innerHTML;
  assert.match(html,/data-history-signing[\s\S]*?name="actual-signed"/);
  assert.doesNotMatch(html,/<h3>已达节点完成年月/);
  assert.equal((html.match(/name="actual-signed"/g)||[]).length,1);
 }
}
const completion={hidden:true,querySelector:()=>monthInput};
const monthInput={value:'',disabled:true};
const progressMock={querySelectorAll:()=>[],id:'progress',dataset:{id:'test'},querySelector:selector=>selector.includes('data-completion')?completion:element(selector)};
const nodeCheckbox={name:'node',value:'final',checked:true,form:progressMock,matches:()=>false,closest:()=>null};
handlers['#editor:change']({target:nodeCheckbox});
assert.equal(monthInput.value,M.nowMonth());
monthInput.value='2025-02';
nodeCheckbox.checked=false;
handlers['#editor:change']({target:nodeCheckbox});
nodeCheckbox.checked=true;
handlers['#editor:change']({target:nodeCheckbox});
assert.equal(monthInput.value,'2025-02');
const template=new File([fs.readFileSync('dist/historical-import-template.xlsx')],'template.xlsx');
const money={contractAmount:10,contractCurrency:'美元',profitRate:10};
const project={...base,level:'一般项目',teams:{},subcontracts:[],reviews:{estimate:money,budget:money}};
const draftAdjustments={estimate:{month:'2025-01',amount:'12',currency:'美元',profitRate:'12.5'},
 budget:{month:'2025-04',amount:'18',currency:'美元',profitRate:'10'}};
const adjusted=M.validateFinancialAdjustments(project,{...draftAdjustments,estimate:[{...draftAdjustments.estimate,amount:8},draftAdjustments.estimate]},undefined,null);
assert.equal(adjusted.issues.length,0);
assert.equal(adjusted.project.reviews.estimate.contractAmount,10);
assert.ok(M.validateFinancialAdjustments(project,{budget:{...draftAdjustments.budget,month:'2025-01'}}).issues.length);
assert.equal(M.validateFinancialAdjustments(adjusted.project,{budget:null}).project.financialAdjustments.budget,undefined);
const {readHistoricalWorkbook,writeHistoricalWorkbook,preflightHistory}=sandbox.workbook;
assert.equal((await readHistoricalWorkbook(template)).length,0);
const exported=await writeHistoricalWorkbook(template,[adjusted.project]);
const rows=await readHistoricalWorkbook(new File([exported],'export.xlsx'));
const roundtrip=preflightHistory(rows,[]);
assert.equal(roundtrip.accepted.length,1,JSON.stringify(roundtrip.results));
assert.equal(roundtrip.accepted[0].financialAdjustments.budget.amount,18);
const lateRows = structuredClone(rows);
lateRows[0].draft.adjustments.estimate[0].month = '2025-03';
const lateImport = preflightHistory(lateRows, []);
assert.equal(lateImport.accepted.length, 0);
assert.match(JSON.stringify(lateImport.results), /概算调整不能晚于/);
assert.equal(roundtrip.accepted[0].financialAdjustments.estimate.profitRate,12.5);
assert.equal(roundtrip.accepted[0].financialAdjustments.estimate.earlier[0].amount,8);
console.log('Three intake routes, unified markup, progress defaults, adjustment validation, and workbook export/re-import passed.');
const legacyFollowUp={...base,history:{furthest:'budget',signed:true,baseline:'部分缺失',blocker:'旧卡点',note:'旧备注'},progressNotes:{risk:'中',blocker:'现卡点',issue:'现事项'}};
const forms=[()=>render.newForm(),...['A','B','C'].map(kind=>()=>render.historyManual(null,kind)),()=>render.editProject(legacyFollowUp),()=>render.progressForm(legacyFollowUp)];
for(const show of forms){
 show();
 const html=rendered.innerHTML;
 assert.equal((html.match(/data-project-follow-up/g)||[]).length,1);
 assert.match(html,/<section class="fieldset" data-project-follow-up>[\s\S]*?当前卡点\/风险[\s\S]*?特殊事项或需协调事项[\s\S]*?<\/section>\s*<\/form>/);
 assert.doesNotMatch(html,/基线完整度|备注（选填）/);
 for(const heading of html.matchAll(/<h[34]>[^<]*(?:概算|预算)调整<\/h[34]>/g)) assert.match(heading[0],/^<h3>/);
}
render.editProject(legacyFollowUp);
assert.match(rendered.innerHTML,/现卡点\s+旧卡点/);
assert.match(rendered.innerHTML,/现事项\s+旧备注/);
const cleared=render.saveProjectBasicEdit(new Map([['edit-risk','中'],['edit-blocker',''],['edit-issue','']]),legacyFollowUp,new Set(['edit-blocker','edit-issue']));
assert.equal(cleared.project.history.note,'旧备注');
render.editProject(cleared.project);
assert.doesNotMatch(rendered.innerHTML,/旧卡点|旧备注/);
console.log('Unified final follow-up card, old note preservation, clearing, and adjustment title markup passed.');
const combinedExport=await writeHistoricalWorkbook(template,[{
  ...adjusted.project,history:{...adjusted.project.history,blocker:'旧卡点'},
  progressNotes:{blocker:'新卡点'}
}]);
const combinedRows=await readHistoricalWorkbook(new File([combinedExport],'combined.xlsx'));
assert.match(JSON.stringify(combinedRows),/新卡点/);
assert.match(JSON.stringify(combinedRows),/旧卡点/);
console.log('Legacy and current blockers both survive Excel export.');

const revisionSample={...adjusted.project,
 contractRevisions:[
  {id:'a',month:'2025-05',delta:2,currency:'美元',note:'追加供货'},
  {id:'b',month:'2025-06',delta:0,currency:'美元',note:'调整付款比例和交期'}
 ],
 effectiveEvents:[{month:'2025-03',amount:10},{month:'2025-05',amount:2}]};
const revisionExport=await writeHistoricalWorkbook(template,[revisionSample]);
const revisionRows=await readHistoricalWorkbook(new File([revisionExport],'revisions.xlsx'));
const revisionImport=preflightHistory(revisionRows,[]);
assert.equal(revisionImport.accepted.length,1,JSON.stringify(revisionImport.results));
for(const key of ['contractRevisions','effectiveEvents'])
 assert.equal(JSON.stringify(revisionImport.accepted[0][key]),JSON.stringify(revisionSample[key]));
console.log('PASS contract revision Excel round trip');
const unsignedRoute = {...revisionSample, signingOrigin:'A',
  financialAdjustments:{estimate:{month:'2025-01',currency:'欧元',amount:20,usd:10,profitRate:10}}};
const originFile = await writeHistoricalWorkbook(template,[unsignedRoute]);
const originRows = await readHistoricalWorkbook(new File([originFile],'origin.xlsx'));
const originImport = preflightHistory(originRows,[]);
assert.equal(originImport.accepted[0].signingOrigin,'A');
assert.equal(originImport.accepted[0].financialAdjustments.estimate.usd,10);
originRows[0].draft.adjustments.estimate[0].usd = 20;
assert.match(JSON.stringify(preflightHistory(originRows,[]).results),/签约金额较概算金额上下浮动超过 20%/);
for (const signingOrigin of ['B','C','platform']) {
  originRows[0].draft.signingOrigin=signingOrigin;
  assert.equal(preflightHistory(originRows,[]).accepted.length,1);
}
console.log('PASS Excel signing origin, adjusted USD and historical exemptions');
for(const single of [true,false]){
 const x={...revisionSample,contractRevisions:[],contract:{currency:'欧元',amount:10,usd:10},
  effectiveActualMoney:single?{amount:10,currency:'欧元',usd:11}:undefined,
  effectiveEvents:single?undefined:[{month:'2025-03',amount:10,usd:11},{month:'2025-05',amount:-2,usd:2.12}],
  deliveryActuals:{receipts:[{name:'到账',id:'pay',month:'2025-05',amount:7,currency:'人民币',usd:1,managed:true,allocations:[]}]}};
 const file=await writeHistoricalWorkbook(template,[x]);
 const result=preflightHistory(await readHistoricalWorkbook(new File([file],'fx.xlsx')),[]);
 assert.equal(result.accepted.length,1,JSON.stringify(result.results));
 const saved=result.accepted[0];
 assert.equal(saved.deliveryActuals.receipts[0].usd,1);
 if(single)assert.equal(saved.effectiveActualMoney.usd,11);
 else assert.equal(saved.effectiveEvents[1].usd,2.12);
}
console.log('PASS USD Excel single, split, reversal and receipt');
