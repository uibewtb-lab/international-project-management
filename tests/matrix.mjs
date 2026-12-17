import * as H from '../dist/history.mjs';
import * as M from '../dist/model.mjs';
import { decodeProjects, saveProjects } from '../dist/storage.mjs';
import assert from 'node:assert/strict';
import { reviewFields } from '../dist/lifecycle.mjs';
import { deliveryActualSummary } from '../dist/ui-delivery.mjs';

function checkEditors(p) {
  const html = deliveryActualSummary(p, true);
  const available = M.nodeRecorded(p, 'signed') && !M.nodeRecorded(p, 'terminate');
  for (const action of ['edit-receipts','shipment-edit','training-edit','acceptance-provisional','acceptance-finalAcceptance','acceptance-factory']) {
    const allowed = available && !(action === 'acceptance-factory' && M.inactiveNode(p, 'factoryAcceptance'));
    assert.equal(html.includes('data-action="' + action + '"'), allowed, action);
  }
  assert.ok(!deliveryActualSummary(p).includes('data-action='));
}
function advance(p, key) {
  const members = [{ name: '甲', role: '经理' }];
  const data = Object.fromEntries(
    reviewFields(p, key).map(([name, , values]) => [name, Array.isArray(values) ? values[0] : 10])
  );
  if (key === 'approved')
    Object.assign(data, {
      expectedAmount: 100,
      expectedCurrency: '美元',
      expectedAmountUsd: 100,
      tender: false,
      marketingMembers: members
    });
  if (['estimate', 'budget'].includes(key))
    Object.assign(data, { contractAmount: 100, contractCurrency: '美元', profitRate: 10 });
  const contract = { amount: 100, currency: '美元', usd: 100 };
  const teams = { salesTeam: { status: 'established', members }, deliveryTeam: { status: 'established', members } };
  return M.applyProgress(
    p,
    { [key]: '2025-03' },
    key === 'approved' ? { estimate: '2025-04', signed: '2025-05', effective: '2025-06' } : {},
    key === 'signed' ? contract : null,
    '2026-12',
    { teams, marketingMembers: members, reviews: { [key]: data }, effectiveActualMoney: contract }
  );
}

let failures = 0,
  count = 0;
for (const level of M.levels) {
  const applicable = H.historyApplicableNodes(level);
  for (const furthest of applicable) {
    const branches = furthest === 'terminate' ? H.historyMarketingNodes.filter((k) => applicable.includes(k)) : [''];
    for (const beforeTermination of branches) {
      count++;
      const keys = H.historyReachedNodes(level, furthest, beforeTermination);
      const nodes = Object.fromEntries(keys.map((k) => [k, '2025-01']));
      const kind = ['terminate', 'close'].includes(furthest) ? 'C' : nodes.signed ? 'B' : 'A';
      const draft = {
        level,
        furthest,
        beforeTermination,
        kind,
        nodes,
        manual: true,
        name: '示例',
        country: '示例国',
        department: '非洲一部',
        owner: '甲',
        manager: '乙',
        actual: nodes.signed ? '100' : '',
        currency: nodes.signed ? '美元' : '',
        usd: ''
      };
      draft.financials = Object.fromEntries(
        ['estimate', 'budget']
          .filter((k) => nodes[k])
          .map((k) => [k, { contractAmount: 100, contractCurrency: '美元', profitRate: 10 }])
      );
      if (nodes.approved) draft.approvalReview = { amount: { contractAmount: 100, contractCurrency: '美元' } };
      const label = [level, kind, furthest, beforeTermination].join('/');
      try {
        const result = H.validateHistorical(draft, []);
        assert.equal(result.errors.length, 0, JSON.stringify(result.errors));
        if (nodes.estimate && nodes.approved) {
          const changed = structuredClone(draft);
          changed.financials.estimate.contractAmount = 150;
          const previous = result.project;
          assert.equal(H.validateHistorical({...changed,previous},[]).errors.length,0,label);
          for (const entrySource of ['filing','history']) {
            const strict = {...previous,entrySource,history:{...previous.history,estimateAtIntake:false}};
            assert.ok(H.validateHistorical({...changed,previous:strict},[]).errors.some(e=>e.message.includes('20%')),label);
          }
          delete changed.approvalReview;
          assert.equal(H.validateHistorical(changed,[]).errors.length,0,label);
        }
        let raw;
        const store = {
          setItem: (_, data) => {
            raw = data;
          }
        };
        saveProjects(store, 'test', [{ ...result.project, id: 'x' }]);
        const [previous] = decodeProjects(raw);
        assert.equal(H.recordedHistoryFurthest(previous), furthest);
        const edit = H.validateHistorical(
          { ...draft, manager: '丙', previous, editChanges: new Set(['manager']) },
          []
        );
        assert.equal(edit.errors.length, 0, JSON.stringify(edit.errors));
        assert.equal(edit.project.manager, '丙');
        assert.deepEqual(edit.project.nodes, previous.nodes);
        const expected = { settlement: "预决算", forecast: "最终验收", final: "履约关闭", close: "—", terminate: "—" }[furthest];
        if (expected) for (const p of [result.project, previous, edit.project]) assert.equal(M.nextStep(p), expected);
        for (const item of [previous,edit.project]) checkEditors(item);
        const pending = M.pending(edit.project);
        if (kind === 'C') assert.equal(pending.length, 0);
        const next =
          kind === 'C'
            ? 'budget'
            : pending.find((key) => applicable.includes(key) && !['terminate', 'settlement'].includes(key));
        const resultNext = advance(edit.project, next);
        if (resultNext.project) checkEditors(resultNext.project);
        if (kind === 'C') assert.ok(resultNext.issues.some((i) => i.includes('归档')));
        else assert.equal(resultNext.issues.length, 0, next + JSON.stringify(resultNext.issues));
        console.log(label, 'OK', kind === 'C' ? '已拦截' : next);
      } catch (e) {
        failures++;
        console.error(label, e.message.split('\n')[0]);
      }
    }
  }
}
console.log({ count, failures });
assert.equal(failures, 0);
assert.equal(count, 48, '最远节点清单有变，请复核基线');
for (const level of M.levels) {
  let p = {
    id: 'new',
    name: '新项目',
    country: '示例国',
    owner: '甲',
    department: '非洲一部',
    manager: '乙',
    entrySource: 'filing',
    level,
    nodes: { filed: '2025-01' },
    plan: {},
    reviews: {}
  };
  const sequence = [
    'filed',
    'approved',
    'estimate',
    'signed',
    'effective',
    'transfer',
    'budget',
    'forecast',
    'final',
    'close'
  ];
  for (const key of sequence.filter((k) => H.historyApplicableNodes(level).includes(k))) {
    if (key !== 'filed') {
      const result = advance(p, key);
      assert.deepEqual(result.issues, [], level + key + JSON.stringify(result.issues));
      p = result.project;
    }
    const manager = '丙' + key;
    const edit = H.validateHistorical(
      {
        ...p,
        manager,
        previous: p,
        manual: true,
        furthest: H.recordedHistoryFurthest(p),
        kind: key === 'close' ? 'C' : p.nodes.signed ? 'B' : 'A',
        actual: p.nodes.signed ? '100' : '',
        currency: p.nodes.signed ? '美元' : '',
        editChanges: new Set(['manager'])
      },
      []
    );
    assert.deepEqual(edit.errors, [], level + key + JSON.stringify(edit.errors));
    assert.equal(edit.project.manager, manager);
    assert.equal(edit.project.entrySource, 'filing');
    assert.deepEqual(edit.project.nodes, p.nodes);
    checkEditors(p);
    checkEditors(edit.project);
    p = edit.project;
    console.log(level, '新备案推进及编辑', key);
  }
}
