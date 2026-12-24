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
      assert.equal(await row.locator('[name$="-currency"]').inputValue(),'美元');
      await row.locator('[name$="-name"]').fill('款项'+i);
      await row.locator('[name$="-month"]').fill('2021-03');
      await row.locator('[name$="-amount"]').fill(String(amount));
      await row.locator('[name$="-currency"]').selectOption('美元');
    }
    await actual.locator('summary').first().click();
    for(let i=0;i<4;i++) await add(actual,i,20);
    await save();
    assert.equal((await state()).deliveryActuals.receipts.length,4);
    await act('edit');
    await f.locator('[data-unified-history-plan] summary').first().click();
    for(let i=0;i<4;i++){
      await add(plan,i,25);
      const button=plan.locator("[data-action=save-receipt-plan]").last();
      await button.click();
      assert.equal((await state()).deliveryPlan?.receipts?.length,i+1,await button.locator("..").innerText());
      assert.equal((await state()).deliveryActuals.receipts.length,4);
    }
    await plan.locator("[data-action=add-delivery-plan]").scrollIntoViewIfNeeded();
    await shot("plan-footer");
    await p.reload();
    await act("detail");
    await act("edit");
    await f.locator("[data-unified-history-plan] summary").first().click();
    assert.equal(await plan.locator("[data-receipt-id]").count(),4);
    await plan.locator("[name=receipt-plan-confirmed]").check();
    await save();
    await act('edit');
    await act('edit-receipts');
    await shot('receipts');
    for(let i=0;i<4;i++){
      const row=actual.locator('[data-receipt-id]').nth(i);
      await actual.locator('[data-action=pick-receipt]').nth(i).click();
      await row.locator('[data-share]').nth(i).fill('20');
    }
    await add(actual,4,5);
    await save();
    await p.reload();
    const rows=(await state()).deliveryActuals.receipts;
    assert.equal(rows.length,5);
    assert.equal(new Set(rows.slice(0,4).map(r=>r.allocations[0].planId)).size,4);
    await act('detail');
    await act('edit');
    await f.locator('[data-unified-history-plan] summary').first().click();
    assert.ok(await plan.locator('[name=receipt-plan-confirmed]').isChecked());
    const prior=await state();
    await plan.locator('[name=receipts-amount]').first().fill('10');
    await plan.locator('[data-action=save-receipt-plan]').first().click();
    assert.match(await plan.locator('.plan-save small').first().innerText(), /超过应收金额/);
    assert.deepEqual(await state(),prior);
    await p.reload();
    await act('detail');
    await act('edit');
    await act('edit-receipts');
    await add(actual,5,36);
    const fx=actual.locator('[data-receipt-id]').last();
    await fx.locator('[name$="-currency"]').selectOption('人民币');
    await fx.locator('[name=actual-batch-receipts-usd]').fill('5.01');
    await fx.locator('[data-share]').first().fill('36');
    await fx.locator('[data-credit]').first().fill('5');
    assert.match(await fx.locator('[data-rate]').first().innerText(),/7.2/);
    await fx.locator('[data-credit]').first().scrollIntoViewIfNeeded();
    await shot('fx');
    await save();
    await p.reload();
    const saved=await state();
    assert.equal(saved.deliveryActuals.receipts.length,6);
    const part=saved.deliveryActuals.receipts[5].allocations[0];
    assert.equal(part.amount,36);
    assert.equal(part.credit,5);
    assert.equal(saved.deliveryActuals.receipts[5].usd,5.01);
    const {receiptProgress}=await import('../dist/delivery.mjs');
    assert.equal(receiptProgress(saved).items[0].balance,0);
    const [download] = await Promise.all([p.waitForEvent('download'),act('export-projects')]);
    await p.evaluate(k => localStorage.removeItem(k),key);
    await p.reload();
    await act('history');
    await act('history-xlsx');
    await p.setInputFiles('[name=workbook]', {
      name:'fx.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer:fs.readFileSync(await download.path())
    });
    await save();
    await act('history-confirm');
    assert.deepEqual((await state()).deliveryActuals.receipts[5].allocations[0],part);
    assert.equal((await state()).deliveryActuals.receipts[5].usd,5.01);
    console.log(mode,'4 allocations + 5th PASS; FX + XLSX PASS');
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
    ['-m', 'http.server', '18888', '--directory', process.env.WEBROOT || 'dist', '--bind', '127.0.0.1'],
    { stdio: 'ignore' }
  );
  try {
    const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-gpu'] });
    try {
      console.log('Chromium', b.version());
      await Promise.allSettled([
        verify(b, 'http://127.0.0.1:18888/', 'web'),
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
