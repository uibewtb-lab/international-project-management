const { chromium } = require('playwright-core');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-gpu'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(6000);
    await page.goto(
      (process.env.TEST_EXTERNAL_URL || pathToFileURL('build/package/Open-Offline.html').href) + '#projects'
    );
    const key = 'intl-external-contracts-v1';
    const base = {
      id: 'qa',
      name: '框架测试',
      level: '一般项目',
      department: '非洲一部',
      country: '示例国',
      owner: '甲',
      manager: '乙',
      nodes: { filed: '2024-01', approved: '2024-02', estimate: '2024-03', signed: '2024-04' },
      plan: {},
      reviews: { estimate: { contractCurrency: '美元', contractAmount: 100 } },
      teams: {},
      contract: { currency: '美元', amount: 100 }
    };
    await page.evaluate(
      ([key, p]) => {
        localStorage.setItem('intl-project-desk-v1', 'KEEP');
        localStorage.setItem(key, JSON.stringify([p]));
      },
      [key, base]
    );
    await page.reload();
    const open = () => page.locator('[data-action=detail][data-id=qa]').first().click();
    await open();
    const state = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k))[0], key);
    async function submit(mode, values, index = 0) {
      await page
        .locator('[data-mode="' + mode + '"]')
        .nth(index)
        .click();
      for (const [k, v] of Object.entries(values)) {
        const field = page.locator('#external-form [name="' + k + '"]');
        if (await field.evaluate((n) => n.tagName === 'SELECT')) await field.selectOption(v);
        else await field.fill(v);
      }
      await page.click('[form=external-form]');
      if (await page.locator('#external-form').count())
        console.log(
          errors,
          await page.locator('#external-form :invalid').evaluateAll((ns) => ns.map((n) => n.name))
        );
      assert.equal(
        await page.locator('#external-form').count(),
        0,
        await page.locator('#dialog-content').innerText()
      );
    }
    await submit('签约', { kind: '上限框架', no: 'P', signed: '2024-04-02', batch: '首签', scope: '一致' });
    await submit('执行', { lines: 'A|40\nB|60', batch: '二批', signed: '2025-01-01', scope: '一致' });
    await submit('履约', { step: '生效', date: '2025-01-03', amount: '40' }, 1);
    await submit(
      '变更',
      { no: 'C1', signed: '2025-02-01', date: '2025-02-02', reason: '调整', delta: '-10' },
      1
    );
    assert.equal((await state()).external.alerts[0].diff, 10);
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.screenshot({ path: 'build/external-' + width + '.png' });
      assert.ok(await page.locator('.ext').evaluate((n) => n.scrollWidth <= n.clientWidth + 1));
    }
    await page.reload();
    await open();
    await submit('撤销', { reason: '复核撤销' });
    assert.equal((await state()).external.alerts.length, 0);
    assert.equal(await page.evaluate(() => localStorage.getItem('intl-project-desk-v1')), 'KEEP');
    delete base.nodes.signed;
    base.contract = null;
    await page.evaluate(([k, p]) => localStorage.setItem(k, JSON.stringify([p])), [key, base]);
    await page.reload();
    await open();
    await submit('签约', {
      kind: '无金额框架',
      no: 'F',
      signed: '2024-05-11',
      batch: '框架批次',
      scope: '一致'
    });
    assert.equal((await state()).nodes.signed, '2024-05');
    assert.equal((await state()).external.contracts[0].amount, null);
    await submit('概算', { no: '二次审批', date: '2024-06-01', amount: '50', reason: '一期先签' });
    await submit('执行', {
      lines: '一期|50',
      estimate: '二次审批',
      batch: '一期批次',
      signed: '2024-07-01',
      scope: '一致'
    });
    assert.equal((await state()).external.contracts[1].estimate, '二次审批');
    assert.deepEqual(errors, []);
    console.log('PASS external browser, storage isolation, contract alert and cancellation');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
