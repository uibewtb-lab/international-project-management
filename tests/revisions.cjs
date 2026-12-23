const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-gpu'] });
  const p = await b.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.setDefaultTimeout(5000);
  try {
    const key = 'intl-project-desk-v1';
    const receipt = {
      id: 'r',
      name: '提前到账',
      month: '2025-03',
      managed: true,
      amount: 110,
      currency: '美元',
      allocations: []
    };
    const sample = {
      id: 'rev',
      name: '修订场景',
      level: '一般项目',
      department: '非洲一部',
      country: '示例国',
      owner: '甲',
      manager: '乙',
      nodes: {
        filed: '2024-01',
        approved: '2024-02',
        estimate: '2024-03',
        signed: '2024-04',
        effective: '2024-05'
      },
      plan: {},
      teams: {},
      contract: { amount: 100, currency: '美元' },
      effectiveActualMoney: { amount: 100, currency: '美元' },
      financialAdjustments: { estimate: { month: '2024-03', amount: 99, currency: '美元', profitRate: 8 } },
      reviews: { estimate: { contractAmount: 100, contractCurrency: '美元', profitRate: 10 } },
      deliveryActuals: { receipts: [receipt] }
    };
    await p.goto(
      (process.env.REVISION_URL || pathToFileURL('build/package/Open-Offline.html').href) + '#projects'
    );
    await p.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify([v])), [key, sample]);
    const state = () => p.evaluate((k) => JSON.parse(localStorage.getItem(k))[0], key);
    const act = (a) =>
      p
        .locator('[data-action="' + a + '"]:visible')
        .first()
        .click();
    const f = p.locator('#editor form');
    async function open(mode) {
      await p.reload();
      await act('detail');
      await act(mode);
      assert.equal(await f.locator('[name=adjustment-estimate-enabled]').count(), 0);
      assert.doesNotMatch(await f.innerText(), /采购成本变化请核对预算/);
      await p.locator('.form-index option').filter({hasText:'对外合同修订'}).waitFor({state:'attached'});
      assert.equal(await f.locator('[data-revisions]').evaluate(el => !!el.parentElement.closest('.fieldset')), false);
    }
    async function save() {
      await p.locator('#editor .dialog-head button[type=submit]').click();
      assert.equal(
        await f.count(),
        0,
        JSON.stringify([
          errors,
          await p.locator('#editor .validation').allTextContents(),
          await p.locator('#editor :invalid').evaluateAll((ns) => ns.map((n) => n.name))
        ])
      );
    }
    async function revision(month, money, note) {
      const r = f.locator('[data-revision-row]').last();
      await r.locator('[type=month]').fill(month);
      await r.locator('[value="' + (money ? '是' : '否') + '"]').check();
      assert.equal(await r.locator('[data-revision-money]').isVisible(), !!money);
      if (money) {
        await r.locator('select').selectOption(money > 0 ? '调增' : '调减');
        await r.locator('[data-money]').fill(String(Math.abs(money)));
      }
      await r.locator('textarea').fill(note);
    }
    await open('progress');
    await f.locator('[name=reviseContract]').check();
    await revision('2025-04', 20, '增加供货');
    await f.locator('[name=effectiveFollowUp]').check();
    await act('increase-effective');
    const moneyBox = f.locator('[name=effectiveEventAmount]').last();
    await moneyBox.fill('17770000.00');
    for (const width of [1440,1024,390]) {
      await p.setViewportSize({width,height:900});
      await moneyBox.focus();
      const gap = await moneyBox.evaluate(el => el.closest('[data-effective-editor]').querySelector('[data-action=increase-effective]').getBoundingClientRect().top - el.getBoundingClientRect().bottom);
      assert.ok(gap >= 10, 'effective actions gap ' + gap);
      await f.locator('[data-effective-editor]').first().screenshot({path:'build/effective-gap-'+width+'.png'});
    }
    await p.setViewportSize({width:1440,height:900});
    await f.locator('[name=effectiveEventMonth]').last().fill('2025-03');
    await f.locator('[name=effectiveEventAmount]').last().fill('20');
    await p.locator('#editor .dialog-head button[type=submit]').click();
    assert.match(await f.locator('.validation').first().innerText(), /签约金额/);
    assert.equal((await state()).contractRevisions, undefined);
    await f.locator('[name=effectiveEventMonth]').last().fill('2025-04');
    await save();
    assert.deepEqual(
      (await state()).effectiveEvents.map((r) => r.amount),
      [100, 20]
    );
    await open('edit');
    await f.locator('[data-revision-row] textarea').fill('补充协议增供');
    await act('add-revision');
    await revision('2025-05', 0, '调整交付周期和付款比例');
    for (const width of [1440, 1024, 390]) {
      await p.setViewportSize({ width, height: 900 });
      const panel = f.locator('[data-revisions]');
      assert.ok(await panel.evaluate((n) => n.scrollWidth <= n.clientWidth + 1));
      await panel.screenshot({ path: 'build/revision-' + width + '.png' });
    }
    await save();
    await open('progress');
    await f.locator('[name=reviseContract]').check();
    await revision('2025-06', -10, '调减数量');
    await save();
    await p.reload();
    const result = await state();
    assert.deepEqual(
      result.contractRevisions.map((r) => r.delta),
      [20, 0, -10]
    );
    assert.equal(result.contractRevisions[0].note, '补充协议增供');
    assert.equal(result.contract.amount, 100);
    assert.deepEqual(result.deliveryActuals.receipts, [receipt]);
    assert.deepEqual(
      result.effectiveEvents.map((r) => r.amount),
      [100, 20]
    );
    await act('detail');
    assert.match(await p.locator('#editor').innerText(), /超过现行合同额 10/);
    await p.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify([v])), [key, sample]);
    await open('edit');
    await f.locator('[name=reviseContract]').check();
    await revision('2025-04', 15, '先到账后补签');
    await act('increase-effective');
    await f.locator('[name=effectiveEventMonth]').last().fill('2025-05');
    await f.locator('[name=effectiveEventAmount]').last().fill('15');
    await save();
    assert.deepEqual(
      (await state()).effectiveEvents.map((r) => r.amount),
      [100, 15]
    );
    assert.deepEqual((await state()).deliveryActuals.receipts, [receipt]);
    await open('progress');
    await f.locator('[name=reviseContract]').check();
    await revision('2025-06', 0, '修订质保期');
    await save();
    assert.deepEqual(
      (await state()).contractRevisions.map((r) => r.delta),
      [15, 0]
    );
    const budgeted = await state();
    budgeted.nodes.budget = '2024-06';
    budgeted.reviews.budget = { contractAmount: 100, contractCurrency: '美元', profitRate: 10 };
    await p.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify([v])), [key, budgeted]);
    await open('edit');
    await f.locator('[name=budgetReviewed]').check();
    await f.locator('[name=budgetReviewNote]').fill('已核对审批范围，预算不变');
    await save();
    await p.reload();
    await act('detail');
    assert.match(await p.locator('#editor').innerText(), /已核对审批范围/);
    assert.equal((await state()).reviews.budget.contractAmount, 100);
    await open('progress');
    await f.locator('[name=reviseContract]').check();
    await revision('2025-07', -5, '调减');
    await save();
    await open('edit');
    assert.ok(await f.locator('[name=budgetReviewed]').isVisible());
    assert.equal((await state()).reviews.budget.contractAmount, 100);
    // Original budget -> revised contract -> first adjustment -> second adjustment.
    async function adjustBudget(month, amount) {
      const enabled = f.locator('[name=adjustment-budget-enabled]');
      if (!(await enabled.isChecked())) await enabled.check();
      else await f.locator('[data-adjustment-fields=budget] [data-action=add-adjustment]').click();
      const last = (field) => f.locator('[name=adjustment-budget-' + field + ']').last();
      await last('month').fill(month);
      await last('amount').fill(amount);
      await last('currency').selectOption('美元');
      await last('profitRate').fill('10');
      await save();
    }
    await adjustBudget('2025-08', '108');
    await open('edit');
    assert.match(await f.locator('[data-revisions]').innerText(), /合同额比预算高 2.00/);
    await open('progress');
    await adjustBudget('2025-09', '110');
    await p.reload();
    await act('detail');
    assert.match(await p.locator('#editor').innerText(), /最新调整预算 110.00 美元。金额一致/);
    const afterApproval = await state();
    assert.equal(afterApproval.nodes.budget, '2024-06');
    assert.equal(afterApproval.reviews.budget.contractAmount, 100);
    assert.equal(afterApproval.financialAdjustments.budget.earlier[0].amount, 108);
    assert.equal(afterApproval.financialAdjustments.budget.amount, 110);
    assert.deepEqual(afterApproval.deliveryActuals.receipts, [receipt]);
    assert.deepEqual(
      afterApproval.effectiveEvents.map((r) => r.amount),
      [100, 15]
    );
    await open('edit');
    assert.equal(await f.locator('[name=budgetReviewed]').count(), 0);
    await open('progress');
    await f.locator('[name=reviseContract]').check();
    await revision('2025-10', 20, '已批预算后再次增签');
    await save();
    assert.equal((await state()).financialAdjustments.budget.amount, 110);
    await open('progress');
    assert.match(await f.innerText(), /合同额比预算高 20.00/);
    await adjustBudget('2025-11', '130');
    const final = await state();
    assert.deepEqual(
      final.financialAdjustments.budget.earlier.map((r) => r.amount),
      [108, 110]
    );
    assert.equal(final.financialAdjustments.budget.amount, 130);
    assert.equal(final.reviews.budget.contractAmount, 100);
    assert.deepEqual(final.effectiveEvents, afterApproval.effectiveEvents);
    assert.deepEqual(final.deliveryActuals.receipts, [receipt]);
    await p.reload();
    await act('detail');
    assert.match(await p.locator('#editor').innerText(), /最新调整预算 130.00 美元。金额一致/);
    const history = p.locator('#editor [data-review-history]');
    const log = await history.innerText();
    assert.match(log, /签约年月[\s\S]*合同首次生效[\s\S]*预算[\s\S]*先到账后补签[\s\S]*增加合同生效额[\s\S]*修订质保期[\s\S]*调减[\s\S]*第 1 次预算调整[\s\S]*第 2 次预算调整[\s\S]*已批预算后再次增签[\s\S]*第 3 次预算调整/);
    assert.deepEqual(final.financialAdjustments.estimate, sample.financialAdjustments.estimate);
    assert.match(log, /第 1 次概算调整[\s\S]*99.00[\s\S]*签约年月/);
    assert.match(log, /已核对审批范围，预算不变/);
    assert.equal(await history.locator('strong').filter({hasText: /^第 . 次合同修订$/}).count(), 4);
    assert.equal(await history.evaluate((el) => !el.nextElementSibling), true);
    for (const width of [1440, 1024, 390]) {
      await p.setViewportSize({ width, height: 900 });
      await history.locator("li").last().scrollIntoViewIfNeeded();
      await p.screenshot({ path: "build/history-" + width + ".png" });
    }
    assert.deepEqual(errors, []);
    console.log('PASS approved budget -> revisions -> successive approved adjustments');
    console.log('PASS revision entry, prior receipt, edit, cancellation limits and reload');
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
