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
    const execution=f.locator('[data-execution-plan]');
    await execution.locator('[data-mirror="optional-training"]').selectOption('applicable');
    await f.locator("[data-history-delivery] > summary").click();
    await select('plan-factory-applicability','applicable');
    assert.equal(await execution.locator('[data-mirror="plan-factory-applicability"]').inputValue(),'applicable');
    const kinds=['training','factory','shipments','provisional','finalAcceptance'];
    for(const [i,kind] of kinds.entries()){
      const section=execution.locator('[data-delivery-plan="'+(kind==='finalAcceptance'?'provisional':kind)+'"]');
      await section.locator('[data-action=add-delivery-plan]').click();
      const row=section.locator('.delivery-plan-row').last();
      if(i>=3) await row.locator('[data-acceptance-kind]').selectOption(kind);
      await row.locator('[name$="-name"]').fill('批次1');
      await row.locator('[name$="-month"]').fill('2021-0'+(i+2));
      if(kind==='training')await row.locator('[name$="-venue"]').selectOption('现场培训');
    }
    await save();
    assert.equal((await state()).optionalExecution.training,'applicable');
    assert.equal((await state()).optionalExecution.factoryAcceptance,'applicable');
    await act('edit');
    await act('edit-receipts');
    for(let i=0;i<4;i++) await add(actual,i,20);
    await save();
    await act('edit');
    assert.equal(await f.locator('[data-action=shipment-edit]').count(),1);
    await fill('manager','乙');
    await act('edit-receipts');
    await shot('receipts');
    for(let i=0;i<4;i++){
      const row=actual.locator('[data-receipt-id]').nth(i);
      await actual.locator('[data-action=pick-receipt]').nth(i).click();
      await row.locator('[data-share]').nth(i).fill('20');
    }
    await save();
    await act('edit');
    await act('edit-receipts');
    assert.equal((await state()).manager,'乙');
    await add(actual,4,5);
    await save();
    await p.reload();
    const rows=(await state()).deliveryActuals.receipts;
    assert.equal(rows.length,5);
    assert.equal(new Set(rows.slice(0,4).map(r=>r.allocations[0].planId)).size,4);
    console.log(mode,'4 allocations + 5th PASS');
    await p.locator('[data-action=detail]').first().click();
    await act('progress');
    await f.locator('[name=batchNode][value=receipts]').check();
    await add(f.locator('#progress-batch-receipts'),5,5);
    await save();
    assert.equal((await state()).deliveryActuals.receipts.length,6);
    for(const [kind,button] of Object.entries({shipments:'shipment-edit',factory:'acceptance-factory',provisional:'acceptance-provisional',finalAcceptance:'acceptance-provisional',training:'training-edit'})){
      for(let i=1;i<=2;i++){
        if (!(await p.locator('#history-manual').count())) await act('edit');
        await act(button);
        if(kind==='training') await select('optional-training','applicable');
        const section=f.locator('[data-actual-batches]');
        await section.locator('[data-action=add-delivery-plan]').click();
        const row=section.locator('.delivery-plan-row').last();
        if(kind==='provisional'||kind==='finalAcceptance') await row.locator('[data-acceptance-kind]').selectOption(kind);
        await row.locator('[name$="-name"]').fill('批次'+i);
        await row.locator('[name$="-month"]').fill('2021-01');
        if(kind==='training') await row.locator('[name$="-venue"]').selectOption('现场培训');
        await save();
        assert.equal((await state()).deliveryActuals[kind]?.length,i,kind);
      }
      console.log(mode,kind,'PASS');
    }
    await p.goto(url+'#matrix');
    await p.reload();
    await p.waitForSelector('.matrix-actual-row');
    const info=await p.evaluate(()=>['plan','actual'].map(type=>[...document.querySelectorAll('.matrix-'+type+'-row template')].flatMap(t=>[...t.content.querySelectorAll('.matrix-entry')].map(e=>e.title))));
    console.log(mode,info.map(row=>row.filter(x=>x.includes('批次1'))));
    for(const [i,kind] of kinds.entries()){
      const month='2021-0'+(i+2);
      assert.equal((await state()).deliveryPlan[kind][0].month,month);
      assert.ok(info[0].some(x=>x.includes('批次1')&&x.includes('计划／截止 '+month)));
      assert.ok(info[1].some(x=>x.includes('批次1')&&x.includes('实际 2021-01')&&x.includes('计划／截止 '+month)));
    }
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
    ['-m', 'http.server', '18889', '--directory', process.env.WEBROOT || 'dist', '--bind', '127.0.0.1'],
    { stdio: 'ignore' }
  );
  try {
    const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-gpu'] });
    try {
      console.log('Chromium', b.version());
      await Promise.allSettled([
        verify(b, 'http://127.0.0.1:18889/', 'web'),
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
