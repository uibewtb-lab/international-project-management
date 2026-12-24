const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const out = process.env.OUT || 'build/visual72';
fs.mkdirSync(out, { recursive: true });
const key = 'intl-project-desk-v1';
async function verify(b, url, mode) {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  p.setDefaultTimeout(7500);
  const errors = [];
  p.on('pageerror', (e) => {
    errors.push(e.stack);
    console.error(e.stack);
  });
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  const act = async (a) => {
    const panel = p.locator('[data-edit-delivery]:not([open]):has([data-action="' + a + '"]) > summary');
    if (await panel.count()) await panel.click();
    return p
      .locator('[data-action="' + a + '"]:visible')
      .first()
      .click();
  };
  const save = () => p.locator('#editor .dialog-head button[type=submit]').click();
  const state = () => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]').at(-1), key);
  const f = p.locator('#editor form');
  const select = (n, value) => f.locator('[name=' + n + ']').selectOption(value);
  const fill = (n, value) => f.locator('[name=' + n + ']:visible').fill(value);
  try {
    await p.goto(url + '#projects');
    const H = await import('../dist/history.mjs');
    const { level, currency, order, training, factory, width, id } = mode,
      furthest = 'forecast',
      kind = 'B',
      before = '',
      name = '收汇测试';
    const applicable = H.historyApplicableNodes(level);
    await act('history');
    await p.locator('[data-action="history-manual"][data-id="' + kind + '"]').click();
    await select('level', level);
    assert.deepEqual(
      await f
        .locator('[name=furthest] option')
        .evaluateAll((opts) => opts.map((o) => o.value).filter(Boolean)),
      applicable.filter(k => !['filed','approved','salesTeam','estimate'].includes(k)),
    );
    await select('furthest', furthest);
    if (before) await select('beforeTermination', before);
    await f.evaluate(
      (form, [name, currency]) => {
        for (const e of form.elements) {
          if (!e.name || e.disabled || !e.offsetWidth) continue;
          const n = e.name;
          let v = {
            name,
            manager: '甲',
            owner: '业主',
            country: '示例国',
            department: '非洲一部',
            approvalAmount: '100',
            approvalCurrency: '美元',
            actual: '100',
            currency,
            usd: '120',
            effectiveActualAmount: '100',
            effectiveActualCurrency: currency,
          }[n];
          if (
            !/^actual-(training|factoryAcceptance|shipment|acceptance|finalAcceptance|batch-)/.test(n) &&
            n.startsWith('actual-') &&
            e.type === 'text'
          )
            v = '2022-07';
          if (/^history-(estimate|budget)-/.test(n))
            v = n.endsWith('Currency') ? '美元' : n.endsWith('profitRate') ? '10' : '100';
          if (v) {
            e.value = v;
            for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true }));
          }
        }
      },
      [name, currency],
    );
    const actual = f.locator('[data-history-receipts]');
    const plan = f.locator('[data-execution-plan] [data-delivery-plan=receipts]');
    async function add(section, i, amount) {
      await section.locator('[data-action=add-delivery-plan]').click();
      const row = section.locator('[data-receipt-id]').last();
      await row.locator('[name$="-name"]').fill('款项' + i);
      await row
        .locator('[name$="-month"]')
        .fill(i ? (section === actual ? '2023-03' : '2023-02') : '2023-01');
      await row.locator('[name$="-amount"]').fill(String(amount));
      await row.locator('[name$="-currency"]').selectOption(currency);
    }
    const snap = async (el, label) => {
      for (const w of [1440, 1024, 390]) {
        await p.setViewportSize({ width: w, height: 900 });
        await el.evaluate((e) => e.scrollIntoView({ block: 'start' }));
        await p.waitForTimeout(100);
        const overflow = await f.evaluate((el) => el.scrollWidth - el.clientWidth);
        await p.screenshot({ path: out + '/' + id + '-' + w + '-' + label + '.jpg', quality: 78 });
        assert.ok(overflow <= 1, 'overflow ' + label + ' ' + overflow);
      }
      await p.setViewportSize({ width, height: 900 });
    };
    await p.setViewportSize({ width, height: 900 });
    for (const [m, k, v] of [
      ['2022-07', '生效', '65'],
      ['2023-01', '生效', '35'],
      ['2023-03', '撤销', '20'],
    ]) {
      await act('add-effective-event');
      let r = f.locator('[data-effective-row]').last();
      await r.locator('input[type=month]').fill(m);
      await r.locator('select').selectOption(k);
      await r.locator('[name=effectiveEventAmount]').fill(v);
    }
    for (const k of ['estimate', 'budget']) {
      let prefix = 'adjustment-' + k + '-';
      await f.locator('[name=' + prefix + 'enabled]').check();
      await fill(prefix + 'month', '2022-07');
      await fill(prefix + 'amount', '95');
      await select(prefix + 'currency', currency);
      await fill(prefix + 'profitRate', '9');
    }
    const delivery = f.locator('[data-history-delivery]');
    await delivery.locator('summary').first().click();
    await select('optional-training', training);
    await select('plan-factory-applicability', factory);
    for (let [k, v] of [
      ['training', training],
      ['factory', factory],
    ])
      assert.equal(await delivery.locator('[data-delivery-plan=' + k + ']').isVisible(), v === 'applicable');
    await snap(delivery, 'delivery');
    async function enter(what) {
      if (what === 'plan') {
        let panel = f.locator('[data-unified-history-plan]');
        if (!(await panel.evaluate((e) => e.open))) await panel.locator('summary').first().click();
        await add(plan, 0, 40);
        await add(plan, 1, 60);
      } else {
        if (!(await actual.evaluate((e) => e.open))) await actual.locator('summary').first().click();
        await add(actual, 0, 55);
        await add(actual, 1, 45);
      }
    }
    await enter(order);
    await save();
    assert.ok(await state(), (await p.locator('#editor').innerText()).slice(0, 240));
    await act('edit');
    if (order === 'plan') await act('edit-receipts');
    await enter(order === 'plan' ? 'actual' : 'plan');
    await save();
    await act('edit');
    await act('edit-receipts');
    await act('allocate-all');
    assert.equal(await actual.locator('[data-split]').count(), 3);
    await snap(actual.locator('.receipt-work'), 'receipts');
    await save();
    await p.reload();
    let d = await state();
    assert.deepEqual(
      d.deliveryActuals.receipts.flatMap((r) => r.allocations.map((a) => a.amount)),
      [40, 15, 45],
    );
    assert.equal(d.effectiveEvents.length, 3);
    await act('detail');
    await act('edit');
    await act('edit-receipts');
    await actual.locator('[data-action=pick-receipt]').nth(1).click();
    await actual.locator('[data-receipt-id]').nth(1).locator('[name$="-month"]').fill('2023-02');
    await save();
    assert.equal((await state()).deliveryActuals.receipts[1].month, '2023-02');
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ ...mode, ok: true }));
  } catch (e) {
    process.exitCode = 1;
    console.log(
      JSON.stringify({
        ...mode,
        error: e.message.slice(0, 300),
        msg: (
          await p
            .locator('#editor')
            .innerText()
            .catch(() => '')
        ).slice(0, 180),
      }),
    );
  } finally {
    await p.close();
  }
}
(async () => {
  let cases = [];
  for (let level of ['一般项目', '重点项目', '小额纯贸易'])
    for (let currency of ['美元', '欧元', '人民币'])
      for (let training of ['applicable', 'notApplicable'])
        for (let factory of ['applicable', 'notApplicable'])
          for (let order of ['plan', 'actual'])
            cases.push({
              level,
              currency,
              training,
              factory,
              order,
              width: [1440, 1024, 390][cases.length % 3],
              id: cases.length + 1,
            });
  let b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-gpu'] });
  cases = cases.slice(0, Number(process.argv[2] || 72));
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (cases.length)
        await verify(b, pathToFileURL('build/package/Open-Offline.html').href, cases.shift());
    }),
  );
  await b.close();
})();
