import { hasText, isProject, mergeFields, normalizeBackupName, omitRetiredTracking } from './backup-data.mjs';
import { receiptAllocationIssues } from './model.mjs';

export function installProjectBackup({ getProjects, save, refresh, notice, confirmDiscard }) {
  const dialog = document.getElementById('offline-backup');
  const picker = document.getElementById('backup-file');
  const status = document.getElementById('backup-status');
  const mode = document.getElementById('backup-mode');
  let importedFile;
  const format = 'intl-project-desk-backup-v1';
  document.getElementById('open-offline-backup').addEventListener('click', () => {
    picker.value = '';
    mode.value = 'replace';
    importedFile = undefined;
    status.textContent = '';
    dialog.showModal();
  });
  const cancelBackup = () => {
    const file = picker.files?.[0];
    if (file && file !== importedFile) confirmDiscard(() => dialog.close());
    else dialog.close();
  };
  document.getElementById('close-offline-backup').addEventListener('click', cancelBackup);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    cancelBackup();
  });
  document.getElementById('export-backup').addEventListener('click', () => {
    const projects = getProjects().map(omitRetiredTracking);
    const backup = new Blob([JSON.stringify({ format, exportedAt: new Date().toISOString(), projects }, null, 2)], {
      type: 'application/json'
    });
    const url = URL.createObjectURL(backup);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'external-trial-project-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = '已下载 ' + projects.length + ' 个项目的备份。';
  });
  const importButton = document.getElementById('import-backup');
  importButton.addEventListener('click', async () => {
    const file = picker.files?.[0];
    if (!file) {
      status.textContent = '请先选择 JSON 备份文件。';
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      status.textContent = '备份超过 20 MB，无法读取。';
      return;
    }
    importButton.disabled = true;
    try {
      const parsed = JSON.parse((await file.text()).replace(/^\uFEFF/, ''), (key, value) => {
        if (['__proto__', 'constructor', 'prototype'].includes(key)) throw Error('unsupported field');
        return value;
      });
      if (!dialog.open || picker.files?.[0] !== file) return;
      const records = Array.isArray(parsed) ? parsed : parsed?.format === format ? parsed.projects : null;
      if (!Array.isArray(records) || !records.every((p) => isProject(p) && !receiptAllocationIssues(p).length)) {
        status.textContent = '此文件不是有效的项目备份。请核对是否复制了完整的台账数据。';
        return;
      }
      const current = getProjects();
      const resolution = [...current];
      const overwrite = mode.value !== 'add';
      const sameDepartment = (p, q) => p.department === q.department;
      const sameOA = (p, q) =>
        hasText(p.oaReference) &&
        hasText(q.oaReference) &&
        normalizeBackupName(p.oaReference) === normalizeBackupName(q.oaReference);
      const sameName = (p, q) => normalizeBackupName(p.name) === normalizeBackupName(q.name);
      const matches = (p, q) => p.id === q.id || (sameDepartment(p, q) && (sameOA(p, q) || sameName(p, q)));
      const entries = records
        .map(omitRetiredTracking)
        .map((row) => ({ row, targets: current.flatMap((p, index) => (matches(p, row) ? [index] : [])) }));
      const targetCounts = new Map();
      for (const { targets } of entries) {
        for (const index of targets) targetCounts.set(index, (targetCounts.get(index) ?? 0) + 1);
      }
      let added = 0,
        skipped = 0,
        conflicted = 0;
      const updated = [];
      for (const { row, targets } of entries) {
        if (targets.length > 1 || targets.some((index) => targetCounts.get(index) > 1)) {
          conflicted++;
          continue;
        }
        if (!targets.length) {
          if (resolution.some((p) => matches(p, row))) skipped++;
          else {
            resolution.push(row);
            added++;
          }
          continue;
        }
        const index = targets[0],
          existing = current[index];
        if (!overwrite) {
          skipped++;
          continue;
        }
        if (
          existing.id !== row.id &&
          hasText(existing.oaReference) &&
          hasText(row.oaReference) &&
          !sameOA(existing, row)
        ) {
          conflicted++;
          continue;
        }
        const contractIds = new Map();
        const replacement = { ...mergeFields(existing, row, '', contractIds), id: existing.id };
        if (receiptAllocationIssues(replacement).length) {
          conflicted++;
          continue;
        }
        if(contractIds.size&&replacement.external){
          replacement.external.links=Object.fromEntries(Object.entries(replacement.external.links).map(([id,value])=>[contractIds.get(id)||id,value]));
        }
        if (contractIds.size && Array.isArray(replacement.reviews?.forecast?.contractIds)) {
          replacement.reviews = {
            ...replacement.reviews,
            forecast: {
              ...replacement.reviews.forecast,
              contractIds: [
                ...new Set(replacement.reviews.forecast.contractIds.map((id) => contractIds.get(id) ?? id))
              ]
            }
          };
        }
        if (Array.isArray(replacement.history?.incomplete)) {
          replacement.history = {
            ...replacement.history,
            incomplete: replacement.history.incomplete.filter(
              (key) => !replacement.nodes[key] && key !== replacement.history.furthest
            )
          };
        }
        if (JSON.stringify(existing) === JSON.stringify(replacement)) {
          skipped++;
          continue;
        }
        resolution[index] = replacement;
        updated.push(
          existing.name + (existing.name !== row.name ? ' → ' + row.name : '') + '（' + existing.department + '）'
        );
      }
      const summary =
        '新增 ' +
        added +
        ' 个项目，更新 ' +
        updated.length +
        ' 个项目，跳过 ' +
        skipped +
        ' 个项目' +
        (conflicted ? '，另有 ' + conflicted + ' 个匹配冲突未处理' : '');
      if (!added && !updated.length) {
        status.textContent = summary + '。';
        return;
      }
      const details = updated.length
        ? '\n\n以下项目将用备份中的有效字段更新，空白字段保留本机原值：\n' +
          updated.map((name) => '• ' + name).join('\n') +
          '\n\n请确认已保存本机备份。'
        : '';
      if (!window.confirm(summary + '。' + details + '\n\n确认导入？')) return;
      if (save(resolution)) {
        importedFile = file;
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
