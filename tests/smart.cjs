const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const out = process.env.OUT || 'build/screens';
fs.mkdirSync(out, { recursive: true });
const key = 'intl-project-desk-v1';
async function verify(b, url, mode) {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  p.setDefaultTimeout(3000);
  const errors = [];
  p.on('pageerror', (e) => {
    errors.push(e.stack);
    console.error(e.stack);
  });
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  const shot = (name) => p.screenshot({ path: path.join(out, mode + '-' + name + '.png') });
  const act = async (a) => {
    const panel=p.locator('[data-edit-delivery]:not([open]):has([data-action="'+a+'"]) > summary');
    if(await panel.count()) await panel.click();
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
    const level='一般项目',furthest='forecast',kind='B',before='',name='收汇测试';
    const applicable=H.historyApplicableNodes(level);
          await act('history');
          await p.locator('[data-action="history-manual"][data-id="' + kind + '"]').click();
          await select('level', level);
          assert.deepEqual(
            await f.locator('[name=furthest] option').evaluateAll((opts) => opts.map((o) => o.value).filter(Boolean)),
            applicable.filter(k => !['filed','approved','salesTeam','estimate'].includes(k))
          );
          await select('furthest', furthest);
          if (before) await select('beforeTermination', before);
          await f.evaluate((form, name) => {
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
                currency: '美元',
                effectiveActualAmount: '100',
                effectiveActualCurrency: '美元'
              }[n];
              if (!/^actual-(shipment|acceptance|finalAcceptance|batch-)/.test(n) && n.startsWith('actual-') && e.type === 'text') v = '2021-01';
              if (/^history-(estimate|budget)-/.test(n))
                v = n.endsWith('Currency') ? '美元' : n.endsWith('profitRate') ? '10' : '100';
              if (v) {
                e.value = v;
                for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true }));
              }
            }
          }, name);
    const actual = f.locator('[data-history-receipts]');
    const plan = f.locator('[data-execution-plan] [data-delivery-plan=receipts]');
    async function add(section,i,amount) {
      await section.locator('[data-action=add-delivery-plan]').click();
      const row=section.locator('[data-receipt-id]').last();
      await row.locator('[name$="-name"]').fill('款项'+i);
      await row.locator('[name$="-month"]').fill('2021-03');
      await row.locator('[name$="-amount"]').fill(String(amount));
      await row.locator('[name$="-currency"]').selectOption('美元');
    }
    await f.locator('[data-unified-history-plan] summary').first().click();
    for(let i=0;i<4;i++) await add(plan,i,25);
    await save();
    await act('edit');
    await act('edit-receipts');
    for(let i=0;i<4;i++) await add(actual,i,20);
    await save();
    await act('edit');
    assert.equal(await f.locator('[data-action=shipment-edit]').count(),1);
    await fill('manager','乙');
    await act('edit-receipts');
    const first=actual.locator('[data-receipt-id]').first();
    const pick = i => actual.locator('[data-action=pick-receipt]').nth(i).click();
    await pick(0);
    await first.locator('[data-action=fill-due]').first().click();
    assert.equal(await first.locator('[data-share]').first().inputValue(),'20.00');
    await first.locator('[data-action=clear-due]').first().click();
    assert.equal(await actual.locator('[data-split]').count(),0);
    await first.locator('[data-share]').first().fill('20');
    await pick(1);
    assert.equal(await actual.locator('[data-receipt-id]').nth(1).locator('[data-left]').first().innerText(),'5.00');
    await pick(0);
    p.once('dialog',d=>d.dismiss());
    await first.locator('[data-action=remove-delivery-plan]').click();
    assert.equal(await actual.locator('[data-receipt-id]').count(),4);
    await act('allocate-all');
    assert.equal(await actual.locator('[data-split]').count(),7);
    await act('undo-allocation');
    assert.equal(await actual.locator('[data-split]').count(),1);
    await act('allocate-all');
    await shot('smart');
    await pick(1);
    await actual.locator('.receipt-work').evaluate(el=>el.scrollIntoView({block:'center'}));
    await shot('row');
    await p.setViewportSize({width:390,height:844});
    await actual.locator('[data-free]:visible').scrollIntoViewIfNeeded();
    await shot('phone');
    assert.ok(await f.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await p.setViewportSize({width:1440,height:900});
    await save();
    await p.reload();
    const rows=(await state()).deliveryActuals.receipts;
    assert.deepEqual(rows.map(r=>r.allocations.map(a=>a.amount)),[[20],[5,15],[10,10],[15,5]]);
    await p.locator('[data-action=detail]').first().click();
    await act('progress');
    await f.locator('[name=batchNode][value=receipts]').check();
    const batch=f.locator('#progress-batch-receipts');
    await add(batch,4,35);
    await batch.locator('[data-action=allocate-row]').last().click();
    assert.match(await batch.locator('[data-free]').last().innerText(),/15.00/);
    await save();
    assert.equal((await state()).deliveryActuals.receipts[4].allocations[0].amount,20);
    fs.writeFileSync(path.join(out,mode+'-sample.json'),JSON.stringify([await state()]));
    await p.reload();
    await p.locator('[data-action=detail]').first().click();
    await act('edit');
    await act('edit-receipts');
    await pick(1);
    const fifthId=(await state()).deliveryActuals.receipts[4].id;
    p.once('dialog',d=>d.accept());
    await actual.locator('[data-receipt-id]:visible [data-action=remove-delivery-plan]').click();
    await save();
    const remaining=(await state()).deliveryActuals.receipts;
    assert.deepEqual(remaining.map(r=>r.id),[rows[0].id,rows[2].id,rows[3].id,fifthId]);
    assert.equal((await state()).deliveryPlan.receipts.length,4);
    console.log(mode,'smart PASS');
  } catch (err) {
    await shot('failure');
    console.error((await p.locator('#editor').innerText()).slice(0, 480));
    throw err;
  } finally {
    await p.close();
  }
}
(async () => {
  const server = spawn(
    process.env.PYTHON || 'python3',
    ['-m', 'http.server', '18890', '--directory', process.env.WEBROOT || 'dist', '--bind', '127.0.0.1'],
    { stdio: 'ignore' }
  );
  try {
    const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-gpu'] });
    try {
      console.log('Chromium', b.version());
      await Promise.allSettled([
        verify(b, 'http://127.0.0.1:18890/', 'web'),
        verify(b, pathToFileURL('build/package/Open-Offline.html').href, 'offline')
      ]).then((results) => {
        for (const r of results) if (r.status === 'rejected') throw r.reason;
      });
    } finally {
      await b.close();
    }
  } finally {
    server.kill();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
