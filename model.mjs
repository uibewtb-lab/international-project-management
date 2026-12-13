import {lifecycleReview,validateReview,reviewCurrencies,readFinancialAmount} from './lifecycle.mjs';

export const departments = ['非洲一部','非洲二部','欧亚部','拉美部','亚洲部','特定市场部','售后运维部','销售支持部'];
const isBusinessDepartment = department => department!=='销售支持部';
export const signingDepartments = departments.filter(isBusinessDepartment);
export const levels = ['一般项目','重点项目','小额纯贸易'];
export const businessCategories = ['防务电子','信息工程','网络安全','其他'];
export const currencies = reviewCurrencies;
export const nodeNames = {
  filed:'备案', approved:'立项', salesTeam:'成立推销项目组', estimate:'概算',
  signed:'对外合同（签约）', effective:'生效', transfer:'营销关闭（转执行）', terminate:'营销关闭（终止）',
  deliveryTeam:'成立执行项目组', budget:'预算', settlement:'竣工结算',
  forecast:'预决算', final:'决算', close:'履约关闭', shipment:'发货', acceptance:'临时验收／功能验收',
  finalAcceptance:'最终验收', factoryAcceptance:'工厂验收', training:'培训'
};
export const optionalExecutionNodes = ['factoryAcceptance','training'];
export const deliveryNodes = ['training','factoryAcceptance','shipment','acceptance','finalAcceptance'];
export const chain = Object.keys(nodeNames).filter(key=>!deliveryNodes.includes(key));
export const projectNodeOrder = chain.flatMap(key=>{
  if(key==='budget') return [key,...deliveryNodes.slice(0,-1)];
  if(key==='final') return ['finalAcceptance',key];
  return [key];
});
export const batchDeliveryNodes = {training:'training', factory:'factoryAcceptance', shipments:'shipment', provisional:'acceptance', finalAcceptance:'finalAcceptance'};
export const deliveryActualKinds = {...batchDeliveryNodes,receipts:null};
export const deliveryPlanKinds = {training:'培训计划', factory:nodeNames.factoryAcceptance+'计划', shipments:'发货计划', receipts:'收汇计划',
  provisional:nodeNames.acceptance+'计划', finalAcceptance:nodeNames.finalAcceptance+'计划'};

export const trainingVenues=['在华培训','现场培训'];
export const deliveryBatchLabel=row=>[row.venue,row.name].filter(Boolean).join(' · ');
const optionalBatchKind={training:'training',factoryAcceptance:'factory'};

export function deliveryPlanRows(project,kind) {
  const key=batchDeliveryNodes[kind];
  if(Object.hasOwn(optionalBatchKind,key)&&project?.optionalExecution?.[key]==='notApplicable') return [];
  const rows=project?.deliveryPlan?.[kind];
  if(rows?.length||kind==='receipts') return rows??[];
  const month=project?.plan?.[key]??project?.history?.expectedMonths?.[key]??
    (project?.history?.next===key?project.history.nextDate?.slice(0,7):'');
  return isMonth(month)?[{id:'legacy-'+key,name:kind==='training'?'原培训计划':'第 1 批',month}]:[];
}

export function deliveryActualRows(project,kind) {
  const saved=project?.deliveryActuals?.[kind];
  if(saved) return saved;
  const key=batchDeliveryNodes[kind];
  const month=project?.nodes?.[key];
  return month?[{id:'legacy-actual-'+key,name:'第 1 批',month}]:[];
}

export function plannedDeliveryRow(project,kind,row) {
  const plans=deliveryPlanRows(project,kind);
  if(row.planId) return plans.find(plan=>plan.id===row.planId);
  if(row.planReference) {
    const [name,month]=row.planReference;
    return plans.find(plan=>plan.name===name&&plan.month===month);
  }
  const matching=plans.filter(plan=>normalizeName(plan.name)===normalizeName(row.name)&&
    (kind!=='training'||plan.venue===row.venue));
  return matching.length===1?matching[0]:undefined;
}

function receiptMoney({amount,currency},field,issues) {
  const hasAmount=amount!=null&&amount!=='';
  const value=Number(amount);
  if(hasAmount&&(!Number.isFinite(value)||value<=0)) issues.push(field+'的金额须为大于 0 的数字。');
  if(currency&&!currencies.includes(currency)) issues.push(field+'的币种无效。');
  return {...(hasAmount?{amount:value}:{}),...(currency?{currency}:{})};
}

const cents=value=>Math.round(Number(value)*100);
const positiveMoney=value=>Number.isSafeInteger(cents(value))&&cents(value)>0;
const receiptHasMoney=row=>positiveMoney(row.amount)&&currencies.includes(row.currency);

function validateReceiptAllocations(row,project,field,issues) {
  const {allocations=[]}=row;
  if(!Array.isArray(allocations)) {
    issues.push(field+'的到账分配无效。');
    return [];
  }
  const plans=deliveryPlanRows(project,'receipts');
  const result=[];
  for(const {planId,planName,amount} of allocations.filter(item=>item&&typeof item==='object')) {
    if(!planId&&!planName&&!amount) continue;
    const named=planName?plans.filter(item=>item.name===planName&&item.currency===row.currency):[];
    const plan=planId?plans.find(item=>item.id===planId):named.length===1?named[0]:undefined;
    if(!plan||!receiptHasMoney(plan)||plan.currency!==row.currency||!positiveMoney(amount)) {
      issues.push(field+'请选择同币种的应收款项，并填写大于 0 的分配金额。');
      continue;
    }
    if(result.some(item=>item.planId===plan.id)) {
      issues.push(field+'的同一应收款项请合并填写分配金额。');
      continue;
    }
    result.push({planId:plan.id,amount:cents(amount)/100});
  }
  if(result.reduce((sum,item)=>sum+cents(item.amount),0)>cents(row.amount))
    issues.push(field+'的分配金额合计超过该笔实收金额。');
  return result;
}

export function receiptAllocationIssues(project) {
  const issues=[];
  const receipts=deliveryActualRows(project,'receipts');
  const plans=deliveryPlanRows(project,'receipts');
  if(new Set(receipts.filter(row=>row.id).map(row=>row.id)).size!==receipts.filter(row=>row.id).length) issues.push('实际收汇存在重复的到账记录编号。');
  receipts.forEach((row,index)=>{
    if(row.managed) validateReceiptAllocations(row,project,'实际收汇第 '+(index+1)+' 行',issues);
  });
  for(const plan of plans) {
    const total=receipts.flatMap(row=>row.allocations??[]).filter(item=>item.planId===plan.id)
      .reduce((sum,item)=>sum+cents(item.amount),0);
    if(total>cents(plan.amount)) issues.push('「'+plan.name+'」的累计分配超过应收金额，请调整对应到账分配。');
  }
  return issues;
}

const receiptPlanFingerprint=plans=>JSON.stringify(plans.filter(row=>row.managed).map(row=>
  [row.id,row.name,row.amount,row.currency,row.month,row.terms,row.basisLabel,row.basisAmount,row.ratio]).sort((a,b)=>a[0].localeCompare(b[0])));

export function receiptProgress(project) {
  const plans=deliveryPlanRows(project,'receipts');
  const receipts=deliveryActualRows(project,'receipts');
  const items=plans.map(plan=>{
    const entries=receipts.flatMap(row=>{
      if(row.currency!==plan.currency||!receiptHasMoney(row)) return [];
      const amount=(row.allocations??[]).find(item=>item.planId===plan.id)?.amount;
      return positiveMoney(amount)&&isMonth(row.month)?[{month:row.month,amount:cents(amount)}]:[];
    }).sort((a,b)=>a.month.localeCompare(b.month));
    const received=entries.reduce((sum,item)=>sum+item.amount,0);
    const due=receiptHasMoney(plan)?cents(plan.amount):null;
    let accumulated=0;
    const actual=due===null?'':entries.find(item=>(accumulated+=item.amount)>=due)?.month??'';
    return {plan,received:received/100,balance:due===null?null:Math.max(0,due-received)/100,actual,
      lateBalance:due===null||!isMonth(plan.month)?null:Math.max(0,due-entries.filter(item=>item.month<=plan.month)
        .reduce((sum,item)=>sum+item.amount,0))/100};
  });
  const settled=items.filter(item=>item.actual).length;
  const confirmed=project?.receiptPlanConfirmation===receiptPlanFingerprint(plans)&&
    items.length>0&&plans.every(row=>row.managed&&receiptHasMoney(row));
  const complete=confirmed&&settled===items.length;
  return {items,settled,confirmed,complete,month:complete?items.map(item=>item.actual).sort().at(-1):''};
}

export function updateReceiptPlan(project,plans,settings={},today=nowMonth()) {
  if(!plans) return {project,issues:[]};
  const prior=deliveryPlanRows(project,'receipts');
  const issues=[];
  if(new Set(plans.map(row=>row.id)).size!==plans.length) issues.push('收汇计划存在重复款项编号。');
  const changed=prior.filter(row=>{
    const fresh=plans.find(item=>item.id===row.id);
    return !fresh||Object.keys({...row,...fresh}).some(key=>row[key]!==fresh[key]);
  });
  if(settings.invalid) issues.push('收汇计划设置格式无效。');
  const reason=typeof settings.reason==='string'?settings.reason.trim():'';
  const added=plans.filter(row=>!prior.some(item=>item.id===row.id));
  const amendments=changed.length||added.length&&receiptProgress(project).confirmed;
  if((changed.some(row=>row.managed)||added.length&&receiptProgress(project).confirmed)&&!reason)
    issues.push('修改或移除已登记的应收款项时，请填写收汇计划调整原因。');
  if(reason.length>500) issues.push('收汇计划调整原因最多 500 字。');
  const next={...project,receiptPlanConfirmation:settings.confirmed&&plans.length?
    receiptPlanFingerprint(plans):''};
  if(settings.confirmed&&(!plans.length||plans.some(row=>!row.managed||!receiptHasMoney(row))))
    issues.push('请先补齐各项应收金额和币种，再确认应收计划完整。');
  if(amendments&&reason) {
    next.receiptPlanChanges=[...(project.receiptPlanChanges??[]),{id:crypto.randomUUID(),month:today,reason,
      before:changed,after:plans.filter(row=>!prior.some(item=>item.id===row.id)||changed.some(item=>item.id===row.id))}];
  }
  return {project:next,issues};
}

const moneyDigits={minimumFractionDigits:2,maximumFractionDigits:2};
const plainMoneyDisplay=new Intl.NumberFormat('en-US',moneyDigits);
const currencyDisplay=new Map([['美元','USD'],['欧元','EUR'],['人民币','CNY']].map(([label,currency])=>
  [label,new Intl.NumberFormat('en-US',{...moneyDigits,style:'currency',currency,currencyDisplay:'narrowSymbol'})]));
export function originalAmountLabel({amount,currency}) {
  return Number.isFinite(amount)?(currencyDisplay.get(currency)??plainMoneyDisplay).format(amount):'';
}

export function validateDeliveryActuals(draft,project,today=nowMonth()) {
  const issues=[],deliveryActuals={};
  for(const [kind,key] of Object.entries(deliveryActualKinds)) {
    if(!Object.hasOwn(draft,kind)) continue;
    deliveryActuals[kind]=[];
    for(const [index,row] of draft[kind].entries()) {
      const {id,name='',month='',ratio,planId,planReference,amount,currency,venue}=row;
      const managed=kind==='receipts'&&(row.managed||ratio==null||ratio==='');
      if(!name&&!month&&(ratio==null||ratio==='')&&(amount==null||amount==='')&&!currency&&!venue) continue;
      const receipt=kind==='receipts';
      const field='实际'+(receipt?'收汇':nodeNames[key])+'第 '+(index+1)+' 行';
      if(!name||name.length>120||!(isMonth(month)||(!managed&&/^20[0-9]{2}$/.test(month)))||month<'2022'||month>today) {
        issues.push(field+'须填写'+(receipt?'款项名称':'批次名称')+(managed?'和有效的到账年月。':'和有效的实际年月或年份。'));
        continue;
      }
      const compare=(a,b)=>a.localeCompare(b.slice(0,a.length));
      const signed=kind==='training'?project.nodes.filed:project.nodes.signed;
      const complete=key&&project.nodes[key];
      if(signed&&compare(month.slice(0,signed.length),signed)<0) issues.push(field+(kind==='training'?'早于备案时间。':'早于签约时间。'));
      if(complete&&compare(month.slice(0,complete.length),complete)>0) issues.push(field+'晚于整项完成时间。请核对整项完成年月。');
      const percentage=ratio==null||ratio===''?NaN:Number(ratio);
      if(receipt&&!managed&&(!Number.isFinite(percentage)||percentage<=0||percentage>100)) {
        issues.push(field+'的收汇比例须大于 0 且不超过 100%。');
      }
      if(managed) {
        if(!receiptHasMoney(row)) issues.push(field+'须填写大于 0 的原币实收金额和有效币种。');
        const allocations=validateReceiptAllocations(row,project,field,issues);
        deliveryActuals[kind].push({id:id||crypto.randomUUID(),name,month,managed:true,
          amount:cents(amount)/100,currency,allocations});
        continue;
      }
      if(kind==='training') {
        if(!trainingVenues.includes(venue)&&!(id?.startsWith('legacy-')&&!venue)) issues.push(field+'请选择在华培训或现场培训。');
        if(project.nodes.close&&knownDateBefore(project.nodes.close,month)) issues.push(field+'晚于履约关闭时间。');
      }
      const plan=plannedDeliveryRow(project,kind,{name,planId,planReference,venue});
      if(kind==='training'&&plan?.venue&&plan.venue!==venue) issues.push(field+'的培训地点类型与关联计划不符。');
      const linkedId=planId||plan?.id;
      if(!receipt&&linkedId&&deliveryActuals[kind].some(row=>row.planId===linkedId)) {
        issues.push(field+'对应的计划已登记，请修改原实绩，或作为独立批次登记。');
      }
      deliveryActuals[kind].push({id:id||crypto.randomUUID(),name,month,...(kind==='training'&&venue?{venue}:{}),
        ...(receipt?{ratio:percentage,...receiptMoney({amount,currency},field,issues)}:{}),...(linkedId?{planId:linkedId}:{})});
    }
  }
  if(deliveryActuals.factory?.length&&project.optionalExecution?.factoryAcceptance==='notApplicable')
    issues.push('工厂验收已设为不适用。请先在「里程碑计划 → 编辑执行计划」改为适用。');
  const combined={...project.deliveryActuals,...deliveryActuals};
  if(deliveryActuals.training?.length&&project.optionalExecution?.training==='notApplicable') issues.push('培训已设为不适用，请先改为适用。');
  const stages=Object.keys(batchDeliveryNodes).filter(kind=>kind!=='training');
  for(const [index,later] of stages.entries()) {
    for(const earlier of stages.slice(0,index)) {
      if(!Object.hasOwn(deliveryActuals,earlier)&&!Object.hasOwn(deliveryActuals,later)) continue;
      for(const record of combined[later]??[]) {
        const candidates=(combined[earlier]??[]).filter(row=>normalizeName(row.name)===normalizeName(record.name));
        if(candidates.length===1&&knownDateBefore(record.month,candidates[0].month)) {
          issues.push('批次「'+record.name+'」的'+nodeNames[batchDeliveryNodes[later]]+'不能早于'+nodeNames[batchDeliveryNodes[earlier]]+'。');
        }
      }
    }
  }
  return {issues,deliveryActuals};
}

const knownDateBefore=(a,b)=>a.slice(0,b.length)<b.slice(0,a.length);
export function canEditDeliveryStage(project,kind) {
  const key=batchDeliveryNodes[kind];
  return Boolean(key)&&nodeRecorded(project,'signed')&&!nodeRecorded(project,'terminate')&&
    !(kind==='factory'&&inactiveNode(project,key))&&(kind!=='shipments'||Boolean(project.nodes[key]||project.deliveryActuals?.shipments?.length));
}

export function updateDeliveryStage(project,kind,month,rows,today=nowMonth()) {
  const key=batchDeliveryNodes[kind];
  const label=nodeNames[key];
  if(!canEditDeliveryStage(project,kind)) return {issues:['当前项目没有可编辑的交付节点。']};
  const nodes={...project.nodes};
  if(nodes[key]&&!month) return {issues:['请填写更正后的'+label+'完成年月或年份。']};
  if(month) {
    nodes[key]=month;
    if(!(isMonth(month)||/^20[0-9]{2}$/.test(month))||month<'2022'||month>today||
        [nodes.filed,nodes.signed].some(bound=>bound&&knownDateBefore(month,bound))) {
      return {issues:[label+'完成时间须为 2022 年起的有效年月或年份，在备案及签约后（可同月），且不得晚于当前月。']};
    }
    const sequence=['shipment','acceptance','finalAcceptance','close'];
    const index=sequence.indexOf(key);
    if(index>0) {
      const predecessor=sequence[index-1];
      if((!project.nodes[key]&&!nodeRecorded(project,predecessor)&&!historyCovered(project,predecessor))||
          (nodes[predecessor]&&knownDateBefore(month,nodes[predecessor])))
        return {issues:[label+'须在'+nodeNames[predecessor]+'整项完成后登记，同月可以。']};
    }
    for(const later of index<0?['close']:sequence.slice(index+1)) {
      if(nodes[later]&&knownDateBefore(nodes[later],month)) return {issues:[label+'完成时间不能晚于'+nodeNames[later]+'。']};
    }
  }
  if(nodes.close&&rows.some(row=>row.month&&knownDateBefore(nodes.close,row.month))) {
    return {issues:[label+'的实际批次不能晚于履约关闭。']};
  }
  const {issues,deliveryActuals}=validateDeliveryActuals({[kind]:rows},{...project,nodes},today);
  return issues.length?{issues}:{issues,project:{...project,nodes,deliveryActuals:{...project.deliveryActuals,...deliveryActuals}}};
}

export function validateDeliveryPlan(draft) {
  const issues=[],deliveryPlan={};
  for(const [kind,label] of Object.entries(deliveryPlanKinds)) {
    if(!Object.hasOwn(draft,kind)) continue;
    deliveryPlan[kind]=[];
    for(const [index,row] of draft[kind].entries()) {
      const {id,name='',month='',ratio='',amount,currency,venue}=row;
      if(!name&&!month&&ratio===''&&(amount==null||amount==='')&&!currency&&!row.basisAmount&&!row.basisLabel&&!row.terms&&!venue) continue;
      const entry=label+'第 '+(index+1)+' 行';
      if(kind==='receipts'&&(row.managed||ratio==='')) {
        const {basisLabel='',basisAmount='',terms=''}=row;
        const percentage=ratio===''||ratio==null?null:Number(ratio);
        const hasBasis=Boolean(basisLabel)||Boolean(basisAmount)||percentage!==null;
        const value=hasBasis?cents(Number(basisAmount)*percentage/100)/100:Number(amount);
        if(!name||name.length>120||(month&&!isMonth(month))) issues.push(entry+'须填写名称（最多 120 字）。如填写计划月，请使用有效年月。');
        if(String(terms).length>500) issues.push(entry+'的付款条件最多 500 字。');
        if(hasBasis&&(!basisLabel||String(basisLabel).length>120||!positiveMoney(basisAmount)||
          !Number.isFinite(percentage)||percentage<=0||percentage>100)) issues.push(entry+'须填写计价基数名称、金额和大于 0 且不超过 100% 的比例。');
        if(!receiptHasMoney({amount:value,currency})) issues.push(entry+'须填写大于 0 的原币应收金额和有效币种。');
        deliveryPlan[kind].push({id:id||crypto.randomUUID(),name,month,managed:true,amount:cents(value)/100,currency,terms,
          ...(hasBasis?{basisLabel,basisAmount:cents(basisAmount)/100,ratio:percentage}:{})});
        continue;
      }
      if(!name||name.length>120||!isMonth(month)) issues.push(entry+'须填写名称（最多 120 字）和有效的计划年月。');
      const percentage=ratio===''?NaN:Number(ratio);
      if(kind==='receipts'&&(!Number.isFinite(percentage)||percentage<=0||percentage>100)) issues.push(entry+'的收汇比例须大于 0 且不超过 100%。');
      if(kind==='training'&&!trainingVenues.includes(venue)&&!(id?.startsWith('legacy-')&&!venue))
        issues.push(entry+'请选择在华培训或现场培训。');
      deliveryPlan[kind].push({id:id||crypto.randomUUID(),name,month,...(kind==='training'&&venue?{venue}:{}),...(kind==='receipts'?{ratio:percentage,...receiptMoney(row,entry,issues)}:{})});
    }
  }
  return {issues,deliveryPlan};
}

export function syncDeliveryPlan(project) {
  const plan={...project.plan};
  for(const [kind,key] of Object.entries(batchDeliveryNodes)) {
    const months=(project.deliveryPlan?.[kind]??[]).map(row=>row.month).filter(isMonth).sort();
    if(months.length&&project.optionalExecution?.[key]!=='notApplicable') plan[key]=months.at(-1);
  }
  return {...project,plan};
}

export function saveDeliveryPlan(project,edits) {
  if(!Object.keys(edits).length) return project;
  const updated={...project,deliveryPlan:{...project.deliveryPlan,...edits},plan:{...project.plan}};
  const expectedMonths={...project.history?.expectedMonths};
  for(const [kind,key] of Object.entries(batchDeliveryNodes)) {
    if(edits[kind]?.length!==0) continue;
    delete updated.plan[key];
    delete expectedMonths[key];
    if(updated.history?.next===key) updated.history={...updated.history,next:'',nextDate:''};
  }
  if(updated.history) updated.history={...updated.history,expectedMonths};
  return syncDeliveryPlan(updated);
}

export const optionalExecutionStates = {applicable:'适用',notApplicable:'不适用'};
export const optionalExecutionChoice = (p,key) => p?.optionalExecution?.[key]??'';
export const optionalExecutionState = (p,key) => (p.nodes[key]||(p.deliveryActuals?.[optionalBatchKind[key]]?.length))?'applicable':optionalExecutionChoice(p,key)||(p.plan[key]?'applicable':'');

export function updateOptionalExecution(project,drafts) {
  const issues=[];
  const optionalExecution={...project.optionalExecution};
  const plan={...project.plan};
  for(const key of optionalExecutionNodes.filter(key=>Object.hasOwn(drafts,key))) {
    const {status,month}=drafts[key];
    const label=nodeNames[key];
    if(status&&!Object.hasOwn(optionalExecutionStates,status)) issues.push(label+'适用状态无效。');
    if(status==='notApplicable'&&(project.nodes[key]||(project.deliveryActuals?.[optionalBatchKind[key]]?.length))) issues.push(label+'已有实际记录，请保持适用。');
    if(status!=='notApplicable'&&month&&!isMonth(month)) issues.push(label+'计划月份无效。');
    if(status) optionalExecution[key]=status;
    else delete optionalExecution[key];
    const batchMonth=project.deliveryPlan?.[optionalBatchKind[key]]?.map(row=>row.month).sort().at(-1);
    if((batchMonth||month)&&status!=='notApplicable') plan[key]=batchMonth||month;
    else delete plan[key];
  }
  return {issues,optionalExecution,plan};
}
export const canEditTraining = project => nodeRecorded(project,'signed')&&!nodeRecorded(project,'terminate');

export function updateTraining(project,{actual,status,month,batches},today=nowMonth()) {
  if(!canEditTraining(project)) return {issues:['签约后可维护培训记录。']};
  const {training:previous,...nodes}=project.nodes;
  const actualDate=value=>isMonth(value)||/^20[0-9]{2}$/.test(value);
  const before=(a,b)=>a.slice(0,b.length)<b.slice(0,a.length);
  if(previous&&!actual&&!batches?.length) return {issues:['请填写更正后的培训完成时间，或登记实际培训批次。']};
  if(actual&&(!actualDate(actual)||actual<'2022'||actual>today||
      (nodes.filed&&before(actual,nodes.filed))||(nodes.close&&before(nodes.close,actual)))) {
    return {issues:['培训完成时间应为 2022 年起的有效年月或年份，且在备案后、不晚于当前或已记录的履约关闭时间。']};
  }
  if(actual) nodes.training=actual;
  const records=batches?validateDeliveryActuals({training:batches},{...project,nodes,
    optionalExecution:{...project.optionalExecution,training:status}},today):{issues:[],deliveryActuals:{}};
  if(records.issues.length) return {issues:records.issues};
  const deliveryActuals={...project.deliveryActuals,...records.deliveryActuals};
  const settings=updateOptionalExecution({...project,nodes,deliveryActuals},{training:{status,month}});
  if(settings.issues.length) return {issues:settings.issues};
  const updated={...project,nodes,optionalExecution:settings.optionalExecution,plan:settings.plan,
    ...(batches?{deliveryActuals}:{})};
  if(project.history) {
    const {training:oldPlan,...expectedMonths}=project.history.expectedMonths??{};
    updated.history={...project.history,expectedMonths,...(project.history.next==='training'?{next:'',nextDate:''}:{})};
  }
  return {issues:[],project:updated};
}

export const teamKeys = ['salesTeam','deliveryTeam'];
export const hasProjectTeams = level => level==='重点项目';
export const defaultTeam = (p,key) => p.teams?.[key] ??
  (nodeRecorded(p,key) ? {status:'established',members:[]} :
    {status:p.level==='重点项目'?'pending':'skipped',reason:''});
export const teamSkipped = (p,key) => hasProjectTeams(p.level) && teamKeys.includes(key) && defaultTeam(p,key).status==='skipped';
export const subcontractList = p => p.subcontracts ?? [];
export function settlementProgress(p) {
  const contracts=subcontractList(p);
  const required=contracts.filter(c=>!c.settlementExemption);
  const settled=required.filter(c=>c.settlement);
  return {total:required.length,exempt:contracts.length-required.length,settled:settled.length,
    month:required.length&&settled.length===required.length?settled.map(c=>c.settlement.month).sort().at(-1):''};
}
export function syncSubcontractSettlement(p) {
  const {month}=settlementProgress(p);
  if(!subcontractList(p).length || (closed(p)&&(!month||p.nodes.settlement)) || !execution(p)) return p;
  if((p.nodes.settlement??'')===month) return p;
  const nodes={...p.nodes};
  if(month) nodes.settlement=month;
  else delete nodes.settlement;
  return {...p,nodes};
}
const normalizeName = name => name.normalize('NFKC').replace(/\s+/g,'').toLowerCase();

export function validateTeam(p,key,record) {
  if (!teamKeys.includes(key)) return ['项目组类型无效。'];
  if (!hasProjectTeams(p.level)&&!(key==='salesTeam'&&p.level==='一般项目'&&nodeRecorded(p,key))) return ['当前项目级别不适用该项目组。'];
  if (record.status==='skipped') {
    if (nodeRecorded(p,key)) return ['该项目组已经成立，可继续维护成员名单。'];
    return p.level==='重点项目' && !record.reason ? ['重点项目选择不成立时，必须填写原因。'] : [];
  }
  return validateMemberRoster(record.status==='established'?record.members:[]);
}
export function validateMemberRoster(members,required=true) {
  if(!Array.isArray(members)||(required&&!members.length)||members.some(member=>!member?.name?.trim()||!member?.role?.trim())) {
    return [required?'请录入至少一名成员，并填写姓名和角色。':'已填写的成员请同时填写姓名和角色。'];
  }
  const names=members.map(member=>normalizeName(member.name));
  if(new Set(names).size!==names.length) return ['成员姓名不可重复。'];
  return [];
}

export function teamSummary(record) {
  const roster = new Set(record.members.map(m=>normalizeName(m.name)));
  const baseline = new Set((record.baseline ?? []).map(m=>normalizeName(m.name)));
  const inherited = [...roster].filter(name=>baseline.has(name)).length;
  return {inherited,added:roster.size-inherited,removed:baseline.size-inherited};
}

export function updateSubcontracts(p,added=[],settlements=[],today=nowMonth(),historical=false) {
  const issues=[];
  const contracts=[...subcontractList(p)];
  for (const contract of added) {
    if (!contract.vendor || !contract.title || !contract.content ||
        !contract.status || !currencies.includes(contract.currency) ||
        !Number.isFinite(contract.amount) || contract.amount<0 ||
        !isMonth(contract.month) || contract.month>today || (p.nodes.filed && contract.month<p.nodes.filed)) {
      issues.push('请完整填写分包商、合同信息、金额及有效的签约年月。');
      continue;
    }
    if (contract.settlementMode==='exempt'&&!contract.settlementExemption) {
      issues.push('免办竣工结算须注明对应制度依据：'+contract.title);
      continue;
    }
    const vendor=contracts.find(c=>normalizeName(c.vendor)===normalizeName(contract.vendor))?.vendor ?? contract.vendor;
    if (contracts.some(c=>c.id===contract.id || (normalizeName(c.vendor)===normalizeName(vendor) && normalizeName(c.title)===normalizeName(contract.title)))) {
      issues.push('该分包商已有同名或同编号合同：'+contract.title);
      continue;
    }
    contracts.push({...contract,vendor});
  }
  for (const {id,settlement} of settlements) {
    const index=contracts.findIndex(c=>c.id===id);
    if (index<0 || contracts[index].settlement || contracts[index].settlementExemption) { issues.push('请选择本项目尚未结算的合同。'); continue; }
    const contract=contracts[index];
    if(!historical&&!settlement.conditionsConfirmed) {
      issues.push('请核验合同结算条件并确认审批已完成：'+contract.title);
      continue;
    }
    if (!isDate(settlement.accepted) || !isMonth(settlement.month) || settlement.month>today ||
        settlement.accepted.slice(0,7)<contract.month || settlement.accepted.slice(0,7)>settlement.month ||
        !Number.isFinite(settlement.amount) || settlement.amount<0 ||
        !Number.isFinite(settlement.balance) || settlement.balance<0 || settlement.balance>settlement.amount) {
      issues.push('请填写有效的验收日期、结算年月、结算金额和尾款金额。');
      continue;
    }
    contracts[index]={...contract,settlement};
  }
  return {issues,contracts};
}

export const milestones = ['estimate','signed','effective'];
export const executionPlanMonths=['settlement','forecast','final','close'];
const priorityPlanNodes=new Set([...milestones,...Object.values(batchDeliveryNodes).filter(key=>key!=='training')]);
export function updatePlanMonths(project,months) {
  const plan={...project.plan};
  const expectedMonths={...project.history?.expectedMonths};
  const issues=[];
  for(const [key,month] of Object.entries(months)) {
    if(month&&!isMonth(month)) {
      issues.push('请选择有效的计划月：'+nodeNames[key]);
      continue;
    }
    if(month) plan[key]=month;
    else delete plan[key];
    delete expectedMonths[key];
  }
  const history=project.history?{...project.history,expectedMonths,
    ...(Object.hasOwn(months,project.history.next)?{next:'',nextDate:''}:{})}:null;
  return {issues,project:{...project,plan,...(history?{history}:{})}};
}

export function executionPlanIssues(project) {
  const required=['shipments','receipts','factory','provisional','finalAcceptance'];
  const missing=required.filter(kind=>{
    if(kind==='factory'&&optionalExecutionState(project,'factoryAcceptance')==='notApplicable') return false;
    return !deliveryPlanRows(project,kind).some(row=>isMonth(row.month)||(kind==='receipts'&&row.terms));
  });
  return missing.length?['预算审批前请补齐执行计划：'+missing.map(kind=>deliveryPlanKinds[kind]).join('、')+'。']: [];
}

export const historicalOptionalMilestones = ['signed','effective'];
export const requiresMilestoneMonth = (project,key) => !project.history||!historicalOptionalMilestones.includes(key);
export const lifecycleEntries = data => Object.entries(data).filter(([key])=>Object.hasOwn(nodeNames,key));
export function normalizeHistoricalFurthest(furthest,nodes,level) {
  if(furthest==='domestic') return 'budget';
  if(furthest!=='bid'&&(hasProjectTeams(level)||!teamKeys.includes(furthest))) return furthest;
  return [...chain].reverse().find(key=>nodes[key]&&(hasProjectTeams(level)||!teamKeys.includes(key)))??
    (furthest==='deliveryTeam'?'signed':'filed');
}
const usesContractSettlement = (p,key) => key==='settlement' && subcontractList(p).length>0 &&
  !p.nodes.close && !p.nodes.terminate && !['close','terminate'].includes(p.history?.furthest);
export const nodeRecorded = (p,key) => usesContractSettlement(p,key)
  ? Boolean(p.nodes.settlement && settlementProgress(p).month)
  : Boolean(p.nodes[key] || p.history?.furthest===key || (key==='signed'&&p.history?.signed));
function historicalRecordPastTransfer(p) {
  if(!p.history) return false;
  const furthest=normalizeHistoricalFurthest(p.history.furthest,p.nodes,p.level);
  return furthest!=='terminate'&&chain.indexOf(furthest)>chain.indexOf('transfer');
}
export const historicalTransferPending=p=>!p.nodes.transfer&&historicalRecordPastTransfer(p);
export function historyCovered(p,key) {
  if (!p.history || (key==='transfer'&&historicalTransferPending(p)) || ['effective','deliveryTeam','terminate','close'].includes(key) || usesContractSettlement(p,key) || p.history.incomplete?.includes(key)||
      (teamKeys.includes(key)&&!hasProjectTeams(p.level))) return false;
  const index=chain.indexOf(key);
  const furthest=normalizeHistoricalFurthest(p.history.furthest,p.nodes,p.level);
  return index>=0 && furthest!=='terminate' && index<=chain.indexOf(furthest);
}
const execution = p => nodeRecorded(p,'transfer') || historicalTransferPending(p);
export const closed = p => nodeRecorded(p,'terminate') || nodeRecorded(p,'close');
export const phase = p => closed(p) ? '已归档' : execution(p)||['running','finished'].includes(p.workState) ? '执行' : '推销';
export const workFinished=p=>p.workState==='finished'||nodeRecorded(p,'final');
export const trackingStages=['备案后未签约','已签待转执行','执行中','履约已关闭','营销已终止'];
export function trackingStage(p) {
  if(nodeRecorded(p,'close')) return trackingStages[3];
  if(nodeRecorded(p,'terminate')) return trackingStages[4];
  if(workFinished(p)||execution(p)||p.workState==='running') return trackingStages[2];
  return nodeRecorded(p,'signed') ? trackingStages[1] : trackingStages[0];
}
export const validSignedContract=contract=>Boolean(contract&&currencies.includes(contract.currency)&&
  Number.isFinite(contract.amount)&&contract.amount>=0&&
  (contract.currency==='美元'&&contract.usd==null||Number.isFinite(contract.usd)&&contract.usd>=0));
export function signedAmountUSD(p) {
  if(!nodeRecorded(p,'signed')) return 0;
  const contract=p.contract;
  if(!contract||!currencies.includes(contract.currency)||!Number.isFinite(contract.amount)||contract.amount<0) return null;
  const usd=contract.currency==='美元'?contract.amount:contract.usd;
  return Number.isFinite(usd)&&usd>=0?usd:null;
}
export function signedTotals(projects) {
  const totals={美元:0,欧元:0,人民币:0};
  let signedUSD=0, pendingUSD=0;
  for (const p of projects) {
    if (!isBusinessDepartment(p.department)||!nodeRecorded(p,'signed')) continue;
    const contract=p.contract;
    if(contract&&currencies.includes(contract.currency)&&Number.isFinite(contract.amount)&&contract.amount>=0) totals[contract.currency]+=contract.amount;
    const usd=signedAmountUSD(p);
    if(usd===null) pendingUSD++;
    else signedUSD+=usd;
  }
  return {totals,signedUSD,pendingUSD};
}
export function annualSignedTotals(projects,currentYear=Number(nowMonth().slice(0,4))) {
  const firstYear=2022;
  const years=Array.from({length:Math.max(0,currentYear-firstYear+1)},(_,index)=>({
    year:firstYear+index,amount:0,pending:0,
  }));
  let missingYear=0;
  for(const project of projects) {
    if(!isBusinessDepartment(project.department)||project.sample||!nodeRecorded(project,'signed')) continue;
    const date=project.nodes.signed??'';
    if(!/^20\d{2}$/.test(date)&&!isMonth(date)&&!isDate(date)) {
      missingYear++;
      continue;
    }
    const annual=years[Number(date.slice(0,4))-firstYear];
    if(!annual) continue;
    const amount=signedAmountUSD(project);
    if(amount===null) annual.pending++;
    else annual.amount+=amount;
  }
  return {years,missingYear};
}
export function annualActualTotals(projects,metric,currentYear=Number(nowMonth().slice(0,4))) {
  const firstYear=2022;
  const years=Array.from({length:Math.max(0,currentYear-firstYear+1)},(_,index)=>({
    year:firstYear+index,totals:{},pending:0
  }));
  let missingYear=0;
  for(const project of projects) {
    if(!isBusinessDepartment(project.department)||project.sample) continue;
    const entries=metric==='effective'?
      (nodeRecorded(project,'effective')?[{...project.effectiveActualMoney,month:project.nodes.effective}]:[]):
      (nodeRecorded(project,'signed')?project.deliveryActuals?.receipts??[]:[]);
    for(const {month='',amount,currency} of entries) {
      if(!/^20[0-9]{2}$/.test(month)&&!isMonth(month)&&!isDate(month)) {
        missingYear++;
        continue;
      }
      const annual=years[Number(month.slice(0,4))-firstYear];
      if(!annual) continue;
      if(!currencies.includes(currency)||!Number.isFinite(amount)||amount<0) annual.pending++;
      else annual.totals[currency]=(annual.totals[currency]??0)+amount;
    }
  }
  return {years,missingYear};
}
export const asDate = () => new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Shanghai'}).format(new Date());
export const nowMonth = () => asDate().slice(0,7);
export const isMonth = value => /^20\d\d-(0[1-9]|1[0-2])$/.test(value);
export const isDate = value => /^20\d\d-\d\d-\d\d$/.test(value) &&
  !Number.isNaN(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0,10) === value;
const monthNumber = value => Number(value.slice(0,4))*12 + Number(value.slice(5,7))-1;
export function offsetMonth(month, count) {
  const index = monthNumber(month) + count;
  return Math.floor(index/12) + '-' + String(index%12+1).padStart(2,'0');
}
export function inactiveNode(p,key) {
  return (key==='approved' && p.level==='小额纯贸易') ||
    (teamKeys.includes(key)&&!hasProjectTeams(p.level)) ||
    (optionalExecutionNodes.includes(key) && optionalExecutionState(p,key)==='notApplicable') ||
    (key==='settlement' && subcontractList(p).length>0 && !settlementProgress(p).total) ||
    (key==='terminate' && (execution(p)||['running','finished'].includes(p.workState))) || ((key==='transfer' || chain.indexOf(key)>=chain.indexOf('deliveryTeam')) && nodeRecorded(p,'terminate'));
}
export function pending(p) {
  return closed(p) ? [] : projectNodeOrder.slice(1)
    .filter(k => k!=='salesTeam'&&(!optionalExecutionNodes.includes(k)||nodeRecorded(p,'signed'))&&
      !nodeRecorded(p,k) && !historyCovered(p,k) && !inactiveNode(p,k) && !teamSkipped(p,k));
}
export function rollbackNode(p) {
  const key=['close','terminate'].find(key=>nodeRecorded(p,key))??
    projectNodeOrder.findLast(key=>!['filed','salesTeam'].includes(key)&&!inactiveNode(p,key)&&(nodeRecorded(p,key)||historyCovered(p,key)));
  return key&&p.nodes[key]?key:'';
}
export function rollbackProgress(project,key,reason='') {
  if(!key||key!==rollbackNode(project)) return {issues:['节点状态已变化，或没有可退回的节点。请重新打开项目详情核对。']};
  const nodes={...project.nodes};
  const record={key,completed:nodes[key],month:nowMonth(),reason:reason.trim()};
  const updated={...project,nodes,nodeRollbacks:[...(project.nodeRollbacks??[]),record]};
  delete nodes[key];
  if(project.reviews?.[key]) {
    record.review=project.reviews[key];
    updated.reviews={...project.reviews};
    delete updated.reviews[key];
  }
  if(teamKeys.includes(key)&&project.teams?.[key]) {
    record.team=project.teams[key];
    updated.teams={...project.teams};
    delete updated.teams[key];
  }
  if(key==='approved') {
    record.team=project.teams?.salesTeam;
    record.salesTeamMonth=nodes.salesTeam;
    delete nodes.salesTeam;
    updated.teams={...project.teams};
    delete updated.teams.salesTeam;
  }
  if(key==='effective'&&project.effectiveActualMoney) {
    record.effectiveActualMoney=project.effectiveActualMoney;
    delete updated.effectiveActualMoney;
  }
  if(key==='signed') {
    record.contract=project.contract;
    updated.contract=null;
  }
  if(key==='settlement') {
    const contracts=subcontractList(project);
    if(contracts.length) {
      record.subcontracts=contracts;
      const latest=settlementProgress(project).month;
      updated.subcontracts=contracts.map(contract=>{
        if(!contract.settlement||contract.settlement.month!==latest) return contract;
        const {settlement,...unsettled}=contract;
        return unsettled;
      });
    }
  }
  if(key==='signed'||key==='transfer') updated.workState='';
  else if(project.workState==='finished'&&deliveryNodes.includes(key)) updated.workState='running';
  if(project.history) {
    const history={...project.history};
    if(history.furthest===key||(key==='approved'&&history.furthest==='salesTeam')) {
      const earlier=chain.slice(0,chain.indexOf(key)).findLast(node=>!inactiveNode(project,node)&&
        (nodeRecorded(project,node)||historyCovered(project,node)));
      history.furthest=earlier??'filed';
    }
    if(key==='signed') history.signed=false;
    updated.history=history;
  }
  return {issues:[],project:syncSubcontractSettlement(updated)};
}
export function nextStep(p) {
  const stage=trackingStage(p);
  const steps=pending(p).filter(key=>key!=='training'&&key!=='terminate'&&
    !(key==='transfer'&&historicalTransferPending(p))&&
    !(key==='factoryAcceptance'&&nodeRecorded(p,'shipment')));
  if(stage==='执行中'&&steps.includes('transfer')) return '核对转执行记录';
  const next=steps[0];
  if(next==='factoryAcceptance') {
    if(!optionalExecutionState(p,next)) return '确认是否需要工厂验收';
    if(!isMonth(p.plan[next])) return '安排工厂验收计划';
  }
  if(next&&projectNodeOrder.indexOf(next)<projectNodeOrder.indexOf('settlement')) return nodeNames[next];
  if(stage==='执行中'&&workFinished(p)) {
    const {settled,total}=settlementProgress(p);
    if(settled<total) return '分包合同竣工结算';
    if(next==='finalAcceptance') return nodeNames[next];
    if(steps.includes('final')) return steps.includes('forecast')?'预决算／决算核验':'财务决算';
    if(steps.includes('close')) return '履约关闭';
  }
  return next ? nodeNames[next] : '—';
}
export function planErrors(p, plan) {
  const missing=milestones.filter(key=>(requiresMilestoneMonth(p,key)||plan[key])&&!isMonth(plan[key]??''));
  return missing.length?['请选择计划月份：'+missing.map(key=>nodeNames[key]).join('、')]:[];
}
export function existingProject(p,all) {
  return all.some(other=>other.id!==p.id && other.department===p.department && normalizeName(other.name)===normalizeName(p.name));
}
export function existingOA(p,all) {
  return Boolean(p.oaReference&&all.some(other=>other.id!==p.id&&other.department===p.department&&other.oaReference&&
    normalizeName(other.oaReference)===normalizeName(p.oaReference)));
}
export function projectErrors(p, all, {checkPlan=true}={}) {
  const issues = [];
  if (!p.name || !p.country || !p.owner || !p.manager) issues.push('请填写项目名称、国别、业主和负责人。');
  if (!departments.includes(p.department) || !levels.includes(p.level)) issues.push('请选择有效的地区部及项目级别。');
  if (p.businessCategory&&!businessCategories.includes(p.businessCategory)) issues.push('请选择有效的项目主业类别。');
  if (!isMonth(p.nodes.filed) || p.nodes.filed > nowMonth()) issues.push('备案必须填写有效的实际月份，且不得晚于当前月。');
  if(existingProject(p,all)) issues.push('同一地区部已存在同名项目。');
  if(existingOA(p,all)) issues.push('同一地区部已登记此 OA 备案编号，请核对原项目。');
  if (checkPlan&&(p.level==='小额纯贸易'||p.nodes.approved)) issues.push(...planErrors(p,p.plan));
  return issues;
}
export function canUpdateApprovalAmount(project) {
  return !inactiveNode(project,'approved')&&
    (nodeRecorded(project,'approved')||historyCovered(project,'approved'))&&pending(project).includes('estimate');
}
const validApprovalAmount=({expectedAmount,expectedCurrency,expectedAmountUsd})=>
  Number.isFinite(expectedAmount)&&expectedAmount>=0.01&&currencies.includes(expectedCurrency)&&
  (expectedCurrency==='美元'?expectedAmountUsd===expectedAmount:
    expectedAmountUsd==null||Number.isFinite(expectedAmountUsd)&&expectedAmountUsd>=0.01);
export function updateApprovalAmount(project,{amount,currency='美元',usd,month,reference},today=nowMonth()) {
  if(!canUpdateApprovalAmount(project)) return {issues:['当前项目不能更新立项金额。']};
  const record=project.reviews?.approved??{};
  const issues=[];
  const money={expectedAmount:amount,expectedCurrency:currency,expectedAmountUsd:currency==='美元'?amount:usd};
  if(!validApprovalAmount(money)||!Number.isFinite(money.expectedAmountUsd)) issues.push('请填写有效的预计签约原币金额和币种，非美元金额须填写折合美元金额。');
  const earliest=record.amountApprovalMonth||project.nodes.approved||project.nodes.filed;
  if(!isMonth(month)||month>today||(earliest&&month<earliest)) issues.push('OA 批准年月应在原立项或上次批准之后（可同月），且不得晚于当前月。');
  if(!reference?.trim()) issues.push('请填写已批准的 OA 立项单号或材料索引。');
  if(issues.length) return {issues};
  const previous={amount:record.expectedAmountUsd,originalAmount:record.expectedAmount,originalCurrency:record.expectedCurrency,
    month:record.amountApprovalMonth||project.nodes.approved||'',reference:record.amountApprovalReference||record.reference||''};
  const history=record.amountHistory??[];
  const approved={...record,...money,amountApprovalMonth:month,amountApprovalReference:reference.trim(),
    amountHistory:Number.isFinite(previous.amount)?[...history,previous]:history};
  return {issues,project:{...project,reviews:{...project.reviews,approved}}};
}
export function readEffectivenessMoney({amount,currency},label,issues) {
  if(amount===''&&!currency) return undefined;
  const value=Number(amount);
  if(!Number.isFinite(value)||value<=0) issues.push(label+'须填写大于 0 的数字。');
  if(!currencies.includes(currency)) issues.push('填写'+label+'时，请选择币种。');
  return {amount:value,currency};
}

const progressDateRules=[
  ['approved','filed'],['estimate','approved'],['signed','estimate'],
  ['effective','signed'],['transfer','signed'],['shipment','signed'],['acceptance','shipment'],
  ['finalAcceptance','acceptance'],['budget','signed'], ...['settlement','forecast','final','close'].map(key=>[key,'transfer'])
];
function precedesKnownDate(a,b) {
  const precision=Math.min(a.length,b.length);
  return a.slice(0,precision)<b.slice(0,precision);
}
export function canCorrectNode(p,key) {
  return chain.includes(key)&&!inactiveNode(p,key)&&!teamSkipped(p,key)&&
    (nodeRecorded(p,key)||historyCovered(p,key)||(key==='transfer'&&historicalTransferPending(p)))&&!(key==='settlement'&&subcontractList(p).some(c=>!c.settlementExemption));
}
export function correctedDateIssues(previous,project,today=nowMonth()) {
  const issues=[];
  const {nodes}=project;
  const rules=[...progressDateRules,['salesTeam','approved'],['deliveryTeam','signed'],['terminate','signed'],
    ['forecast','settlement'],['close','final'],
    ...deliveryNodes.map(node=>['close',node]),
    ...(project.reviews?.final?.warranty==='已结束'?[['final','forecast']]:[]),
    ...Object.keys(nodes).filter(k=>k!=='filed').map(k=>[k,'filed'])];
  for(const [key,month] of Object.entries(nodes)) {
    if(!month||month===previous?.nodes?.[key]) continue;
    if((!isMonth(month)&&!(project.history&&/^20[0-9]{2}$/.test(month)))||month<'2022'||precedesKnownDate(today,month)) {
      issues.push(nodeNames[key]+'：请填写 2022 年起且不晚于当前的有效完成时间。');
      continue;
    }
    const conflicts=new Set();
    for(const [later,before] of rules) {
      if(before==='transfer'&&historicalRecordPastTransfer(project)) continue;
      if((later===key||before===key)&&nodes[later]&&nodes[before]&&precedesKnownDate(nodes[later],nodes[before]))
        conflicts.add(nodeNames[later]+'不能早于'+nodeNames[before]+'。');
    }
    issues.push(...conflicts);
    const laterClosure=nodes.close;
    for(const [kind,rows] of Object.entries(project.deliveryActuals??{})) {
      const lower=key==='filed'||(key==='signed'&&kind!=='training');
      if(rows.some(row=>row.month&&((lower&&precedesKnownDate(row.month,month))||
         (key==='close'&&precedesKnownDate(laterClosure,row.month))))) {
        issues.push('所填时间与已有'+(kind==='receipts'?'实际收汇':nodeNames[batchDeliveryNodes[kind]])+'记录冲突。');
      }
    }
    if(subcontractList(project).some(c=>((key==='budget'||key==='filed')&&precedesKnownDate(c.month,month))||
        (['forecast','close'].includes(key)&&c.settlement?.month&&precedesKnownDate(month,c.settlement.month)))) {
      issues.push('所填时间与已有分包签约或结算记录冲突。');
    }
  }
  return [...new Set(issues)];
}

function estimateExceedsApproval(approval,estimate) {
  const comparableUSD=Number.isFinite(approval?.expectedAmountUsd)&&Number.isFinite(estimate?.contractAmountUsd);
  const sameCurrency=approval?.expectedCurrency&&approval.expectedCurrency===estimate?.contractCurrency;
  const baseline=comparableUSD?approval.expectedAmountUsd:sameCurrency?approval.expectedAmount:undefined;
  const amount=comparableUSD?estimate.contractAmountUsd:sameCurrency?estimate.contractAmount:undefined;
  return baseline>0&&Number.isFinite(amount)&&Math.abs(amount/baseline-1)>0.2+Number.EPSILON;
}

export function correctedFinancialIssues(previous,project) {
  const issues=[];
  const {approved,estimate,budget}=project.reviews??{};
  const prior=previous?.reviews??{};
  if(['expectedAmount','expectedCurrency','expectedAmountUsd'].some(key=>approved?.[key]!==prior.approved?.[key])||
     ['contractAmount','contractCurrency','contractAmountUsd'].some(key=>estimate?.[key]!==prior.estimate?.[key])) {
    if(estimateExceedsApproval(approved,estimate))
    issues.push('概算金额较立项预计签约金额浮动超过 20%。请核对 OA 批准的立项金额和概算记录。');
  }
  if((budget?.profitRate!==prior.budget?.profitRate||estimate?.profitRate!==prior.estimate?.profitRate||
      (budget?.profitRateReason??'')!==(prior.budget?.profitRateReason??''))&&
     Number.isFinite(budget?.profitRate)&&Number.isFinite(estimate?.profitRate)&&
     budget.profitRate<estimate.profitRate&&!budget.profitRateReason?.trim())
    issues.push('预算毛利率低于概算毛利率，请在预算记录填写差异原因。');
  return issues;
}

export function correctNodes(p,records,today=nowMonth()) {
  const issues=[];
  const nodes={...p.nodes};
  for(const [key,{month}] of Object.entries(records)) {
    if(!canCorrectNode(p,key)) issues.push('当前节点无可更正记录。');
    else if(month) nodes[key]=month;
    else if(p.nodes[key]) {
      if(key==='transfer'&&historicalRecordPastTransfer(p)) delete nodes[key];
      else issues.push(nodeNames[key]+'：请填写有效完成时间。');
    }
  }
  if(issues.length) return {issues};
  let project={...p,nodes};
  for(const [key,draft] of Object.entries(records)) {
    const result=applyNodeCorrection(project,key,draft,today);
    issues.push(...result.issues);
    if(result.project) project=result.project;
  }
  if(Object.hasOwn(records,'transfer')&&historicalRecordPastTransfer(project)) {
    const incomplete=(p.history.incomplete??[]).filter(node=>node!=='transfer');
    if(!nodes.transfer) incomplete.push('transfer');
    project.history={...p.history,incomplete};
  }
  issues.push(...correctedDateIssues(p,project,today),...correctedFinancialIssues(p,project));
  return issues.length?{issues}:{issues,project};
}

export function correctNode(p,key,month,draft={},today=nowMonth()) {
  return correctNodes(p,{[key]:{...draft,month}},today);
}

function applyNodeCorrection(p,key,draft,today) {
  const issues=[];
  let project=p;
  if(draft.review) {
    const previous=p.reviews?.[key]??{};
    let review={...previous,...draft.review};
    if(['estimate','budget'].includes(key)) {
      const {contractAmount,contractCurrency,contractAmountUsd,...details}=review;
      const result=readFinancialAmount(key,{contractAmount,contractCurrency,contractAmountUsd},previous,
        {required:Number.isFinite(previous.contractAmount)});
      review={...result.record,...details};
      issues.push(...result.issues.map(([label,message])=>nodeNames[key]+label+'：'+message));
    }
    for(const [name,label,values] of lifecycleReview(p,key).fields) {
      const value=review[name];
      if(value===previous[name]||((value===''||value==null)&&(previous[name]===''||previous[name]==null))) continue;
      if(Array.isArray(values)?!values.includes(value):
        values?(!Number.isFinite(value)||(values.min!=null&&value<values.min)):value!=='已确认')
        issues.push('请填写有效的「'+label+'」。');
    }
    if(key==='approved') {
      if(review.tender&&!isDate(review.bidDeadline)) issues.push('投标项目须填写有效的截标日期。');
      if(review.tender===false) review.bidDeadline='';
      if(draft.hasApprovalMoney&&!validApprovalAmount(review)) issues.push('请填写有效的预计签约原币金额和币种，并核对已填写的折合美元金额。');
      if(Object.hasOwn(draft.review,'amountApprovalMonth')&&
         (!isMonth(review.amountApprovalMonth)||review.amountApprovalMonth>today||!review.amountApprovalReference))
        issues.push('请填写有效的 OA 批准年月及立项单号或材料索引。');
    }
    if(key==='final'&&review.warranty!==previous.warranty&&review.warranty==='已结束'&&!nodeRecorded(p,'forecast')&&!historyCovered(p,'forecast'))
      issues.push('涉及运维质保的决算须先办理预决算。');
    if(key==='close'&&review.finalDone!==previous.finalDone&&
       (review.finalDone==='否'||(review.finalDone==='是'&&!nodeRecorded(p,'final')&&!historyCovered(p,'final'))))
      issues.push('请先完成决算，再办理履约关闭。');
    if(key==='forecast') {
      const ids=new Set(subcontractList(p).map(c=>c.id));
      if(review.contractIds?.some(id=>!ids.has(id))) issues.push('预决算记录引用了无效分包合同。');
    }
    project={...project,reviews:{...p.reviews,[key]:review}};
  }
  if(key==='signed'&&Object.hasOwn(draft,'contract')) {
    if((draft.contract||p.contract)&&!validSignedContract(draft.contract)) issues.push('请填写有效的实际签约金额及币种，非美元合同须填写约合美元金额。');
    else project={...project,contract:draft.contract};
  }
  if(key==='effective'&&draft.effectiveMoney)
    project={...project,effectiveActualMoney:readEffectivenessMoney(draft.effectiveMoney,'实际生效金额',issues)};
  if(draft.teamReason!==undefined) {
    const salesTeam=defaultTeam(p,'salesTeam');
    if(salesTeam.status==='skipped'&&draft.teamReason.trim())
      project={...project,teams:{...p.teams,salesTeam:{...salesTeam,reason:draft.teamReason.trim()}}};
    else if(salesTeam.status==='skipped') issues.push('请填写推销项目组不成立原因。');
  }
  return issues.length?{issues}:{issues,project};
}

export function correctSubcontract(p,id,draft,isSettlement,today=nowMonth()) {
  const rows=subcontractList(p);
  const original=rows.find(c=>c.id===id);
  if(!original||!draft||(isSettlement&&!original.settlement)) return {issues:['找不到需更正的分包记录。']};
  if(!isSettlement&&original.settlement&&draft.settlementExemption)
    return {issues:['已结算合同须保留结算适用性。']};
  if(!isSettlement&&original.settlement&&draft.currency!==original.currency&&!draft.settlement)
    return {issues:['已结算合同的币种与结算金额关联，请保持原币种。']};
  if(!isSettlement&&p.nodes.budget&&precedesKnownDate(draft.month,p.nodes.budget)&&draft.month!==original.month)
    return {issues:['分包合同签约年月不得早于预算完成年月。']};
  const remaining=rows.filter(c=>c.id!==id);
  const contract=isSettlement?original:{...original,...draft,id};
  const settlement=isSettlement?{...original.settlement,...draft}:draft.settlement??original.settlement;
  const {settlement:removed,...withoutSettlement}=contract;
  const base={...p,subcontracts:remaining};
  const added=isSettlement?{...base,subcontracts:[...remaining,withoutSettlement]}:base;
  const {issues,contracts}=updateSubcontracts(added,isSettlement?[]:[withoutSettlement],
    settlement?[{id,settlement}]:[],today,true);
  if(settlement?.month!==original.settlement?.month&&settlement?.month&&
     [p.nodes.forecast,p.nodes.close].some(bound=>bound&&precedesKnownDate(bound,settlement.month))) {
    issues.push('结算年月不能晚于已登记的预决算或履约关闭时间。');
  }
  const corrected=contracts.find(c=>c.id===id);
  if(issues.length) return {issues};
  const project={...p,subcontracts:rows.map(c=>c.id===id?corrected:c)};
  const month=settlementProgress(project).month;
  if(p.nodes.settlement&&month) project.nodes={...p.nodes,settlement:month};
  return {issues,project:syncSubcontractSettlement(project)};
}

export function applyProgress(project, changes, plan, contract, today=nowMonth(), additions={}) {
  const keys = Object.keys(changes);
  const approvalLevel=keys.includes('approved')?additions.approvalLevel??project.level:project.level;
  const proposed={...project,level:approvalLevel};
  const valid = new Set(pending(proposed));
  const {issues,contracts}=updateSubcontracts(project,additions.contracts,additions.settlements,today);
  const teams={...project.teams};
  const reviews={...project.reviews};
  const rosterChanges=additions.teams ?? {};
  const nodes = {...project.nodes, ...changes};
  const changedBatches=Object.fromEntries(Object.entries(batchDeliveryNodes)
    .filter(([kind,key])=>keys.includes(key)&&project.deliveryActuals?.[kind]?.length)
    .map(([kind])=>[kind,project.deliveryActuals[kind]]));
  issues.push(...validateDeliveryActuals(changedBatches,{nodes},today).issues);
  const has = key => Boolean(nodes[key]) || nodeRecorded(project,key) || historyCovered(project,key);
  const requireBefore=(later,before)=>{
    if(inactiveNode(project,before)) return;
    if(before==='transfer'&&!nodes.transfer&&historicalTransferPending(project)) return;
    if(!has(before)||(nodes[before]&&nodes[later]<nodes[before])) issues.push(nodeNames[later]+'须在'+nodeNames[before]+'达成后记录，同月可以。');
  };
  if (closed(project)) issues.push('项目已归档。');
  for (const key of [...keys].sort((a,b)=>chain.indexOf(a)-chain.indexOf(b))) {
    const month=changes[key];
    if (!valid.has(key) && !(teamSkipped(project,key) && rosterChanges[key])) {
      issues.push((nodeNames[key] ?? key)+'当前不可推进。');
    }
    if (teamKeys.includes(key)) {
      const record=rosterChanges[key];
      if (key==='salesTeam') issues.push('请在立项时登记推销项目组。');
      else if (record?.status!=='established') issues.push(nodeNames[key]+'请先录入成员名单。');
      else {
        issues.push(...validateTeam(proposed,key,record));
        teams[key]={...record,...(key==='deliveryTeam'?{baseline:defaultTeam({...project,teams},'salesTeam').members ?? []}:{})};
      }
    }
    if (key==='settlement' && (!contracts.some(c=>!c.settlementExemption) ||
        contracts.some(c=>!c.settlementExemption&&(!c.settlement||c.settlement.month>month)))) {
      issues.push('请逐份完成分包合同结算后，再确认项目竣工结算。');
    }
    if (!isMonth(month) || month > today || (nodes.filed && month < nodes.filed)) issues.push((nodeNames[key] ?? key)+'须填写备案月到当前月之间的有效完成月份。');
    if(lifecycleReview(project,key)) {
      const draft=additions.reviews?.[key]??{};
      let record={...reviews[key],...draft};
      if(key==='estimate'||key==='budget') {
        const financial=readFinancialAmount(key,record,record,{
          required:true
        });
        record=financial.record;
        issues.push(...financial.issues.map(([label,message])=>nodeNames[key]+label+'：'+message));
      }
      validateReview(proposed,key,record,before=>requireBefore(key,before),issues);
      reviews[key]=record;
    }
    if(key==='approved') {
      const approval=reviews.approved??{};
      if(project.level==='小额纯贸易'||!['重点项目','一般项目'].includes(approvalLevel)) issues.push('请选择重点项目或一般项目。小额纯贸易项目无须立项。');
      if(!validApprovalAmount(approval)||!Number.isFinite(approval.expectedAmountUsd)) issues.push('请填写有效的预计签约原币金额和币种，非美元金额须填写折合美元金额。');
      if(typeof approval.tender!=='boolean') issues.push('请选择是否为投标项目。');
      if(approval.tender&&!isDate(approval.bidDeadline)) issues.push('投标项目须填写有效的截标日期。');
      if(!approval.tender) approval.bidDeadline='';
      if(approvalLevel==='重点项目') {
        delete approval.marketingMembers;
        const team=rosterChanges.salesTeam;
        if(team?.status==='established'||team?.status==='skipped') {
          issues.push(...validateTeam({...proposed,nodes:{...project.nodes,salesTeam:undefined}},'salesTeam',team));
          teams.salesTeam=team;
          delete nodes.salesTeam;
          if(team.status==='established') nodes.salesTeam=project.nodes.salesTeam||month;
        } else issues.push('请选择是否成立推销项目组。');
      } else if(approvalLevel==='一般项目') {
        approval.marketingMembers=additions.marketingMembers??[];
        issues.push(...validateMemberRoster(approval.marketingMembers).map(issue=>'项目营销主要成员名单：'+issue));
      }
    }
  }
  if(keys.includes('estimate')&&!inactiveNode(project,'approved')) {
    if(!Number.isFinite(reviews.approved?.expectedAmountUsd)||reviews.approved.expectedAmountUsd<=0) {
      issues.push('请先补录立项预计签约金额及美元口径，再推进概算。');
    } else if(estimateExceedsApproval(reviews.approved,reviews.estimate)) {
      issues.push('概算对外签约金额较立项预计签约金额上下浮动超过 20%。请提醒地区部重新发起 OA 立项审批，批准后在项目详情更新立项金额，再推进概算。');
    }
  }
  if(keys.includes('budget')) {
    const estimateRate=reviews.estimate?.profitRate;
    const budget=reviews.budget;
    if(Number.isFinite(estimateRate)&&Number.isFinite(budget.profitRate)&&budget.profitRate<estimateRate&&
        !(typeof budget.profitRateReason==='string'&&budget.profitRateReason.trim())) {
      issues.push('预算毛利率（'+budget.profitRate+'%）低于概算毛利率（'+estimateRate+'%），请填写差异原因。');
    }
  }
  if (additions.contracts?.some(contract=>(!has('budget')&&!project.nodes.domestic)||(nodes.budget&&contract.month<nodes.budget))) {
    issues.push('新增分包合同的签约年月不得早于预算达成年月。请先登记预算节点。');
  }
  for(const [later,before] of progressDateRules) if(later in changes) requireBefore(later,before);
  const outstanding=month=>contracts.some(c=>!c.settlementExemption&&(!c.settlement||c.settlement.month>month));
  if('forecast' in changes) {
    if(outstanding(nodes.forecast)) issues.push('项目预决算前，须完成各应结分包合同的竣工结算。');
    const ids=reviews.forecast.contractIds;
    const confirmed=new Set(Array.isArray(ids)?ids:[]);
    const missing=contracts.filter(contract=>!confirmed.has(contract.id));
    if(missing.length) {
      issues.push('请确认以下分包合同已完成预决算：'+missing.map(contract=>contract.vendor+' / '+contract.title).join('、')+'。');
    }
    reviews.forecast.contractIds=contracts.filter(contract=>confirmed.has(contract.id)).map(contract=>contract.id);
  }
  if('close' in changes&&reviews.close?.completion?.startsWith('合同工作完成')&&outstanding(nodes.close)) {
    issues.push('履约关闭前，请完成各应结分包合同的竣工结算。');
  }
  if (has('transfer') && has('terminate')) issues.push('营销关闭（转执行）与营销关闭（终止）只能选择一项。');
  if (has('terminate') && has('signed') && nodes.terminate < nodes.signed) issues.push('终止月份不能早于已记录的签约月份。');
  if(keys.includes('approved')) issues.push(...planErrors(project,plan));
  let effectiveActualMoney=project.effectiveActualMoney;
  if(keys.includes('effective')&&additions.effectiveActualMoney) {
    effectiveActualMoney=readEffectivenessMoney(additions.effectiveActualMoney,'实际生效金额',issues);
  }
  if (keys.includes('signed') && !validSignedContract(contract)) {
    issues.push('签约时请填写有效的实际金额和币种，非美元合同须填写约合美元金额。');
  }
  if (issues.length) return {issues};
  const nextPlan={...project.plan};
  let history=project.history;
  if(keys.includes('transfer')&&history?.incomplete?.includes('transfer')) {
    history={...history,incomplete:history.incomplete.filter(node=>node!=='transfer')};
  }
  if(keys.includes('approved')) {
    for(const key of milestones) {
      if(plan[key]) nextPlan[key]=plan[key];
      else {
        delete nextPlan[key];
        if(history) {
          const expectedMonths={...history.expectedMonths};
          delete expectedMonths[key];
          history={...history,expectedMonths,...(history.next===key?{nextDate:''}:{})};
        }
      }
    }
  }
  return {issues,project:syncSubcontractSettlement({...project,level:approvalLevel,nodes,teams,reviews,subcontracts:contracts,
    plan:nextPlan,...(history?{history}:{}),
    ...(effectiveActualMoney||Object.hasOwn(project,'effectiveActualMoney')?{effectiveActualMoney}:{}),
    contract:keys.includes('signed') ? contract : project.contract
  })};
}
function compareProgressMonth(plan,actual,current,{archived,actualUnknown,waitingForSignature}) {
  if(actualUnknown||actual&&!isMonth(actual)) return {kind:'unknown',label:'实际月份待核实'};
  if(!isMonth(plan)) return {kind:'unknown',label:'未设计划基准'};
  if(isMonth(actual)) {
    const difference=monthNumber(actual)-monthNumber(plan);
    if(difference<0) return {kind:'early',label:''};
    if(difference>0) return {kind:'late',label:'延期 '+difference+' 个月',monthsLate:difference};
    return {kind:'ontime',label:'按期完成'};
  }
  if(archived) return {kind:'unknown',label:'归档时实际未录入'};
  if(waitingForSignature) return {kind:'pending',label:'待签约'};
  if(plan<current) {
    const monthsLate=monthNumber(current)-monthNumber(plan);
    return {kind:'overdue',label:'逾期未完成 '+monthsLate+' 个月',monthsLate};
  }
  if(plan===current) return {kind:'due',label:'本月待完成'};
  return {kind:'pending',label:'待完成'};
}
const waitsForSignature=key=>key!=='terminate'&&(chain.indexOf(key)>chain.indexOf('signed')||deliveryNodes.includes(key));

function hasDetailedDeliveryPlan(project,key) {
  return Object.entries(batchDeliveryNodes).some(([kind,node])=>node===key&&
    project.deliveryPlan?.[kind]?.some(row=>isMonth(row.month)));
}

function compareDeliveryBatches(project,current) {
  const signed=nodeRecorded(project,'signed');
  const archived=closed(project);
  return Object.entries(deliveryActualKinds).flatMap(([kind,key])=>{
    if((kind==='receipts'&&!signed)||(key&&inactiveNode(project,key))) return [];
    const receipt=kind==='receipts';
    const plans=(project.deliveryPlan?.[kind]??[]).filter(row=>receipt||isMonth(row.month));
    const matched=new Map();
    for(const row of signed?project.deliveryActuals?.[kind]??[]:[]) {
      if(receipt&&row.managed) continue;
      const plan=plannedDeliveryRow(project,kind,row);
      if(plan) matched.set(plan.id,row);
    }
    const summaries=receipt?new Map(receiptProgress(project).items.map(item=>[item.plan.id,item])):null;
    return plans.map(row=>{
      const summary=summaries?.get(row.id);
      const record=matched.get(row.id);
      const partial=receipt&&record&&Number(record.ratio)+1e-8<Number(row.ratio);
      const plan=row.month;
      const monetary=receipt&&(row.managed||summary.received>0);
      const actual=monetary?summary.actual:partial?'':record?.month;
      const status=isMonth(plan)?compareProgressMonth(plan,actual,current,{archived,waitingForSignature:!signed}):
        {kind:'unknown',label:'待定计划月'};
      if(!archived&&signed&&!actual&&status.kind==='pending'&&plan===offsetMonth(current,1)) {
        status.kind='upcoming';
        status.label='下月到期';
      } else if(status.kind==='due') status.label='本月到期';
      const balance=summary?.balance;
      const progress=monetary&&balance!==null?
        (actual?'已结清'+(status.kind==='late'&&summary.lateBalance?('，到期未收 '+originalAmountLabel({amount:summary.lateBalance,currency:row.currency})):'' ):'待收 '+originalAmountLabel({amount:balance,currency:row.currency})):
        partial?`已收 ${record.ratio}%／计划 ${row.ratio}%`:'';
      const topic=(receipt?'收汇':nodeNames[key])+' · '+deliveryBatchLabel(row);
      return {...status,plan,actual,deliveryKind:kind,actualId:record?.id,topic,progress,
        money:receipt?originalAmountLabel(row):'',
        name:topic+(receipt&&!row.managed?' '+row.ratio+'%':''),label:[status.label,progress].filter(Boolean).join(' · ')};

    });
  });
}

export function effectiveProjectPlan(project) {
  const {next,nextDate,expectedMonths={}}=project.history??{};
  const legacy=Object.fromEntries(lifecycleEntries(expectedMonths??{}).filter(([,month])=>isMonth(month)));
  const nextMonth=nextDate?.slice(0,7);
  if(Object.hasOwn(nodeNames,next)&&!legacy[next]&&isMonth(nextMonth)) legacy[next]=nextMonth;
  return {...legacy,...Object.fromEntries(lifecycleEntries(project.plan??{}))};
}

export function projectPlanComparison(project,current=nowMonth()) {
  const signed=nodeRecorded(project,'signed');
  const plans=effectiveProjectPlan(project);
  const keys=new Set([...Object.keys(plans),...Object.keys(project.nodes)]);
  const archived=closed(project);
  const milestoneKeys=projectNodeOrder.filter(key=>keys.has(key)&&!inactiveNode(project,key)&&!teamSkipped(project,key));
  const milestones=milestoneKeys.map(key=>{
    const plan=plans[key],actual=project.nodes[key];
    const status=compareProgressMonth(plan,actual,current,{
      archived,
      actualUnknown:!actual&&(nodeRecorded(project,key)||historyCovered(project,key)),
      waitingForSignature:!signed&&waitsForSignature(key)
    });
    if(hasDetailedDeliveryPlan(project,key)) return {name:nodeNames[key],actual,hasBatches:true};
    return {name:nodeNames[key],plan,actual,...status,
      ...(key==='effective'&&project.effectivePlanMoney?{money:originalAmountLabel(project.effectivePlanMoney)}:{})};
  });
  return {milestones,batches:compareDeliveryBatches(project,current)};
}
export function reportedIssue(notes) {
  return [notes?.issue,notes?.coordinate].map(value=>String(value??'').trim()).filter(Boolean).join('\n');
}

export function tenderDeadline(project,today=asDate()) {
  const approval=project.reviews?.approved;
  if(!approval?.tender||!isDate(approval.bidDeadline)) return;
  const date=approval.bidDeadline;
  const days=(Date.parse(date)-Date.parse(today.slice(0,10)))/86400000;
  return {date,days,eligible:!closed(project)&&!nodeRecorded(project,'signed')};
}

export function listAlerts(projects,today=asDate()) {
  const alerts=[];
  const current=today.slice(0,7);
  for (const p of projects) {
    if(closed(p)) continue;
    if(historicalTransferPending(p)) alerts.push({id:p.id,type:'节点待补录',topic:nodeNames.transfer,
      detail:'历史项目尚未登记 OA 营销关闭（转执行），请核实后补录。',latest:p.nodes.budget??p.history.addedMonth??current,active:true});
    const tender=tenderDeadline(p,today);
    if(tender?.eligible) {
      const {date:deadline,days}=tender;
      if(days<=7) alerts.push({id:p.id,type:'截标提醒',topic:'投标截标',
        detail:days<0?'截标日期已过：'+deadline:days===0?'今日截标：'+deadline:'截标日期 '+deadline+'，还有 '+days+' 天',
        latest:deadline,active:days>=0});
    }
    for (const [key, month] of lifecycleEntries(effectiveProjectPlan(p))) {
      if(!priorityPlanNodes.has(key)||hasDetailedDeliveryPlan(p,key)) continue;
      const actual=p.nodes[key];
      if (inactiveNode(p,key) || teamSkipped(p,key) || (!nodeRecorded(p,'signed') && waitsForSignature(key))) continue;
      const {kind,monthsLate}=compareProgressMonth(month,actual,current,{
        actualUnknown:!actual&&(nodeRecorded(p,key)||historyCovered(p,key))
      });
      if (kind==='overdue') alerts.push({id:p.id,type:'逾期未达成',topic:nodeNames[key],detail:'计划 '+month,latest:month,active:true});
      if (kind==='late') alerts.push({id:p.id,type:'逾期达成',topic:nodeNames[key],detail:'计划 '+month+'，实际 '+actual+'，逾期 '+monthsLate+' 个月',latest:actual,active:false});
    }
    const batchAlertTypes={upcoming:'下月到期',due:'本月到期',overdue:'逾期未达成',late:'逾期达成'};
    for(const entry of compareDeliveryBatches(p,current)) {
      if(entry.deliveryKind==='training'||!Object.hasOwn(batchAlertTypes,entry.kind)) continue;
      const {kind,topic,plan,actual,monthsLate,progress}=entry;
      const detail=['计划 '+plan,actual&&'实际 '+actual,monthsLate&&'晚 '+monthsLate+' 个月',progress].filter(Boolean).join('，');
      alerts.push({id:p.id,type:batchAlertTypes[kind],topic,detail,latest:actual||plan,active:kind!=='late'});
    }
    const notes=p.progressNotes;
    const issue=reportedIssue(notes);
    if(notes&&(issue||notes.blocker||['中','高'].includes(notes.risk))) {
      const detail=[['中','高'].includes(notes.risk)?notes.risk+'风险':'',notes.blocker,issue].filter(Boolean).join(' · ');
      alerts.push({id:p.id,type:'特殊事项',topic:'项目跟进',detail,latest:notes.updatedMonth,active:true});
    }
  }
  return alerts.sort((a,b)=>Number(b.active)-Number(a.active)||b.latest.localeCompare(a.latest));
}
export function demoProject(id) {
  const month=nowMonth(), prior=offsetMonth(month,-1), earlier=offsetMonth(month,-2);
  return {id,name:'示例 · 海外数字园区项目',department:'非洲一部',country:'示例国',owner:'示例业主',manager:'示例负责人',level:'一般项目',sample:true,
    nodes:{filed:earlier,approved:earlier},
    plan:{estimate:prior,signed:month,effective:offsetMonth(month,1),shipment:offsetMonth(month,2),acceptance:offsetMonth(month,3)},
    contract:null};
}
