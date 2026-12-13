import {installProjectBackup} from './backup.mjs';
import {lifecycleReview,reviewFields,reviewFieldValue,financialAmountFields,readFinancialAmount} from './lifecycle.mjs';
import { departments, levels, businessCategories, currencies, nodeNames, chain, projectNodeOrder, milestones, historicalOptionalMilestones, requiresMilestoneMonth, closed, phase, nowMonth, asDate, tenderDeadline,
  isDate, isMonth, offsetMonth, inactiveNode, pending, nextStep, projectErrors, planErrors, applyProgress, canCorrectNode, correctNodes, correctSubcontract, rollbackNode, rollbackProgress, canUpdateApprovalAmount, updateApprovalAmount, listAlerts, reportedIssue, demoProject, teamKeys, hasProjectTeams, defaultTeam, teamSkipped, teamSummary, validateTeam, validateMemberRoster, subcontractList, updateSubcontracts, settlementProgress, syncSubcontractSettlement, nodeRecorded, historyCovered, historicalTransferPending, signedAmountUSD, signedTotals, trackingStage, trackingStages, workFinished, lifecycleEntries, normalizeHistoricalFurthest,
  validSignedContract, annualSignedTotals, annualActualTotals, signingDepartments,
  optionalExecutionNodes, optionalExecutionStates, optionalExecutionChoice, optionalExecutionState, effectiveProjectPlan, projectPlanComparison, batchDeliveryNodes, deliveryActualKinds, plannedDeliveryRow, originalAmountLabel, deliveryPlanKinds, deliveryPlanRows, deliveryActualRows, validateDeliveryPlan, validateDeliveryActuals, syncDeliveryPlan, saveDeliveryPlan, receiptProgress, updateReceiptPlan, receiptAllocationIssues, canEditTraining, updateTraining, canEditDeliveryStage, updateDeliveryStage, executionPlanMonths, executionPlanIssues, updatePlanMonths, trainingVenues, deliveryBatchLabel } from './model.mjs';
import {historyKinds,historicalExecutionState,historicalNodes,historyMarketingNodes,historyApplicableNodes,historyCanRecordDeliveryTeam,historyReachedNodes,historyDeliveryOrder,historyFormPlanOrder,editableHistoryPlanNodes,historyRosterKeys,historyRosterLabels,historyFinancialNodes,validateHistorical} from './history.mjs';
import {readHistoricalWorkbook,writeHistoricalWorkbook,preflightHistory} from './historical-xlsx.mjs';

const storageKey='intl-project-desk-v1';
const historicalTemplateURL='./historical-import-template.xlsx';
const pages={overview:'驾驶舱',projects:'项目台账',matrix:'计划矩阵',alerts:'告警中心'};
const main=document.querySelector('#content');
const dialog=document.querySelector('#editor');
const dialogContent=document.querySelector('#dialog-content');
let projects=[];
let storageError=false;
let activePage='overview';
let signingDepartment='';
let signingBusinessCategory='';
let operatingMetric='signed';
let operatingCurrency='';
const operatingMetrics={signed:'签约额',effective:'生效额',receipts:'收汇额'};
const signingCategoryOptions=['',...businessCategories];
const signingDepartmentOptions=['',...signingDepartments];
const projectFilterKeys=['query','department','stage','level','filed','next','manager','minUSD','maxUSD','amountState'];
let projectFilter=Object.fromEntries(projectFilterKeys.map(key=>[key,'']));
let projectSort={key:'filed',direction:'descending'};
let matrixMonth=nowMonth();
let matrixOnlyDeviations=false;
let matrixQuery='';
let matrixDepartment='';
let matrixProjectId='';
let closeMatrixDetails=()=>{};
let noticeTimer;
let stagedHistory;
function normalizeProject(project) {
  const {expected,originalCurrency,...record}=project;
  return syncSubcontractSettlement(syncDeliveryPlan(record));
}
try {
  const saved=localStorage.getItem(storageKey);
  if (saved) {
    projects=JSON.parse(saved);
    if (!Array.isArray(projects) || !projects.every(p=>p.id && p.nodes && p.plan)) throw Error('Invalid data');
    projects=projects.map(normalizeProject);
  }
} catch {
  projects=[];
  storageError=true;
}
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const fixedMoney=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const dashboardMoney=(value,currency='美元')=>originalAmountLabel({amount:value,currency});
const ungroupMoney=value=>String(value??'').normalize('NFKC').trim().replace(/^[$¥€]\s*/,'').replace(/[,\s]/g,'');
const option=(value,label=value,selected='')=>`<option value="${escape(value)}"${value===selected?' selected':''}>${escape(label)}</option>`;
const options=(values,selected='')=>values.map(value=>option(value,value,selected)).join('');
const badge=(text,kind='')=>`<span class="badge ${kind}">${escape(text)}</span>`;
const action=(label,type,id='',kind='')=>`<button type="button" class="button ${kind}" data-action="${type}" data-id="${escape(id)}">${label}</button>`;
const projectLink=(p)=>`<button type="button" class="link-button" data-action="detail" data-id="${escape(p.id)}">${escape(p.name)}</button>`;
const heading=(title,description,controls='')=>`<section class="page-head"><div><h1>${title}</h1><p>${description}</p></div>${controls}</section>`;
const empty=(title,copy='',controls='')=>`<div class="empty"><div class="empty-icon" aria-hidden="true">▤</div><h3>${title}</h3>${copy?'<p>'+copy+'</p>':''}${controls}</div>`;
const displayStage=p=>badge(trackingStage(p),closed(p)?'':'good');
const sourceLabel=p=>p.history?'历史补录':'新项目备案';
const field=(title,control,wide=false)=>`<label class="field${wide?' wide':''}"><span>${title}</span>${control}</label>`;
const input=(name,type,value='',extra='')=>`<input name="${name}" type="${type}" value="${escape(value)}" ${extra}>`;
function moneyInput(name,value='',extra='') {
  return input(name,'text',value==null||value===''?'':fixedMoney.format(Number(value)),
    'inputmode="decimal" data-money '+extra.replace(/\bmin="/g,'data-min-amount="').replace(/\bstep="[^"]*"\s*/g,''));
}
function dateField(title,name,value) {
  return `<div class="field" data-date-field>
    <label class="field"><span>${title}</span>${input(name,'text',value,'required maxlength="10" placeholder="年-月-日" pattern="20[0-9]{2}-[0-9]{2}-[0-9]{2}" title="请按 YYYY-MM-DD 格式填写"')}</label>
    <button class="button" type="button" data-action="pick-date" aria-label="用日历选择${title}">日历</button>
    <input type="date" data-calendar tabindex="-1" aria-label="选择${title}">
  </div>`;
}
const select=(name,values,value='',extra='')=>`<select name="${name}" ${extra}>${options(values,value)}</select>`;
const textArea=(name,value='')=>`<textarea name="${name}">${escape(value)}</textarea>`;

function notify(message,error=false) {
  const notice=document.querySelector('#notice');
  notice.textContent=message;
  notice.classList.toggle('error',error);
  clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>{notice.textContent='';},4800);
}
function commit(next) {
  if (storageError) {
    notify('当前浏览器无法读取试用数据，请检查浏览器存储设置。',true);
    return false;
  }
  try {
    const records=next.map(normalizeProject);
    localStorage.setItem(storageKey,JSON.stringify(records));
    projects=records;
    return true;
  } catch {
    notify('保存失败。请检查浏览器是否允许存储，或是否还有可用空间。',true);
    return false;
  }
}
function allSorted() {
  return [...projects].sort((a,b)=>(b.nodes.filed??'').localeCompare(a.nodes.filed??''));
}
function refreshProject(id) {
  render();
  const project=projects.find(p=>p.id===id);
  if(project) details(project);
}
function render() {
  closeMatrixDetails();
  closeMatrixDetails=()=>{};
  const [hash,query]=location.hash.slice(1).split('?');
  const previousPage=activePage;
  activePage=Object.hasOwn(pages,hash)?hash:'overview';
  const selectedId=activePage==='matrix'?new URLSearchParams(query).get('project')??'':'';
  if(selectedId&&selectedId!==matrixProjectId) {
    const project=projects.find(p=>p.id===selectedId);
    matrixMonth=project?matrixStartMonth(project):nowMonth();
    clearMatrixFilters();
  } else if(activePage==='matrix'&&previousPage!=='matrix'&&!selectedId) {
    matrixMonth=nowMonth();
  }
  matrixProjectId=selectedId;
  for (const link of document.querySelectorAll('#nav a')) {
    if (link.hash==='#'+activePage) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  document.querySelector('#crumb').innerHTML='<span>工作台 /</span>'+pages[activePage];
  document.querySelector('.topbar .actions').hidden=activePage!=='projects';
  const alerts=listAlerts(projects);
  document.querySelector('#alert-count').textContent=alerts.filter(a=>a.active).length || '';
  const views={overview,projects:projectPage,matrix,alerts:alertPage};
  main.innerHTML=(storageError?'<p class="notice-block">浏览器存储不可用。请检查设置后刷新页面，再录入数据。</p>':'')+views[activePage]();
  const matrixContainer=document.querySelector('#matrix-table');
  if(activePage==='matrix'&&matrixContainer) setupMatrixTimeline(matrixContainer);
}
function overview() {
  const alerts=listAlerts(projects).filter(a=>a.active);
  const executing=projects.filter(p=>trackingStage(p)==='执行中').length;
  const {totals,signedUSD,pendingUSD}=signedTotals(projects);
  const projectRows=allSorted().slice(0,5).map(p=>{
    const {amount,currency}=p.contract??{};
    const signingAmount=nodeRecorded(p,'signed')&&currencies.includes(currency)&&Number.isFinite(amount)&&amount>=0?
      dashboardMoney(amount,currency):'';
    const info=[p.department,trackingStage(p),signingAmount].filter(Boolean).join(' · ');
    return `<li><div>${projectLink(p)}<small>${escape(info)}</small></div></li>`;
  }).join('');
  const alertRows=alerts.slice(0,4).map(a=>{
    const p=projects.find(p=>p.id===a.id);
    return `<li><div>${projectLink(p)}<small>${escape(a.topic)} · ${escape(a.detail)}</small></div>${badge(a.type,'warn')}</li>`;
  }).join('');
  return `<div class="overview-cards"><section class="hero"><div class="hero-copy"><div class="hero-sub">${escape(nowMonth().replace('-',' 年 '))} 月 · 项目驾驶舱</div><h1>国际项目动态管理</h1>
    <p>从备案、立项到合同履约，按计划跟踪每个项目的实际进展。</p>
    </div><div class="rings" aria-hidden="true"><i></i><i></i><i></i></div></section>
    <section class="metrics" aria-label="项目汇总">
    ${[['在册项目',projects.length,'含备案未签约及已关闭项目'],['执行中',executing,'含履约工作已完成但尚未关闭的项目'],['活动告警',alerts.length,'进度与特殊事项']].map(([label,value,detail])=>`<div class="metric"><span>${label}</span><strong>${value}</strong><small>${detail}</small></div>`).join('')}
    </section>
    <section class="panel section-gap amount-panel" aria-label="合同金额">
      <div><h2>已签约合同总额（约合美元）</h2><strong>${dashboardMoney(signedUSD)}</strong><small>${pendingUSD?'有 '+pendingUSD+' 个已签约项目待补美元金额':'美元合同计原币，其他币种计已填折算金额'}</small></div>
      <div><h2>实际签约额（原币）</h2><div class="currency-totals">${currencies.map(currency=>`<div><small>${currency}</small><strong>${dashboardMoney(totals[currency],currency)}</strong></div>`).join('')}</div></div>
    </section>
    ${annualOperatingData(projects)}
    <div class="split section-gap"><section class="panel dashboard-ledger"><div class="panel-head"><h2>项目台账</h2><a class="link-button" href="#projects">查看全部</a></div>
    ${projects.length?`<ul class="list">${projectRows}</ul>`:empty('暂无项目')}
    </section>
    <section class="panel"><div class="panel-head"><h2>活动告警</h2><a class="link-button" href="#alerts">告警中心</a></div>
    ${alertRows?`<ul class="list">${alertRows}</ul>`:empty('当前没有活动告警')}
    </section></div></div>`;
}
function annualOperatingData(records) {
  const metric=operatingMetrics[operatingMetric];
  const filtered=records.filter(project=>(!signingDepartment||project.department===signingDepartment)&&
    (!signingBusinessCategory||project.businessCategory===signingBusinessCategory));
  const signed=operatingMetric==='signed';
  const summarize=projects=>signed?annualSignedTotals(projects):annualActualTotals(projects,operatingMetric);
  const totals=summarize(records);
  const summary=signingDepartment||signingBusinessCategory?summarize(filtered):totals;
  const currency=signed?'美元':operatingCurrency||
    currencies.find(label=>summary.years.some(row=>Object.hasOwn(row.totals,label)))||'美元';
  const dashboardYears=rows=>signed?rows:rows.map(row=>({...row,amount:row.totals[currency]??0}));
  const {missingYear}=summary;
  const years=dashboardYears(summary.years);
  const largest=Math.max(0,...dashboardYears(totals.years).map(entry=>entry.amount));
  const divisor=largest>=10000?10000:1;
  const unit=(divisor===1?'':'万')+currency;
  const format=value=>dashboardMoney(value,currency);
  const chartNumber=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  const ideal=Math.max(1,largest/divisor)/4;
  const magnitude=10**Math.floor(Math.log10(ideal));
  const tick=[1,2,2.5,5,10].find(value=>value>=ideal/magnitude)*magnitude;
  const top=46,bottom=252,left=112,right=920;
  const tickCount=largest===0?4:Math.ceil(largest/divisor/tick);
  const y=value=>bottom-value/(tick*tickCount)*(bottom-top);
  const slot=(right-left)/Math.max(1,years.length);
  const width=Math.min(64,slot*.52);
  const points=years.map((entry,index)=>({...entry,x:left+slot*(index+.5),y:y(entry.amount/divisor)}));
  const scales=Array.from({length:tickCount+1},(_,index)=>{
    const amount=index*tick,height=y(amount);
    return `<line class="signing-grid" x1="${left}" x2="${right}" y1="${height}" y2="${height}"/>
      <text class="signing-axis" x="${left-12}" y="${height+4}" text-anchor="end">${chartNumber.format(amount)}</text>`;
  }).join('');
  const countUnit=operatingMetric==='receipts'?' 笔收汇':' 个项目';
  const labels=points.map(entry=>`${entry.year} 年 ${format(entry.amount)}${entry.pending?'，'+entry.pending+countUnit+
    (signed?'金额待补':'待补金额或币种'):''}`);
  const pending=years.reduce((count,entry)=>count+entry.pending,0);
  const notes=[
    pending?`${pending}${countUnit}${signed?'待补美元金额':'待补金额或币种'}`:'',
    missingYear?`${missingYear}${countUnit}缺${signed?'签约':operatingMetric==='effective'?'生效':'收汇'}年份`:''
  ].filter(Boolean);
  const metricTabs=Object.entries(operatingMetrics).map(([key,label])=>
    `<button type="button" class="signing-tab" data-action="operating-metric" data-id="${key}"
      aria-pressed="${key===operatingMetric}">${label}</button>`).join('');
  const currencyTabs=currencies.map(label=>
    `<button type="button" class="signing-tab" data-action="operating-currency" data-id="${label}"
      aria-pressed="${label===currency}">${label}</button>`).join('');
  const tabs=signingDepartmentOptions.map((department,index)=>
    `<button type="button" class="signing-tab" data-action="signing-department" data-id="${index}"
      aria-pressed="${department===signingDepartment}">${escape(department||'全部地区部')}</button>`).join('');
  const categoryTabs=signingCategoryOptions.map((category,index)=>
    `<button type="button" class="signing-tab" data-action="signing-business-category" data-id="${index}"
      aria-pressed="${category===signingBusinessCategory}">${escape(category||'全部主业类别')}</button>`).join('');
  return `<section class="panel section-gap signing-panel" aria-labelledby="annual-signings-title">
    <div class="panel-head"><h2 id="annual-signings-title">年度经营数据</h2></div>
    <div class="signing-tabs" role="group" aria-label="经营指标">${metricTabs}</div>
    <div class="signing-tabs" role="group" aria-label="按地区部筛选${metric}">${tabs}</div>
    <div class="signing-tabs" role="group" aria-label="按项目主业类别筛选${metric}">${categoryTabs}</div>
    ${signed?'':`<div class="signing-tabs" role="group" aria-label="按币种筛选${metric}">${currencyTabs}</div>`}
    <div class="signing-chart" tabindex="0" aria-label="年度${metric}图表">
      <svg viewBox="0 0 940 300" role="img" aria-label="${escape([metric,currency,signingDepartment||'全部地区部',signingBusinessCategory||'全部主业类别',...labels].join(' · '))}">
        <text class="signing-axis" x="${left}" y="19">${unit}</text>${scales}
        ${points.map(entry=>`<rect class="signing-bar" x="${entry.x-width/2}" y="${entry.y}" width="${width}" height="${bottom-entry.y}" rx="3"/>`).join('')}
        <polyline class="signing-line" points="${points.map(entry=>entry.x+','+entry.y).join(' ')}"/>
        ${points.map((entry,index)=>`<g class="signing-point">
          <title>${escape(labels[index])}</title>
          <rect x="${entry.x-slot/2}" y="${top-12}" width="${slot}" height="${bottom-top+49}" fill="transparent"/>
          <circle cx="${entry.x}" cy="${entry.y}" r="4.5"/>
          <text class="signing-value" x="${entry.x}" y="${entry.y-12}" text-anchor="middle">${chartNumber.format(entry.amount/divisor)} ${unit}</text>
          <text class="signing-axis" x="${entry.x}" y="${bottom+27}" text-anchor="middle">${entry.year}</text>
        </g>`).join('')}
      </svg>
    </div>
    ${notes.length?`<p class="signing-note">未计入图表 · ${notes.join('、')}</p>`:''}
  </section>`;
}
async function exportProjects(button) {
  const records=allSorted().filter(p=>!p.sample);
  if(!records.length) {notify('暂无可导出的项目。');return;}
  button.disabled=true;
  try {
    let data;
    if(historicalTemplateURL.startsWith('data:')) {
      data=Uint8Array.from(atob(historicalTemplateURL.split(',')[1]),char=>char.charCodeAt(0));
    } else {
      const response=await fetch(historicalTemplateURL);
      if(!response.ok) throw Error('无法读取历史项目 Excel 模板。');
      data=await response.arrayBuffer();
    }
    const file=await writeHistoricalWorkbook(new File([data],'historical-import-template.xlsx'),records);
    const url=URL.createObjectURL(file);
    const link=document.createElement('a');
    link.href=url;
    link.download='国际项目台账-'+nowMonth()+'.xlsx';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    notify('已导出 '+records.length+' 个项目。');
  } catch (error) {
    notify(error.message||'Excel 导出失败，请重试。',true);
  } finally {
    button.disabled=false;
  }
}
const projectColumns={
  name:['项目名称',p=>p.name],department:['地区部',p=>p.department],level:['级别',p=>p.level],
  stage:['项目阶段',p=>trackingStages.indexOf(trackingStage(p))],
  filed:['备案月份',p=>p.nodes.filed],amount:['签约金额（美元）',signedAmountUSD],
  next:['下一待办',nextStep],manager:['负责人',p=>p.manager],
};
const ledgerText=new Intl.Collator('zh-CN',{numeric:true});
const usdText=usd=>usd===null?'待补':dashboardMoney(usd);
function projectPage() {
  const f=projectFilter;
  const visible=allSorted().map(p=>({p,usd:signedAmountUSD(p),next:nextStep(p)})).filter(({p,usd,next})=>{
    const signed=nodeRecorded(p,'signed');
    const amountState=!signed?'unsigned':usd===null?'missing':'entered';
    return (!f.department||p.department===f.department)&&(!f.stage||trackingStage(p)===f.stage)&&
      (!f.level||p.level===f.level)&&
      (!f.filed||p.nodes.filed?.startsWith(f.filed))&&(!f.next||next===f.next)&&(!f.manager||p.manager===f.manager)&&
      (!f.amountState||amountState===f.amountState)&&
      (!f.minUSD||usd!==null&&usd>=Number(f.minUSD))&&(!f.maxUSD||usd!==null&&usd<=Number(f.maxUSD))&&
      [p.name,p.country,p.owner,p.manager,p.oaReference].join(' ').toLowerCase().includes(f.query.toLowerCase());
  });
  const [, value]=projectColumns[projectSort.key];
  const sortValue=row=>projectSort.key==='amount'?row.usd:projectSort.key==='next'?row.next:value(row.p);
  visible.sort((left,right)=>{
    const a=sortValue(left),b=sortValue(right);
    if(a==null||a==='') return b==null||b===''?0:1;
    if(b==null||b==='') return -1;
    const comparison=typeof a==='number'&&typeof b==='number'?a-b:ledgerText.compare(a,b);
    return projectSort.direction==='ascending'?comparison:-comparison;
  });
  const distinct=(values,selected)=>[...new Set([...values,selected].filter(Boolean))].sort(ledgerText.compare);
  const filterSelect=(name,label,values)=>`<select name="${name}" aria-label="${label}">${option('',label,f[name])}${options(values,f[name])}</select>`;
  const names=Object.entries(projectColumns).map(([key,[label]])=>{
    const current=key===projectSort.key;
    const arrow=current?(projectSort.direction==='ascending'?'↑':'↓'):'↕';
    return `<th scope="col"${current?' aria-sort="'+projectSort.direction+'"':''}><button type="button" class="ledger-sort" data-action="ledger-sort" data-id="${key}">${label} <span aria-hidden="true">${arrow}</span></button></th>`;
  }).join('');
  const rows=visible.map(({p,usd,next})=>{
    const subtitle=[p.country,p.oaReference?'OA '+p.oaReference:'',p.sample?'演示':''].filter(Boolean).join(' · ');
    return `<tr><td>${projectLink(p)}${subtitle?`<small>${escape(subtitle)}</small>`:''}
    <a class="link-button project-matrix-link" href="#matrix?project=${encodeURIComponent(p.id)}" aria-label="查看${escape(p.name)}的计划矩阵">查看计划矩阵</a></td><td>${escape(p.department)}</td><td>${escape(p.level)}</td><td>${displayStage(p)}</td><td>${escape(p.nodes.filed||'备案月份未记录')}</td><td class="ledger-amount">${usdText(usd)}</td><td>${escape(next)}</td><td>${escape(p.manager)}</td></tr>`;
  }).join('');
  return heading('项目台账','按当前阶段跟踪已录入的全部项目。')+`<section class="panel">
    <form id="project-filter" class="filters">
      <input name="query" aria-label="搜索项目" placeholder="搜索项目或 OA 备案编号" value="${escape(f.query)}">
      <select name="department" aria-label="地区部">${option('','全部地区部',f.department)}${options(departments,f.department)}</select>
      <select name="stage" aria-label="项目阶段">${option('','项目阶段',f.stage)}${options(trackingStages,f.stage)}</select>
      <button class="button" type="submit">筛选</button>
      <details class="ledger-filters"${projectFilterKeys.slice(3).some(key=>f[key])?' open':''}>
        <summary>更多筛选</summary>
        <div class="ledger-filter-fields">
          ${filterSelect('level','项目级别',levels)}
          ${input('filed','text',f.filed,'aria-label="备案月份" placeholder="备案月份（YYYY-MM 或 YYYY）"')}
          ${filterSelect('next','下一待办',distinct(projects.map(nextStep),f.next))}
          ${filterSelect('manager','负责人',distinct(projects.map(p=>p.manager),f.manager))}
          <select name="amountState" aria-label="金额状态">${option('','金额状态',f.amountState)}${option('unsigned','未签约',f.amountState)}${option('entered','已填美元金额',f.amountState)}${option('missing','美元金额待补',f.amountState)}</select>
          ${moneyInput('minUSD',f.minUSD,'aria-label="最低签约金额（美元）" placeholder="最低金额（美元）" min="0" step="any"')}
          ${moneyInput('maxUSD',f.maxUSD,'aria-label="最高签约金额（美元）" placeholder="最高金额（美元）" min="0" step="any"')}
        </div>
      </details>
      <p class="validation" role="alert"></p>
    </form>
    ${rows?`<div class="table-wrap ledger-table"><table class="table"><thead><tr>${names}</tr></thead><tbody>${rows}</tbody></table></div>`:empty(projects.length?'没有符合条件的项目':'台账为空',projects.length?'调整筛选条件后再查看。':'新项目备案后会在这里显示。')}</section>`;
}
const deviationTypes={overdue:'未完成逾期',late:'已完成延期'};
const deviationTone={overdue:'bad',late:'warn',ontime:'good',due:'warn',upcoming:'warn'};
const comparisonBadge=entry=>entry.label?badge(entry.label,deviationTone[entry.kind]??''):'';
function clearMatrixFilters() {
  matrixQuery='';
  matrixDepartment='';
  matrixOnlyDeviations=false;
}
function matrixPlans({milestones,batches}) {
  return [...milestones.filter(entry=>!entry.hasBatches),...batches];
}
function matrixTenderEntry(project,today) {
  const tender=tenderDeadline(project,today);
  if(!tender) return [];
  const {date,days,eligible}=tender;
  const [,month,day]=date.split('-');
  const highlighted=eligible&&days>=0&&days<=7;
  return [{name:'截标 · '+Number(month)+'月'+Number(day)+'日',plan:date.slice(0,7),deadline:date,
    highlighted,kind:highlighted?'due':undefined,label:highlighted?(days===0?'今日截标':'还有 '+days+' 天'):''}];
}
function receiptDistribution(project,row) {
  const plans=deliveryPlanRows(project,'receipts');
  const allocations=row.allocations??[];
  const lines=allocations.map(item=>[plans.find(plan=>plan.id===item.planId)?.name??'待核对款项',
    originalAmountLabel({amount:item.amount,currency:row.currency})].join(' · '));
  const unallocated=(Math.round(row.amount*100)-allocations.reduce((sum,item)=>sum+Math.round(item.amount*100),0))/100;
  if(unallocated>0) lines.push('待分配 '+originalAmountLabel({amount:unallocated,currency:row.currency}));
  return lines.join('；');
}
function matrixActuals(project,{milestones,batches}) {
  const detailed=(nodeRecorded(project,'signed')?Object.entries(deliveryActualKinds):[]).flatMap(([kind,key])=>
    (project.deliveryActuals?.[kind]??[]).filter(row=>isMonth(row.month)).map(row=>{
      const comparison=batches.find(entry=>entry.deliveryKind===kind&&entry.actualId===row.id);
      return {node:nodeNames[key],name:(key?nodeNames[key]:'收汇')+' · '+deliveryBatchLabel(row)+(key||row.managed?'':' '+row.ratio+'%'),
        actual:row.month,plan:comparison?.plan??plannedDeliveryRow(project,kind,row)?.month,
        kind:comparison?.kind,label:row.managed?receiptDistribution(project,row):comparison?.label,money:key?'':originalAmountLabel(row)};
    }));
  const settlementRecords=subcontractList(project).filter(row=>row.settlement).map(row=>(
    {name:'竣工结算 · '+row.title,actual:row.settlement.month}));
  return [...milestones.map(({money,...entry})=>{
    if(entry.hasBatches||detailed.some(batch=>batch.node===entry.name)) return {...entry,name:entry.name+' · 整项完成'};
    if(entry.name===nodeNames.effective&&project.effectiveActualMoney) return {...entry,money:originalAmountLabel(project.effectiveActualMoney)};
    return entry;
  }),...detailed,...settlementRecords];
}
const matrixDates=({plans,actuals})=>[
  ...plans.map(entry=>entry.plan),...actuals.map(entry=>entry.actual)
].filter(isMonth);

function matrixStartMonth(project) {
  const current=nowMonth();
  const comparison=projectPlanComparison(project,current);
  const dates=matrixDates({plans:[...matrixPlans(comparison),...matrixTenderEntry(project)],actuals:matrixActuals(project,comparison)}).sort();
  const start=offsetMonth(current,-2),end=offsetMonth(current,4);
  if(dates.some(month=>month>=start&&month<=end)) return current;
  return dates.find(month=>month>current)??dates.at(-1)??current;
}
function setupMatrixTimeline(container) {
  const headers=[...container.querySelectorAll('[data-matrix-month]')];
  if(!headers.length) return;
  const fixed=container.querySelector('thead th');
  const monthPicker=document.querySelector('#matrix-filter [name="month"]');
  const center=()=>fixed.offsetWidth+(container.clientWidth-fixed.offsetWidth)/2;
  const target=headers.find(header=>header.dataset.matrixMonth===matrixMonth);
  if(target) container.scrollLeft=target.offsetLeft+target.offsetWidth/2-center();
  const detail=document.querySelector('#matrix-hover-detail');
  let activeTrigger;
  let drag;
  closeMatrixDetails=()=>{
    if(!activeTrigger) return;
    activeTrigger.setAttribute('aria-expanded','false');
    activeTrigger=undefined;
    detail.hidden=true;
  };
  const showDetails=trigger=>{
    if(!trigger||trigger===activeTrigger||drag?.started) return;
    closeMatrixDetails();
    activeTrigger=trigger;
    trigger.setAttribute('aria-expanded','true');
    detail.replaceChildren(trigger.nextElementSibling.content.cloneNode(true));
    detail.hidden=false;
    const anchor=trigger.getBoundingClientRect();
    const {offsetWidth:width,offsetHeight:height}=detail;
    const above=anchor.top-height-8;
    const left=Math.max(8,Math.min((anchor.left+anchor.right-width)/2,window.innerWidth-width-8));
    const below=anchor.bottom+8;
    const top=below+height<=window.innerHeight-8||above<8?Math.min(below,window.innerHeight-height-8):above;
    detail.style.left=left+'px';
    detail.style.top=Math.max(8,top)+'px';
    detail.style.transformOrigin=above===top?'bottom center':'top center';
  };
  const monthTrigger=event=>event.target.closest('.matrix-month-trigger');
  container.addEventListener('pointerover',event=>{
    if(event.pointerType==='mouse'&&!drag) showDetails(monthTrigger(event));
  });
  container.addEventListener('pointerout',event=>{
    if(activeTrigger===monthTrigger(event)&&!activeTrigger?.contains(event.relatedTarget)) closeMatrixDetails();
  });
  container.addEventListener('focusin',event=>{
    const trigger=monthTrigger(event);
    if(trigger?.matches(':focus-visible')) showDetails(trigger);
  });
  container.addEventListener('focusout',event=>{
    if(activeTrigger===monthTrigger(event)) closeMatrixDetails();
  });
  container.addEventListener('click',event=>{
    const trigger=monthTrigger(event);
    if(!trigger||event.pointerType==='mouse') return;
    if(trigger===activeTrigger) closeMatrixDetails();
    else showDetails(trigger);
  });
  container.addEventListener('scroll',()=>{
    closeMatrixDetails();
    const index=Math.round((container.scrollLeft+center()-headers[0].offsetLeft)/headers[0].offsetWidth-.5);
    const header=headers[Math.max(0,Math.min(index,headers.length-1))];
    matrixMonth=header.dataset.matrixMonth;
    monthPicker.value=matrixMonth;
  },{passive:true});

  container.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='mouse'||event.button!==0||event.target.closest('a,button:not(.matrix-month-trigger),input,select')) return;
    if(event.clientY-container.getBoundingClientRect().top>=container.clientHeight) return;
    drag={id:event.pointerId,x:event.clientX,left:container.scrollLeft,started:false};
  });
  container.addEventListener('pointermove',event=>{
    if(!drag||event.pointerId!==drag.id) return;
    const delta=event.clientX-drag.x;
    if(!drag.started) {
      if(Math.abs(delta)<5) return;
      drag.started=true;
      closeMatrixDetails();
      container.setPointerCapture(event.pointerId);
      container.classList.add('matrix-dragging');
      window.getSelection()?.removeAllRanges();
    }
    event.preventDefault();
    const next=drag.left-delta;
    container.scrollLeft=Math.max(0,next);
    const pull=next<0?28*(1-Math.exp(next/100)):0;
    container.style.setProperty('--matrix-pull',pull+'px');
  });
  const endDrag=event=>{
    if(!drag||event.pointerId!==drag.id) return;
    drag=undefined;
    container.classList.remove('matrix-dragging');
    container.style.removeProperty('--matrix-pull');
  };
  container.addEventListener('pointerup',endDrag);
  container.addEventListener('pointercancel',endDrag);
  container.addEventListener('lostpointercapture',endDrag);
  container.addEventListener('pointerleave',event=>{if(!drag?.started) endDrag(event);});
}
window.addEventListener('scroll',()=>closeMatrixDetails(),{passive:true});
window.addEventListener('resize',()=>closeMatrixDetails());
document.addEventListener('keydown',event=>{if(event.key==='Escape') closeMatrixDetails();});
function matrix() {
  const today=asDate();
  const current=today.slice(0,7);
  const selectedProject=projects.find(p=>p.id===matrixProjectId);
  const query=matrixQuery.normalize('NFKC').toLowerCase();
  const compared=allSorted().filter(p=>
    (!matrixProjectId||p.id===matrixProjectId)&&(!matrixDepartment||p.department===matrixDepartment)&&
    (!query||p.name.normalize('NFKC').toLowerCase().includes(query))
  ).map(project=>{
    const comparison=projectPlanComparison(project,current);
    return {project,...comparison,plans:matrixPlans(comparison),actuals:matrixActuals(project,comparison),tender:matrixTenderEntry(project,today)};
  });
  const dates=compared.flatMap(({plans,actuals,tender})=>matrixDates({plans:[...plans,...tender],actuals})).sort();
  const start=['2022-01',matrixMonth,dates[0]??current].sort()[0];
  const end=[offsetMonth(current,24),offsetMonth(matrixMonth,4),offsetMonth(dates.at(-1)??current,4)].sort().at(-1);
  const months=[];
  for(let month=start;month<=end;month=offsetMonth(month,1)) months.push(month);
  const rows=compared.map(({project:p,plans,actuals,tender})=>{
    const deviations=plans.filter(entry=>Object.hasOwn(deviationTypes,entry.kind));
    if(matrixOnlyDeviations&&!deviations.length) return '';
    const cells=(records,fields,rowLabel)=>{
      const byMonth=new Map();
      for(const entry of records) for(const [key,suffix] of fields) {
        const month=entry[key];
        if(!isMonth(month)) continue;
        const withBadge=key==='actual'||key==='plan'&&!isMonth(entry.actual);
        const name=entry.name+suffix;
        const title=[name,entry.deadline?'截标日期 '+entry.deadline:entry.plan&&'计划／截止 '+entry.plan,
          entry.actual&&'实际 '+entry.actual,entry.money,entry.label].filter(Boolean).join(' · ');
        const baseline=key==='actual'&&entry.plan?`<small>计划 ${escape(entry.plan)}</small>`:'';
        const item=`<div class="matrix-entry" title="${escape(title)}"><span>${escape(name)}</span>${withBadge?comparisonBadge(entry):''}${baseline}${entry.deadline?`<small>截标日期 ${escape(entry.deadline)}</small>`:''}${entry.money?`<small>金额 ${escape(entry.money)}</small>`:''}</div>`;
        if(!byMonth.has(month)) byMonth.set(month,[]);
        byMonth.get(month).push({name,item,highlighted:entry.highlighted,title:entry.deadline?title:undefined});
      }
      return months.map(month=>{
        const occurrences=byMonth.get(month)??[];
        const details=occurrences.map(({item})=>item).join('');
        const remaining=occurrences.length-1;
        const label=remaining>0?`另有 ${remaining} 个节点`:'查看节点明细';
        const content=details?`<button class="matrix-month-trigger${occurrences[0].highlighted?' matrix-tender-soon':''}" type="button" aria-expanded="false"${occurrences[0].title?` title="${escape(occurrences[0].title)}"`:''}
            aria-controls="matrix-hover-detail" aria-label="${escape(month+' '+rowLabel+' '+occurrences.length+' 个节点，'+occurrences[0].name+'，'+label)}">
            <span class="matrix-month-name">${escape(occurrences[0].name)}</span>${remaining>0?`<span class="matrix-month-count">+${remaining}</span>`:''}
          </button><template>${details}</template>`:'';
        return `<td${month===current?' class="today"':''}>${content||'<span class="muted">—</span>'}</td>`;
      }).join('');
    };
    const hasBaseline=plans.some(entry=>isMonth(entry.plan));
    const summary=deviations.length?`偏差 ${deviations.length}`:hasBaseline?'无已确认偏差':'未设置计划基准';
    const breakdown=Object.entries(deviationTypes).map(([kind,label])=>{
      const count=deviations.filter(entry=>entry.kind===kind).length;
      return count?`${label} ${count}`:'';
    }).filter(Boolean).join(' · ');
    return `<tbody class="matrix-project"><tr class="matrix-plan-row"><td><div class="matrix-project-line">
      <span class="matrix-project-name" title="${escape(p.name)}">${projectLink(p)}</span>
      <button type="button" class="button matrix-comparison-button" data-action="matrix-comparison" data-id="${escape(p.id)}" title="查看偏差明细" aria-label="查看偏差明细">偏差明细</button>
      <small class="matrix-row-label">计划</small>
      </div></td>${cells([...tender,...plans],[['plan','']],'计划')}</tr>
      <tr class="matrix-actual-row"><td><div class="matrix-project-line">
      <small class="matrix-project-status${deviations.length?' has-deviations':''}" title="${escape(breakdown||summary)}">${summary}</small>
      <small class="matrix-row-label">实际</small></div></td>${cells(actuals,[['actual','']],'实际完成')}</tr></tbody>`;
  }).join('');
  return heading('计划矩阵','按月对照计划与实际。将鼠标移到节点上可查看当月明细。')+`<section class="panel">
   <form id="matrix-filter" class="filters matrix-filters">
   ${field('项目名称',input('query','search',matrixQuery,'placeholder="输入项目名称"'))}
   ${field('地区部',`<select name="department">${option('','所有地区部',matrixDepartment)}${options(departments,matrixDepartment)}</select>`)}
   ${field('定位月份',input('month','month',matrixMonth,'required'))}
   <label class="check matrix-deviations"><input type="checkbox" name="onlyDeviations"${matrixOnlyDeviations?' checked':''}><span>仅看有偏差的项目</span></label>
   <div class="actions"><button class="button primary" type="submit">应用筛选</button>${action('回到当前月','matrix-today')}
   ${matrixProjectId||matrixQuery||matrixDepartment||matrixOnlyDeviations?action('清除筛选','matrix-clear'):''}</div></form>
   ${selectedProject?`<div class="panel-body matrix-selection">当前项目：<strong>${escape(selectedProject.name)}</strong></div>`:''}
   ${rows?`<div class="table-wrap matrix-timeline" id="matrix-table" tabindex="0" role="region" aria-label="计划矩阵时间轴，可左右滚动或拖动"><table class="table matrix" style="--matrix-month-count:${months.length}"><thead><tr><th>项目与偏差概况</th>${months.map(m=>`<th data-matrix-month="${m}"${m===current?' class="today"':''}>${m}</th>`).join('')}</tr></thead>${rows}</table></div><div id="matrix-hover-detail" class="matrix-hover-detail" hidden></div>`:
     empty(projects.length||matrixProjectId?'没有符合条件的项目':'暂无计划或实际记录',
       projects.length||matrixProjectId?'请调整或清除筛选条件。':'新项目备案后可在矩阵中查看。')}</section>`;
}
function matrixComparison(p) {
  const {milestones,batches}=projectPlanComparison(p);
  const rows=[...milestones.filter(entry=>!entry.hasBatches),...batches];
  const details=rows.map(entry=>`<tr><td>${escape(entry.name)}${entry.money?`<small>计划金额 ${escape(entry.money)}</small>`:''}</td><td>${escape(entry.plan||'—')}</td><td>${escape(entry.actual||'—')}</td>
    <td>${comparisonBadge(entry)||'—'}</td></tr>`).join('');
  show('计划偏差明细',p.name,details?`<div class="table-wrap"><table class="table matrix-detail"><thead><tr>
    <th>节点</th><th>计划月</th><th>实际月</th><th>偏差</th></tr></thead><tbody>${details}</tbody></table></div>`:
    '<p>登记计划月或实际完成月后可查看节点进展。</p>');
}
function alertPage() {
  const alerts=listAlerts(projects);
  const rows=alerts.map(a=>{
    const project=projects.find(p=>p.id===a.id);
    return `<tr><td>${projectLink(project)}<small>${escape(project.department)}</small></td><td>${badge(a.type,a.active?'warn':'info')}</td><td>${escape(a.topic)}</td>
    <td>${escape(a.detail)}</td><td>${a.active?'活动':'历史'}</td></tr>`;
  }).join('');
  return heading('告警中心','跟踪计划逾期和管理人员登记的项目跟进事项。')+`<section class="panel"><div class="panel-head"><h2>项目告警</h2>${badge(alerts.filter(a=>a.active).length+' 条活动告警')}</div>
    ${rows?`<div class="table-wrap"><table class="table"><thead><tr><th>项目</th><th>告警类型</th><th>事项</th><th>触发依据</th><th>状态</th></tr></thead><tbody>${rows}</tbody></table></div>`:empty('暂无项目告警')}</section>`;
}

let returnFromDialog;
let originalEditorState=null;
let discardEdits;
const unsavedDialog=document.querySelector('#unsaved-changes');
const cancelButton=()=>action('取消','cancel');

function editorState() {
  const form=dialogContent.querySelector('form');
  if(form?.tagName!=='FORM') return null;
  const values=[...new FormData(form)].filter(([,value])=>typeof value==='string');
  const files=[...form.querySelectorAll('input[type="file"]')].flatMap(picker=>
    Array.from(picker.files??[],file=>[picker.name,file.name,file.size,file.lastModified]));
  return JSON.stringify([values,files]);
}
function rememberEditor() {
  originalEditorState=editorState();
}
function editorHasChanges() {
  return originalEditorState!==null&&editorState()!==originalEditorState;
}
function confirmDiscard(callback) {
  discardEdits=callback;
  if(!unsavedDialog.open) unsavedDialog.showModal();
}
function dismissDiscard() {
  discardEdits=undefined;
  unsavedDialog.close();
}
document.querySelector('#keep-editing').addEventListener('click',dismissDiscard);
document.querySelector('#discard-edits').addEventListener('click',()=>{
  const discard=discardEdits;
  dismissDiscard();
  discard?.();
});
unsavedDialog.addEventListener('cancel',event=>{
  event.preventDefault();
  dismissDiscard();
});

function show(title,subtitle,markup,{footerCancel=false,onCancel}={}) {
  returnFromDialog=onCancel;
  originalEditorState=null;
  dialogContent.innerHTML=`<header class="dialog-head"><div><h2 id="dialog-title">${escape(title)}</h2>${subtitle?'<p>'+escape(subtitle)+'</p>':''}</div>${footerCancel?'':cancelButton()}</header><div class="dialog-body">${markup}</div>`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop=0;
}
function showEditor(title,subtitle,markup,onCancel) {
  const parentScroll=dialog.scrollTop;
  show(title,subtitle,markup,{footerCancel:true,onCancel:onCancel&&(()=>{
    onCancel();
    dialog.scrollTop=parentScroll;
  })});
  rememberEditor();
}
const dialogFooter=submit=>`<p class="validation" role="alert"></p><div class="dialog-actions">${cancelButton()}<button class="button primary" type="submit">${submit}</button></div>`;
function leaveEditor() {
  if(returnFromDialog) returnFromDialog();
  else dialog.close();
}
function cancelDialog() {
  if(editorHasChanges()) confirmDiscard(leaveEditor);
  else leaveEditor();
}
dialog.addEventListener('cancel',event=>{
  event.preventDefault();
  cancelDialog();
});
function lifecycleFields(p,key,correcting=false,historyEntry=false,moneyPrefix='review') {
  const review=lifecycleReview(p,key);
  if(!review) return '';
  const record=p.reviews?.[key]??p.nodeRollbacks?.findLast(row=>row.key===key)?.review??{};
  const salesTeam=p.teams?.salesTeam??p.nodeRollbacks?.findLast(row=>row.key==='approved')?.team;
  const major=p.level==='重点项目';
  const teamChoice=salesTeam?.status;
  const baseline=p.reviews?.approved?.expectedAmountUsd;
  const estimateHint=key==='estimate'&&!inactiveNode(p,'approved')?`<p>${Number.isFinite(baseline)?'当前立项预计签约金额：'+dashboardMoney(baseline)+'。':'当前暂无可显示的立项折合美元金额。'}概算金额可在立项金额上下 20% 内浮动。有可比金额时系统核查浮动比例。折合美元金额选填。</p>`:'';
  const estimateRate=p.reviews?.estimate?.profitRate;
  const budgetHint=key==='budget'?`<p>${Number.isFinite(estimateRate)?'当前概算毛利率：'+escape(estimateRate)+'%。':
    '当前项目尚无已登记的概算毛利率，待有概算数据后方可比较。'}预算毛利率原则上不得低于概算，低于时须说明差异原因。</p><p>请确认以下两项计划均已提交至战略运营部（《国际项目管理办法》第三十五条第（一）项）。</p>`:'';
  return `<section class="fieldset"><h3>${escape(nodeNames[key])} · 条件核验</h3><p${key==='approved'?' data-approval-route':''}>${escape(review.hint)}</p>${estimateHint}${budgetHint}
    ${historyEntry?'<p>已立项、尚未完成概算时须填写立项预计签约金额。已完成概算的历史项目可留空。</p>':''}
    <div class="form-grid">
    ${key==='estimate'?reviewMoneyControls(key,moneyPrefix,record,!correcting||Number.isFinite(record.contractAmount)):''}
    ${reviewFields(p,key).map(([name,label,values])=>{
      const fieldName=(name==='profitRate'?moneyPrefix:'review')+'-'+key+'-'+name;
      const value=reviewFieldValue(record,name);
      const control=Array.isArray(values)?choose(fieldName,values,value,!correcting):input(fieldName,'number',value,(correcting?'':'required ')+'step="any"');
      return field(escape(label),control,key==='approved'||(key==='budget'&&name==='detailedTech'));
    }).join('')}
    ${key==='approved'?`
    ${correcting?'':`${field('立项项目级别',select('approvalLevel',['重点项目','一般项目'],p.level,'required'))}
    <fieldset class="field" data-approval-team-choice ${major?'':'hidden disabled'}><legend>成立推销项目组</legend>
      <div class="actions"><label class="check"><input type="radio" name="approvalTeam" value="established" required${teamChoice==='established'?' checked':''}>是</label>
      <label class="check"><input type="radio" name="approvalTeam" value="skipped" required${teamChoice==='skipped'?' checked':''}>否</label></div>
    </fieldset>
    <fieldset class="field wide" data-approval-roster ${major&&teamChoice==='established'?'':'hidden disabled'}><legend>推销项目组成员名单</legend>${rosterFields(salesTeam?.members??[])}</fieldset>
    <fieldset class="field wide" data-approval-no-team ${major&&teamChoice==='skipped'?'':'hidden disabled'}>${field('不成立原因',input('approvalTeamReason','text',salesTeam?.reason,'required maxlength="500"'))}</fieldset>
    <fieldset class="field wide" data-approval-marketing ${major?'hidden disabled':''}><legend>项目营销主要成员名单</legend>${rosterFields(record.marketingMembers??[])}</fieldset>`}
    ${correcting&&!historyEntry&&major&&teamChoice==='skipped'?field('不成立原因',input('approvalTeamReason','text',salesTeam.reason,'required maxlength="500"')):''}
    ${approvalMoneyFields(record,!correcting)}
    ${correcting&&(record.amountApprovalMonth||record.amountApprovalReference)?`
      ${field('OA 批准年月',input('correctedApprovalMonth','month',record.amountApprovalMonth,'max="'+nowMonth()+'"'))}
      ${field('OA 立项单号或材料索引',input('correctedApprovalReference','text',record.amountApprovalReference,'maxlength="200"'))}`:''}
    ${field('是否为投标项目',choose('approvalTender',['是','否'],record.tender===true?'是':record.tender===false?'否':'',!correcting))}
    <fieldset class="field" data-approval-deadline ${record.tender?'':'hidden disabled'}>${dateField('截标日期','approvalBidDeadline',record.bidDeadline)}</fieldset>`:''}
    ${key==='forecast'?`<fieldset class="field wide forecast-contracts"><legend>分包合同预决算核验</legend>
      <p>请按分包商逐份确认已完成预决算的合同。</p>
      <div data-forecast-contracts>${forecastContractRows(subcontractList(p),new Set(Array.isArray(record.contractIds)?record.contractIds:[]))}</div>
    </fieldset>`:''}
    ${key==='budget'?reviewMoneyControls(key,moneyPrefix,record,!correcting||Number.isFinite(record.contractAmount)):''}
    ${key==='budget'?field('毛利率差异原因（低于概算时必填）',textArea('review-budget-profitRateReason',record.profitRateReason),true):''}
    ${field('审批或材料索引（选填）',input('review-'+key+'-reference','text',record.reference,'maxlength="200"'),true)}
  </div></section>`;
}
function reviewMoneyControls(key,prefix,record,required) {
  return financialAmountFields(key).map(([name,label,rules])=>{
    const fieldName=prefix+'-'+key+'-'+name;
    const value=name==='contractAmountUsd'&&record.contractCurrency==='美元'?'':record[name];
    return field(label,Array.isArray(rules)?choose(fieldName,rules,value,required):
      moneyInput(fieldName,value,'min="0"'+(required&&name==='contractAmount'?' required':'')));
  }).join('');
}
function readReviewAmount(data,key,prefix) {
  return Object.fromEntries(financialAmountFields(key).map(([name,,rules])=>{
    const fieldName=prefix+'-'+key+'-'+name;
    return [name,(Array.isArray(rules)?val:moneyValue)(data,fieldName)];
  }));
}
function financialInfo(key,prefix,record={},required=false,profitRequired=required) {
  return reviewMoneyControls(key,prefix,record,required)+
    field('毛利率（%）',input(prefix+'-'+key+'-profitRate','number',record.profitRate,'step="any"'+(profitRequired?' required':'')));
}
function approvalMoneyFields(record,required=true) {
  const currency=record.expectedCurrency??(Number.isFinite(record.expectedAmountUsd)?'美元':'');
  return `${field('预计签约金额（原币）',moneyInput('approvalAmount',record.expectedAmount??record.expectedAmountUsd,(required?'required ':'')+'min="0.01" step="any"'))}
    ${field('币种',choose('approvalCurrency',currencies,currency,required))}
    <fieldset class="field" data-approval-usd ${currency&&currency!=='美元'?'':'hidden disabled'}>${field('折合美元金额（非美元）',moneyInput('approvalUsd',currency==='美元'?'':record.expectedAmountUsd,'min="0.01" step="any"'+(required?' required':'')))}</fieldset>`;
}
function readApprovalMoney(data) {
  const amount=moneyValue(data,'approvalAmount'),usd=moneyValue(data,'approvalUsd'),currency=val(data,'approvalCurrency');
  const original=amount===''?null:Number(amount);
  return {expectedAmount:original,expectedCurrency:currency,expectedAmountUsd:currency==='美元'?original:usd===''?null:Number(usd)};
}
function getReviews(data,p,keys) {
  return Object.fromEntries(keys.filter(key=>lifecycleReview(p,key)).map(key=>[key,Object.fromEntries(
    [...reviewFields(p,key).map(([name,,values])=>{
      const fieldName='review-'+key+'-'+name;
      const value=val(data,fieldName);
      return [name,Array.isArray(values)||value===''?value:Number(value)];
    }),['reference',val(data,'review-'+key+'-reference')],
    ...(historyFinancialNodes.includes(key)?Object.entries(readReviewAmount(data,key,'review')):[]),
    ...(key==='forecast'?[['contractIds',data.getAll('review-forecast-contract')]]:[]),
    ...(key==='budget'?[['profitRateReason',val(data,'review-budget-profitRateReason')]]:[]),
    ...(key==='approved'?Object.entries({...readApprovalMoney(data),
      tender:val(data,'approvalTender')==='是'?true:val(data,'approvalTender')==='否'?false:null,
      bidDeadline:val(data,'approvalBidDeadline')}):[])]
  )]));
}
function reviewSummary(p) {
  const entries=Object.entries(p.reviews??{}).filter(([key])=>lifecycleReview(p,key));
  const update=canUpdateApprovalAmount(p)?action(Number.isFinite(p.reviews?.approved?.expectedAmountUsd)?'更新立项金额':'补录立项金额','approval-amount',p.id):'';
  if(!entries.length&&!update) return '';
  return `<section class="fieldset"><div class="team-heading"><h3>审批与条件核验记录</h3>${update}</div><ul class="list">${entries.map(([key,record])=>`<li><div><strong>${escape(nodeNames[key])}</strong>
    ${historyFinancialNodes.includes(key)?`<small>${[
      Number.isFinite(record.contractAmount)&&currencies.includes(record.contractCurrency)?
        financialAmountFields(key)[0][1]+'：'+originalAmountLabel({amount:record.contractAmount,currency:record.contractCurrency}):'',
      Number.isFinite(record.contractAmountUsd)&&record.contractCurrency!=='美元'?
        (key==='estimate'?'对外签约金额':'预算金额')+'（折合美元）：'+dashboardMoney(record.contractAmountUsd):''
    ].filter(Boolean).join(' · ')}</small>`:''}
    <small>${reviewFields(p,key).map(([name,label])=>{
      const value=reviewFieldValue(record,name);
      return value!=null&&value!==''?`${escape(label)}：${escape(value)}`:'';
    }).filter(Boolean).join(' · ')}</small>
    ${key==='budget'&&record.profitRateReason?`<small>毛利率差异原因：${escape(record.profitRateReason)}</small>`:''}
    ${key==='forecast'&&Array.isArray(record.contractIds)?`<small>已逐份确认预决算：${record.contractIds.length} 份分包合同</small>`:''}
    ${record.reference?`<small>材料索引：${escape(record.reference)}</small>`:''}
    ${key==='approved'&&Number.isFinite(record.expectedAmountUsd)?`<small>预计签约金额：${dashboardMoney(record.expectedAmount??record.expectedAmountUsd,record.expectedCurrency??'美元')}${record.expectedCurrency&&record.expectedCurrency!=='美元'?' · 折合 '+dashboardMoney(record.expectedAmountUsd):''}</small>`:''}
    ${key==='approved'&&typeof record.tender==='boolean'?`<small>投标项目：${record.tender?'是 · 截标 '+escape(record.bidDeadline):'否'}</small>`:''}
    ${key==='approved'&&record.marketingMembers?.length?`<small>项目营销主要成员：${record.marketingMembers.map(member=>escape(member.name)+'（'+escape(member.role)+'）').join('、')}</small>`:''}
    ${key==='approved'&&record.amountApprovalReference?`<small>金额依据：${escape(record.amountApprovalMonth)} · ${escape(record.amountApprovalReference)}</small>`:''}</div></li>`).join('')}</ul></section>`;
}
function approvalAmountForm(p) {
  showEditor('登记 OA 批准的立项金额',p.name,`<form id="approval-amount" data-id="${escape(p.id)}">
    <p>请按已批准的 OA 立项材料补录金额。重新立项的项目，请在 OA 审批通过后填写新金额及审批依据。</p>
    <div class="form-grid">
    ${approvalMoneyFields(p.reviews?.approved??{})}
    ${field('OA 批准年月',input('month','month','','required max="'+nowMonth()+'"'))}
    ${field('OA 立项单号或材料索引',input('reference','text','','required maxlength="200"'),true)}
    </div>${dialogFooter('保存立项金额')}</form>`,()=>details(p));
}
function planFields(p,forApproval=false) {
  const plan=effectiveProjectPlan(p);
  const monthInput=key=>input('plan-'+key,'month',plan[key],requiresMilestoneMonth(p,key)?'required':'');
  const fields=milestones.map(key=>{
    const effectiveApproval=forApproval&&key==='effective';
    return field(effectiveApproval?'生效计划月':nodeNames[key],monthInput(key),effectiveApproval);
  });
  return `<div class="fieldset"><h3>前期计划（至生效）</h3><p>填写概算、签约和生效的计划月份。</p><div class="form-grid">${fields.join('')}</div></div>`;
}
function historyPicker() {
  stagedHistory=undefined;
  const routes=[
    ['A','OA已备案未签约','可以只有备案记录；未立项、未概算、未关闭的事项按实登记。','录入未签约项目'],
    ['B','已签约或正在执行','含履约工作已完成但尚未关闭的项目。按实际情况选择最远已达节点。','录入已签约项目'],
    ['C','已完成履约关闭','录入履约关闭或营销终止事实，归档供查询。','录入已关闭项目']
  ];
  show('历史项目录入','补录自 2022 年起已在 OA 备案的项目。',`
    <div class="team-grid history-modes">
      ${routes.map(([kind,label,description,button])=>`<section class="team-card"><h3>${label}</h3><p>${description}</p><div class="actions">${action(button,'history-manual',kind,'primary')}</div></section>`).join('')}
    </div>
    <div class="actions section-gap">${action('Excel 批量导入','history-xlsx')}</div>`);
}
const nodeOptions=(keys,selected)=>option('','请选择',selected)+keys.map(key=>option(key,nodeNames[key],selected)).join('');
const choose=(name,values,selected,required=false)=>`<select name="${name}" ${required?'required':''}>${option('','请选择',selected)}${options(values,selected)}</select>`;
function optionalExecutionSelect(p,key) {
  const status=optionalExecutionChoice(p,key);
  return field(nodeNames[key]+'是否适用',`<select name="optional-${key}">
    ${option('','待确认',status)}${Object.entries(optionalExecutionStates).map(([value,label])=>option(value,label,status)).join('')}
    </select>`);
}
function trainingEditor(p) {
  showEditor('编辑培训',p.name,`<form id="training-edit" data-id="${escape(p.id)}">
    <section class="fieldset"><div class="form-grid">
      ${optionalExecutionSelect(p,'training')}
      ${field('培训实际完成年月或年份',input('actual-training','text',p.nodes.training,
        'placeholder="YYYY-MM 或 YYYY" maxlength="7"'),true)}
    </div><p>分批培训时，可先登记完成的批次，全部完成后再填写整项完成时间。</p></section>${deliveryPlanFields(p,'training',{actual:true,editCompletion:true})}${dialogFooter('保存培训信息')}</form>`,()=>details(p));
}
function receiptAllocationFields(id,plans,{planId='',amount=''}={}) {
  return `<div class="receipt-allocation form-grid">
    ${field('应收款项',`<select name="receipt-allocation-plan-${escape(id)}">${option('','选择应收款项')}
      ${plans.map(plan=>option(plan.id,[plan.name,originalAmountLabel(plan),plan.month].filter(Boolean).join(' · '),planId)).join('')}
      ${planId&&!plans.some(plan=>plan.id===planId)?option(planId,'原应收款项待核对',planId):''}</select>`)}
    ${field('分配金额（原币）',moneyInput('receipt-allocation-amount-'+id,amount,'min="0"'))}
    ${action('移除分配','remove-receipt-allocation')}
  </div>`;
}
function receiptPlanSettings(data) {
  return {confirmed:data.has('receipt-plan-confirmed'),reason:val(data,'receipt-plan-reason')};
}
function deliveryPlanRow(kind,row={},actual=false,plans=[]) {
  const receipt=kind==='receipts';
  const name=(actual?'actual-batch-':'')+kind;
  const legacy=receipt&&row.ratio!=null&&!row.managed;
  return `<div class="delivery-plan-row ${receipt?'receipts':'batch'}" ${receipt?`data-receipt-id="${escape(row.id)}"`:''}>
    ${input(name+'-id','hidden',row.id)}
    ${actual?input(name+'-planId','hidden',row.planId):''}
    ${receipt?input(name+'-managed','hidden',legacy?'':'1'):''}
    ${field(receipt?(actual?'到账记录名称':'应收款项名称'):'批次名称',input(name+'-name','text',row.name,`maxlength="120" placeholder="${receipt?'如设备预付款或培训费':kind==='training'?'如操作培训、维修培训':'如第 1 批'}"`))}
    ${kind==='training'?field('培训地点类型',choose(name+'-venue',trainingVenues,row.venue)):''}
    ${legacy?input(name+'-ratio','hidden',row.ratio):''}
    ${field(receipt?(actual?'到账年月':'计划收汇月'):actual?'实际年月或年份':'计划年月',input(name+'-month',actual?'text':'month',row.month,
      actual?(receipt&&!legacy?'placeholder="YYYY-MM" maxlength="7"':'placeholder="YYYY-MM 或 YYYY" maxlength="7"'):''))}
    ${receipt?field(actual?'实收金额（原币）':'应收金额（原币）',moneyInput(name+'-amount',row.amount,row.basisLabel&&!actual?'min="0" readonly':'min="0"'))+
      field(legacy?'币种（旧记录）':'币种',choose(name+'-currency',currencies,row.currency)):''}
    ${receipt&&!actual&&!legacy?`<div class="wide">${field('付款条件',input(name+'-terms','text',row.terms,'maxlength="500" placeholder="如培训完成后付款"'))}</div>
      <details class="wide"${row.basisLabel?' open':''}><summary>按计价基数和比例计算（可选）</summary>
        <div class="form-grid section-gap">
          ${field('计价基数名称',input(name+'-basisLabel','text',row.basisLabel,'maxlength="120" placeholder="如设备款"'),true)}
          ${field('计价基数金额（原币）',moneyInput(name+'-basisAmount',row.basisAmount,'min="0"'))}
          ${field('计价比例（%）',input(name+'-ratio','number',row.ratio,'step="any" max="100"'))}
        </div></details>`:receipt?input(name+'-terms','hidden',row.terms)+input(name+'-basisLabel','hidden','')+
        input(name+'-basisAmount','hidden','')+(legacy?'':input(name+'-ratio','hidden','')):''}
    ${receipt&&actual&&!legacy?`<div class="wide"><div data-receipt-allocations>${(row.allocations??[]).map(split=>receiptAllocationFields(row.id,plans,split)).join('')}</div>
      ${action('添加到账分配','add-receipt-allocation')}</div>`:''}
    ${legacy?`<div class="wide"><small>旧版比例记录 · ${escape(row.ratio)}%</small> ${action('转为按金额跟踪','convert-receipt')}</div>`:''}
    ${action('移除','remove-delivery-plan',kind)}
  </div>`;
}
function deliveryPlanFields(p,kind,{hidden=false,actual=false,overall=false,progress=false,editCompletion=false,pendingNodes=[],requiresSigning=false}={}) {
  const rows=actual?(progress||editCompletion?p.deliveryActuals?.[kind]??[]:deliveryActualRows(p,kind)):deliveryPlanRows(p,kind);
  const receipt=kind==='receipts';
  const key=batchDeliveryNodes[kind];
  const title=actual?'实际'+(receipt?'收汇':nodeNames[key]):deliveryPlanKinds[kind];
  const planned=actual&&(progress||receipt||editCompletion)?deliveryPlanRows(p,kind):[];
  const addLabel=receipt?(actual?'添加一笔实收':'添加一笔收汇'):kind==='shipments'?'添加一批发货':kind==='training'?'添加一批培训':'添加一批';
  return `<fieldset class="fieldset delivery-plan"${progress?` id="progress-batch-${kind}"`:''} aria-label="${escape(title)}" data-delivery-plan="${kind}"${actual?' data-actual-batches':''}${hidden?' hidden disabled':''}>
    <h3>${escape(title)}</h3>
    ${receipt?`<p>${actual?'每笔实际到账只登记一次，可分配给多项同币种应收款。未分配金额仍计入实际收汇。':'按合同条款逐项登记应收。固定金额可直接输入，按比例计价时填写基数和比例。计划月可后补。'}</p>`:''}
    ${requiresSigning?'<p>尚未签约。可先填写实绩，并与「对外合同（签约）」一并保存。</p>':''}
    ${input('record-'+(actual?'actual-batch-':'')+kind,'hidden','1')}
    <div class="actions delivery-plan-actions">
      ${action(addLabel,'add-delivery-plan',kind)}
    </div>
    ${receipt&&actual&&planned.length?`<details class="section-gap"><summary>查看应收款项</summary>
      <ul class="timeline">${planned.map(row=>`<li>${escape([row.name,originalAmountLabel(row),row.month||'待定计划月'].filter(Boolean).join(' · '))}</li>`).join('')}</ul></details>`:''}
    ${planned.length&&!receipt?`<div class="delivery-plan-lookup">
      <label class="field"><span>关联计划</span><select data-plan-source>${option('','选择计划批次或款项')}${planned.map(row=>
        option(row.id,deliveryBatchLabel(row)+' · '+row.month)).join('')}</select></label>
      ${action('带入','add-planned-actual',kind)}
    </div>`:''}
    <div data-delivery-rows>${rows.map(row=>deliveryPlanRow(kind,row,actual,planned)).join('')}</div>
    ${receipt&&!actual?`<label class="check section-gap"><input type="checkbox" name="receipt-plan-confirmed"${receiptProgress(p).confirmed?' checked':''}>已核对全部合同应收款项，计划登记完整</label>
      ${rows.length?field('收汇计划调整原因（修改已登记应收款时填写）',input('receipt-plan-reason','text','','maxlength="500"')):''}`:''}
    ${progress&&key&&pendingNodes.includes(key)?`<div class="section-gap">${progressNodeField(p,key,'整项完成')}</div>`:
      progress&&key&&p.nodes[key]?`<p class="section-gap">整项完成 · ${escape(p.nodes[key])}</p>`:''}
    ${overall?`<div class="section-gap">${field('整项完成年月或年份（选填）',input('actual-'+key,'text',p?.nodes?.[key],
      'placeholder="YYYY-MM 或 YYYY" maxlength="7"'))}</div>`:''}
  </fieldset>`;
}
function deliveryStageEditor(p,kind) {
  const key=batchDeliveryNodes[kind];
  const shipment=kind==='shipments';
  const title='编辑'+nodeNames[key];
  showEditor(title,p.name,`<form id="${shipment?'shipment-edit':'acceptance-edit'}" data-id="${escape(p.id)}" data-kind="${kind}">
    <p>按实际进度逐批登记。对应同一批设备时，请沿用各环节的批次名称。全部批次完成后，再填写整项完成时间。</p>
    <div class="form-grid section-gap">${field('整项'+nodeNames[key]+'完成年月或年份',
      input(shipment?'shipment-completion':'acceptance-completion','text',p.nodes[key],
        (p.nodes[key]?'required ':'')+'placeholder="YYYY-MM 或 YYYY" maxlength="7"'),true)}</div>
    ${deliveryPlanFields(p,kind,{actual:true,editCompletion:true})}
    ${dialogFooter('保存'+nodeNames[key]+'信息')}</form>`,()=>details(p));
}
function deliveryPlanGroup(p,settings={}) {
  const kinds=Object.keys(settings.actual?batchDeliveryNodes:deliveryPlanKinds).filter(kind=>(!settings.excludeReceipts||kind!=='receipts')&&(!settings.excludeFactory||kind!=='factory')&&
    (settings.actual||kind!=='factory'||p?.optionalExecution?.factoryAcceptance!=='notApplicable'));
  return `<div class="delivery-plan-group wide"${settings.actual?'':' data-delivery-plan-group'}${settings.hidden?' hidden':''}>
    ${kinds.map(kind=>deliveryPlanFields(p,kind,settings)).join('')}
  </div>`;
}
function readDeliveryPlans(data,actual=false) {
  const prefix=actual?'actual-batch-':'';
  const kinds=actual?deliveryActualKinds:deliveryPlanKinds;
  const result={};
  for(const kind of Object.keys(kinds)) {
    const field=prefix+kind;
    if(!data.has('record-'+field)) continue;
    const ids=data.getAll(field+'-id'),names=data.getAll(field+'-name'),months=data.getAll(field+'-month'),ratios=data.getAll(field+'-ratio'),linked=data.getAll(field+'-planId');
    const amounts=data.getAll(field+'-amount'),currencies=data.getAll(field+'-currency'),venues=data.getAll(field+'-venue');
    const managed=data.getAll(field+'-managed'),terms=data.getAll(field+'-terms'),basisNames=data.getAll(field+'-basisLabel'),basisAmounts=data.getAll(field+'-basisAmount');
    result[kind]=names.map((name,index)=>({id:ids[index],name:name.trim(),month:String(months[index]??'').trim(),
      ratio:ratios[index]??'',planId:linked[index]||undefined,amount:ungroupMoney(amounts[index]),currency:currencies[index]??'',
      ...(kind==='training'?{venue:venues[index]??''}:{}),
      ...(kind==='receipts'&&managed[index]?{managed:true,terms:String(terms[index]??'').trim(),
        basisLabel:String(basisNames[index]??'').trim(),basisAmount:ungroupMoney(basisAmounts[index]),
        ...(actual?{allocations:data.getAll('receipt-allocation-plan-'+ids[index]).map((planId,i)=>({
          planId,amount:ungroupMoney(data.getAll('receipt-allocation-amount-'+ids[index])[i])}))}:{})}:{})}));
  }
  return result;
}
function currentReceiptPlans(form,p) {
  const card=form.querySelector('[data-delivery-plan="receipts"]:not([data-actual-batches])');
  if(!card||card.disabled) return deliveryPlanRows(p,'receipts');
  return (readDeliveryPlans(new FormData(form)).receipts??[]).filter(row=>row.name);
}
function refreshReceiptAllocationMenus(form) {
  const p=projects.find(item=>item.id===form.dataset.id);
  const plans=currentReceiptPlans(form,p);
  for(const select of form.querySelectorAll('[name^="receipt-allocation-plan-"]')) {
    const selected=select.value;
    const currency=select.closest('[data-receipt-id]').querySelector('[name$="-currency"]').value;
    const eligible=plans.filter(plan=>!currency||!plan.currency||plan.currency===currency);
    select.innerHTML=option('','选择应收款项')+eligible.map(plan=>option(plan.id,
      [plan.name,originalAmountLabel({...plan,amount:Number(plan.amount)}),plan.month].filter(Boolean).join(' · '),selected)).join('')+
      (selected&&!eligible.some(plan=>plan.id===selected)?option(selected,'原应收款项待核对',selected):'');
  }
}
function updateReceiptAmount(row) {
  const basis=Number(ungroupMoney(row.querySelector('[name=receipts-basisAmount]').value));
  const ratio=Number(row.querySelector('[name=receipts-ratio]').value);
  const amount=row.querySelector('[name=receipts-amount]');
  const calculating=Boolean(row.querySelector('[name=receipts-basisLabel]').value||basis||ratio);
  const previouslyCalculated=amount.readOnly;
  amount.readOnly=calculating;
  if(calculating||previouslyCalculated) amount.value=calculating&&basis>0&&ratio>0?
    (Math.round(basis*ratio)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):'';
}
function milestoneMonthFields(p,keys) {
  const plan=p?effectiveProjectPlan(p):{};
  return `<div class="form-grid">${keys.map(key=>field(nodeNames[key]+'计划月',input('milestone-'+key,'month',plan[key]))).join('')}</div>`;
}
const executionPlanOrder=['factory','shipments','provisional','receipts','finalAcceptance','training'];
function executionPlanFields(p,{approval=false,disabled=false}={}) {
  const legacy=p?lifecycleEntries(effectiveProjectPlan(p)).map(([key])=>key).filter(key=>
    !milestones.includes(key)&&!Object.values(batchDeliveryNodes).includes(key)&&(!teamKeys.includes(key)||hasProjectTeams(p.level))):[];
  const supplements=[...new Set([...executionPlanMonths,...legacy])];
  const status=p?optionalExecutionState(p,'factoryAcceptance'):'';
  return `<fieldset class="fieldset" data-execution-plan${disabled?' hidden disabled':''}>
    <h3>执行计划（至最终验收）</h3>
    <p>${approval?'按预算审批材料填写发货、收汇及验收计划。收汇日期未定时可先填付款条件。':'交付可按批次登记，收汇可按款项登记。'}</p>
    <div class="form-grid">${field('工厂验收是否适用',`<select name="plan-factory-applicability">${option('','待确认',status)}${Object.entries(optionalExecutionStates)
      .map(([value,label])=>option(value,label,status)).join('')}</select>`,true)}</div>
    <div class="delivery-plan-group section-gap" data-delivery-plan-group>
      ${executionPlanOrder.map(kind=>deliveryPlanFields(p,kind,{hidden:(kind==='factory'&&status==='notApplicable')||(kind==='training'&&p?.optionalExecution?.training==='notApplicable')})).join('')}
    </div>
    <details class="section-gap"><summary>补充节点计划（选填）</summary>${milestoneMonthFields(p,supplements)}</details>
  </fieldset>`;
}
function readMilestoneMonths(data) {
  return Object.fromEntries(Object.keys(nodeNames).filter(key=>!Object.values(batchDeliveryNodes).includes(key)&&data.has('milestone-'+key))
    .map(key=>[key,val(data,'milestone-'+key)]));
}
function saveExecutionPlan(p,data,{required=false,checkAllocations=true}={}) {
  const {issues,deliveryPlan}=validateDeliveryPlan(readDeliveryPlans(data));
  const monthly=updatePlanMonths(p,readMilestoneMonths(data));
  issues.push(...monthly.issues);
  let project=monthly.project;
  if(data.has('plan-factory-applicability')) {
    const choice=val(data,'plan-factory-applicability');
    if(choice&&!Object.hasOwn(optionalExecutionStates,choice)) issues.push('请选择有效的工厂验收适用状态。');
    if(choice==='notApplicable'&&(project.nodes.factoryAcceptance||project.deliveryActuals?.factory?.length)) {
      issues.push('工厂验收已有实际记录，请保持适用。');
    }
    const optionalExecution={...project.optionalExecution};
    if(choice) optionalExecution.factoryAcceptance=choice;
    else delete optionalExecution.factoryAcceptance;
    project={...project,optionalExecution};
    if(choice==='notApplicable') delete deliveryPlan.factory;
  }
  const receipt=updateReceiptPlan(project,deliveryPlan.receipts,receiptPlanSettings(data));
  project=saveDeliveryPlan(receipt.project,deliveryPlan);
  issues.push(...receipt.issues);
  if(checkAllocations) issues.push(...receiptAllocationIssues(project));
  if(required) issues.push(...executionPlanIssues(project));
  return {project,issues};
}
function milestonePlanEditor(p,front=false) {
  const section=front?'前期计划':'执行计划';
  showEditor('编辑'+section,p.name,`<form id="${front?'front-plan':'delivery-plan'}" data-id="${escape(p.id)}">
    ${front?milestoneMonthFields(p,milestones):executionPlanFields(p)}
    ${dialogFooter('保存'+section)}</form>`,()=>details(p));
}
function canEditDeliveryActuals(p) {
  return nodeRecorded(p,'signed')&&!nodeRecorded(p,'terminate');
}
function deliveryCardActions(p,key,kind) {
  if(key==='receipts') return !closed(p)||canEditDeliveryActuals(p)?action('登记收汇','progress-receipts',p.id):'';
  return key==='training'?canEditTraining(p)?action('编辑培训','training-edit',p.id):'':
    canEditDeliveryStage(p,kind)?action('编辑'+nodeNames[key],key==='shipment'?'shipment-edit':'acceptance-'+kind,p.id):'';
}
function deliveryActualSummary(p) {
  const cards=deliveryTimelineOrder.filter(key=>key==='training'||progressBatchKind[key]).map(key=>{
    const kind=progressBatchKind[key];
    const receipt=key==='receipts';
    const rows=p.deliveryActuals?.[kind]??[];
    const actions=deliveryCardActions(p,key,kind);
    if(!actions&&!rows.length&&!p.nodes[key]&&!nodeRecorded(p,'signed')) return '';
    const title=receipt?'实际收汇':key==='training'?'培训':'实际'+nodeNames[key];
    const status=receipt?receiptStatus(p):deliveryNodeStatus(p,key);
    const planned=key==='training'||key==='factoryAcceptance'?effectiveProjectPlan(p)[key]:'';
    return `<section class="fieldset delivery-detail-card" data-delivery-detail="${key}">
      <div class="team-heading delivery-detail-heading"><h4>${escape(title)}</h4>${actions?`<div class="actions">${actions}</div>`:''}</div>
      <div class="delivery-detail-status">${status}${planned?badge('计划月 '+planned):''}</div>
      ${rows.length?`<ul class="timeline">${rows.map(row=>
        `<li><strong>${escape(deliveryBatchLabel(row))}</strong>${receipt&&!row.managed?badge(escape(row.ratio)+'%'):''}${receipt&&originalAmountLabel(row)?'<span>'+escape(originalAmountLabel(row))+'</span>':''}${escape(row.month)}${receipt&&row.managed?'<small>'+escape(receiptDistribution(p,row))+'</small>':''}</li>`).join('')}</ul>`:''}
    </section>`;
  }).join('');
  return cards?`<section class="fieldset"><h3>实际交付进度</h3>${cards}</section>`:'';
}
function deliveryPlanSummary(p) {
  const receiptItems=new Map(receiptProgress(p).items.map(item=>[item.plan.id,item]));
  const groups=executionPlanOrder.map(kind=>[kind,deliveryPlanRows(p,kind)]).filter(([,rows])=>rows.length);
  const plan=effectiveProjectPlan(p);
  const line=(key,month)=>`<li><strong>${escape(nodeNames[key])}</strong>${key==='effective'&&p.effectivePlanMoney?
    '<span>预计生效金额 '+escape(originalAmountLabel(p.effectivePlanMoney))+'</span>':''}${escape(month)}</li>`;
  const front=milestones.filter(key=>plan[key]).map(key=>line(key,plan[key])).join('');
  const extra=lifecycleEntries(plan).filter(([key])=>!milestones.includes(key)&&
    !Object.values(batchDeliveryNodes).includes(key)&&(!teamKeys.includes(key)||hasProjectTeams(p.level)))
    .sort(([a],[b])=>projectNodeOrder.indexOf(a)-projectNodeOrder.indexOf(b)).map(([key,month])=>line(key,month)).join('');
  const frontWritable=p.history||p.level==='小额纯贸易'||nodeRecorded(p,'approved');
  return `<section class="fieldset" data-project-milestone-plan><h3>项目里程碑计划</h3>
    <section class="fieldset delivery-detail-card" data-plan-stage="front"><div class="team-heading"><h4>前期计划（至生效）</h4>
    ${frontWritable?action('编辑前期计划','front-plan-edit',p.id):''}</div>
    ${front?`<ul class="timeline">${front}</ul>`:'<p>尚未录入前期计划。</p>'}</section>
    <section class="fieldset delivery-detail-card" data-plan-stage="execution"><div class="team-heading"><h4>执行计划（至最终验收）</h4>
    ${nodeRecorded(p,'signed')&&!nodeRecorded(p,'terminate')?action('编辑执行计划','delivery-plan-edit',p.id):''}</div>
    ${groups.map(([kind,rows])=>`<h4>${deliveryPlanKinds[kind]}</h4><ul class="timeline">${rows.map(row=>
      `<li><strong>${escape(deliveryBatchLabel(row))}</strong>${kind==='receipts'&&!row.managed?badge(escape(row.ratio)+'%'):''}${kind==='receipts'&&originalAmountLabel(row)?'<span>'+escape(originalAmountLabel(row))+'</span>':''}${escape(row.month||'待定计划月')}${kind==='receipts'&&row.terms?'<small>'+escape(row.terms)+'</small>':''}
      ${kind==='receipts'&&row.basisLabel?'<small>'+escape([row.basisLabel,originalAmountLabel({amount:row.basisAmount,currency:row.currency})].join(' · '))+' × '+escape(row.ratio)+'%</small>':''}
      ${kind==='receipts'&&row.managed?'<small>'+escape(receiptItems.get(row.id)?.actual?
        '结清年月 '+receiptItems.get(row.id).actual:'待收 '+originalAmountLabel({amount:receiptItems.get(row.id)?.balance,currency:row.currency}))+'</small>':''}</li>`).join('')}</ul>`).join('')}
    ${p.receiptPlanChanges?.length?`<details><summary>收汇计划调整记录</summary><ul class="timeline">${p.receiptPlanChanges.map(entry=>
      `<li><strong>${escape(entry.month)}</strong> ${escape(entry.reason)}
      <span>原计划 ${entry.before.map(row=>escape([row.name,originalAmountLabel(row),row.month].filter(Boolean).join(' · '))).join('；')}</span>
      <span>调整后 ${entry.after.map(row=>escape([row.name,originalAmountLabel(row),row.month].filter(Boolean).join(' · '))).join('；')||'已移除'}</span></li>`).join('')}</ul></details>`:''}
    ${optionalExecutionState(p,'factoryAcceptance')==='notApplicable'?'<p>工厂验收不适用。</p>':''}
    ${groups.length?'':'<p>尚未录入发货、收汇或验收计划。</p>'}
    ${extra?`<h4>补充节点</h4><ul class="timeline">${extra}</ul>`:''}</section></section>`;
}
function historyManual(p=null,preset='') {
  const history=p?.history??{};
  const nodes=p?.nodes??{};
  const storedFurthest=p?normalizeHistoricalFurthest(history.furthest,nodes,p.level):'';
  const furthest=p?(nodes.terminate?'terminate':[...historyApplicableNodes(p.level)].reverse().find(key=>key===storedFurthest||nodes[key])??''):
    ({A:'filed',B:'signed',C:'close'}[preset]??'');
  const kind=p?(closed(p)?'C':nodeRecorded(p,'signed')?'B':'A'):preset;
  const years='placeholder="YYYY-MM 或 YYYY" maxlength="7"';
  const level=p?.level??'';
  const beforeTermination=furthest==='terminate'?[...historyMarketingNodes].reverse().find(key=>nodes[key])??'filed':'';
  const currency=(key,value)=>choose(key,currencies,value);
  const reached=historyReachedNodes(level,furthest,beforeTermination);
  const signed=reached.includes('signed');
  const showExecution=signed&&kind==='B';
  const rosterKeys=historyRosterKeys(level,furthest,beforeTermination,teamKeys.filter(key=>p&&teamSkipped(p,key)));
  const historyRosterSections=Object.entries(historyRosterLabels).map(([key,label])=>{
    const members=(key==='marketing'?p?.reviews?.approved?.marketingMembers:p?.teams?.[key]?.members)??[];
    const title=label+'（选填）';
    return `<fieldset class="fieldset" data-history-roster="${key}" aria-label="${escape(title)}"${rosterKeys.includes(key)?'':' hidden disabled'}>
      <h3>${escape(title)}</h3>${rosterFields(members,key)}
    </fieldset>`;
  }).join('');
  const financialSection=key=>{
    const wasReached=p&&(nodeRecorded(p,key)||historyCovered(p,key));
    const record=p?.reviews?.[key];
    if(p) return `<fieldset class="history-stage" data-history-financial="${key}"${reached.includes(key)?'':' hidden disabled'}>
      ${lifecycleFields(p,key,true,false,'history')}
    </fieldset>`;
    return `<fieldset class="fieldset" data-history-financial="${key}"${reached.includes(key)?'':' hidden disabled'}>
        <h3>${nodeNames[key]}信息</h3><div class="form-grid">
          ${financialInfo(key,'history',record,!wasReached||Number.isFinite(record?.contractAmount),
            !wasReached||Number.isFinite(record?.profitRate))}
          ${key==='budget'?field('毛利率差异原因（选填）',textArea('review-budget-profitRateReason',record?.profitRateReason),true):''}
        </div>
      </fieldset>`;
  };
  const reviewSection=key=>`<fieldset class="history-stage" data-history-review="${key}"${canCorrectNode(p,key)?'':' hidden disabled'}>
      ${lifecycleFields(p,key,true)}
    </fieldset>`;
  showEditor(p?'编辑历史项目':'逐条录入历史项目',p?p.name:'已达节点按实际完成年月登记。签约金额可后续补录。',`
    <form id="history-manual" data-id="${escape(p?.id)}">
      <div class="form-grid">
        ${field('项目名称',input('name','text',p?.name,'required maxlength="120"'),true)}
        ${field('地区部',choose('department',departments,p?.department,true))}
        ${field('国别',input('country','text',p?.country,'required maxlength="60"'))}
        ${field('项目级别',choose('level',levels,p?.level,true))}
        ${field('项目主业类别',choose('businessCategory',businessCategories,p?.businessCategory))}
        ${field('补录时项目阶段',`<select name="kind" required>${option('','请选择')}${Object.entries(historyKinds).map(([key,label])=>option(key,label,kind)).join('')}</select>`)}
        <fieldset class="history-stage" data-history-execution${showExecution?'':' hidden disabled'}>${field('实际是否已开始执行（选填）',choose('executionKnown',['是','否','履约工作已完成'],p&&workFinished(p)?'履约工作已完成':p&&trackingStage(p)==='执行中'?'是':''))}</fieldset>
        ${field('OA 备案编号',input('oaReference','text',p?.oaReference,'maxlength="100"'))}
        ${field('业主／客户',input('owner','text',p?.owner,'maxlength="120"'))}
        ${field('项目负责人',input('manager','text',p?.manager,'maxlength="60"'))}
        ${field('当前最远已达节点',`<select name="furthest" required>${nodeOptions(historyApplicableNodes(level),furthest)}</select>`,true)}
        <div data-history-termination${furthest==='terminate'?'':' hidden'}>
          ${field('终止前最远已达节点',`<select name="beforeTermination">${nodeOptions(historyMarketingNodes.filter(key=>historyApplicableNodes(level).includes(key)),beforeTermination)}</select>`)}
        </div>
      </div>
      <section class="fieldset">
        <h3>已达节点完成年月</h3>
        <p>按上方所选节点填写该节点及此前各适用节点的实际完成年月，如 2024-06。仅有年份的历史记录可填 YYYY。已录入后续节点、但 OA 尚未办理营销关闭（转执行）的，转执行年月可留空，日后补录。</p>
        <div class="form-grid">${chain.map(key=>{
          const team=teamKeys.includes(key);
          return `<div data-history-node="${key}"${p&&reached.includes(key)&&!nodes[key]&&key!==furthest?' data-legacy-undated':''}${team?' class="history-team-node"':''}>
            <div data-history-date>${field(nodeNames[key]+'完成年月'+(key==='deliveryTeam'?'（选填）':''),input('actual-'+key,'text',nodes[key],years+' pattern="[0-9]{4}(-(0[1-9]|1[0-2]))?"'))}</div>
            ${team?`<div data-history-reason>${field('不成立原因（必填）',input('reason-'+key,'text',p?.teams?.[key]?.reason,'maxlength="500"'))}</div>
              <label class="check history-team-skip"><input type="checkbox" name="skip-${key}"${p&&teamSkipped(p,key)?' checked':''}>按规定不成立${key==='salesTeam'?'推销':'执行'}项目组</label>`:''}
          </div>`;
        }).join('')}</div>
      </section>
      <fieldset class="history-stage" data-history-approval${level&&reached.includes('approved')?'':' hidden disabled'}>
        ${lifecycleFields({...p,level:level==='重点项目'?'重点项目':'一般项目'},'approved',true,true)}
      </fieldset>
      ${historyRosterSections}
      ${financialSection('estimate')}
      <details class="fieldset history-section" data-history-signing open${signed?'':' hidden'}><summary>对外合同信息</summary><p>签约年月在「已达节点完成年月」中填写。填写金额时必须选择币种。</p>
        <fieldset class="form-grid history-stage"${signed?'':' disabled'}>
          ${field('实际签约金额（原币）',moneyInput('actual',p?.contract?.amount,'min="0" step="any"'))}
          ${field('签约币种',currency('currency',p?.contract?.currency))}
          ${field('约合美元金额（非美元合同必填）',moneyInput('usd',p?.contract?.usd,'min="0" step="any"'+(p?.contract?.currency&&p.contract.currency!=='美元'?' required':'')))}
        </fieldset>
      </details>
      <fieldset class="fieldset" data-history-financial="effective"${reached.includes('effective')?'':' hidden disabled'}>
        <h3>生效详情</h3>
        ${effectiveMoneyFields(p?.effectiveActualMoney)}
      </fieldset>
      ${financialSection('budget')}
      ${p?['transfer','terminate','forecast','final','close'].map(reviewSection).join(''):''}
      <details class="fieldset history-section" data-history-receipts${signed&&furthest!=='terminate'?'':' hidden'}><summary>实际到账（选填）</summary>
        <p>签约后可按实际情况补录收汇。保存后按应收款项的到账分配计算收汇进度和完成年月。</p>
        ${deliveryPlanFields(p,'receipts',{actual:true})}
      </details>
      <fieldset class="history-stage" id="history-subcontracts" hidden disabled></fieldset>
      <details class="fieldset history-section" data-unified-history-plan><summary>里程碑计划（选填）</summary>
        <p>按历史资料补录前期和执行计划。已有实际日期的节点也可补录原计划。</p>
        <h3>前期计划（至生效）</h3>${milestoneMonthFields(p,milestones)}
        ${executionPlanFields(p,{disabled:!signed||furthest==='terminate'})}
      </details>
        ${p?'':`<section class="section-gap" data-history-delivery>
          <h3>实际交付进度</h3>
          <p>按批次填写实际年月或年份。全部批次完成后，可登记整项完成时间。</p>
          <div class="form-grid">${['training'].map(key=>`<div data-history-delivery-node="${key}">
              ${optionalExecutionSelect(p,key)}
            </div>`).join('')}${deliveryPlanGroup(p,{actual:true,overall:true})}</div>
        </section>`}
        <details class="fieldset history-section"><summary>备注（选填）</summary><div class="form-grid">
          ${field('基线完整度',choose('baseline',['完整','部分缺失','未知/待补'],history.baseline))}
          ${field('当前卡点／风险',textArea('blocker',history.blocker),true)}
          ${field('备注',textArea('note',history.note),true)}
        </div></details>
      ${dialogFooter(p?'保存修改':'保存历史项目')}
    </form>`,p?()=>details(p):historyPicker);
  const form=dialog.querySelector('#history-manual');
  syncHistoryReachedForm(form);
  syncHistoryPlans(form,p);
  syncHistoryContractForm(form,p??{});
  rememberEditor();
}
function syncHistoryPlans(form,p) {
  const {kind,level,furthest,beforeTermination}=form.elements;
  const canRecordDelivery=furthest.value!=='terminate'&&historyContractStage(form).signed&&kind.value!=='A';
  const nodes={};
  const teams={...p?.teams};
  const optionalExecution={...p?.optionalExecution};
  if(canRecordDelivery) {
    const teamDate=form.elements['actual-deliveryTeam'];
    if(teamDate&&!teamDate.disabled&&teamDate.value.trim()) nodes.deliveryTeam=teamDate.value.trim();
    const skipTeam=form.elements['skip-deliveryTeam'];
    if(skipTeam?.checked) teams.deliveryTeam={status:'skipped'};
    else if(skipTeam&&teams.deliveryTeam?.status==='skipped') delete teams.deliveryTeam;
    for(const key of historyDeliveryOrder) {
      const actual=form.elements['actual-'+key]?.value.trim()??p?.nodes?.[key];
      if(actual) nodes[key]=actual;
      const setting=form.elements['optional-'+key];
      if(setting) optionalExecution[key]=setting.value;
    }
  }
  const pending=editableHistoryPlanNodes({level:level.value,nodes,plan:p?.plan??{},teams,optionalExecution,subcontracts:p?.subcontracts,
    workState:historicalExecutionState(form.elements.executionKnown?.value)},furthest.value,kind.value,beforeTermination.value);
  const delivery=form.querySelector('[data-history-delivery]');
  if(delivery) {
    delivery.hidden=!canRecordDelivery;
    for(const control of delivery.querySelectorAll('input,select')) control.disabled=!canRecordDelivery;
    const factory=delivery.querySelector('[data-delivery-plan="factory"]');
    const status=form.elements['plan-factory-applicability']?.value??optionalExecution.factoryAcceptance;
    if(factory) factory.hidden=factory.disabled=!canRecordDelivery||status==='notApplicable';
    const training=delivery.querySelector('[data-delivery-plan="training"]');
    const trainingStatus=form.elements['optional-training']?.value??optionalExecution.training;
    if(training) training.hidden=training.disabled=!canRecordDelivery||trainingStatus==='notApplicable';
    const plannedTraining=form.querySelector('[data-execution-plan] [data-delivery-plan="training"]');
    if(plannedTraining) plannedTraining.hidden=plannedTraining.disabled=trainingStatus==='notApplicable';
  }
  const receiptSection=form.querySelector('[data-history-receipts]');
  if(receiptSection) {
    receiptSection.hidden=!canRecordDelivery;
    for(const card of receiptSection.querySelectorAll('fieldset')) card.disabled=!canRecordDelivery;
  }
  const unified=form.querySelector('[data-unified-history-plan]');
  const execution=form.querySelector('[data-execution-plan]');
  if(unified?.hasAttribute?.('data-unified-history-plan')&&execution) {
    execution.hidden=execution.disabled=!canRecordDelivery;
    return;
  }
  const group=form.querySelector('[data-delivery-plan-group]');
  const visiblePlans=Object.keys(batchDeliveryNodes).filter(type=>type!=='factory'&&
    (pending.includes(batchDeliveryNodes[type])||(canRecordDelivery&&deliveryPlanRows(p,type).length>0)));
  if(group) {
    group.hidden=!visiblePlans.length;
    for(const card of group.querySelectorAll('[data-delivery-plan]')) {
      card.hidden=card.disabled=!visiblePlans.includes(card.dataset.deliveryPlan);
    }
  }
  form.querySelector('[data-history-plan-empty]').hidden=visiblePlans.length>0||pending.some(key=>historyFormPlanOrder.includes(key));
  for(const row of form.querySelectorAll('[data-history-plan]')) {
    row.hidden=!pending.includes(row.dataset.historyPlan);
    row.querySelector('input').disabled=row.hidden;
  }
}
function syncHistoryReachedForm(form,levelChanged=false) {
  const {kind,level,furthest,beforeTermination}=form.elements;
  if(levelChanged) {
    const applicable=historyApplicableNodes(level.value);
    for(const [select,keys] of [[furthest,applicable],[beforeTermination,historyMarketingNodes.filter(key=>applicable.includes(key))]]) {
      select.innerHTML=nodeOptions(keys,keys.includes(select.value)?select.value:'');
    }
  }
  const terminated=furthest.value==='terminate';
  form.querySelector('[data-history-termination]').hidden=!terminated;
  beforeTermination.disabled=!terminated;
  beforeTermination.required=terminated;
  const reached=historyReachedNodes(level.value,furthest.value,beforeTermination.value);
  const approval=form.querySelector('[data-history-approval]');
  if(approval) {
    approval.hidden=approval.disabled=!level.value||!reached.includes('approved');
    const required=!approval.disabled&&!reached.includes('estimate');
    for(const key of ['approvalAmount','approvalCurrency','approvalUsd']) {
      const control=form.elements[key];
      if(control) control.required=required;
    }
    const route=approval.querySelector('[data-approval-route]');
    if(route) route.textContent=lifecycleReview({level:level.value},'approved').hint;
  }
  const signed=reached.includes('signed');
  const signing=form.querySelector('[data-history-signing]');
  signing.hidden=!signed;
  signing.querySelector('fieldset').disabled=!signed;
  const execution=form.querySelector('[data-history-execution]');
  execution.hidden=execution.disabled=!signed||kind.value!=='B';
  for(const section of form.querySelectorAll('[data-history-financial]')) {
    section.hidden=section.disabled=!reached.includes(section.dataset.historyFinancial);
  }
  for(const section of form.querySelectorAll('[data-history-review]')) {
    section.hidden=section.disabled=!reached.includes(section.dataset.historyReview);
  }
  const last=terminated?beforeTermination.value:furthest.value;
  for(const row of form.querySelectorAll('[data-history-node]')) {
    const key=row.dataset.historyNode;
    const visible=key==='deliveryTeam'?historyCanRecordDeliveryTeam(furthest.value,level.value):reached.includes(key);
    const month=form.elements['actual-'+key];
    const skip=form.elements['skip-'+key];
    if(skip) {
      skip.disabled=!visible||key===last;
      skip.closest('label').hidden=skip.disabled;
      const reason=form.elements['reason-'+key];
      reason.disabled=skip.disabled||!skip.checked;
      reason.required=!reason.disabled;
      row.querySelector('[data-history-reason]').hidden=reason.disabled;
    }
    const skipped=skip&&!skip.disabled&&skip.checked;
    row.hidden=!visible;
    row.querySelector('[data-history-date]').hidden=Boolean(skipped);
    month.disabled=!visible||Boolean(skipped);
    month.required=!month.disabled&&!row.hasAttribute?.('data-legacy-undated')&&key!=='deliveryTeam'&&(key!=='transfer'||key===furthest.value);
  }
  const skipped=teamKeys.filter(key=>{
    const checkbox=form.elements['skip-'+key];
    return checkbox?.checked&&!checkbox.disabled;
  });
  const rosterKeys=historyRosterKeys(level.value,furthest.value,beforeTermination.value,skipped);
  for(const section of form.querySelectorAll('[data-history-roster]')) {
    section.hidden=section.disabled=!rosterKeys.includes(section.dataset.historyRoster);
  }
}
function historyDraft(data,previous) {
  const keys=['name','department','country','level','kind','owner','manager','furthest','beforeTermination',
    'next','nextDate','baseline','blocker','note','oaReference'];
  const dates=(keys,prefix)=>Object.fromEntries(keys.map(key=>[key,val(data,prefix+key)]).filter(([,value])=>value));
  const teams={...previous?.teams};
  const reached=historyReachedNodes(val(data,'level'),val(data,'furthest'),val(data,'beforeTermination'));
  for(const key of teamKeys.filter(key=>key==='deliveryTeam'?historyCanRecordDeliveryTeam(val(data,'furthest'),val(data,'level')):reached.includes(key))) {
    if(data.has('skip-'+key)) teams[key]={status:'skipped',reason:val(data,'reason-'+key)};
    else if(teams[key]?.status==='skipped') delete teams[key];
  }
  const rosters=Object.fromEntries(Object.keys(historyRosterLabels).flatMap(key=>{
    const members=readNamedRoster(data,key);
    return members?[[key,members]]:[];
  }));
  const financials=Object.fromEntries(historyFinancialNodes.filter(key=>reached.includes(key)).map(key=>[
    key,{...readReviewAmount(data,key,'history'),profitRate:val(data,'history-'+key+'-profitRate'),
      ...(key==='budget'&&data.has('review-budget-profitRateReason')?{profitRateReason:val(data,'review-budget-profitRateReason')}:{})}
  ]));
  const approvalReview=reached.includes('approved')&&data.has('approvalAmount')?{
    amount:{contractAmount:moneyValue(data,'approvalAmount'),contractCurrency:val(data,'approvalCurrency'),
      contractAmountUsd:moneyValue(data,'approvalUsd')},
    initialTech:val(data,'review-approved-initialTech'),reference:val(data,'review-approved-reference'),
    tender:val(data,'approvalTender'),bidDeadline:val(data,'approvalBidDeadline'),
    ...(data.has('correctedApprovalMonth')?{amountApprovalMonth:val(data,'correctedApprovalMonth'),
      amountApprovalReference:val(data,'correctedApprovalReference')}:{})
  }:undefined;
  const signed=reached.includes('signed');
  const contract=Object.fromEntries(['actual','currency','usd'].map(key=>[key,signed?(key==='currency'?val:moneyValue)(data,key):'']));
  const planMonths=readMilestoneMonths(data);
  const unified=Object.keys(planMonths).length>0;
  return {...Object.fromEntries(keys.map(key=>[key,val(data,key)])),...contract,
    ...(unified?{planMonths,next:previous?.history?.next??'',nextDate:previous?.history?.nextDate??''}:{}),
    businessCategory:data.has('businessCategory')?val(data,'businessCategory'):previous?.businessCategory,
    executionKnown:signed&&val(data,'kind')==='B'?val(data,'executionKnown'):'',
    id:previous?.id??crypto.randomUUID(),previous,teams,rosters,financials,approvalReview,manual:true,
    nodeReviews:previous?Object.fromEntries(reached.filter(key=>key!=='approved'&&data.has('review-'+key+'-reference')).map(key=>{
      const review=getReviews(data,previous,[key])[key];
      if(historyFinancialNodes.includes(key)) {
        for(const [name] of financialAmountFields(key)) delete review[name];
        delete review.profitRate;
      }
      return [key,review];
    })):{},
    effectiveActual:data.has('effectiveActualAmount')&&reached.includes('effective')?{
      amount:moneyValue(data,'effectiveActualAmount'),currency:val(data,'effectiveActualCurrency')
    }:undefined,
    nodes:{...Object.fromEntries(historyDeliveryOrder.filter(key=>previous?.nodes?.[key]).map(key=>[key,previous.nodes[key]])),
      ...dates(historicalNodes,'actual-')},futurePlans:{...dates(historyFormPlanOrder,'future-'),
      ...Object.fromEntries(historicalOptionalMilestones.filter(key=>data.has('future-'+key)).map(key=>[key,val(data,'future-'+key)]))},deliveryPlan:readDeliveryPlans(data),deliveryActuals:readDeliveryPlans(data,true),receiptPlanSettings:receiptPlanSettings(data),
    optionalExecution:{...Object.fromEntries(optionalExecutionNodes.filter(key=>data.has('optional-'+key)).map(key=>[key,val(data,'optional-'+key)])),
      ...(data.has('plan-factory-applicability')?{factoryAcceptance:val(data,'plan-factory-applicability')}:{})}};
}
function historyUpload() {
  stagedHistory=undefined;
  showEditor('Excel 批量导入历史项目','先下载模板，再预检并确认导入。',`
    <div class="actions history-back"><a class="button" href="${historicalTemplateURL}" download="historical-import-template.xlsx">下载 Excel 模板</a></div>
    <div class="notice-block">在「历史项目导入」工作表中一行填写一个项目。有实际签约金额时必须填签约币种。非美元合同的实际签约折算金额必填。已立项但尚未完成概算的历史项目须填写立项预计签约金额和美元口径。已完成概算的历史项目可留空；概算和预算自身的折合美元金额选填。新版模板支持立项、概算、预算的原币金额和币种，生效计划和实绩，以及分批交付和分期收汇。填写概算或预算时按表内说明登记毛利率。毛利率请按百分数填写，如 10.63%。人员名单按项目级别和已达节点填写，每行一人，格式为「姓名 | 角色」。履约工作已完成但尚未关闭的项目请选择「B-已签约或正在执行」。项目主业类别可在模板下拉选择。</div>
    <form id="history-upload">${field('上传已填写的 .xlsx 文件',`<input name="workbook" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required>`)}${dialogFooter('预检文件')}</form>
    <div id="history-preview" aria-live="polite"></div>`,historyPicker);
}
function historyPreview(rows) {
  const result=preflightHistory(rows,projects);
  const {results,accepted}=result;
  const rejected=results.length-accepted.length;
  dialog.querySelector('#history-preview').innerHTML=`<section class="fieldset history-result">
    <div class="team-heading"><h3>预检结果</h3>${badge('可导入 '+accepted.length+' 行',accepted.length?'good':'')} ${badge('有错误 '+rejected+' 行',rejected?'bad':'')}</div>
    ${results.length?`<div class="table-wrap"><table class="table preflight"><thead><tr><th>原表行号</th><th>项目</th><th>项目主业类别</th><th>校验结果</th></tr></thead><tbody>
    ${results.map(row=>`<tr><td>${row.row}</td><td>${escape(row.name||'—')}</td><td>${escape(row.businessCategory||'—')}</td><td>
      ${row.errors.length?row.errors.map(err=>`<div class="validation">${escape(err.field)}：${escape(err.message)}</div>`).join(''):badge('通过','good')}
      ${row.warnings.map(w=>`<small>${escape(w)}</small>`).join('')}</td></tr>`).join('')}
    </tbody></table></div>`:'<p>主表没有项目记录。请填表后重新上传。</p>'}
    ${accepted.length?`<div class="dialog-actions"><span class="muted">${rejected?'有错误的行会跳过，修正后可重新上传。':''}</span>${action('确认导入 '+accepted.length+' 个项目','history-confirm','','primary')}</div>`:''}</section>`;
  return result;
}

function contractFields(contract=null,required=false) {
  return `<div class="fieldset"><h3>对外合同金额</h3><div class="form-grid">
    ${field('实际签约金额（原币）',moneyInput('contractAmount',contract?.amount,`min="0" step="any" ${required?'required':''}`))}
    ${field('签约币种',`<select name="contractCurrency" ${required?'required':''}>${option('','请选择',contract?.currency)}${options(currencies,contract?.currency)}</select>`)}
    ${field('约合美元金额（非美元合同必填）',moneyInput('contractUsd',contract?.currency==='美元'?'':contract?.usd,'min="0" step="any"'+(contract?.currency&&contract.currency!=='美元'?' required':'')))}
  </div></div>`;
}
function editableProjectRosters(p) {
  if(p.level==='一般项目') return nodeRecorded(p,'approved')?['marketing']:[];
  return hasProjectTeams(p.level)?teamKeys.filter(key=>defaultTeam(p,key).status==='established'):[];
}
function newForm(current=null) {
  const isEdit=Boolean(current);
  const p=current??{name:'',department:departments[0],country:'',owner:'',manager:'',level:levels[0],nodes:{filed:nowMonth()},plan:{}};
  showEditor(isEdit?'编辑项目信息':'新项目备案',isEdit?p.name:'备案保存后可进入项目台账和节点链。',`<form id="${isEdit?'edit-project':'new-project'}" data-id="${escape(p.id??'')}"><div class="form-grid">
    ${field('项目名称',input('name','text',p.name,'required maxlength="120"'),true)}
    ${field('地区部',select('department',departments,p.department))}${field('项目级别',select('level',levels,p.level,isEdit?'disabled':''))}
    ${field('国别',input('country','text',p.country,'required maxlength="60"'))}${field('业主',input('owner','text',p.owner,'required maxlength="120"'))}
    ${field('负责人',input('manager','text',p.manager,'required maxlength="60"'))}${isEdit?'':field('备案月份',input('filed','month',p.nodes.filed,`required max="${nowMonth()}"`))}
    ${field('项目主业类别',choose('businessCategory',businessCategories,p.businessCategory))}
    ${field('OA 备案编号',input('oaReference','text',p.oaReference,'maxlength="100"'))}
    </div><div id="entry-plan">${!isEdit&&p.level==='小额纯贸易'?planFields(p):''}</div>
    ${isEdit?completedNodeFields(p):''}
    ${isEdit?editableProjectRosters(p).map(key=>{
      const members=key==='marketing'?p.reviews?.approved?.marketingMembers:defaultTeam(p,key).members;
      const title=historyRosterLabels[key];
      return `<fieldset class="fieldset" data-edit-roster="${key}" aria-label="${escape(title)}">
        <h3>${escape(title)}</h3>${rosterFields(members??[],key)}
      </fieldset>`;
    }).join(''):''}
    ${isEdit&&nodeRecorded(p,'signed')?contractFields(p.contract,Boolean(p.contract)):''}
    ${dialogFooter(isEdit?'保存修改':'提交备案')}</form>`,isEdit?()=>details(p):undefined);
}
function memberRow(member={name:'',role:''},historyRoster='') {
  const prefix=historyRoster?'history-'+historyRoster+'-':'';
  const attributes=historyRoster?'maxlength="60"':'required maxlength="60"';
  return `<div class="member-row">
    ${field('姓名',input(prefix+'memberName','text',member.name,attributes))}
    ${field('角色',input(prefix+'memberRole','text',member.role,attributes))}
    ${action('移除','remove-member')}
  </div>`;
}
function rosterFields(members,historyRoster='') {
  const rows=(members.length?members:[{}]).map(member=>memberRow(member,historyRoster)).join('');
  return `<div class="member-editor"${historyRoster?' data-roster-key="'+historyRoster+'"':''}><div data-member-list>${rows}</div>${action('添加成员','add-member')}</div>`;
}
function readNamedRoster(data,key) {
  const prefix='history-'+key+'-';
  if(!data.has(prefix+'memberName')) return;
  const roles=data.getAll(prefix+'memberRole');
  return data.getAll(prefix+'memberName').map((name,index)=>({name:name.trim(),role:roles[index]?.trim()??''}));
}
function getRoster(scope) {
  return [...scope.querySelectorAll('.member-row')].map(row=>({
    name:row.querySelector('[name=memberName]').value.trim(),
    role:row.querySelector('[name=memberRole]').value.trim()
  }));
}
function teamEditor(p,key,skip=false) {
  const team=defaultTeam(p,key);
  const established=nodeRecorded(p,key);
  const execution=key==='deliveryTeam';
  const roster=established||team.members?.length?(team.members??[]):execution?(defaultTeam(p,'salesTeam').members??[]):[];
  const fields=skip?field('不成立原因'+(p.level==='重点项目'?'（必填）':'（选填）'),
    `<textarea name="reason" maxlength="500" ${p.level==='重点项目'?'required':''}>${escape(team.reason)}</textarea>`):
    `${established?'':field('成立年月',input('month','month',nowMonth(),`required min="${isMonth(p.nodes.filed)?p.nodes.filed:''}" max="${nowMonth()}"`))}
    ${execution&&!established&&!team.members?.length&&roster.length?'<p class="muted team-note">已带入推销组成员，可以直接增减。</p>':''}${rosterFields(roster)}`;
  showEditor(skip?'设为不成立':established?'编辑项目组成员':nodeNames[key],p.name,`<form id="team-edit" data-id="${escape(p.id)}" data-team="${key}" data-skip="${skip}">${fields}${dialogFooter('保存')}</form>`,()=>details(p));
}
function teamCards(p) {
  return (hasProjectTeams(p.level)?teamKeys:['salesTeam']).map(key=>{
    const team=defaultTeam(p,key);
    const established=team.status==='established';
    const members=team.members??[];
    const summary=key==='deliveryTeam'&&established&&team.baseline?teamSummary(team):null;
    const canForm=!closed(p)&&(nodeRecorded(p,'signed')||historyCovered(p,'signed'));
    const controls=key==='salesTeam'?established&&!closed(p)?action('编辑成员',key+'-edit',p.id):'':
      established?action('编辑成员',key+'-edit',p.id):
      (canForm?action('成立项目组',key+'-edit',p.id):'')+
      (!closed(p)?action(team.status==='skipped'?'填写不成立原因':'设为不成立',key+'-skip',p.id):'');
    return `<div class="team-card"><div class="team-heading"><strong>${nodeNames[key]}</strong>${badge(established?'已成立':team.status==='skipped'?'不成立':'待决定',established?'good':'')}</div>
     ${members.length?`<ul class="member-list">${members.map(m=>`<li><span>${escape(m.name)}</span><span>${escape(m.role)}</span></li>`).join('')}</ul>`:established?'<p>尚未补录成员名单。</p>':''}
     ${team.reason?`<p>原因：${escape(team.reason)}</p>`:''}
     ${summary?`<p>沿用 ${summary.inherited} 人 · 新增 ${summary.added} 人 · 调出 ${summary.removed} 人</p>`:''}
     ${controls?`<div class="actions">${controls}</div>`:''}</div>`;
  }).join('');
}
function contractCard(p,month,vendor='',record) {
  const vendors=[...new Set(subcontractList(p).map(c=>c.vendor))];
  const selected=record?'':vendors.includes(vendor)?vendor:'';
  const exempt=Boolean(record?.settlementExemption);
  return `<div class="fieldset contract-draft" data-contract-id="${escape(record?.id??crypto.randomUUID())}"><div class="team-heading"><h3>分包合同</h3>${record?'':action('移除此合同','remove-contract')}</div><div class="form-grid">
    ${record?input('vendorSelect','hidden',''):field('分包商',`<select name="vendorSelect">${option('','新增分包商',selected)}${options(vendors,selected)}</select>`)}
    <div data-vendor-input ${selected?'hidden':''}>${field(record?'分包商':'新分包商名称',input('vendor','text',record?.vendor??(selected?'':vendor),`required maxlength="120" ${selected?'disabled':''}`))}</div>
    ${field('合同名称／编号',input('title','text',record?.title,'required maxlength="150"'))}
    ${field('签约年月',input('contractMonth','month',month,`required max="${nowMonth()}"`))}
    ${field('合同金额（原币）',moneyInput('amount',record?.amount,'required min="0" step="0.01"'))}
    ${field('币种',`<select name="currency" required>${option('','请选择币种')}${options(currencies,record?.currency)}</select>`)}
    ${field('供应设备／服务内容',input('content','text',record?.content,'required maxlength="200"'),true)}
    ${field('竣工结算适用性',`<select name="settlementMode">${option('required','需要竣工结算',exempt?'exempt':'required')}${option('exempt','制度规定免办',exempt?'exempt':'required')}</select>`)}
    <div data-exemption${exempt?'':' hidden'}>${field('免办制度依据',input('settlementExemption','text',record?.settlementExemption,(exempt?'required ':'disabled ')+'maxlength="300"'))}</div>
    ${field('履约状态',select('status',['待履约','履约中','已履约'],record?.status??'待履约'))}
  </div>${record?'':`<div class="actions">${action('同一分包商再加一份','add-same-vendor')}</div>`}</div>`;
}
const contractChoice=(label,type,contract,p)=>`<button type="button" class="button" data-action="${type}" data-id="${escape(p.id)}" data-contract-id="${escape(contract.id)}">${label}</button>`;
function settlementCard(contract,month,p,historical,record) {
  return `<div class="fieldset settlement-draft"><div class="team-heading"><h3 data-settlement-title>${escape(contract.vendor)} · ${escape(contract.title)}（${escape(contract.currency)}）</h3>${record?'':action('移除此结算','remove-settlement')}</div>
    ${input('settlementId','hidden',contract.id)}
    <div class="form-grid">
    ${dateField('验收日期','accepted',record?.accepted)}
    ${field('结算年月',input('settlementMonth','month',month,`required max="${nowMonth()}"`))}
    ${field('结算金额（合同币种）',moneyInput('settlementAmount',record?.amount,'required min="0" step="0.01"'))}
    ${field('尾款金额（合同币种）',moneyInput('balance',record?.balance??'0','required min="0" step="0.01"'))}
    ${field('尾款是否已付',select('paid',['否','是'],record?.paid?'是':'否'))}
    ${historical?'':`<div class="field wide"><p>确认已交付验收合格，竣工资料已交付签认，服务已完成，适用的增补、奖扣和其他结算条件均已确认。</p>
    <p>${p.level==='重点项目'?'重点项目结算书经地区部及主管领导审核，报专业委员会。':'一般和小额纯贸易项目结算书经地区部、战略运营部、财务部门审核，报地区部主管领导。'}</p>
    ${field('合同结算条件及结算书审批',choose('conditionsConfirmed',['已确认'],record?.conditionsConfirmed?'已确认':'',!record),true)}</div>`}
  </div></div>`;
}
function vendorGroups(contracts,renderContract) {
  const groups=new Map();
  for(const contract of contracts) {
    if(!groups.has(contract.vendor)) groups.set(contract.vendor,[]);
    groups.get(contract.vendor).push(contract);
  }
  return [...groups].map(([vendor,rows])=>`<section class="vendor-group"><h4>${escape(vendor)}</h4><ul class="list contract-list">${rows.map(renderContract).join('')}</ul></section>`).join('');
}
function contractSections(p) {
  const {total,settled,exempt}=settlementProgress(p);
  return `<section class="fieldset" id="contract-section"><h3>国内分包合同台账</h3>
    <p>${total?'已有 '+total+' 份分包合同。':'每份合同单独填写分包商、合同名称或编号及签约年月。'}</p>
    <div data-contract-list></div>${action('添加一份分包合同','add-contract',p.id)}</section>
    <fieldset class="fieldset" id="settlement-section"><h3>按分包合同办理竣工结算</h3>
    <p>已结算 ${settled} / ${total} 份。${exempt?'另有 '+exempt+' 份按制度免办。':''}选择对应合同，可分次结算。</p>
    <div data-settlement-choices></div><div data-settlement-list></div></fieldset>`;
}
const rowValue=(row,name)=>row.querySelector('[name="'+name+'"]').value.trim();
const contractVendor=row=>rowValue(row,'vendorSelect')||rowValue(row,'vendor');
function formSubcontracts(form) {
  const contracts=[...form.querySelectorAll('.contract-draft')].map(row=>({
    id:row.dataset.contractId,vendor:contractVendor(row),title:rowValue(row,'title'),
    month:rowValue(row,'contractMonth'),amount:Number(ungroupMoney(rowValue(row,'amount'))),currency:rowValue(row,'currency'),
    content:rowValue(row,'content'),status:rowValue(row,'status'),settlementMode:rowValue(row,'settlementMode'),
    settlementExemption:rowValue(row,'settlementMode')==='exempt'?rowValue(row,'settlementExemption'):''
  }));
  const settlements=[...form.querySelectorAll('.settlement-draft')].map(row=>({
    id:rowValue(row,'settlementId'),settlement:{accepted:rowValue(row,'accepted'),month:rowValue(row,'settlementMonth'),
      amount:Number(ungroupMoney(rowValue(row,'settlementAmount'))),balance:Number(ungroupMoney(rowValue(row,'balance'))),paid:rowValue(row,'paid')==='是',
      conditionsConfirmed:row.querySelector('[name=conditionsConfirmed]')?.value==='已确认'}
  }));
  return {contracts,settlements};
}
function completeContractDrafts(form) {
  return formSubcontracts(form).contracts.filter(c=>c.vendor&&c.title&&isMonth(c.month)&&c.currency);
}
function contractChoices(p,form) {
  return [...subcontractList(p),...completeContractDrafts(form)].filter(c=>!c.settlement&&!c.settlementExemption);
}
function forecastContractRows(contracts,confirmed) {
  return vendorGroups(contracts,c=>`<li><label class="check"><input type="checkbox" name="review-forecast-contract" value="${escape(c.id)}"${confirmed.has(c.id)?' checked':''}>${escape(c.title)}</label></li>`)||
    '<p>暂无已录入的分包合同。如有分包，请先补录合同明细。</p>';
}
function refreshForecastContracts(p,form) {
  const target=form.querySelector('[data-forecast-contracts]');
  if(!target) return;
  const confirmed=new Set([...target.querySelectorAll('input:checked')].map(input=>input.value));
  const drafts=form.querySelector('#progress-subcontracts')?.disabled?[]:completeContractDrafts(form);
  target.innerHTML=forecastContractRows([...subcontractList(p),...drafts],confirmed);
}
function refreshSettlementChoices(p,form) {
  refreshForecastContracts(p,form);
  const target=form.querySelector('[data-settlement-choices]');
  if(!target) return;
  const contracts=contractChoices(p,form);
  if(form.id==='progress') {
    const milestone=form.querySelector('[data-settlement-node]');
    if(milestone) {
      const checkbox=milestone.querySelector('input');
      const visible=contracts.length>0;
      milestone.hidden=checkbox.disabled=!visible;
      if(!visible) checkbox.checked=false;
    }
  }
  const selected=new Set();
  for(const row of form.querySelectorAll('.settlement-draft')) {
    const id=rowValue(row,'settlementId');
    selected.add(id);
    const contract=contracts.find(c=>c.id===id);
    row.querySelector('[data-settlement-title]').textContent=contract?contract.vendor+' · '+contract.title+'（'+contract.currency+'）':'对应合同已移除，请移除此结算';
  }
  const unselected=contracts.filter(c=>!selected.has(c.id));
  target.innerHTML=unselected.length?vendorGroups(unselected,c=>`<li><div><strong>${escape(c.title)}</strong><small>${escape(c.month)} · ${escape(c.currency)}</small></div>${contractChoice('填报此合同结算','pick-settlement',c,p)}</li>`):
    `<p>${contracts.length?'待结算合同均已加入本次填报。':'暂无可选合同。请先录入分包合同的分包商、名称或编号、签约年月和币种。'}</p>`;
}
function appendContract(form,p,month,vendor='') {
  const target=form.querySelector('[data-contract-list]');
  target.insertAdjacentHTML('beforeend',contractCard(p,month,vendor));
  return target.lastElementChild;
}
function openSettlement(form,p,contract,month) {
  const target=form.querySelector('[data-settlement-list]');
  target.insertAdjacentHTML('beforeend',settlementCard(contract,month,p,form.id==='history-manual'));
  refreshSettlementChoices(p,form);
  target.lastElementChild.querySelector('[name=accepted]').focus();
}
function manageContracts(p,mode='contract',contractId='') {
  if(!canEnterDomestic(p)) return;
  const settling=mode==='settlement';
  showEditor(settling?'录入竣工结算':'录入分包合同',p.name,`<form id="manage-contracts" data-id="${escape(p.id)}">${contractSections(p)}${dialogFooter('保存')}</form>`,()=>details(p));
  const form=dialog.querySelector('#manage-contracts');
  if(!settling) appendContract(form,p,'').querySelector('select').focus();
  refreshSettlementChoices(p,form);
  if(settling) {
    form.querySelector('#contract-section').hidden=true;
    const contract=contractChoices(p,form).find(c=>c.id===contractId);
    if(contract) openSettlement(form,p,contract,nowMonth());
    else form.querySelector('#settlement-section').scrollIntoView({block:'nearest'});
  }
  rememberEditor();
}
function subcontractCorrectionEditor(p,id,isSettlement) {
  const contract=subcontractList(p).find(c=>c.id===id);
  if(!contract||(isSettlement&&!contract.settlement)) return;
  const card=isSettlement?settlementCard(contract,contract.settlement.month,p,false,contract.settlement):
    contractCard(p,contract.month,contract.vendor,contract)+(contract.settlement?
      '<p>如需更正合同币种，请同时核对按该币种填写的结算金额和尾款金额。</p>'+
      settlementCard(contract,contract.settlement.month,p,false,contract.settlement):'');
  showEditor(isSettlement?'更正竣工结算':'更正分包合同',p.name,
    `<form id="correct-subcontract" data-id="${escape(p.id)}" data-contract-id="${escape(id)}" data-mode="${isSettlement?'settlement':'contract'}">
    ${card}${dialogFooter('保存更正')}</form>`,()=>details(p));
}
function subcontractDetails(p) {
  const contracts=subcontractList(p);
  if(!canEnterDomestic(p)) return '';
  const {total,settled,exempt}=settlementProgress(p);
  const details=vendorGroups(contracts,c=>`<li><div><strong>${escape(c.title)}</strong>
    <small>签约 ${escape(c.month)} · ${originalAmountLabel(c)} · ${escape(c.status)} · ${escape(c.content)}</small>
    ${c.settlement?`<small>结算 ${escape(c.settlement.month)} · ${originalAmountLabel({amount:c.settlement.amount,currency:c.currency})} · 尾款 ${originalAmountLabel({amount:c.settlement.balance,currency:c.currency})} ${c.settlement.paid?'（已付）':'（未付）'}</small>`:''}</div>
    ${c.settlement?badge('已结算','good'):c.settlementExemption?badge('按制度免办'):canEnterDomestic(p)?contractChoice('录入此合同结算','settlement-detail',c,p):''}
    <div class="actions">${contractChoice('编辑分包合同','correct-contract',c,p)}
      ${c.settlement?contractChoice('编辑结算','correct-settlement',c,p):''}</div>
    ${c.settlementExemption?`<small>${escape(c.settlementExemption)}</small>`:''}</li>`);
  return `<section class="fieldset" id="project-subcontracts"><div class="team-heading"><h3>国内分包</h3><div class="actions">
    ${total?badge('已结算 '+settled+' / '+total+' 份',settled===total?'good':'warn'):''}
    ${settled<total?action('按合同结算','settlement-detail',p.id):''}</div></div>
    ${details||'<p>尚未录入分包合同明细。</p>'}
    ${canEnterDomestic(p)?`<div class="actions">${action('录入分包合同','contract-detail',p.id)}</div>`:''}</section>`;
}
function historyContractStage(form) {
  const {level,furthest,beforeTermination}=form.elements;
  const reached=historyReachedNodes(level.value,furthest.value,beforeTermination.value);
  return {signed:reached.includes('signed'),subcontracts:reached.includes('budget'),settlement:reached.includes('settlement')};
}
function syncHistoryContractForm(form,p) {
  const wrapper=form.querySelector('#history-subcontracts');
  const stage=historyContractStage(form);
  if(stage.subcontracts && !wrapper.firstElementChild) {
    wrapper.innerHTML=contractSections(p);
  }
  if(!wrapper.firstElementChild) return;
  wrapper.hidden=wrapper.disabled=!stage.subcontracts;
  const settlement=wrapper.querySelector('#settlement-section');
  settlement.hidden=settlement.disabled=!stage.settlement;
  refreshSettlementChoices(p,form);
}
const deliveryTimelineOrder=projectNodeOrder.flatMap(key=>key==='shipment'?[key,'receipts']:[key]);
const progressBatchKind=Object.fromEntries(Object.entries(batchDeliveryNodes)
  .map(([kind,key])=>[key,kind]).concat([['receipts','receipts']]));

function receiptStatus(p) {
  const {items,settled,confirmed,complete,month}=receiptProgress(p);
  const planned=items.length;
  const recorded=p.deliveryActuals?.receipts?.length??0;
  const received=items.some(item=>item.plan.managed)?settled:
    projectPlanComparison(p).batches.filter(row=>row.deliveryKind==='receipts'&&row.actual).length;
  const status=nodeRecorded(p,'terminate')?'已终止':!nodeRecorded(p,'signed')?'待签约':
    complete?`已完成 · ${month}`:planned?
      `已收齐 ${received}/${planned} 笔${confirmed?'':' · 计划待核对'}`:recorded?`已登记 ${recorded} 笔 · 计划待核对`:'待登记';
  return badge('按合同分期')+badge(status,complete?'good':'');
}
function deliveryNodeStatus(p,key) {
  return p.nodes[key]?badge(p.nodes[key],'good'):inactiveNode(p,key)?badge('不适用'):teamSkipped(p,key)?badge('不成立'):
    key==='transfer'&&historicalTransferPending(p)?badge('未登记 · 待补录','warn'):
    nodeRecorded(p,key)?badge('已达成 · 时间未记录','good'):historyCovered(p,key)?badge('时间未记录'):
    p.history?.incomplete?.includes(key)&&!closed(p)?badge('未办理','warn'):
    badge(closed(p)?'已关闭':optionalExecutionNodes.includes(key)&&!optionalExecutionState(p,key)?'待确认':'待推进');
}
function details(p) {
  const notes=p.progressNotes;
  const followUp=notes?[['风险等级',notes.risk],['当前卡点及原因',notes.blocker],
    ['特殊事项或需协调事项上报',reportedIssue(notes)]].filter(([,value])=>value):[];
  const entries=[
    ['地区部',p.department],['级别',p.level],['国别',p.country],['业主',p.owner],['负责人',p.manager],['备案月份',p.nodes.filed||'备案月份未记录'],
    ['下一待办',nextStep(p)],
    ['实际签约金额',p.contract?originalAmountLabel(p.contract):nodeRecorded(p,'signed')?'待补':'—'],
    ['约合美元',nodeRecorded(p,'signed')?usdText(signedAmountUSD(p)):'—'],
    ['项目阶段',trackingStage(p)],['项目主业类别',p.businessCategory||'—'],['录入来源',sourceLabel(p)],['OA 备案编号',p.oaReference||'—'],
    ...(p.history?.blocker?[['历史卡点／风险',p.history.blocker]]:[]),...(p.history?.note?[['历史备注',p.history.note]]:[]),
    ...historicalNodes.slice(chain.length).flatMap(key=>p.history?.expectedMonths?.[key]?[['预计'+nodeNames[key],p.history.expectedMonths[key]]]:[])
  ];
  const showTeams=hasProjectTeams(p.level);
  const allNodes=deliveryTimelineOrder.filter(key=>key!=='salesTeam'&&(showTeams||key!=='deliveryTeam'));
  const {total,settled,exempt}=settlementProgress(p);
  show(p.name,p.sample?'演示项目':p.department,`
    <div class="actions">${closed(p)&&!canEditDeliveryActuals(p)?'':action('推进节点','progress',p.id,'primary')}${rollbackNode(p)?action('退回上一节点','rollback-progress',p.id):''}${!closed(p)&&trackingStage(p)==='执行中'&&!workFinished(p)?action('标记履约工作已完成','mark-work-finished',p.id):p.workState==='finished'&&!closed(p)&&!nodeRecorded(p,'final')?action('恢复履约工作跟踪','resume-work',p.id):''}${action('编辑信息','edit',p.id)}${action('删除项目','delete-project',p.id,'danger-outline')}</div>
    <dl class="facts">${entries.map(([k,v])=>`<div><dt>${k}</dt><dd>${escape(v)}</dd></div>`).join('')}</dl>
    ${deliveryPlanSummary(p)}
    ${deliveryActualSummary(p)}
    <div class="fieldset" data-project-node-chain><h3>节点链与交付记录</h3><ul class="timeline">${allNodes.map((key,index)=>
      `<li data-delivery-node="${key}"><span class="num">${index+1}</span><strong>${escape(key==='receipts'?'收汇':nodeNames[key])}</strong>
      ${key==='training'?badge('可并行'):key==='deliveryTeam'?badge('可与生效并行'):''}${key==='receipts'?receiptStatus(p):deliveryNodeStatus(p,key)}
      ${key==='effective'&&p.nodes.effective&&p.effectiveActualMoney?badge('实际生效金额 '+originalAmountLabel(p.effectiveActualMoney),'info'):''}
      ${key==='settlement'&&total?badge('已结算 '+settled+' / '+total+' 份',settled===total?'good':'warn'):''}</li>`).join('')}</ul></div>
    ${showTeams||(p.level==='一般项目'&&defaultTeam(p,'salesTeam').status==='established'&&p.teams?.salesTeam?.members?.length)?`<div class="fieldset"><h3>项目组</h3><div class="team-grid">${teamCards(p)}</div></div>`:''}
    ${subcontractDetails(p)}
    ${reviewSummary(p)}
    ${p.nodeRollbacks?.length?`<details class="fieldset"><summary>节点退回记录（${p.nodeRollbacks.length}）</summary><ul class="list">${p.nodeRollbacks.slice().reverse().map(row=>`<li><div><strong>${escape(nodeNames[row.key])}</strong><small>原完成月 ${escape(row.completed)} · 退回月 ${escape(row.month)}${row.reason?' · '+escape(row.reason):''}</small></div></li>`).join('')}</ul></details>`:''}
    ${followUp.length?`<section class="fieldset"><h3>项目跟进事项</h3><dl class="facts follow-up-facts">${followUp.map(([label,value])=>`<div><dt>${label}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl></section>`:''}`);
}
function completedNodeFields(p) {
  const keys=chain.filter(key=>canCorrectNode(p,key));
  if(!keys.length) return '';
  return `<section class="fieldset"><h3>已达节点完成年月</h3>
    <div class="form-grid">${keys.map(key=>field(nodeNames[key]+'完成年月',
      input('actual-'+key,'month',p.nodes[key],(p.nodes[key]?'required ':'')+`max="${nowMonth()}"`))).join('')}</div>
  </section>
  ${keys.map(key=>key==='effective'?`<section class="fieldset"><h3>生效详情</h3>
    ${effectiveMoneyFields(p.effectiveActualMoney)}</section>`:lifecycleFields(p,key,true)).join('')}`;
}
function rollbackForm(p,key) {
  const effects={
    signed:'原签约金额保留在退回记录中，暂停计入在手统计。',
    settlement:'最后完成月的分包结算将退回待办理，更早完成的结算继续保留。'
  };
  showEditor('退回上一节点',p.name,`<form id="rollback-progress" data-id="${escape(p.id)}" data-node="${key}" data-completed="${escape(p.nodes[key])}">
    <p>确认将「${escape(nodeNames[key])}」（${escape(p.nodes[key])}）恢复为待推进？原完成记录会保留，退回后可重新推进。</p>
    ${effects[key]?`<p class="section-gap">${effects[key]}</p>`:''}
    <div class="section-gap">${field('退回原因（选填）',input('reason','text','','maxlength="200"'),true)}</div>
    ${dialogFooter('确认退回')}</form>`,()=>details(p));
}
const hasBatchPlan=(p,key)=>Object.entries(batchDeliveryNodes).some(([kind,node])=>node===key&&p.deliveryPlan?.[kind]?.length);
const canEnterDomestic=p=>subcontractList(p).length>0||Boolean(p.nodes.domestic)||nodeRecorded(p,'budget')||historyCovered(p,'budget');

function progressNodeField(p,key,label=nodeNames[key]) {
  const settlement=key==='settlement';
  const hidden=settlement&&!settlementProgress(p).total;
  return `<div class="field"${settlement?' data-settlement-node':''}${hidden?' hidden':''}>
    <label class="check"><input type="checkbox" name="node" value="${key}"${hidden?' disabled':''}>${escape(label)}${settlement?'（按合同填报）':''}</label>
    ${settlement?'':`<div data-completion="${key}" hidden>${field(nodeNames[key]+'完成月份',input('completed-'+key,'month','',
      `min="${isMonth(p.nodes.filed)?p.nodes.filed:''}" max="${nowMonth()}" disabled`))}</div>`}
  </div>`;
}
function effectiveMoneyFields(money={}) {
  return `<div class="form-grid">
    ${field('实际生效金额（原币）',moneyInput('effectiveActualAmount',money.amount,'min="0"'))}
    ${field('实际生效币种',choose('effectiveActualCurrency',currencies,money.currency))}
  </div>`;
}
function effectivenessDetails(p) {
  const priorMoney=p.effectiveActualMoney??p.nodeRollbacks?.findLast(row=>row.key==='effective')?.effectiveActualMoney;
  return `<fieldset class="fieldset" id="progress-effective" hidden disabled aria-label="生效详情">
    <h3>生效详情</h3>
    ${effectiveMoneyFields(priorMoney)}
  </fieldset>`;
}
function toggleProgressBatch(form,checkbox) {
  const kind=checkbox.value;
  if(!Object.hasOwn(deliveryActualKinds,kind)) return;
  const card=form.querySelector('#progress-batch-'+kind);
  if(!card) return;
  card.hidden=card.disabled=!checkbox.checked;
  checkbox.setAttribute('aria-expanded',String(checkbox.checked));
}

function progressForm(p,openReceipts=false) {
  const pendingNodes=closed(p)?[]:pending(p);
  const notes=p.progressNotes??{};
  const showContracts=!closed(p)&&canEnterDomestic(p);
  const signed=nodeRecorded(p,'signed');
  showEditor('推进项目节点',p.name,`<form id="progress" data-id="${escape(p.id)}">
    <div class="fieldset"><h3>${closed(p)?'补录交付记录':'新达成节点'}</h3>
    ${closed(p)?'':`<p>建议先办 ${escape(nextStep(p))}。勾选节点后，请填写实际完成月份，并在下方填写所需内容。分批实绩按批次或款项填写。</p>`}
    <div class="form-grid progress-node-list">${deliveryTimelineOrder.map(key=>{
      const kind=progressBatchKind[key];
      if(kind) {
        if(optionalExecutionNodes.includes(key)&&inactiveNode(p,key)) return '';
        return `<label class="check"><input type="checkbox" name="batchNode" value="${kind}"
          aria-controls="progress-batch-${kind}" aria-expanded="false">${key==='receipts'?'收汇':escape(nodeNames[key])}</label>`;
      }
      return pendingNodes.includes(key)?progressNodeField(p,key):'';
    }).join('')}</div></div>
    ${deliveryTimelineOrder.map(key=>{
      const kind=progressBatchKind[key];
      if(kind) return deliveryPlanFields(p,kind,{hidden:true,actual:true,progress:true,pendingNodes,
        requiresSigning:!signed});
      if(key==='signed') return '<div id="progress-contract"></div>';
      if(key==='effective') return pendingNodes.includes(key)?effectivenessDetails(p):'';
      if(key==='deliveryTeam') return hasProjectTeams(p.level)?'<div data-team-panel="deliveryTeam"></div>':'';
      if(key==='budget') return `<div data-lifecycle="budget"></div><div id="progress-execution-plan"></div><fieldset id="progress-subcontracts"${showContracts?'':' hidden disabled'}>${showContracts?contractSections(p):''}</fieldset>`;
      if(!pendingNodes.includes(key)||!lifecycleReview(p,key)) return '';
      return `<div data-lifecycle="${key}"></div>${key==='approved'?'<div id="progress-plan"></div>':''}`;
    }).join('')}
    ${closed(p)?'':`<div class="fieldset"><h3>跟进事项</h3><p>计划调整请到项目详情的「项目里程碑计划」。</p><div class="form-grid">
    ${field('风险等级',select('risk',['低','中','高'],notes.risk??'低'),true)}
    ${field('当前卡点及原因',textArea('blocker',notes.blocker))}${field('特殊事项或需协调事项上报',textArea('issue',reportedIssue(notes)))}
    </div></div>`}
    ${dialogFooter('保存项目进展')}</form>`,()=>details(p));
  if(showContracts) refreshSettlementChoices(p,dialog.querySelector('#progress'));
  if(openReceipts) {
    const form=dialog.querySelector('#progress');
    const checkbox=form.querySelector('[name="batchNode"][value="receipts"]');
    if(checkbox) {
      checkbox.checked=true;
      toggleProgressBatch(form,checkbox);
    }
  }
  rememberEditor();
}

document.addEventListener('click',event=>{
  const button=event.target.closest('[data-action]');
  if (!button) return;
  const p=projects.find(item=>item.id===button.dataset.id);
  switch(button.dataset.action){
    case 'pick-date': {
      const field=button.closest('[data-date-field]');
      const value=field.querySelector('input[type="text"]').value;
      const calendar=field.querySelector('[data-calendar]');
      calendar.value=isDate(value)?value:'';
      try {
        calendar.showPicker();
      } catch {
        calendar.dataset.calendar='fallback';
        calendar.focus();
      }
      break;
    }
    case 'operating-metric':
    case 'operating-currency': {
      if(activePage!=='overview') break;
      const selected=button.dataset.id;
      if(button.dataset.action==='operating-metric') {
        if(!Object.hasOwn(operatingMetrics,selected)||selected===operatingMetric) break;
        operatingMetric=selected;
        operatingCurrency='';
      } else {
        if(operatingMetric==='signed'||!currencies.includes(selected)||selected===operatingCurrency) break;
        operatingCurrency=selected;
      }
      render();
      main.querySelector(`[data-action="${button.dataset.action}"][data-id="${selected}"]`)?.focus({preventScroll:true});
      break;
    }
    case 'signing-department':
    case 'signing-business-category': {
      const index=Number(button.dataset.id);
      const byDepartment=button.dataset.action==='signing-department';
      const selected=(byDepartment?signingDepartmentOptions:signingCategoryOptions)[index];
      if(activePage!=='overview'||selected===undefined||selected===(byDepartment?signingDepartment:signingBusinessCategory)) break;
      if(byDepartment) signingDepartment=selected;
      else signingBusinessCategory=selected;
      render();
      main.querySelector(`[data-action="${button.dataset.action}"][data-id="${index}"]`)?.focus({preventScroll:true});
      break;
    }
    case 'export-projects': return exportProjects(button);
    case 'ledger-sort': {
      const key=button.dataset.id;
      if(!Object.hasOwn(projectColumns,key)) break;
      const ascending=projectSort.key===key?projectSort.direction==='descending':key!=='amount'&&key!=='filed';
      projectSort={key,direction:ascending?'ascending':'descending'};
      render();
      main.querySelector(`[data-action="ledger-sort"][data-id="${key}"]`)?.focus();
      break;
    }
    case 'new': newForm(); break;
    case 'cancel': cancelDialog(); break;
    case 'detail': if(p) details(p); break;
    case 'rollback-progress': {
      const key=p&&rollbackNode(p);
      if(key) rollbackForm(p,key);
      break;
    }
    case 'approval-amount': if(p&&canUpdateApprovalAmount(p)) approvalAmountForm(p); break;
    case 'shipment-edit':
    case 'acceptance-factory':
    case 'acceptance-provisional':
    case 'acceptance-finalAcceptance': {
      const kind=button.dataset.action==='shipment-edit'?'shipments':button.dataset.action.slice('acceptance-'.length);
      if(p&&canEditDeliveryStage(p,kind)) deliveryStageEditor(p,kind);
      break;
    }
    case 'training-edit': if(p&&canEditTraining(p)) trainingEditor(p); break;
    case 'delete-project':
      if (!p) break;
      showEditor('删除项目',p.name,`<p>删除后，该项目及其节点、计划、跟进事项和分包记录将从当前浏览器移除，无法恢复。</p>
        <div class="dialog-actions">${cancelButton()}${action('确认删除','confirm-delete-project',p.id,'danger')}</div>`,()=>details(p));
      dialogContent.querySelector('[data-action="cancel"]').focus();
      break;
    case 'confirm-delete-project':
      if (p && commit(projects.filter(item=>item.id!==p.id))) {
        dialog.close();
        location.hash='projects';
        render();
        notify('项目已删除。');
      }
      break;
    case 'edit': if(p) p.history?historyManual(p):newForm(p); break;
    case 'history': historyPicker(); break;
    case 'history-manual': historyManual(null,button.dataset.id); break;
    case 'mark-work-finished':
    case 'resume-work': {
      if(!p||closed(p)) break;
      const workState=button.dataset.action==='mark-work-finished'?'finished':'running';
      const updated={...p,workState};
      if(commit(projects.map(item=>item.id===p.id?updated:item))) {
        refreshProject(updated.id);notify(workState==='finished'?'已标记履约工作完成。项目仍在执行中。':'已恢复履约工作跟踪。');
      }
      break;
    }
    case 'history-xlsx': historyUpload(); break;
    case 'history-confirm': {
      if(!stagedHistory) break;
      const {accepted}=preflightHistory(stagedHistory.rows,projects);
      if(accepted.map(p=>p.id).join()!==stagedHistory.eligible) {
        historyPreview(stagedHistory.rows);
        stagedHistory.eligible=accepted.map(p=>p.id).join();
        notify('台账已变化，请重新核对预检结果。',true);
        break;
      }
      if(accepted.length&&commit([...projects,...accepted])) {
        stagedHistory=undefined;dialog.close();location.hash='projects';render();
        notify('已批量导入 '+accepted.length+' 个项目。');
      }
      break;
    }
    case 'salesTeam-edit':
      if(p&&!closed(p)&&defaultTeam(p,'salesTeam').status==='established') teamEditor(p,'salesTeam');
      break;
    case 'deliveryTeam-edit': case 'deliveryTeam-skip': {
      const [key,mode]=button.dataset.action.split('-');
      if(p&&hasProjectTeams(p.level)) teamEditor(p,key,mode==='skip');
      break;
    }
    case 'front-plan-edit':
      if(p&&(p.history||p.level==='小额纯贸易'||nodeRecorded(p,'approved'))) milestonePlanEditor(p,true);
      break;
    case 'delivery-plan-edit':
      if(p&&canEditDeliveryActuals(p)) milestonePlanEditor(p);
      break;
    case 'add-receipt-allocation': {
      const row=button.closest('[data-receipt-id]');
      const p=projects.find(item=>item.id===button.form.dataset.id);
      const currency=row.querySelector('[name$="-currency"]').value;
      const plans=currentReceiptPlans(button.form,p).filter(plan=>!currency||!plan.currency||plan.currency===currency);
      row.querySelector('[data-receipt-allocations]').insertAdjacentHTML('beforeend',
        receiptAllocationFields(row.dataset.receiptId,plans));
      break;
    }
    case 'remove-receipt-allocation':
      button.closest('.receipt-allocation').remove();
      break;
    case 'convert-receipt': {
      const section=button.closest('[data-delivery-plan]');
      const row=button.closest('[data-receipt-id]');
      const actual=section.hasAttribute('data-actual-batches');
      const p=projects.find(item=>item.id===button.form.dataset.id);
      const value=readDeliveryPlans(new FormData(button.form),actual).receipts.find(item=>item.id===row.dataset.receiptId);
      const plans=actual?currentReceiptPlans(button.form,p):[];
      const plan=plans.find(item=>item.id===value.planId);
      const allocations=plan&&plan.currency===value.currency&&Number(value.amount)>0?
        [{planId:plan.id,amount:value.amount}]:[];
      row.outerHTML=deliveryPlanRow('receipts',{...value,managed:true,ratio:'',planId:'',allocations},actual,plans);
      break;
    }
    case 'add-planned-actual':
    case 'add-delivery-plan':
    case 'remove-delivery-plan': {
      const section=button.closest('[data-delivery-plan]');
      const kind=section.dataset.deliveryPlan;
      const actual=section.hasAttribute('data-actual-batches');
      if(button.dataset.action!=='remove-delivery-plan') {
        const target=section.querySelector('[data-delivery-rows]');
        let row={};
        if(button.dataset.action==='add-planned-actual') {
          const picker=section.querySelector('[data-plan-source]');
          const source=projects.find(item=>item.id===button.form.dataset.id);
          const plan=deliveryPlanRows(source,kind).find(entry=>entry.id===picker.value);
          if(!plan) {picker.focus();return;}
          const existing=[...target.querySelectorAll('input[name$="-planId"]')].find(input=>input.value===plan.id);
          if(existing) {existing.closest('.delivery-plan-row').querySelector('input[name$="-month"]').focus();return;}
          row={name:plan.name,ratio:plan.ratio,currency:plan.currency,planId:plan.id,venue:plan.venue};
          picker.value='';
        }
        if(kind==='receipts') row.id=crypto.randomUUID();
        target.insertAdjacentHTML('beforeend',deliveryPlanRow(kind,row,actual));
        target.lastElementChild.querySelector('input[type=text]').focus();
      } else button.closest('.delivery-plan-row').remove();
      if(kind==='receipts') refreshReceiptAllocationMenus(button.form??section.closest('form'));
      break;
    }
    case 'add-member': {
      const editor=button.closest('.member-editor');
      editor.querySelector('[data-member-list]').insertAdjacentHTML('beforeend',memberRow(undefined,editor.dataset.rosterKey));
      break;
    }
    case 'remove-member': {
      const row=button.closest('.member-row');
      if (row.parentElement.children.length>1) row.remove();
      else row.querySelectorAll('input').forEach(field=>{field.value='';});
      break;
    }
    case 'correct-contract':
    case 'correct-settlement':
      if(p) subcontractCorrectionEditor(p,button.dataset.contractId,button.dataset.action==='correct-settlement');
      break;
    case 'contract-detail': if(p) manageContracts(p); break;
    case 'settlement-detail': if(p) manageContracts(p,'settlement',button.dataset.contractId); break;
    case 'add-contract':
    case 'add-same-vendor': {
      const form=button.form;
      const project=projects.find(item=>item.id===form.dataset.id)??{};
      const row=button.closest('.contract-draft');
      const vendor=row?contractVendor(row):'';
      const next=appendContract(form,project,'',vendor);
      next.querySelector(vendor?'[name=title]':'[name=vendorSelect]').focus();
      break;
    }
    case 'pick-settlement': {
      const form=button.form;
      const project=projects.find(item=>item.id===form.dataset.id)??{};
      const contract=contractChoices(project,form).find(item=>item.id===button.dataset.contractId);
      const reported=form.elements['actual-settlement']?.value.trim();
      if(contract) openSettlement(form,project,contract,isMonth(reported)?reported:form.id==='progress'?'':nowMonth());
      break;
    }
    case 'remove-contract':
    case 'remove-settlement': {
      const form=button.form;
      button.closest(button.dataset.action==='remove-contract'?'.contract-draft':'.settlement-draft').remove();
      refreshSettlementChoices(projects.find(item=>item.id===form.dataset.id)??{},form);
      break;
    }
    case 'progress':
    case 'progress-receipts':
      if(p&&(!closed(p)||canEditDeliveryActuals(p))) progressForm(p,button.dataset.action==='progress-receipts');
      break;
    case 'demo':
      if (!projects.some(item=>item.sample) && commit([...projects,demoProject(crypto.randomUUID())])) { render(); notify('已载入一个演示项目。'); }
      break;
    case 'remove-demo':
      showEditor('移除演示项目','会一并移除该演示项目的计划和节点记录。',`<div class="dialog-actions">${cancelButton()}${action('确认移除','confirm-demo-removal','','primary')}</div>`);
      break;
    case 'confirm-demo-removal':
      if(commit(projects.filter(item=>!item.sample))) { dialog.close(); render(); notify('演示项目已移除。'); }
      break;
    case 'matrix-comparison': if(p) matrixComparison(p); break;
    case 'matrix-today': matrixMonth=nowMonth(); render(); break;
    case 'matrix-clear': clearMatrixFilters(); if(matrixProjectId) location.hash='matrix'; render(); break;
  }
});

function formatMoneyControl(control,round=false,deleted=false) {
  const raw=control.value;
  const plain=ungroupMoney(raw);
  if(deleted&&/^\.0{0,2}$/.test(plain)) {
    control.value='';
    control.setCustomValidity('');
    return;
  }
  if(!plain) {
    control.setCustomValidity(raw.trim()?'请输入有效金额。':'');
    if(!raw.trim()) control.value='';
    return;
  }
  const valid=/^(?:-?\d+(?:\.\d*)?|-?\.\d*|-)$/.test(plain);
  const value=Number(plain);
  if(!valid||(round&&!Number.isFinite(value))) {
    control.setCustomValidity('请输入有效金额。');
    return;
  }

  const min=Number(control.dataset.minAmount??0);
  control.setCustomValidity(!Number.isFinite(value)?'请输入有效金额。':
    value<min?`金额不得小于 ${fixedMoney.format(min)}。`:'');
  if(plain==='-') return;
  const position=control.selectionStart??raw.length;
  const prefix=ungroupMoney(raw.slice(0,position));
  const [integer,fraction='']=plain.split('.');
  const formatted=round?fixedMoney.format(value):
    (integer.startsWith('-')?'-':'')+
    (integer.replace(/^-/,'').replace(/^0+(?=\d)/,'')||'0').replace(/\B(?=(\d{3})+(?!\d))/g,',')+
    '.'+fraction.slice(0,2).padEnd(2,'0');
  if(raw===formatted) return;
  control.value=formatted;
  if(round) return;

  const dot=formatted.indexOf('.');
  if(prefix.includes('.')) {
    const cursor=dot+1+Math.min(prefix.split('.')[1].length,2);
    control.setSelectionRange(cursor,cursor);
    return;
  }
  const followingDigits=raw.slice(position,raw.includes('.')?raw.indexOf('.'):raw.length).replace(/\D/g,'').length;
  let cursor=dot;
  let digits=followingDigits;
  while(cursor>0&&digits>0) {
    cursor--;
    if(/\d/.test(formatted[cursor])) digits--;
  }
  control.setSelectionRange(cursor,cursor);
}
document.addEventListener('beforeinput',event=>{
  const control=event.target;
  if(control.dataset?.money===undefined||event.isComposing||control.selectionStart!==control.selectionEnd) return;
  const cursor=control.selectionStart;
  const dot=control.value.indexOf('.');
  let next=cursor;
  if(event.data==='.'&&dot>=0) next=dot+1;
  else if(event.inputType==='deleteContentBackward'&&/[,.]/.test(control.value[cursor-1]??'')) next=cursor-1;
  else if(event.inputType==='deleteContentForward'&&/[,.]/.test(control.value[cursor]??'')) next=cursor+1;
  else return;
  event.preventDefault();
  control.setSelectionRange(next,next);
});
document.addEventListener('input',event=>{
  if(event.target.dataset?.money!==undefined&&!event.isComposing) {
    const type=event.inputType??'';
    formatMoneyControl(event.target,type==='insertFromPaste'||type==='insertFromDrop',type.startsWith('delete'));
  }
});
document.addEventListener('focusout',event=>{
  if(event.target.dataset?.money!==undefined) formatMoneyControl(event.target,true);
});

dialog.addEventListener('input',event=>{
  if(['receipts-ratio','receipts-basisAmount','receipts-basisLabel'].includes(event.target.name))
    updateReceiptAmount(event.target.closest('[data-receipt-id]'));
});
dialog.addEventListener('change',event=>{
  const inputElement=event.target;
  const form=inputElement.form;
  if (!form) return;
  if(inputElement.name==='plan-factory-applicability') {
    const factory=inputElement.closest('[data-execution-plan]')?.querySelector('[data-delivery-plan="factory"]');
    if(factory) factory.hidden=factory.disabled=inputElement.value==='notApplicable';
    if(form.id==='history-manual') syncHistoryPlans(form,projects.find(item=>item.id===form.dataset.id));
  }
  if(inputElement.name?.startsWith('receipts-')||inputElement.name==='actual-batch-receipts-currency') refreshReceiptAllocationMenus(form);
  if(inputElement.dataset?.calendar!==undefined) {
    const date=inputElement.closest('[data-date-field]').querySelector('input[type="text"]');
    date.value=inputElement.value;
    if(inputElement.dataset.calendar==='fallback') {
      inputElement.dataset.calendar='';
      date.focus();
    }
    return;
  }
  if (form.id==='new-project' && inputElement.name==='level') {
    const data=new FormData(form);
    const plan=form.querySelector('#entry-plan');
    plan.innerHTML=inputElement.value==='小额纯贸易'?planFields({plan:extractPlan(data)}):'';
  }
  if(form.id==='history-upload'&&inputElement.name==='workbook') {
    stagedHistory=undefined;
    dialog.querySelector('#history-preview').textContent='';
  }
  const formProject=projects.find(item=>item.id===form.dataset.id)??{};
  const signedUsdField=inputElement.name==='contractCurrency'?'contractUsd':
    form.id==='history-manual'&&inputElement.name==='currency'?'usd':'';
  const signedUsd=signedUsdField&&form.elements[signedUsdField];
  if(signedUsd) signedUsd.required=Boolean(inputElement.value&&inputElement.value!=='美元');
  if(inputElement.name==='approvalCurrency'||inputElement.name==='approvalTender') {
    const currency=inputElement.name==='approvalCurrency';
    const group=form.querySelector(currency?'[data-approval-usd]':'[data-approval-deadline]');
    const show=currency?Boolean(inputElement.value&&inputElement.value!=='美元'):inputElement.value==='是';
    group.hidden=group.disabled=!show;
  }
  if(['approvalLevel','approvalTeam'].includes(inputElement.name)) {
    const major=form.elements.approvalLevel.value==='重点项目';
    const choice=form.elements.approvalTeam.value;
    for(const [selector,visible] of [
      ['[data-approval-team-choice]',major],['[data-approval-roster]',major&&choice==='established'],
      ['[data-approval-no-team]',major&&choice==='skipped'],['[data-approval-marketing]',!major]
    ]) {
      const group=form.querySelector(selector);
      group.hidden=group.disabled=!visible;
    }
    form.querySelector('[data-approval-route]').textContent=lifecycleReview({...formProject,level:form.elements.approvalLevel.value},'approved').hint;
  }
  if(form.id==='history-manual') {
    if(['kind','level','furthest','beforeTermination',...teamKeys.map(key=>'skip-'+key)].includes(inputElement.name)) {
      syncHistoryReachedForm(form,inputElement.name==='level');
    }
    if(['kind','level','furthest','beforeTermination','executionKnown','actual-deliveryTeam','skip-deliveryTeam',...historyDeliveryOrder.map(key=>'actual-'+key),
        ...optionalExecutionNodes.map(key=>'optional-'+key)].includes(inputElement.name)) syncHistoryPlans(form,formProject);
    if(['level','furthest','beforeTermination','actual-settlement'].includes(inputElement.name)) {
      syncHistoryContractForm(form,formProject);
    }
  }
  if (inputElement.name==='vendorSelect') {
    const field=inputElement.closest('.contract-draft').querySelector('[data-vendor-input]');
    field.hidden=Boolean(inputElement.value);
    field.querySelector('input').disabled=field.hidden;
  }
  if(inputElement.name==='settlementMode') {
    const wrapper=inputElement.closest('.contract-draft').querySelector('[data-exemption]');
    wrapper.hidden=inputElement.value!=='exempt';
    const field=wrapper.querySelector('input');
    field.required=!wrapper.hidden;
    field.disabled=wrapper.hidden;
  }
  if(inputElement.closest('.contract-draft')) refreshSettlementChoices(formProject,form);
  if (form.id==='progress'&&inputElement.name==='node') {
    const p=projects.find(item=>item.id===form.dataset.id);
    const completion=form.querySelector('[data-completion="'+inputElement.value+'"]');
    if(completion) {
      completion.hidden=!inputElement.checked;
      const monthInput=completion.querySelector('input');
      monthInput.disabled=!inputElement.checked;
      monthInput.required=inputElement.checked;
    }
    const key=inputElement.value;
    if(key==='effective') {
      const card=form.querySelector('#progress-effective');
      if(card) card.hidden=card.disabled=!inputElement.checked;
    }
    const lifecyclePanel=form.querySelector('[data-lifecycle="'+key+'"]');
    if(lifecyclePanel) lifecyclePanel.innerHTML=inputElement.checked?lifecycleFields(p,key):'';
    const teamPanel=form.querySelector('[data-team-panel="'+key+'"]');
    if (teamPanel) {
      const activeSales=form.querySelector('[data-approval-roster]:not([disabled]) .member-editor');
      const currentSales=activeSales?getRoster(activeSales).filter(member=>member.name&&member.role):null;
      const recorded=p.teams?.[key]?.members;
      const inherited=key==='deliveryTeam'?(currentSales??defaultTeam(p,'salesTeam').members??[]):[];
      const members=recorded?.length?recorded:inherited;
      teamPanel.innerHTML=inputElement.checked?`<section class="fieldset"><h3>${nodeNames[key]} · 成员名单</h3>
        ${!recorded?.length&&inherited.length?'<p>已带入推销组成员，可以直接增减。</p>':''}${rosterFields(members)}</section>`:'';
    }
    if(key==='forecast'&&inputElement.checked) refreshForecastContracts(p,form);
    if(key==='budget') {
      const executionPlan=form.querySelector('#progress-execution-plan');
      if(executionPlan) executionPlan.innerHTML=inputElement.checked?executionPlanFields(p,{approval:!p.history}):'';
      const section=form.querySelector('#progress-subcontracts');
      const visible=canEnterDomestic(p)||inputElement.checked;
      section.hidden=section.disabled=!visible;
      if(visible&&!section.firstElementChild) section.innerHTML=contractSections(p);
      refreshSettlementChoices(p,form);
    }
    if(key==='settlement'&&inputElement.checked) refreshSettlementChoices(p,form);
    const plan=form.querySelector('#progress-plan');
    if(inputElement.value==='approved') plan.innerHTML=inputElement.checked?planFields(p,true):'';
    const contract=form.querySelector('#progress-contract');
    if(inputElement.value==='signed') {
      const previous=p.nodeRollbacks?.findLast(row=>row.key==='signed')?.contract;
      contract.innerHTML=inputElement.checked?contractFields(previous,true):'';
    }

  }
  if(form.id==='progress'&&inputElement.name==='batchNode') toggleProgressBatch(form,inputElement);

});

const extractPlan=data=>Object.fromEntries([...data].filter(([key])=>key.startsWith('plan-')).map(([key,value])=>[key.slice(5),value]));
function errors(form,issues) { form.querySelector('.validation').textContent=issues.join(' '); }
const val=(data,key)=>String(data.get(key)??'').trim();
const moneyValue=(data,key)=>ungroupMoney(val(data,key));
function readContract(data) {
  const amount=moneyValue(data,'contractAmount'),currency=val(data,'contractCurrency'),usd=moneyValue(data,'contractUsd');
  if(!amount&&!currency&&!usd) return null;
  return {amount:amount?Number(amount):NaN,currency,usd:usd&&currency!=='美元'?Number(usd):null};
}

function completedNodeDraft(data,stored,key) {
  const review=getReviews(data,stored,[key])[key];
  const hasApprovalMoney=Boolean(val(data,'approvalAmount')||val(data,'approvalCurrency')||val(data,'approvalUsd'));
  if(key==='approved'&&review) {
    if(!hasApprovalMoney) for(const name of ['expectedAmount','expectedCurrency','expectedAmountUsd']) delete review[name];
    if(review.tender===null) delete review.tender;
    if(data.has('correctedApprovalMonth')) {
      review.amountApprovalMonth=val(data,'correctedApprovalMonth');
      review.amountApprovalReference=val(data,'correctedApprovalReference');
    }
  }
  return {month:val(data,'actual-'+key),
    ...(data.has('review-'+key+'-reference')?{review,hasApprovalMoney}:{}),
    ...(key==='signed'&&data.has('contractAmount')?{contract:readContract(data)}:{}),
    ...(key==='effective'&&data.has('effectiveActualAmount')?{effectiveMoney:{
      amount:moneyValue(data,'effectiveActualAmount'),currency:val(data,'effectiveActualCurrency')}}:{}),
    ...(key==='approved'&&data.has('approvalTeamReason')?{teamReason:val(data,'approvalTeamReason')}:{})};
}

document.addEventListener('submit',async event=>{
  const form=event.target;
  event.preventDefault();
  const data=new FormData(form);
  if (form.id==='project-filter') {
    const filters=Object.fromEntries(projectFilterKeys.map(key=>[key,(['minUSD','maxUSD'].includes(key)?moneyValue:val)(data,key)]));
    if(filters.filed&&!isMonth(filters.filed)&&!/^20\d{2}$/.test(filters.filed)) {
      errors(form,['备案月份请输入 YYYY-MM 或 YYYY。']);return;
    }
    if(filters.minUSD&&filters.maxUSD&&Number(filters.minUSD)>Number(filters.maxUSD)) {
      errors(form,['最低签约金额不能高于最高签约金额。']);return;
    }
    projectFilter=filters;render();return;
  }
  if (form.id==='matrix-filter') {
    const month=val(data,'month');
    if(isMonth(month)) matrixMonth=month;
    matrixQuery=val(data,'query');
    matrixDepartment=val(data,'department');
    matrixOnlyDeviations=data.has('onlyDeviations');
    if(matrixProjectId&&(matrixQuery||matrixDepartment)) location.hash='matrix';
    render();
    return;
  }
  const stored=projects.find(p=>p.id===form.dataset.id);
  if(form.id==='rollback-progress') {
    if(!stored) {errors(form,['项目已不存在。']);return;}
    if(stored.nodes[form.dataset.node]!==form.dataset.completed) {
      errors(form,['节点完成月份已变化，请重新打开项目详情核对后退回。']);return;
    }
    const result=rollbackProgress(stored,form.dataset.node,val(data,'reason'));
    if(result.issues.length) {errors(form,result.issues);return;}
    if(commit(projects.map(p=>p.id===stored.id?result.project:p))) {
      refreshProject(stored.id);
      notify('节点已退回，可重新推进。');
    }
    return;
  }
  if(form.id==='approval-amount') {
    if(!stored) {errors(form,['项目已不存在。']);return;}
    const {expectedAmount:amount,expectedCurrency:currency,expectedAmountUsd:usd}=readApprovalMoney(data);
    const result=updateApprovalAmount(stored,{
      amount,currency,usd,month:val(data,'month'),reference:val(data,'reference')
    });
    if(result.issues.length) {errors(form,result.issues);return;}
    if(commit(projects.map(p=>p.id===stored.id?result.project:p))) {
      refreshProject(stored.id);
      notify('立项金额已保存。');
    }
    return;
  }
  if(form.id==='delivery-plan'||form.id==='front-plan') {
    const front=form.id==='front-plan';
    if(!stored||(front?!(stored.history||stored.level==='小额纯贸易'||nodeRecorded(stored,'approved')):
      !canEditDeliveryActuals(stored))) return;
    const result=front?updatePlanMonths(stored,readMilestoneMonths(data)):saveExecutionPlan(stored,data);
    if(front&&!stored.history&&Object.keys(readMilestoneMonths(data)).length) result.issues.push(...planErrors(stored,result.project.plan));
    if(result.issues.length) {errors(form,result.issues);return;}
    if(commit(projects.map(p=>p.id===stored.id?result.project:p))) {
      refreshProject(stored.id);
      notify((front?'前期计划':'执行计划')+'已保存。');
    }
    return;
  }
  if(form.id==='history-manual') {
    const result=validateHistorical(historyDraft(data,stored),projects);
    if(result.errors.length) {errors(form,result.errors.map(i=>i.field+'：'+i.message));return;}
    const {contracts,settlements}=formSubcontracts(form);
    const stage=historyContractStage(form);
    const subcontractResult=updateSubcontracts(result.project,stage.subcontracts?contracts:[],stage.settlement?settlements:[],nowMonth(),true);
    if(subcontractResult.issues.length) {errors(form,subcontractResult.issues);return;}
    const p=syncSubcontractSettlement({...result.project,subcontracts:subcontractResult.contracts});
    if(commit(stored?projects.map(item=>item.id===p.id?p:item):[...projects,p])) {
      location.hash='projects';refreshProject(p.id);
      notify((stored?'历史项目已更新。':'历史项目已录入。')+(historicalTransferPending(p)?' 营销关闭（转执行）待补录。':''));
    }
    return;
  }
  if(form.id==='history-upload') {
    stagedHistory=undefined;
    dialog.querySelector('#history-preview').textContent='';
    const submit=form.querySelector('[type=submit]');
    const picker=form.elements.workbook;
    submit.disabled=true;picker.disabled=true;errors(form,[]);
    try {
      const rows=await readHistoricalWorkbook(data.get('workbook'));
      if(form.isConnected&&dialog.open) {
        const {accepted}=historyPreview(rows);
        stagedHistory={rows,eligible:accepted.map(p=>p.id).join()};
      }
    } catch(error) {
      if(form.isConnected&&dialog.open) errors(form,[error.message||'读取失败，请重新保存为 .xlsx 后上传。']);
    } finally {submit.disabled=false;picker.disabled=false;}
    return;
  }
  if (['new-project','edit-project'].includes(form.id)) {
    const records=stored?Object.fromEntries(chain.filter(key=>data.has('actual-'+key))
      .map(key=>[key,completedNodeDraft(data,stored,key)])):{};
    const corrected=stored&&Object.keys(records).length?correctNodes(stored,records):{project:stored,issues:[]};
    if(corrected.issues.length) {errors(form,corrected.issues);return;}
    const initial=corrected.project??{id:crypto.randomUUID(),level:val(data,'level'),
      nodes:{filed:val(data,'filed')},plan:extractPlan(data),contract:null,sample:false};
    const p={...initial,name:val(data,'name'),department:val(data,'department'),country:val(data,'country'),
      owner:val(data,'owner'),manager:val(data,'manager'),oaReference:val(data,'oaReference'),
      businessCategory:data.has('businessCategory')?val(data,'businessCategory'):initial.businessCategory??''};
    const issues=projectErrors(p,projects,{checkPlan:!stored});
    if(stored&&nodeRecorded(stored,'signed')&&data.has('contractAmount')&&!records.signed) {
      const contract=readContract(data);
      if((contract||stored.contract)&&!validSignedContract(contract)) issues.push('请填写有效的实际签约金额及币种，非美元合同须填写约合美元金额。');
      else p.contract=contract;
    }
    if(stored) for(const key of editableProjectRosters(stored)) {
      const roster=readNamedRoster(data,key);
      if(!roster) continue;
      const record=key==='marketing'?p.reviews?.approved:defaultTeam(p,key);
      const previous=key==='marketing'?record?.marketingMembers:record.members;
      const members=roster.filter(member=>member.name||member.role);
      issues.push(...validateMemberRoster(members,Boolean(previous?.length))
        .map(issue=>historyRosterLabels[key]+'：'+issue));
      if(!members.length&&!previous) continue;
      if(key==='marketing') p.reviews={...p.reviews,approved:{...record,marketingMembers:members}};
      else p.teams={...p.teams,[key]:{...record,members}};
    }
    if(issues.length) {errors(form,issues);return;}
    if(commit(stored?projects.map(item=>item.id===p.id?p:item):[...projects,p])) {
      refreshProject(p.id); notify(stored?'项目信息已保存。':'项目已备案。');
    }
    return;
  }
  if (!stored) return;
  if(form.id==='correct-subcontract') {
    const {contracts,settlements}=formSubcontracts(form);
    const isSettlement=form.dataset.mode==='settlement';
    const contract=contracts[0];
    const settlement=settlements[0]?.settlement;
    const result=correctSubcontract(stored,form.dataset.contractId,
      isSettlement?settlement:contract&&{...contract,...(settlement?{settlement}:{})},isSettlement);
    if(result.issues.length) {errors(form,result.issues);return;}
    if(commit(projects.map(p=>p.id===stored.id?result.project:p))) {
      refreshProject(stored.id);
      notify('更正已保存。');
    }
    return;
  }
  if(form.id==='shipment-edit'||form.id==='acceptance-edit') {
    const shipment=form.id==='shipment-edit';
    const kind=shipment?'shipments':form.dataset.kind;
    const rows=readDeliveryPlans(data,true)[kind];
    if(!rows) return;
    const {project,issues}=updateDeliveryStage(stored,kind,val(data,shipment?'shipment-completion':'acceptance-completion'),rows);
    if(issues.length) {errors(form,issues);return;}
    if(commit(projects.map(item=>item.id===project.id?project:item))) {
      refreshProject(project.id);
      notify(nodeNames[batchDeliveryNodes[kind]]+'信息已保存。');
    }
    return;
  }
  if(form.id==='training-edit') {
    const {project,issues}=updateTraining(stored,{actual:val(data,'actual-training'),
      batches:readDeliveryPlans(data,true).training,status:val(data,'optional-training'),month:data.has('expected-training')?val(data,'expected-training'):effectiveProjectPlan(stored).training??''});
    if(issues.length) {errors(form,issues);return;}
    if(commit(projects.map(item=>item.id===project.id?project:item))) {
      refreshProject(project.id);
      notify('培训信息已保存。');
    }
    return;
  }
  if (form.id==='team-edit') {
    const key=form.dataset.team;
    if(key==='salesTeam'?(defaultTeam(stored,key).status!=='established'||closed(stored)):!hasProjectTeams(stored.level)) return;
    const team=defaultTeam(stored,key);
    const skip=form.dataset.skip==='true';
    const record=skip?{status:'skipped',reason:val(data,'reason')}:{...team,status:'established',members:getRoster(form)};
    const issues=validateTeam(stored,key,record);
    if (issues.length) {errors(form,issues);return;}
    let p={...stored,teams:{...stored.teams,[key]:record}};
    if (!skip && !nodeRecorded(stored,key)) {
      const result=applyProgress(stored,{[key]:val(data,'month')},{},null,nowMonth(),{teams:{[key]:record}});
      if(result.issues.length) {errors(form,result.issues);return;}
      p=result.project;
    }
    if (commit(projects.map(item=>item.id===p.id?p:item))) {
      refreshProject(p.id); notify('项目组信息已保存。');
    }
    return;
  }
  if (form.id==='manage-contracts') {
    if(!canEnterDomestic(stored)) {errors(form,['请先登记预算节点，再录入国内分包合同。']);return;}
    const {contracts,settlements}=formSubcontracts(form);
    if (!contracts.length&&!settlements.length) {errors(form,['请添加国内分包合同或竣工结算。']);return;}
    let p;
    if(closed(stored)) {
      const result=updateSubcontracts(stored,contracts,settlements,nowMonth(),true);
      if(result.issues.length) {errors(form,result.issues);return;}
      p=syncSubcontractSettlement({...stored,subcontracts:result.contracts});
    } else {
      const result=applyProgress(stored,{}, {},null,nowMonth(),{contracts,settlements});
      if(result.issues.length) {errors(form,result.issues);return;}
      p=result.project;
    }
    if (commit(projects.map(item=>item.id===p.id?p:item))) {
      refreshProject(p.id); notify('国内分包信息已保存。');
    }
    return;
  }
  if(form.id!=='progress') return;
  const selectedNodes=data.getAll('node');
  const changes=Object.fromEntries(selectedNodes.filter(key=>key!=='settlement').map(key=>[key,val(data,'completed-'+key)]));
  const batchDraft=readDeliveryPlans(data,true);
  const month=nowMonth();
  const budgetPlan='budget' in changes?saveExecutionPlan(stored,data,{required:!stored.history,checkAllocations:false}):null;
  const base=budgetPlan?.project??stored;
  const proposed={...base,nodes:{...stored.nodes,...changes}};
  const batches=validateDeliveryActuals(batchDraft,proposed,month);
  if(batches.issues.length) {errors(form,batches.issues);return;}
  const batchesChanged=Object.entries(batches.deliveryActuals).some(([kind,rows])=>
    JSON.stringify(rows)!==JSON.stringify(stored.deliveryActuals?.[kind]??[]));
  if(batchesChanged&&!canEditDeliveryActuals(proposed)) {
    errors(form,['请先登记对外合同签约，或勾选签约节点与本次实绩一并保存。']);return;
  }
  const withBatches=batchesChanged?{...base,deliveryActuals:{...base.deliveryActuals,...batches.deliveryActuals}}:base;
  const allocationIssues=receiptAllocationIssues(withBatches);
  if(allocationIssues.length) {errors(form,allocationIssues);return;}
  if(closed(stored)) {
    if(batchesChanged&&commit(projects.map(item=>item.id===stored.id?withBatches:item))) {
      refreshProject(stored.id);notify('实际交付进度已保存。');
    } else if(!batchesChanged) errors(form,['请先更新分批实际进度。']);
    return;
  }
  const next=val(data,'next');
  const nextPlanMonth=val(data,'nextPlanMonth');
  const priorNotes=stored.progressNotes??{};
  const notes={risk:val(data,'risk')||'低',blocker:val(data,'blocker'),issue:val(data,'issue').replace(/\r\n/g,'\n')};
  const notesChanged=notes.risk!==(priorNotes.risk??'低')||notes.blocker!==(priorNotes.blocker??'')||
    notes.issue!==reportedIssue(priorNotes).replace(/\r\n/g,'\n');
  const additions=form.querySelector('#progress-subcontracts').disabled?{contracts:[],settlements:[]}:formSubcontracts(form);
  if(selectedNodes.includes('settlement')&&!additions.settlements.length) {errors(form,['请选择本次办理结算的分包合同。']);return;}
  if(!Object.keys(changes).length&&!additions.contracts.length&&!additions.settlements.length&&!notesChanged&&!next&&!nextPlanMonth&&!batchesChanged) {
    errors(form,['请登记节点、分批实际进度、分包或结算，或更新计划和跟进事项。']);return;
  }
  if(!['低','中','高'].includes(notes.risk)) {errors(form,['请选择有效的风险等级。']);return;}
  const contract=readContract(data);
  if('effective' in changes&&(data.has('effectiveActualAmount')||data.has('effectiveActualCurrency'))) {
    additions.effectiveActualMoney={amount:moneyValue(data,'effectiveActualAmount'),currency:val(data,'effectiveActualCurrency')};
  }
  additions.teams=Object.fromEntries(teamKeys.filter(key=>key in changes).map(key=>[
    key,{status:'established',members:getRoster(form.querySelector('[data-team-panel="'+key+'"]'))}
  ]));
  if('approved' in changes) {
    additions.approvalLevel=val(data,'approvalLevel');
    if(additions.approvalLevel==='重点项目') {
      const status=val(data,'approvalTeam');
      additions.teams.salesTeam=status==='established'
        ?{status,members:getRoster(form.querySelector('[data-approval-roster]'))}
        :{status,reason:val(data,'approvalTeamReason')};
    } else if(additions.approvalLevel==='一般项目') {
      additions.marketingMembers=getRoster(form.querySelector('[data-approval-marketing]'));
    }
  }
  additions.reviews=getReviews(data,stored,Object.keys(changes));
  const result=applyProgress(withBatches,changes,extractPlan(data),contract,month,additions);
  if (result.issues.length) {errors(form,result.issues);return;}
  if(budgetPlan?.issues.length) {errors(form,budgetPlan.issues);return;}
  const p=result.project;
  if((next||nextPlanMonth)&&!nodeRecorded(p,'effective')) {
    errors(form,['生效前的下一步计划由里程碑自动带入。']);return;
  }
  if((next||nextPlanMonth)&&(!next||!isMonth(nextPlanMonth))) {
    errors(form,['更新计划时，请同时选择节点和计划完成月。']);return;
  }
  if(next&&!pending(p).includes(next)) {
    errors(form,['请选择保存后仍待完成的节点作为下一步计划。']);return;
  }
  if(hasBatchPlan(p,next)) {
    errors(form,['请在项目详情的「执行计划」中调整批次。']);return;
  }
  if(next) p.plan={...p.plan,[next]:nextPlanMonth};
  if(notesChanged) {
    const {coordinate,...savedNotes}=priorNotes;
    p.progressNotes={...savedNotes,...notes,updatedMonth:month};
  }
  if(commit(projects.map(item=>item.id===p.id?p:item))) {
    refreshProject(p.id);notify('项目进展已保存。');
  }
});

window.addEventListener('hashchange',()=>{render(); window.scrollTo(0,0);});
window.addEventListener('storage',event=>{
  if(event.key!==storageKey)return;
  try {
    const next=JSON.parse(event.newValue||'[]');
    if(Array.isArray(next)) {
      projects=next.map(normalizeProject);
      if(dialog.open&&!editorHasChanges()) dialog.close();
      render();
    }
  } catch { notify('另一个页面的保存记录暂时无法读取。',true); }
});
render();
installProjectBackup({getProjects:()=>projects,save:commit,refresh:render,notice:notify,confirmDiscard});
