import {receiptAllocationIssues} from './model.mjs';

export function installProjectBackup({getProjects, save, refresh, notice, confirmDiscard}) {
  const dialog = document.getElementById('offline-backup');
  const picker = document.getElementById('backup-file');
  const status = document.getElementById('backup-status');
  const mode = document.getElementById('backup-mode');
  let importedFile;
  const format = 'intl-project-desk-backup-v1';
  const validMonth = value => /^20\d{2}-(0[1-9]|1[0-2])$/.test(value);
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  function itemKey(item,path) {
    if (!object(item)) return undefined;
    if(path==='subcontracts'&&hasText(item.vendor)&&hasText(item.title))
      return JSON.stringify([normalizeBackupName(item.vendor),normalizeBackupName(item.title)]);
    if(path==='deliveryPlan.receipts'&&item.managed) return undefined;
    if(path==='deliveryActuals.receipts'&&item.managed) return undefined;
    if(/^delivery(Plan|Actuals)\.(training|factory|shipments|receipts|provisional|finalAcceptance)$/.test(path)&&hasText(item.name)&&hasText(item.month))
      return JSON.stringify([normalizeBackupName(item.name),item.month,item.venue??'']);
    if(/\.(members|marketingMembers|baseline)$/.test(path)&&hasText(item.name)) return normalizeBackupName(item.name);
    return undefined;
  }
  function mergeFields(existing, incoming, path='', contractIds=new Map()) {
    if (existing===undefined) return incoming;
    if(path==='receiptPlanConfirmation') return incoming;
    if (incoming == null || (typeof incoming==='string'&&!incoming.trim())) return existing;
    if(path.endsWith('.allocations')) return incoming;
    if (Array.isArray(incoming)) {
      if (!Array.isArray(existing)) return incoming;
      const combined=[...existing];
      for (const item of incoming) {
        const key=itemKey(item,path);
        const index=combined.findIndex(other=>
          (object(item)&&object(other)&&hasText(item.id)&&item.id===other.id) ||
          (key!==undefined&&key===itemKey(other,path)) || JSON.stringify(item)===JSON.stringify(other));
        if(index<0) combined.push(item);
        else if(object(item)) {
          const prior=combined[index];
          if(path==='subcontracts'&&prior.id!==item.id) contractIds.set(item.id,prior.id);
          const receiptRow=path==='deliveryPlan.receipts'||path==='deliveryActuals.receipts';
          combined[index]=receiptRow&&(item.managed||prior.managed)?
            {...(item.managed?item:prior)}:mergeFields(prior,item,path,contractIds);
          if(hasText(prior.id)) combined[index].id=prior.id;
        }
      }
      return combined;
    }
    if (!object(incoming)) return incoming;
    const merged=object(existing)?{...existing}:{};
    for (const [key,value] of Object.entries(incoming)) {
      const next=mergeFields(merged[key],value,path?path+'.'+key:key,contractIds);
      if(next!==undefined) merged[key]=next;
    }
    // Currency conversions belong to the amount and currency used to calculate them.
    if (path==='contract'&&(merged.amount!==existing?.amount||merged.currency!==existing?.currency)&&incoming.usd==null) {
      merged.usd=null;
    }
    if ((path==='reviews.estimate'||path==='reviews.budget')&&(merged.contractAmount!==existing?.contractAmount||
      merged.contractCurrency!==existing?.contractCurrency)&&incoming.contractAmountUsd==null) {
      if(merged.contractCurrency==='美元') merged.contractAmountUsd=merged.contractAmount;
      else delete merged.contractAmountUsd;
    }
    return merged;
  }
  const knownDate = value => typeof value === 'string' && (validMonth(value) || /^20\d{2}$/.test(value));
  const hasText = value => typeof value === 'string' && value.trim().length > 0;
  function omitRetiredTracking(project) {
    const {acceptanceTracking,...active}=project;
    if(Array.isArray(active.nodeRollbacks)) active.nodeRollbacks=active.nodeRollbacks.map(entry=>{
      if(!object(entry)) return entry;
      const {acceptanceTracking,...record}=entry;
      return record;
    });
    return active;
  }
  const isDeliverySchedule = (data,actual) => object(data) &&
    ['training','factory','shipments','receipts','provisional','finalAcceptance'].every(kind=>data[kind]==null||
      (Array.isArray(data[kind])&&data[kind].every(row=>object(row)&&[row.id,row.name].every(hasText)&&
        (kind!=='training'||!row.venue||['在华培训','现场培训'].includes(row.venue))&&
        (actual?knownDate(row.month):validMonth(row.month)||(kind==='receipts'&&row.managed&&row.month===''))&&
        (kind!=='receipts'||((row.managed?(Number.isFinite(row.amount)&&row.amount>0&&
          ['美元','欧元','人民币'].includes(row.currency)&&(!actual||(validMonth(row.month)&&Array.isArray(row.allocations)&&
            row.allocations.every(split=>object(split)&&hasText(split.planId)&&Number.isFinite(split.amount)&&split.amount>0)))):
          (Number.isFinite(row.ratio)&&row.ratio>0&&row.ratio<=100))&&
          (row.amount==null||(Number.isFinite(row.amount)&&row.amount>0))&&
          (!row.currency||['美元','欧元','人民币'].includes(row.currency)))))));

  const isProject = p => object(p) && [p.id,p.name,p.department,p.country,p.level].every(hasText) &&
    object(p.nodes) && Object.values(p.nodes).every(knownDate) && object(p.plan) && Object.values(p.plan).every(validMonth) &&
    (p.progressNotes == null || (object(p.progressNotes) && validMonth(p.progressNotes.updatedMonth) &&
      ['低','中','高'].includes(p.progressNotes.risk) &&
      [p.progressNotes.blocker,p.progressNotes.issue].every(value => typeof value === 'string') &&
      [p.progressNotes.coordinate,p.progressNotes.amountNote].every(value => value===undefined||typeof value==='string'))) &&
    [p.effectivePlanMoney,p.effectiveActualMoney].every(money=>money==null||(object(money)&&Number.isFinite(money.amount)&&
      money.amount>0&&['美元','欧元','人民币'].includes(money.currency))) &&
    (p.receiptPlanChanges == null || (Array.isArray(p.receiptPlanChanges)&&p.receiptPlanChanges.every(entry=>
      object(entry)&&hasText(entry.id)&&validMonth(entry.month)&&hasText(entry.reason)&&
      [entry.before,entry.after].every(rows=>Array.isArray(rows)&&rows.every(row=>object(row)&&hasText(row.name)))))) &&
    (p.deliveryPlan == null || isDeliverySchedule(p.deliveryPlan,false)) &&
    (p.deliveryActuals == null || isDeliverySchedule(p.deliveryActuals,true)) &&
    (p.history == null || object(p.history)) && (p.reviews == null || object(p.reviews)) &&
    (p.subcontracts == null || (Array.isArray(p.subcontracts) && p.subcontracts.every(c =>
      object(c) && [c.id,c.vendor,c.title,c.currency].every(hasText) && validMonth(c.month) &&
      (c.settlement == null || (object(c.settlement) && validMonth(c.settlement.month))))));

  document.getElementById('open-offline-backup').addEventListener('click', () => {
    picker.value = '';
    mode.value = 'replace';
    importedFile=undefined;
    status.textContent = '';
    dialog.showModal();
  });
  const cancelBackup=()=>{
    const file=picker.files?.[0];
    if(file&&file!==importedFile) confirmDiscard(()=>dialog.close());
    else dialog.close();
  };
  document.getElementById('close-offline-backup').addEventListener('click',cancelBackup);
  dialog.addEventListener('cancel',event=>{
    event.preventDefault();
    cancelBackup();
  });
  document.getElementById('export-backup').addEventListener('click', () => {
    const projects = getProjects().map(omitRetiredTracking);
    const backup = new Blob([JSON.stringify({format,exportedAt:new Date().toISOString(),projects}, null, 2)],
      {type:'application/json'});
    const url = URL.createObjectURL(backup);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'project-backup-' + new Date().toISOString().slice(0,10) + '.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = '已下载 ' + projects.length + ' 个项目的备份。';
  });
  const importButton = document.getElementById('import-backup');
  importButton.addEventListener('click', async () => {
    const file = picker.files?.[0];
    if (!file) {status.textContent = '请先选择 JSON 备份文件。'; return;}
    if (file.size > 20 * 1024 * 1024) {status.textContent = '备份超过 20 MB，无法读取。'; return;}
    importButton.disabled = true;
    try {
      const parsed = JSON.parse((await file.text()).replace(/^\uFEFF/, ''), (key,value) => {
        if (['__proto__','constructor','prototype'].includes(key)) throw Error('unsupported field');
        return value;
      });
      if(!dialog.open||picker.files?.[0]!==file) return;
      const records = Array.isArray(parsed) ? parsed : parsed?.format === format ? parsed.projects : null;
      if (!Array.isArray(records) || !records.every(p=>isProject(p)&&!receiptAllocationIssues(p).length)) {
        status.textContent = '此文件不是有效的项目备份。请核对是否复制了完整的台账数据。'; return;
      }
      const current = getProjects();
      const resolution = [...current];
      const overwrite = mode.value !== 'add';
      const sameDepartment = (p,q) => p.department === q.department;
      const sameOA = (p,q) => hasText(p.oaReference) && hasText(q.oaReference) &&
        normalizeBackupName(p.oaReference) === normalizeBackupName(q.oaReference);
      const sameName = (p,q) => normalizeBackupName(p.name) === normalizeBackupName(q.name);
      const matches = (p,q) => p.id === q.id || sameDepartment(p,q) && (sameOA(p,q) || sameName(p,q));
      const entries = records.map(omitRetiredTracking).map(row => ({row,targets:current.flatMap((p,index)=>matches(p,row)?[index]:[])}));
      const targetCounts = new Map();
      for (const {targets} of entries) {
        for (const index of targets) targetCounts.set(index,(targetCounts.get(index)??0)+1);
      }
      let added=0, skipped=0, conflicted=0;
      const updated=[];
      for (const {row,targets} of entries) {
        if (targets.length>1 || targets.some(index=>targetCounts.get(index)>1)) {
          conflicted++;
          continue;
        }
        if (!targets.length) {
          if (resolution.some(p=>matches(p,row))) skipped++;
          else {resolution.push(row);added++;}
          continue;
        }
        const index=targets[0], existing=current[index];
        if (!overwrite) {skipped++;continue;}
        if (existing.id!==row.id && hasText(existing.oaReference) && hasText(row.oaReference) && !sameOA(existing,row)) {
          conflicted++;
          continue;
        }
        const contractIds=new Map();
        const replacement={...mergeFields(existing,row,'',contractIds),id:existing.id};
        if(receiptAllocationIssues(replacement).length) {
          conflicted++;
          continue;
        }
        if(contractIds.size&&Array.isArray(replacement.reviews?.forecast?.contractIds)) {
          replacement.reviews={...replacement.reviews,forecast:{...replacement.reviews.forecast,
            contractIds:[...new Set(replacement.reviews.forecast.contractIds.map(id=>contractIds.get(id)??id))]}};
        }
        if(Array.isArray(replacement.history?.incomplete)) {
          replacement.history={...replacement.history,incomplete:replacement.history.incomplete.filter(
            key=>!replacement.nodes[key]&&key!==replacement.history.furthest)};
        }
        if (JSON.stringify(existing)===JSON.stringify(replacement)) {skipped++;continue;}
        resolution[index]=replacement;
        updated.push(existing.name+(existing.name!==row.name?' → '+row.name:'')+'（'+existing.department+'）');
      }
      const summary='新增 '+added+' 个项目，更新 '+updated.length+' 个项目，跳过 '+skipped+' 个项目'+
        (conflicted?'，另有 '+conflicted+' 个匹配冲突未处理':'');
      if (!added&&!updated.length) {status.textContent=summary+'。';return;}
      const details=updated.length?'\n\n以下项目将用备份中的有效字段更新，空白字段保留本机原值：\n'+
        updated.map(name=>'• '+name).join('\n')+'\n\n请确认已保存本机备份。':'';
      if (!window.confirm(summary+'。'+details+'\n\n确认导入？')) return;
      if (save(resolution)) {
        importedFile=file;
        refresh();
        notice('备份已导入。' + summary + '。');
        status.textContent = '导入完成。' + summary + '。';
      } else status.textContent = '浏览器无法保存。请检查浏览器的存储设置后重试。';
    } catch {
      status.textContent = '无法读取此备份。请检查 JSON 文件是否完整。';
    } finally {
      importButton.disabled = false;
    }
  });
}
const normalizeBackupName = value => value.normalize('NFKC').replace(/\s+/g,'').toLowerCase();
