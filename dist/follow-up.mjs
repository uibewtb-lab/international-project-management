// 旧备注仅在首次合并前参与展示，清空后不得重新带回。
export function reportedIssue(notes) {
  return [notes?.issue, notes?.coordinate]
    .map((value) => String(value ?? '').trim())
    .filter(Boolean)
    .join('\n');
}

export function projectFollowUp(p) {
  const notes = p?.progressNotes ?? {};
  const legacy = p?.history ?? p?.intakeNotes;
  const combine = (...values) =>
    [...new Set(values.map((value) => String(value ?? '').trim()).filter(Boolean))].join('\n');
  return {
    ...notes,
    risk: notes.risk ?? '低',
    blocker: combine(notes.blocker, notes.mergedLegacyNotes ? null : legacy?.blocker),
    issue: combine(reportedIssue(notes), notes.mergedLegacyNotes ? null : legacy?.note)
  };
}
