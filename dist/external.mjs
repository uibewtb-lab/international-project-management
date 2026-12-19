import { asDate, currencies, isDate, isMonth } from './catalog.mjs';
import { estimateExceedsApproval } from './finance.mjs';

export const kinds = ['独立合同', '总体合同', '无金额框架', '上限框架'];
export const steps = ['生效', 'T0', '厂验', '培训', '发货', '临验', '终验', '收汇', '应收'];
export const terms = ['标的物', '交货期', '付款', '验收', '质保', '有效期', '其他'];
const check = (ok, msg) => {
  if (!ok) throw Error(msg);
};
const round = (n) => Math.round(n * 100) / 100;
const sum = (rows, fn) => round(rows.reduce((a, r) => a + fn(r), 0));
const date = (d) => isMonth(d) || isDate(d);
const before = (a, b) => a && b && a.slice(0, b.length) < b.slice(0, a.length);
const money = (n) => Number.isFinite(n) && round(n) === n && Number.isSafeInteger(Math.round(n * 100));
const compare = (a, b) => a.date.localeCompare(b.date);
const usd = (c) => (c.currency === '美元' ? c.amount : c.usd);
export function current(c, today = asDate()) {
  const result = { ...c, up: 0, down: 0, terms: { ...c.terms } };
  for (const a of c.changes.filter((a) => !a.revoked && a.date <= today).sort(compare)) {
    if (a.delta) {
      result.amount = round(result.amount + a.delta);
      if (c.currency !== '美元') result.usd = round(result.usd + a.usdDelta);
      result[a.delta > 0 ? 'up' : 'down'] = round(result[a.delta > 0 ? 'up' : 'down'] + Math.abs(a.delta));
    }
    Object.assign(result.terms, a.terms);
  }
  return result;
}
export function counted(p) {
  const rows = p.external?.contracts;
  if (!rows) return [];
  return rows.filter((c) =>
    c.parent
      ? kinds.slice(2).includes(rows.find((r) => r.id === c.parent)?.kind)
      : kinds.slice(0, 2).includes(c.kind)
  );
}
export function signingRows(p) {
  if (!p.external) return [p];
  return counted(p).map((c) => ({
    ...p,
    external: undefined,
    contract: c,
    nodes: { ...p.nodes, signed: c.signed }
  }));
}
export function allocation(p, c, today = asDate()) {
  const parent = current(c, today);
  const children = p.external.contracts.filter((r) => r.parent === c.id).map((r) => current(r, today));
  const mixed = children.some((r) => r.currency !== parent.currency);
  const limit = parent.amount == null ? null : mixed ? usd(parent) : parent.amount;
  const used = sum(children, (r) => (mixed ? usd(r) : r.amount));
  return {
    used,
    limit,
    left: limit == null ? null : round(limit - used),
    currency: mixed ? '美元' : parent.currency,
    ratios: children.map((r) => [r.no, limit ? round(((mixed ? usd(r) : r.amount) * 100) / limit) : null])
  };
}
export function activeEvents(c) {
  const undone = new Set(c.events.map((e) => e.undo));
  return c.events.filter((e) => !e.undo && !undone.has(e.id));
}
export function latestPlans(c, today = asDate()) {
  const plans = new Map();
  for (const e of activeEvents(c).filter((e) => e.plan)) {
    const key = JSON.stringify([e.step, e.batch]);
    plans.set(key, { ...e, original: plans.get(key)?.original || e.date });
  }
  const deadline = current(c, today).terms.交货期;
  if (deadline) {
    const shipments = [...plans.values()].filter((r) => r.step === '发货');
    for (const r of shipments) r.date = deadline;
    if (!shipments.length)
      plans.set('deadline', {
        step: '交货期',
        batch: '合同',
        date: deadline,
        original: c.terms.交货期 || deadline
      });
  }
  return [...plans.values()];
}
function legacyRows(p, c, step) {
  if (c.id !== p.external.legacy) return [];
  if (step === '生效')
    return p.effectiveEvents?.length ? p.effectiveEvents : [p.effectiveActualMoney].filter(Boolean);
  return (step === '应收' ? p.deliveryPlan : p.deliveryActuals)?.receipts || [];
}
export function exposure(p, c, step) {
  const rows = activeEvents(c).filter((e) => e.step === step && (!e.plan || step === '应收'));
  return sum(rows.concat(legacyRows(p, c, step)), (e) =>
    e.currency && e.currency !== c.currency
      ? Number(e.contractAmount ?? e.allocations?.reduce((s, a) => s + (a.credit ?? 0), 0) ?? 0)
      : Number(e.amount ?? (e.ratio ? round((c.amount * e.ratio) / 100) : 0))
  );
}
export function exceptions(p, today = asDate()) {
  if (!p.external) return [];
  const list = [];
  for (const c of p.external.contracts) {
    const live = current(c, today);
    const add = (type, diff, currency, task) => {
      if (diff > 0) list.push({ key: c.id + '-' + type, no: c.no, type, diff: round(diff), currency, task });
    };
    if (live.amount == null) continue;
    const a = allocation(p, c, today);
    add('执行合同超额', -a.left, a.currency, '复核执行合同分配或补签协议');
    for (const [step, label, task] of [
      ['生效', '净生效超额', '核实生效及撤销明细'],
      ['收汇', '收汇超额', '核对收汇和退款'],
      ['应收', '应收计划超额', '修订应收计划']
    ])
      add(label, round(exposure(p, c, step) - live.amount), c.currency, task);
  }
  return list;
}
export function outstanding(p) {
  return (
    p.external?.contracts.filter(
      (c) =>
        !kinds.slice(2).includes(c.kind) &&
        !p.external.contracts.some((r) => r.parent === c.id) &&
        !activeEvents(c).some((e) => e.step === '终验' && !e.plan)
    ) || []
  );
}
export function externalAlerts(p, today) {
  if (!p.external) return [];
  const rows = exceptions(p, today).map((a) => ({
    type: '合同调减异常',
    topic: a.no + ' · ' + a.type,
    detail: '差额 ' + a.diff + ' ' + a.currency + '，' + a.task,
    latest: today
  }));
  for (const r of p.external.audit.filter((a) => a.action === '解除'))
    rows.push({
      type: '异常已解除',
      topic: r.no + ' · ' + r.type,
      detail: '原差额 ' + r.diff + ' ' + r.currency,
      latest: r.date,
      active: false
    });
  if (!p.nodes.close && !p.nodes.terminate)
    for (const c of p.external.contracts) {
      for (const plan of latestPlans(c, today)) {
        const deadline = plan.step === '交货期';
        if (
          !before(plan.date, today) ||
          activeEvents(c).some(
            (e) =>
              !e.plan &&
              e.step === (deadline ? '发货' : plan.step === '应收' ? '收汇' : plan.step) &&
              (deadline || e.batch === plan.batch)
          )
        )
          continue;
        rows.push({
          type: '合同计划逾期',
          topic: c.no + ' · ' + plan.step,
          detail: plan.batch + ' 原计划 ' + plan.original + '，现期限 ' + plan.date,
          latest: plan.date
        });
      }
    }
  return rows.map((r) => ({ active: true, ...r, id: p.id }));
}
function validateTimeline(c, today, p) {
  const actual = activeEvents(c)
    .filter((e) => !e.plan)
    .sort(compare);
  const inherited = c.id === p.external.legacy ? p.nodes.effective : '';
  const order = ['T0', '发货', '临验', '终验'];
  const firstEffective = [
    inherited,
    ...actual.filter((e) => e.step === '生效' && e.amount > 0).map((e) => e.date)
  ]
    .filter(Boolean)
    .sort()[0];
  for (const e of actual) {
    check(!before(e.date, c.signed) && !before(today, e.date), '实绩须在签约后且不能晚于今天');
    if (e.step === '生效' && e.amount < 0) continue;
    if (!['生效', '收汇'].includes(e.step))
      check(firstEffective && !before(e.date, firstEffective), '请先登记合同生效');
    const i = order.indexOf(e.step);
    if (i > 0)
      check(
        !actual.some(
          (r) => order.indexOf(r.step) >= 0 && order.indexOf(r.step) < i && before(e.date, r.date)
        ),
        '合同履约日期倒置'
      );
    if (e.step === '终验')
      check(
        !actual.some((r) => ['厂验', '培训'].includes(r.step) && before(e.date, r.date)),
        '终验早于厂验或培训'
      );
  }
}
export function validateExternal(p, today = asDate()) {
  if (!p.external) return;
  const { contracts, estimates, audit } = p.external;
  check(contracts.length && Array.isArray(audit) && Array.isArray(estimates), '对外合同数据不完整');
  check(
    p.nodes.signed && contracts[0].id === p.external.legacy && p.external.links,
    '合同必须关联项目签约记录'
  );
  const ids = new Set(),
    nos = new Set();
  for (const c of contracts) {
    check(
      c.comparison && Array.isArray(c.events) && Array.isArray(c.changes) && c.terms && c.batch && c.budget,
      '缺少核验、条款或履约信息'
    );
    check(!c.parent || c.kind === '执行合同', '从合同类型不正确');
    check(
      new Set(c.changes.map((a) => a.no)).size === c.changes.length &&
        new Set(c.events.map((e) => e.id)).size === c.events.length,
      '协议或事件编号重复'
    );
    check(c.id && c.no && !ids.has(c.id) && !nos.has(c.no), '合同编号重复或为空');
    const parent = contracts.find((r) => r.id === c.parent);
    check(
      c.parent
        ? parent && !parent.parent && ids.has(parent.id) && !before(c.signed, parent.signed)
        : kinds.includes(c.kind),
      '主从关系或签约日期错误'
    );
    ids.add(c.id);
    nos.add(c.no);
    if (!c.parent && c.id !== p.external.legacy)
      check(!before(c.signed, p.nodes.signed), '新增主合同早于首次签约');
    if (c.id === p.external.legacy) {
      check(!before(c.signed, p.nodes.signed) && !before(p.nodes.signed, c.signed), '合同与项目签约日期不符');
      if (p.contract && c.kind !== kinds[2])
        check(
          c.amount === p.contract.amount && c.currency === p.contract.currency && usd(c) === usd(p.contract),
          '合同与原始签约金额不符'
        );
    }
    check(date(c.signed) && !before(today, c.signed) && !before(c.signed, p.nodes.filed), '签约日期无效');
    check(
      currencies.includes(c.currency) &&
        (c.kind === kinds[2]
          ? c.amount === null
          : money(c.amount) && c.amount >= 0 && money(usd(c)) && usd(c) >= 0),
      '金额、币种或折美元金额无效'
    );
    for (const d of [c.terms.交货期, c.terms.有效期, c.ended].filter(Boolean))
      check(date(d) && !before(d, c.signed), '期限不能早于签约');
    for (const a of c.changes) {
      check(a.before?.terms && a.after?.terms && a.terms, '缺少协议原始内容');
      check(
        a.no &&
          a.reason &&
          date(a.signed) &&
          date(a.date) &&
          !before(a.signed, c.signed) &&
          !before(today, a.signed) &&
          !before(a.date, a.signed),
        '协议日期或原因无效'
      );
      check(
        money(a.delta) &&
          (!a.delta || c.amount != null) &&
          (c.currency === '美元' || !a.delta || (money(a.usdDelta) && a.delta * a.usdDelta > 0)),
        '请填写正确的变更金额及同方向折美元增减额'
      );
      for (const d of [a.terms.交货期, a.terms.有效期].filter(Boolean))
        check(date(d) && !before(d, c.signed), '变更期限无效');
      const live = current(c, a.date);
      check(live.amount >= 0 && usd(live) >= 0, '变更后金额不能为负');
    }
    for (const e of c.events)
      check(
        e.id &&
          date(e.date) &&
          (e.undo ||
            (steps.includes(e.step) &&
              (!['生效', '收汇', '应收'].includes(e.step) || (money(e.amount) && e.amount !== 0)))),
        '履约记录无效'
      );
    validateTimeline(c, today, p);
    for (const step of ['生效', '收汇']) {
      const prior = legacyRows(p, c, step).map((r) => ({
        ...r,
        date: r.month || p.nodes.effective || c.signed
      }));
      const records = activeEvents(c).filter((r) => !r.plan && r.step === step);
      let balance = 0;
      for (const r of [...prior, ...records].sort(compare)) {
        balance = round(balance + Number(r.amount || 0));
        check(balance >= 0, '撤销或退款不得早于原业务或超过累计金额');
      }
    }
  }
}
export function guardExternal(old, p, today = asDate()) {
  if (old?.external) {
    check(p.external, '不能丢弃合同历史');
    for (const original of old.external.contracts) {
      const incoming = p.external.contracts.find((c) => c.id === original.id);
      check(
        incoming &&
          ['no', 'signed', 'parent', 'kind', 'currency', 'amount', 'usd', 'batch', 'estimate'].every(
            (k) => incoming[k] === original[k]
          ),
        '不能覆盖原合同，请核对备份'
      );
      for (const event of original.events) {
        const record = incoming.events.find((e) => e.id === event.id);
        check(record && Object.keys(event).every((k) => record[k] === event[k]), '不能覆盖履约记录');
      }
      for (const change of original.changes) {
        const record = incoming.changes.find((a) => a.no === change.no);
        check(
          record && Object.keys(change).every((k) => JSON.stringify(record[k]) === JSON.stringify(change[k])),
          '不能覆盖变更历史'
        );
      }
    }
    check(
      old.nodes.signed === p.nodes.signed &&
        ['amount', 'currency', 'usd'].every((k) => old.contract?.[k] === p.contract?.[k]),
      '已有合同历史，请通过变更协议调整签约信息'
    );
  }
  if (!p.external) return p;
  validateExternal(p, today);
  const closing = p.nodes.close || p.nodes.terminate;
  if (old && p.nodes.final && !old.nodes.final)
    check(!outstanding(p).length, '仍有合同未完成终验，不能提前决算');
  if (closing) {
    check(!outstanding(p).length, '仍有合同未完成终验');
    check(!exceptions(p, today).length, '请先处理合同异常');
    for (const c of p.external.contracts) {
      if (kinds.slice(2).includes(c.kind)) {
        const end = c.ended || current(c, today).terms.有效期;
        check(end && !before(today, end) && !before(closing, end), '框架未到期或终止');
      }
      check(
        ![
          c.signed,
          ...activeEvents(c)
            .filter((e) => !e.plan)
            .map((e) => e.date)
        ].some((d) => before(closing, d)),
        '关闭早于合同实绩'
      );
    }
  }
  if (old && p.workState === 'finished' && old.workState !== 'finished')
    check(!outstanding(p).length, '仍有合同未终验');
  const prior = old?.external ? exceptions(old, today) : [];
  const next = exceptions(p, today);
  if (old?.external) {
    for (const c of p.external.contracts) {
      const prev = old.external.contracts.find((r) => r.id === c.id);
      if (!prev) continue;
      for (const step of ['生效', '应收', '收汇']) {
        const value = exposure(p, c, step);
        check(value >= 0, '累计金额不能为负');
        if (current(c, today).amount != null && value > current(c, today).amount)
          check(value <= exposure(old, prev, step), '新增' + step + '超过现行合同额');
      }
      const a = allocation(p, c, today),
        b = allocation(old, prev, today);
      // A revocation can restore an earlier, now over-allocated amount.
      const revoked = p.external.contracts.some(
        (r) =>
          r.parent === c.id &&
          r.changes.some(
            (a) =>
              a.revoked &&
              old.external.contracts
                .find((o) => o.id === r.id)
                ?.changes.some((o) => o.no === a.no && !o.revoked)
          )
      );
      if (a.left < 0 && a.used > b.used && !revoked) check(false, '执行合同分配超额');
    }
  }
  const ext = { ...p.external, audit: [...p.external.audit] };
  const last = [...(ext.alerts || []), ...prior.filter((a) => !ext.alerts?.some((r) => r.key === a.key))];
  for (const row of last)
    if (!next.some((r) => r.key === row.key)) ext.audit.push({ date: today, action: '解除', ...row });
  for (const row of next)
    if (!last.some((r) => r.key === row.key && r.diff === row.diff))
      ext.audit.push({ date: today, action: '异常复核', ...row });
  ext.alerts = next;
  return { ...p, external: ext };
}
function amountOf(d) {
  const amount = d.kind === kinds[2] ? null : Number(d.amount);
  check(amount === null || (String(d.amount ?? '').trim() && money(amount) && amount >= 0), '请填写有效金额');
  if (amount !== null && d.currency !== '美元')
    check(String(d.usd ?? '').trim() && money(Number(d.usd)), '请填写折美元金额');
  return {
    amount,
    currency: d.currency,
    usd: amount === null || d.currency === '美元' ? null : Number(d.usd)
  };
}
export function changeExternal(p, d, today = asDate()) {
  check(!p.nodes.close && !p.nodes.terminate, '请先退回关闭节点');
  const ext = JSON.parse(
    JSON.stringify(p.external || { contracts: [], audit: [], estimates: [], links: {} })
  );
  const rows = ext.contracts;
  const c = rows.find((r) => r.id === d.id);
  const uid = () => crypto.randomUUID();
  const action = d.action;
  if (action === '签约') {
    const parent = rows.find((r) => r.id === d.parent);
    check(!d.parent || (parent && !parent.parent), '请指定主合同');
    check(d.scope, '请核验交付物范围');
    const lines = parent
      ? d.lines
          .trim()
          .split(/\r?\n/)
          .map((line) => {
            const [no, amount, usd, extra] = line.split(/[|｜]/).map((s) => s.trim());
            check(extra === undefined, '每行填写编号、金额、折美元金额');
            return { no, ...amountOf({ amount, usd, currency: d.currency }) };
          })
      : [{ no: d.no, ...amountOf(d) }];
    check(d.batch && d.budget, '请填写签约批次及预算关联');
    check(!rows.some((r) => r.batch === d.batch), '批次已存在，请将同批合同一次录入');
    const review = p.reviews?.estimate;
    const initial = {
      id: '原概算',
      amount: review?.contractAmount,
      currency: review?.contractCurrency,
      usd: review?.contractAmountUsd
    };
    const estimate = d.estimate === '原概算' ? initial : ext.estimates.find((e) => e.id === d.estimate);
    const same = estimate?.currency === d.currency;
    const total = sum(lines, (r) => (same ? r.amount : usd(r)));
    const target = same ? estimate?.amount : estimate && usd(estimate);
    const match = Number.isFinite(target) && total === target && d.scope === '一致';
    const covered =
      parent?.kind === kinds[1] && parent.covered && parent.estimate === d.estimate && d.scope === '既定分期';
    if (estimate?.date) check(!before(d.signed, estimate.date), '概算审批晚于签约');
    if (parent) {
      check(estimate, '请选择已批准概算');
      check(
        covered || (match && d.partial !== '是'),
        '部分签约、金额不符或交付范围改变，请先重新概算并按新范围核验'
      );

      if (!covered)
        check(
          !rows.some((r) => r.parent === d.parent && r.estimate === d.estimate),
          '该批概算已使用，请重新概算'
        );
      check(
        !parent.ended && !before(current(parent, today).terms.有效期, d.signed),
        '主合同已终止或超出有效期'
      );
    }
    if (!rows.length) {
      check(d.kind !== kinds[2] || !p.contract?.amount, '已有金额的原合同不能直接转为无金额框架');
      check(p.nodes.signed, '请先通过推进或历史录入登记签约节点');
      check(
        !before(p.nodes.signed, d.signed) && !before(d.signed, p.nodes.signed),
        '首份主合同日期须与项目签约节点一致'
      );
      if (p.contract && d.kind !== kinds[2])
        check(
          lines[0].amount === p.contract.amount &&
            d.currency === p.contract.currency &&
            usd(lines[0]) === usd(p.contract),
          '首份合同须沿用原签约金额、币种及折美元金额'
        );
    }
    for (const line of lines) {
      const row = {
        ...line,
        id: uid(),
        kind: parent ? '执行合同' : d.kind,
        parent: parent?.id || '',
        signed: d.signed,
        batch: d.batch,
        estimate: d.estimate,
        budget: d.budget,
        scope: d.scope,
        covered: match,
        comparison: {
          total,
          target,
          currency: same ? d.currency : '美元',
          partial: d.partial === '是',
          approval: p.reviews?.approved,
          estimate: review
        },
        terms: d.terms || {},
        events: [],
        changes: []
      };
      if (!rows.length) ext.legacy = row.id;
      rows.push(row);
    }
  } else if (action === '概算') {
    check(
      d.no &&
        d.no !== '原概算' &&
        !ext.estimates.some((e) => e.id === d.no) &&
        d.reason &&
        date(d.date) &&
        !before(today, d.date),
      '请核对概算编号、审批日期和依据'
    );
    const value = amountOf(d);
    check(value.amount > 0 && currencies.includes(d.currency) && usd(value) > 0, '概算须填写有效金额及币种');
    check(!before(d.date, p.nodes.filed), '概算不得早于备案');
    if (
      d.full &&
      p.level !== '小额纯贸易' &&
      estimateExceedsApproval(p.reviews?.approved, {
        contractCurrency: value.currency,
        contractAmount: value.amount,
        contractAmountUsd: usd(value)
      })
    )
      check(d.approval, '整项概算超出立项浮动范围，请填写重新立项审批编号');
    ext.estimates.push({
      ...value,
      id: d.no,
      date: d.date,
      reason: d.reason,
      approval: d.approval || '沿用原立项',
      full: Boolean(d.full),
      original: p.reviews?.estimate
    });
  } else {
    check(c, '未找到合同');
    if (action === '变更') {
      check(!c.changes.some((a) => a.no === d.no), '协议编号重复');
      const delta = Number(d.delta || 0);
      check(delta || Object.keys(d.terms).length, '请填写金额变化或条款变化');
      const prev = current(c, d.date);
      c.changes.push({
        no: d.no,
        signed: d.signed,
        date: d.date,
        reason: d.reason,
        delta,
        usdDelta: Number(d.usdDelta || 0),
        terms: d.terms,
        before: { amount: prev.amount, terms: prev.terms },
        after: {
          amount: prev.amount == null ? null : round(prev.amount + delta),
          terms: { ...prev.terms, ...d.terms }
        }
      });
    } else if (action === '撤销') {
      const a = c.changes.find((a) => a.no === d.no);
      check(a && !a.revoked && d.reason, '请选择有效协议并填写原因');
      a.revoked = { date: today, reason: d.reason };
    } else if (action === '履约') {
      const plan = Boolean(d.plan) || d.step === '应收';
      check(date(d.date) && !before(d.date, c.signed) && d.batch, '请核对日期和批次');
      const amount = Number(d.amount || 0);
      if (['生效', '收汇', '应收'].includes(d.step))
        check(amount > 0 || (amount < 0 && d.reason && !plan), '金额须为正，退款或撤销生效须说明原因');
      if (!plan && amount > 0 && ['生效', '收汇'].includes(d.step)) {
        const cap = current(c, today).amount;
        if (cap != null) check(round(exposure(p, c, d.step) + amount) <= cap, '新增业务超过现行合同额');
      }
      if (!plan && ['生效', '收汇'].includes(d.step)) {
        check(
          !activeEvents(c).some(
            (e) =>
              !e.plan && e.step === d.step && e.batch === d.batch && e.date === d.date && e.amount === amount
          ),
          '疑似重复记录，请区分批次'
        );
      }
      if (d.step === '应收') {
        const prior = activeEvents(c).find((e) => e.step === '应收' && e.batch === d.batch);
        if (prior) c.events.push({ id: uid(), undo: prior.id, date: today, reason: '修订应收计划' });
      }
      c.events.push({
        id: uid(),
        step: d.step,
        plan,
        date: d.date,
        amount,
        batch: d.batch,
        reason: d.reason || ''
      });
    } else if (action === '退回') {
      check(d.reason && activeEvents(c).some((e) => e.id === d.event), '请填写退回原因并选择记录');
      c.events.push({ id: uid(), undo: d.event, date: today, reason: d.reason });
    } else if (action === '终止') {
      check(
        !c.ended &&
          d.reason &&
          date(d.date) &&
          !before(today, d.date) &&
          !rows.some((r) => r.parent === c.id && before(d.date, r.signed)),
        '请核对终止日期及原因'
      );
      c.ended = d.date;
      c.endReason = d.reason;
    } else if (action === '分包') {
      check(
        p.subcontracts?.some((s) => s.id === d.vendor),
        '请选择国内分包'
      );
      ext.links[d.vendor] = c.id;
    } else check(false, '无效操作');
  }
  ext.audit.push({
    action,
    date: today,
    no: c?.no || d.no || d.batch,
    reason: d.reason || '',
    ref: d.vendor || d.event || d.batch || ''
  });
  const next = guardExternal(p, { ...p, external: ext }, today);
  for (const r of rows.filter((r) => !r.parent)) {
    for (const day of [
      today,
      ...rows.flatMap((x) => x.changes.filter((a) => !a.revoked && a.date > today).map((a) => a.date))
    ]) {
      const a = allocation(next, r, day);
      if (
        a.left < 0 &&
        ((action === '签约' && r.id === d.parent) ||
          (action === '变更' && c?.parent === r.id && Number(d.delta) > 0))
      )
        check(false, '执行合同累计金额超额');
    }
  }
  return next;
}
