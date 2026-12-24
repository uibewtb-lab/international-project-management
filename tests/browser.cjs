const waitState = require('./wait-state.cjs');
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
  p.setDefaultTimeout(9000);
  const errors = [];
  p.on('pageerror', (e) => {
    errors.push(e.stack);
    console.error(e.stack);
  });
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  const shot = (name) => p.screenshot({ path: path.join(out, mode + '-' + name + '.png') });
  const act = (a) =>
    p
      .locator('[data-action="' + a + '"]:visible')
      .first()
      .click();
  const save = () => p.locator('#editor .dialog-head button[type=submit]').click();
  const state = () => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]').at(-1), key);
  const f = p.locator('#editor form');
  const select = (n, value) => f.locator('[name=' + n + ']').selectOption(value);
  async function checkFinance(prefix, node, route) {
    const byName = name => f.locator('[name="' + name + '"]:visible').first();
    const name = prefix + '-' + node + '-';
    const currency = byName(name + 'contractCurrency');
    const original = await currency.inputValue();
    for (const value of ['欧元', '美元']) {
      await currency.selectOption(value);
      const box = suffix => byName(name + suffix).boundingBox();
      const amount = await box('contractAmount');
      const unit = await currency.boundingBox();
      const rate = await box('profitRate');
      assert.equal(amount.y, unit.y);
      assert.ok(amount.x < unit.x && rate.y > amount.y && rate.width > amount.width * 1.9);
      if (node === 'estimate' && route !== 'entry') {
        const report = await byName('review-estimate-partnerCostReport').boundingBox();
        assert.ok(report.y < amount.y && report.width === rate.width);
      }
      assert.equal(await byName(name + 'contractAmountUsd').count(), Number(value !== '美元'));
      if (value !== '美元') {
        const usd = await box('contractAmountUsd');
        assert.ok(usd.y > amount.y && usd.y < rate.y && usd.width === rate.width);
      }
      await currency.evaluate(el => el.scrollIntoView({block:'center'}));
      await shot(route + '-' + node + '-' + value);
    }
    await currency.selectOption(original);
  }
  const fill = (n, value) => f.locator('[name=' + n + ']:visible').fill(value);
  try {
    await p.goto(url + '#projects');
    await act('history'); await act('new');
    await fill('filed','2020-01');
    for (const [n, v] of Object.entries({ name: '验收样例', country: '示例国', owner: '业主', manager: '甲' }))
      await fill(n, v);
    await save();
    assert.equal((await state())?.name, '验收样例');
    await act('edit');
    await fill('manager', '乙');
    await save();
    assert.equal((await state()).manager, '乙');
    await act('progress');
    await f.locator('[name=node][value=approved]').check();
    await shot('progress');
    for (const node of ['estimate','budget']) {
      const checkbox = f.locator('[name=node][value=' + node + ']');
      await checkbox.check();
      await checkFinance('review', node, 'progress');
      await checkbox.uncheck();
    }
    const defaultMonth = await f.locator('[name=completed-approved]').inputValue();
    assert.equal(
      defaultMonth,
      await p.evaluate(() => {
        const d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      })
    );
    const month = '2021-02';
    await fill('completed-approved',month);
    await select('review-approved-initialTech', '评审通过');
    await select('approvalLevel', '一般项目');
    for (const [n, v] of Object.entries({
      memberName: '甲',
      memberRole: '经理',
      approvalAmount: '100',
      'plan-estimate': month,
      'plan-signed': month,
      'plan-effective': month
    }))
      await fill(n, v);
    await select('approvalCurrency', '美元');
    await select('approvalTender', '否');
    await save();
    assert.equal((await state()).nodes.approved, month);
    await p.reload();
    const download = async (locator) => {
      const [file] = await Promise.all([p.waitForEvent('download'), locator.click()]);
      return file.path();
    };
    const xlsx = await download(p.locator('[data-action=export-projects]'));
    await p.click('#open-offline-backup');
    const json = await download(p.locator('#export-backup'));
    const backup = JSON.parse(fs.readFileSync(json));
    assert.equal(backup.projects[0].nodes.approved, month);
    await p.evaluate((k) => localStorage.removeItem(k), key);
    await p.reload();
    await p.click('#open-offline-backup');
    await p.setInputFiles('#backup-file', {
      name: 'demo.json',
      mimeType: 'application/json',
      buffer: fs.readFileSync(json)
    });
    p.once('dialog', (d) => d.accept());
    await p.click('#import-backup');
    await waitState(p, (k) => !!localStorage.getItem(k), key);
    assert.equal((await state()).manager, '乙');
    await p.evaluate((k) => localStorage.removeItem(k), key);
    await p.reload();
    await act('history');
    await act('history-xlsx');
    await p.setInputFiles('[name=workbook]', {
      name: 'demo.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: fs.readFileSync(xlsx)
    });
    await save();
    await act('history-confirm');
    assert.equal((await state()).nodes.approved, month);
    console.log(mode, 'new/edit/progress, JSON and XLSX round trips PASS');
    await p.reload();
    await p.locator('[data-action=detail]').first().click();
    await act('rollback-progress');
    await fill('reason', '验收回退');
    await save();
    await p.reload();
    assert.ok(!(await state()).nodes.approved);
    console.log(mode, 'rollback PASS');
    await p.reload();
    const H = await import('../dist/history.mjs');
    const M = await import('../dist/model.mjs');
    let count = 0;
    let failures = 0,
      advanced = 0;
    for (const level of M.levels) {
      const applicable = H.historyApplicableNodes(level);
      for (const furthest of applicable) {
        for (const before of furthest === 'terminate'
          ? H.historyMarketingNodes.filter((k) => applicable.includes(k))
          : ['']) {
          const kind = ['terminate', 'close'].includes(furthest)
            ? 'C'
            : H.historyReachedNodes(level, furthest, before).includes('signed')
              ? 'B'
              : 'A';
          const name = '样例' + ++count;
          await act('history');
          await p.locator('[data-action="history-manual"][data-id="' + (kind==='C'?'B':kind) + '"]').click();
          await select('level', level);
          assert.deepEqual(
            await f.locator('[name=furthest] option').evaluateAll((opts) => opts.map((o) => o.value).filter(Boolean)),
            applicable.filter(k => kind==='platform' || (kind==='A')===['filed','approved','salesTeam','estimate'].includes(k))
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
          if (level === '重点项目' && furthest === 'budget') {
            await f.locator('[name=adjustment-budget-enabled]').scrollIntoViewIfNeeded();
            await shot('budget');
            for (const node of ['estimate','budget']) await checkFinance('history', node, 'entry');
            for (const k of ['estimate', 'budget']) {
              const prefix = 'adjustment-' + k + '-';
              await f.locator('[name=' + prefix + 'enabled]').check();
              await fill(prefix + 'month', '2021-01');
              await fill(prefix + 'amount', '110');
              await select(prefix + 'currency', '美元');
              await fill(prefix + 'profitRate', '9');
              const group = f.locator('[data-adjustment-fields="'+k+'"]');
              const add = group.locator('[data-action=add-adjustment]');
              await add.click();
              const row = group.locator('.adjustment-row').last();
              await row.locator('[name$="-month"]').fill('2021-01');
              await row.locator('[name$="-amount"]').fill('115');
              await row.locator('select').selectOption('欧元');
              await row.locator('[name$="-profitRate"]').fill('8');
              await add.click();
              await row.locator('[data-action=remove-adjustment]').click();
              assert.equal(await group.locator('.adjustment-row').count(),2);
              await group.evaluate(el=>el.scrollIntoView({block:'center'}));
              await group.screenshot({path:path.join(out,mode+'-'+k+'-revisions.png')});
            }
            await shot('adjustment');
          }
          await save();
          const stored = await state();
          if (stored?.name !== name)
            throw Error(
              [
                level,
                furthest,
                before,
                await f.evaluate((f) => [...f.querySelectorAll(':invalid')].map((e) => e.name)),
                (await f.innerText()).slice(0, 145)
              ].join('|')
            );
          assert.equal(H.recordedHistoryFurthest(stored), furthest);
          if (furthest === "forecast") {
            const detail = await p.locator("#editor").innerText();
            assert.match(detail, /下一待办\s*最终验收/);
            assert.ok(detail.includes("记录不全"));
            await shot("forecast");
          }
          await act('edit');
          if (level === '一般项目' && furthest === 'budget') {
            for (const node of ['estimate','budget']) await checkFinance('history', node, 'edit');
            for (let i = 1; i <= 5; i++) {
              await act('add-contract');
              const card = f.locator('.contract-draft').last();
              await card.locator('[name=vendor]').fill('示例单位' + i);
              if (i === 5) break;
              for (const [n, v] of Object.entries({
                title: '编号' + i,
                contractMonth: '2021-02',
                amount: '10',
                content: '服务'
              }))
                await card.locator('[name=' + n + ']').fill(v);
              await card.locator('[name=currency]').selectOption('人民币');
              await card.locator('[data-action=save-single-contract]').click();
              assert.equal((await state()).subcontracts.length, i);
            }
            await p.reload();
            assert.equal((await state()).subcontracts.length, 4);
            console.log(mode, '4 persisted, unfinished fifth discarded PASS');
            await p
              .locator('[data-action=detail][data-id="' + stored.id + '"]')
              .first()
              .click();
            await act('edit');
          }
          await fill('manager', '丙');
          if (count === 1) {
            await fill('edit-issue', '协调事项');
            await shot('follow');
            const header = p.locator('#editor .dialog-head');
            const top = (await header.boundingBox()).y;
            await p.locator('#editor').evaluate((e) => {
              e.scrollTop = e.scrollHeight;
            });
            assert.ok(Math.abs(top - (await header.boundingBox()).y) < 2);
            await p.setViewportSize({ width: 390, height: 844 });
            await f.locator('[name=edit-issue]').scrollIntoViewIfNeeded();
            await shot('narrow');
            assert.ok(await p.locator('#editor').evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
            await p.setViewportSize({ width: 1440, height: 900 });
          }
          await save();
          const edited = await state();
          assert.equal(edited.manager, '丙');
          assert.deepEqual(edited.nodes, stored.nodes);
          if (level === '重点项目' && furthest === 'budget') {
            for (const k of ['estimate', 'budget']) {
              assert.equal(edited.financialAdjustments[k].amount, 115);
              assert.equal(edited.financialAdjustments[k].earlier[0].amount, 110);
            }
            const summary = await p.locator('#editor .fieldset').filter({hasText:'审批与条件核验记录'}).last().innerText();
            assert.match(summary,/第 2 次概算调整[\s\S]*签约年月[\s\S]*第 2 次预算调整/);
            await act('progress');
            await f.locator('[name=adjustment-budget-enabled]').check();
            const group = f.locator('[data-adjustment-fields=budget]');
            await group.locator('[data-action=add-adjustment]').click();
            const last = group.locator('.adjustment-row').last();
            await last.locator('input[type=month]').fill('2021-02');
            await last.locator('[name$="-amount"]').fill('120');
            await last.locator('select').selectOption('美元');
            await last.locator('[name$="-profitRate"]').fill('10');
            await save();
            assert.equal((await state()).financialAdjustments.budget.amount,120);
            await act('edit');
            await group.locator('[name$="-amount"]').nth(1).fill('116');
            await save();
            const revised = (await state()).financialAdjustments.budget;
            assert.deepEqual(revised.earlier.map(row=>row.amount),[110,116]);
            assert.equal(revised.amount,120);
            console.log(mode, 'adjustments PASS');
          }
          if (kind === 'C') {
            assert.equal(await p.getByRole('button', { name: '推进节点', exact: true }).count(), 0);
            const extra = p.locator('#editor [data-action=progress]:visible');
            if (await extra.count()) {
              assert.equal(await extra.innerText(), '登记交付记录');
              await extra.click();
              assert.equal(await p.locator('#dialog-title').innerText(), '登记交付记录');
              assert.equal(await f.locator('[name=node]:visible').count(), 0);
              if (level === '一般项目') await shot('closed');
            }
          }
          if (kind !== 'C') {
            await act('progress');
            await f.waitFor();
            const next = M.pending(edited).find(
              (k) => applicable.includes(k) && !['terminate', 'settlement'].includes(k)
            );
            await f.locator('[name=node][value="' + next + '"]').check();
            if (next === 'approved' && level === '重点项目')
              await f.locator('[name=approvalTeam][value=established]').check();
            await f.evaluate((form, next) => {
              for (const e of form.elements) {
                if (!e.name || e.disabled || !e.offsetWidth || ['checkbox', 'radio'].includes(e.type)) continue;
                const n = e.name;
                let v = {
                  memberName: '甲',
                  memberRole: '经理',
                  approvalAmount: '100',
                  approvalCurrency: '美元',
                  approvalTender: '否',
                  contractAmount: '100',
                  contractCurrency: '美元',
                  effectiveActualAmount: '100',
                  effectiveActualCurrency: '美元'
                }[n];
                if (n === 'completed-' + next) v = '2021-03';
                if (n.startsWith('review-' + next + '-')) {
                  if (e.options) v = Array.from(e.options).find((o) => o.value)?.value;
                  if (n.endsWith('contractAmount')) v = '100';
                  if (n.endsWith('profitRate')) v = '10';
                }
                if (n.startsWith('plan-') && e.type === 'month') v = '2021-04';
                if (v) {
                  e.value = v;
                  for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true }));
                }
              }
            }, next);
            await save();

            if ((await state()).nodes[next] !== '2021-03') {
              console.error(
                'BLOCK',
                level,
                furthest,
                next,
                await f.evaluate((form) => [...form.querySelectorAll(':invalid')].map((e) => e.name).join(',')),
                (await f.innerText()).slice(0, 145)
              );
              failures++;
            } else {
              await p.reload();
              assert.equal((await state()).nodes[next], '2021-03');
              advanced++;
            }
          }
          await p.reload();
          assert.equal((await state()).manager, '丙');
          console.log(mode, level, kind, furthest, before, 'OK');
        }
      }
    }
    assert.equal(count, 48);
    console.log(mode, { advanced, failures });
    assert.equal(advanced, 30);
    for (const page of ['overview', 'matrix', 'alerts', 'projects']) {
      await p.locator('#nav a[href="#' + page + '"]').click();
      await waitState(p, (page) => location.hash === '#' + page, page);
      await p.waitForTimeout(100);
      assert.ok((await p.locator('#content').innerText()).trim());
    }
    assert.deepEqual(errors, []);
    console.log(mode, 'PASS', count);
  } catch (err) {
    await shot('failure');
    console.error((await p.locator('#editor').innerText()).slice(0, 250));
    throw err;
  } finally {
    await p.close();
  }
}
(async () => {
  const server = spawn(
    process.env.PYTHON || 'python3',
    ['-m', 'http.server', '18883', '--directory', process.env.WEBROOT || 'dist', '--bind', '127.0.0.1'],
    { stdio: 'ignore' }
  );
  try {
    const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-gpu'] });
    try {
      console.log('Chromium', b.version());
      await Promise.allSettled([
        verify(b, 'http://127.0.0.1:18883/', 'web'),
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
