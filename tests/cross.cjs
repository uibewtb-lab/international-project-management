const waitState = require('./wait-state.cjs');
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const path = require('node:path');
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
  const act = (a) =>
    p
      .locator('[data-action="' + a + '"]:visible')
      .first()
      .click();
  const save = () => p.locator('#editor .dialog-head button[type=submit]').click();
  const state = () => p.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]').at(-1), key);
  const f = p.locator('#editor form');
  const select = (n, value) => f.locator('[name=' + n + ']').selectOption(value);
  const fill = (n, value) => f.locator('[name=' + n + ']:visible').fill(value);

  p.setDefaultTimeout(15000);
  const { level, furthest, before } = mode;
  let count = 0,
    step = 'create',
    trace = [];
  mode.revisionCases = 0;
  mode.signingCases = 0;
  try {
    const platform = process.argv[3] === 'platform';
    const route = platform ? undefined : process.argv[3];
    mode.route = process.argv[3] || 'manual';
    await p.goto(
      (route === 'legacy' ? pathToFileURL(process.env.LEGACY_HTML || 'tests/fixtures/v138.9.html').href : url) +
        '#projects',
    );
    const H = await import('../dist/history.mjs'),
      applicable = H.historyApplicableNodes(level);
    async function rejectDate(field, month, expected) {
      const input = f.locator('[name="'+field+'"]:visible');
      const initial = await input.inputValue();
      const beforeSave = await state();
      await input.fill(month);
      await save();
      assert.deepEqual(await state(),beforeSave,field+' '+month+' persisted');
      assert.ok((await p.locator('#editor').innerText()).includes(expected),field+' missing '+expected);
      await input.fill(initial);
    }
    const enterHistory = async name => f.evaluate((form, name) => {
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
            currency: '欧元',
            usd: '120',
            effectiveActualAmount: '100',
            effectiveActualCurrency: '欧元',
          }[n];
          if (
            !/^actual-(shipment|factoryAcceptance|training|acceptance|finalAcceptance|batch-)/.test(n) &&
            n.startsWith('actual-') &&
            e.type === 'text'
          )
            v = '2021-01';
          if (/^history-(estimate|budget)-/.test(n))
            v = n.endsWith('Currency') ? '美元' : n.endsWith('profitRate') ? '10' : '100';
          if (v) {
            e.value = v;
            for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true }));
          }
        }
      }, name);
    if (furthest === 'new') {
      if (route !== 'legacy') await act('history');
      await act('new');
      await select('level', level);
      for (const [n, v] of Object.entries({
        filed: '2021-01',
        name: '项目',
        country: '示例国',
        owner: '客户',
        manager: '甲',
      }))
        await fill(n, v);
      if (level === '小额纯贸易')
        for (const k of ['estimate', 'signed', 'effective']) await fill('plan-' + k, '2021-01');
    } else {
      const kind = platform ? 'platform' : ['terminate', 'close'].includes(furthest)
        ? 'C'
        : H.historyReachedNodes(level, furthest, before).includes('signed')
          ? 'B'
          : 'A';
      const name = '样例' + ++count;
      await act('history');
      await p.locator('[data-action="history-manual"][data-id="' + (kind==='C'?'B':kind) + '"]').click();
      await select('level', level);
      assert.deepEqual(
        await f
          .locator('[name=furthest] option')
          .evaluateAll((opts) => opts.map((o) => o.value).filter(Boolean)),
        applicable.filter(k => kind==='platform' || (kind==='A')===['filed','approved','salesTeam','estimate'].includes(k)),
      );
      await select('furthest', furthest);
      if (before) await select('beforeTermination', before);
      await enterHistory(name);
    }
    if (furthest === 'forecast') {
      assert.equal(await f.locator('[name=actual-settlement]').evaluate(e => e.required), false);
      await fill('actual-settlement', '');
    }
    if (furthest === 'final') await fill('actual-forecast','');
    if (furthest === 'close') {
      await rejectDate('actual-signed','2021-02','生效不能早于对外合同');
      await rejectDate('actual-estimate','2021-02','对外合同（签约）不能早于概算');
      if(level!=='小额纯贸易') await rejectDate('actual-approved','2021-02','概算不能早于立项');
      await rejectDate('actual-budget','2021-02','履约关闭不能早于预算');
      await rejectDate('actual-forecast','2021-03','履约关闭不能早于预决算');
    }
    const exemptEntry = ['signed','close'].includes(furthest);
    if (exemptEntry) await fill('history-estimate-contractAmount','90');
    await save();
    if (exemptEntry) {
      const imported=await state();
      assert.equal(imported.signingOrigin,platform?'platform':furthest==='signed'?'B':'C');
      assert.equal(imported.reviews.estimate.contractAmount,90);
      assert.equal(imported.contract.usd,120);
    }
    if (platform) assert.ok((await state()).history.platformTransfer);
    if (route) {
      const source = await state();
      step = route;
      await p.reload();
      const download = async (locator) => {
        const [file] = await Promise.all([p.waitForEvent('download'), locator.click()]);
        return file.path();
      };
      if (route === 'legacy' || route === 'json') {
        await p.click('#open-offline-backup');
        const json = await download(p.locator('#export-backup'));
        if (route === 'legacy') {
          await p.goto(url + '#projects');
          assert.deepEqual((await state()).nodes, source.nodes);
        }
        // Test import into an empty, isolated browser context even when file URLs share storage.
        await p.evaluate(k => localStorage.removeItem(k), key);
        await p.reload();
        assert.equal(await state(), undefined);
        await p.click('#open-offline-backup');
        await p.setInputFiles('#backup-file', {
          name: 'old.json',
          mimeType: 'application/json',
          buffer: fs.readFileSync(json),
        });
        p.once('dialog', (d) => d.accept());
        await p.click('#import-backup');
        await waitState(p, (k) => !!localStorage.getItem(k), key);
      } else {
        const xlsx = await download(p.locator('[data-action=export-projects]'));
        await p.evaluate((k) => localStorage.removeItem(k), key);
        await p.reload();
        await act('history');
        await act('history-xlsx');
        await p.setInputFiles('[name=workbook]', {
          name: 'demo.xlsx',
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          buffer: fs.readFileSync(xlsx),
        });
        await save();
        await act('history-confirm');
      }
      const imported = await state();
      assert.equal(imported.level, level);
      if (route==='excel' && source.nodes.deliveryTeam && ['signed','effective'].includes(furthest)) assert.equal(imported.history.furthest,furthest);
      for (const [k,v] of Object.entries(source.nodes))
        if(v) assert.equal(imported.nodes[k], v, route+' lost '+k);
      if(source.contract?.amount) assert.equal(imported.contract?.amount,source.contract.amount);
    }
    const edit = async () => {
      const a = await state();
      assert.ok(a);
      step += ' edit';
      await p.reload();
      await act('detail');
      await act('edit');
      if (!trace.length && (!route || furthest === 'new')) {
        // Change only the milestone. Exercise both directions without saving this draft.
        const result = await f.evaluate(form => {
          const pick = node => {
            form.elements.furthest.value = node;
            form.elements.furthest.dispatchEvent(new Event('change', { bubbles: true }));
          };
          const card = selector => form.querySelector(selector);
          const plan = card('[data-unified-history-plan]');
          plan.open = true;
          const stages = [];
          for (const node of ['close','filed','signed','budget','terminate','close']) {
            pick(node);
            const execution = card('[data-execution-plan]');
            const delivery = card('[data-history-delivery],[data-edit-delivery]');
            stages.push([form.elements.kind.value, !execution.hidden && !execution.disabled,
              !card('[data-history-receipts]').hidden, Boolean(delivery && !delivery.hidden),
              !card('[data-history-execution]').hidden, !card('#history-subcontracts').hidden]);
            if (stages.length === 1) form.elements['actual-budget'].value = '2023-07';
          }
          return [stages, form.elements['actual-budget'].value];
        });
        const closed = ['C',true,true,true,false,true];
        assert.deepEqual(result, [[closed, ['A',false,false,false,false,false],
          ['B',true,true,true,true,false], ['B',true,true,true,true,true],
          ['C',false,false,false,false,false], closed], '2023-07']);
        assert.deepEqual(await state(), a);
        await p.reload();
        await act('detail');
        await act('edit');
      }
      if (step === 'close edit' || furthest === 'close') {
        await rejectDate('actual-signed','2023-01','预算不能早于对外合同');
        await rejectDate('actual-estimate','2023-01','对外合同（签约）不能早于概算');
        if(level!=='小额纯贸易') await rejectDate('actual-approved','2023-01','概算不能早于立项');
        if (step==='close edit' && a.nodes.final==='2022-04') await rejectDate('actual-close','2022-03','履约关闭不能早于决算');
      }
      if (step === 'forecast edit' && a.nodes.budget === '2021-08')
        await rejectDate('actual-forecast','2021-07','预决算不能早于预算');
      if (step === 'close edit')
        await rejectDate('actual-budget','2022-06','履约关闭不能早于预算');
      if (step === 'final edit' && a.nodes.forecast === '2022-02')
        await rejectDate('actual-final','2022-01','决算不能早于预决算');
      if (a.nodes.final && !a.nodes.forecast) {
        await rejectDate('actual-forecast','2023-01','决算不能早于预决算');
      }
      if (step === 'signed edit' && !platform) {
        await rejectDate('usd','120.01','签约金额较概算金额上下浮动超过 20%');
        await rejectDate('usd','79.99','签约金额较概算金额上下浮动超过 20%');
      }
      const updated = trace.length % 2 ? '2020-12' : '2020-11';
      await fill('actual-filed', updated);
      a.nodes.filed = updated;
      let marker = '乙' + trace.length;
      await fill('manager', marker);
      await save();
      await p.reload();
      let d = await state();
      assert.deepEqual(d.deliveryActuals ?? {}, a.deliveryActuals ?? {});
      assert.deepEqual(d.deliveryPlan ?? {}, a.deliveryPlan ?? {});
      assert.equal(d.manager, marker);
      assert.deepEqual(d.nodes, a.nodes);
      if (d.nodes.signed && d.contract?.amount) {
        assert.equal(d.contract.usd, 120);
        assert.equal(d.contract.currency, '欧元');
      }
      for (const k of ['contract', 'effectiveEvents', 'financialAdjustments', 'subcontracts'])
        assert.deepEqual(
          d[k] ?? (k === 'financialAdjustments' ? {} : []),
          a[k] ?? (k === 'financialAdjustments' ? {} : []),
          k,
        );
      const todo = await p.locator('tbody tr:has(.project-matrix-link) td:nth-child(7)').first().innerText();
      assert.doesNotMatch(todo, /竣工结算/);
      await act('detail');
      assert.equal(await p.locator('#editor dt:text-is("下一待办") + dd').innerText(), todo);
      const M=await import('../dist/model.mjs');
      // A cancelled form must leave every stored field untouched.
      for(const action of M.closed(d)?['edit']:['edit','progress']){
        await act(action);
        await act('cancel');
        if(await p.locator('#discard-edits:visible').count()) await p.click('#discard-edits');
        assert.deepEqual(await state(),d);
        if(!await p.locator('[data-action=edit]:visible').count()) await act('detail');
      }
      const summary = row => [M.signedTotals([row]), M.projectPlanComparison(row,'2025-01'), M.listAlerts([row],'2025-01-01')];
      assert.deepEqual(summary(d),summary(a));
      assert.equal(M.signedTotals([d]).signedUSD, d.nodes.signed && d.contract?.amount ? 120 : 0);
      assert.equal(await p.locator('[data-action=rollback-progress]:visible').count(),M.rollbackNode(d)?1:0);
      // Independent expectation from the original route, even after rollback or import.
      const {signingIssues,signingOrigin}=await import('../dist/finance.mjs');
      const strict=!platform && ['new','filed','approved','salesTeam','estimate'].includes(furthest);
      assert.equal(['filing','A'].includes(signingOrigin(d)),strict);
      const snapshot=structuredClone(d);
      const {formatMoneyControl}=await import('../dist/money-input.mjs');
      for(const [value,valid] of [['12,50',false],['12.349',false],['1,234.56',true],['0.01',true]]){
        const input={value,dataset:{},setCustomValidity(error){this.error=error}};
        formatMoneyControl(input,true);
        assert.equal(!input.error,valid);
        assert.equal(input.value,value);
      }
      const {revisionWarning}=await import('../dist/revisions.mjs');
      for(const amount of [100,100.01]){
        const row={...d,nodes:{...d.nodes,effective:'2024-05'},contract:{amount:100,currency:'美元'},contractRevisions:[]};
        const direct=revisionWarning({...row,effectiveEvents:[],effectiveActualMoney:{amount,currency:'美元'}});
        const split=revisionWarning({...row,effectiveEvents:[{amount,month:'2024-05'}]});
        assert.equal(direct,split);
        assert.equal(!!direct,amount>100);
      }
      for(const amount of [79.99,80,120,120.01]){
        const candidate={...d,nodes:{...d.nodes,signed:'2021-03'},
          reviews:{...d.reviews,estimate:{contractAmount:100,contractCurrency:'美元'}},
          contract:{amount,currency:'美元'}};
        const issues=signingIssues({...d,nodes:{...d.nodes,signed:''}},candidate,[]);
        assert.equal(issues.length,Number(strict && (amount<80 || amount>120)));
        mode.signingCases++;
      }
      assert.deepEqual(d,snapshot);
      const {revisionIssues,contractAt}=await import('../dist/revisions.mjs');
      const {reviewSummary}=await import('../dist/ui-finance.mjs');
      for(const delta of [-101,-5,0,5]){
        const row={id:'cross',month:d.nodes.signed || '2021-01',delta,currency:'欧元',note:'变更核对'};
        const changed={...structuredClone(d),contractRevisions:[row]};
        const issues=revisionIssues(changed);
        assert.equal(issues.length===0,Boolean(d.nodes.signed && d.contract?.amount && delta>=-100),issues.join());
        if(!issues.length){
          assert.equal(contractAt(changed),100+delta);
          assert.deepEqual(M.annualSignedTotals([changed],2025),M.annualSignedTotals([d],2025));
          assert.deepEqual(M.projectPlanComparison(changed,'2025-01'),M.projectPlanComparison(d,'2025-01'));
          assert.deepEqual(M.listAlerts([changed],'2025-01-01').filter(x=>x.type!=='合同修订'),M.listAlerts([d],'2025-01-01'));
          assert.match(reviewSummary(changed),/变更核对/);
          const saved=JSON.parse(JSON.stringify(changed));
          assert.equal(contractAt(saved),100+delta);
          for(const name of ['reviews','subcontracts','deliveryActuals','effectiveEvents','financialAdjustments'])
            assert.deepEqual(saved[name],d[name]);
        }
        mode.revisionCases++;
      }
      trace.push(step);
    };
    await edit();
    if (!['terminate', 'close'].includes(furthest)) {
      const source=await state();
      const initial=(await import('../dist/model.mjs')).rollbackNode(source);
      if(initial){
        step='rollback '+initial;
        await act('rollback-progress');
        await fill('reason','历史节点补正');
        await save();
        await p.reload();
        const rolled=await state();
        assert.ok(!rolled.nodes[initial]);
        assert.equal(rolled.nodeRollbacks.at(-1).key,initial);
        trace.push(step);
        step='redo '+initial;
        await act('detail');
        await act('edit');
        await select('furthest',furthest);
        await enterHistory(source.name);
        await fill('actual-filed',source.nodes.filed);
        if(furthest==='forecast')await fill('actual-settlement','');
        if(furthest==='final')await fill('actual-forecast','');
        await save();
        const redone=await state();
        assert.equal(redone.nodes[initial],source.nodes[initial],await p.locator('#editor .validation').allTextContents().then(a=>a.join()));
        await edit();
      }
      for (const next of [
        'approved',
        'estimate',
        'signed',
        'effective',
        'transfer',
        'deliveryTeam',
        'budget',
        'training',
        'factory',
        'shipments',
        'receipts',
        'provisional',
        ...(route ? ['settlement', 'forecast'] : ['forecast', 'settlement']),
        'finalAcceptance',
        'final',
        'close',
      ]) {
        let a = await state();
        if (
          a.nodes[next] ||
          (next === 'approved' && level === '小额纯贸易') ||
          (next === 'deliveryTeam' && level !== '重点项目')
        )
          continue;
        if (next === 'forecast' && ((route && furthest === 'new') || a.nodes.final)) continue;
        if (next === 'settlement' && !a.subcontracts?.length) continue;
        const { rollbackNode } = await import('../dist/model.mjs');
        let first;
        for (let turn=0;turn<2;turn++) {
        step = turn ? 'redo '+next : next;
        await act('progress');
        let batch = [
          'training',
          'factory',
          'shipments',
          'receipts',
          'provisional',
          'finalAcceptance',
        ].includes(next);
        const targetKind = next==='finalAcceptance' ? 'provisional' : next;
        let check = f.locator('[name=' + (batch ? 'batchNode' : 'node') + '][value="' + targetKind + '"]');
        if (!(await check.count())) {
          throw Error('missing ' + next);
        }
        await check.check();
        if (next === 'settlement') {
          for (let i = 0; i < 2; i++) {
            await act('pick-settlement');
            let row = f.locator('.settlement-draft').last();
            for (let [n, v] of Object.entries({
              accepted: '2022-01-01',
              settlementMonth: route ? '2022-01' : '2022-03',
              settlementAmount: '10',
            }))
              await row.locator('[name=' + n + ']').fill(v);
            await row.locator('[name=conditionsConfirmed]').selectOption('已确认');
          }
        }
        if (batch || (next === 'budget' && !turn)) {
          for (let c of next === 'budget'
            ? await f.locator('[data-execution-plan] [data-delivery-plan]:visible').all()
            : [f.locator('#progress-batch-' + targetKind)]) {
            for (let i = 1; i <= 2; i++) {
              await c.locator('[data-action=add-delivery-plan]').click();
              if (await c.locator('[data-acceptance-kind]').count())
                await c.locator('[data-acceptance-kind]').last().selectOption(next==='budget' ? (i===1?'provisional':'finalAcceptance') : next);
              await c
                .locator('.delivery-plan-row')
                .last()
                .evaluate((el, i) => {
                  for (let e of el.querySelectorAll('input,select'))
                    if (e.offsetWidth && e.type !== 'checkbox') {
                      let v = e.name.endsWith('-month')
                        ? '2021-12'
                        : e.name.endsWith('-name')
                          ? '批次' + i
                          : e.name.endsWith('-venue')
                            ? '现场培训'
                            : e.name.endsWith('-amount')
                              ? '50'
                              : e.name.endsWith('-currency')
                                ? '欧元'
                                : '';
                      if (v) {
                        e.value = v;
                        e.dispatchEvent(new Event('change', { bubbles: true }));
                      }
                    }
                }, i);
            }
            if (next === 'receipts' && furthest === 'new')
              await c.locator('.delivery-plan-row [name$="-month"]:visible').last().fill('2022-05');
            let whole = c.locator(next==='provisional'?'[name=node][value=acceptance]':next==='finalAcceptance'?'[name=node][value=finalAcceptance]':'[name=node]');
            if (await whole.count()) await whole.check();
          }
        }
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
              contractCurrency: '欧元',
              contractUsd: '120',
              effectiveActualAmount: '100',
              effectiveActualCurrency: '欧元',
            }[n];
            if (n.startsWith('completed-'))
              v =
                {
                  approved: '2021-02',
                  estimate: '2021-03',
                  signed: '2021-04',
                  effective: '2021-05',
                  transfer: '2021-06',
                  deliveryTeam: '2021-07',
                  budget: '2021-08',
                  forecast: '2022-02',
                  finalAcceptance: '2022-03',
                  final: '2022-04',
                  close: '2022-05',
                }[next] || '2021-12';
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
        if (next==='signed' && !platform) {
          await rejectDate('contractUsd','120.01','签约金额较概算金额上下浮动超过 20%');
          await rejectDate('contractUsd','79.99','签约金额较概算金额上下浮动超过 20%');
        }
        if (['signed','budget','effective'].includes(next) && furthest==='new') {
          const label={signed:'对外合同（签约）',budget:'预算',effective:'生效'}[next];
          await rejectDate('completed-'+next,'2021-01',label+'须在');
        }
        if (next === 'close' && furthest === 'new' && !turn) {
          assert.ok(a.deliveryActuals.receipts.some(row => row.month === '2022-05'));
          await rejectDate('completed-close', '2022-04', '履约关闭不能早于实际收汇');
        }
        if (next === 'forecast' && a.nodes.budget === '2021-08')
          await rejectDate('completed-forecast','2021-07','预决算不能早于预算');
        await save();
        let d = await state();
        assert.ok(JSON.stringify(d) !== JSON.stringify(a), 'not saved');
        if (next === 'settlement') assert.ok(d.subcontracts.every((x) => x.settlement?.amount === 10));
        if (!batch) assert.ok(d.nodes[next], next);
        if (batch) assert.ok(d.deliveryActuals[next]?.length === 2, next);
        await edit();
        if (turn) {
          assert.deepEqual(d.nodes,{...first.nodes,filed:a.nodes.filed});
          assert.deepEqual(d.contract,first.contract);
          break;
        }
        if (batch || rollbackNode(d)!==next) break;
        first=d;
        a=await state();
        step = 'rollback '+next;
        await act('rollback-progress');
        await fill('reason','更正'+next);
        await save();
        await p.reload();
        const rolled=await state();
        assert.ok(!rolled.nodes[next],next);
        assert.equal(rolled.nodeRollbacks.at(-1).key,next);
        trace.push(step);
        await act('detail');
        }
        if (next === 'budget') {
          for (let i = 1; i <= 2; i++) {
            step = 'subcontract' + i;
            await act('edit');
            await act('add-contract');
            let card = f.locator('.contract-draft').last();
            for (let [k, v] of Object.entries({
              vendor: '分包单位',
              title: '合同' + i,
              contractMonth: '2021-10',
              amount: '10',
              content: '服务',
            }))
              await card.locator('[name=' + k + ']').fill(v);
            await card.locator('[name=currency]').selectOption('人民币');
            await card.locator('[data-action=save-single-contract]').click();
            assert.equal((await state()).subcontracts.length, i);
            await edit();
          }
        }
      }
    }
    if (['terminate','close'].includes(furthest)) {
      const original=await state();
      step='rollback '+furthest;
      await act('rollback-progress');
      await fill('reason','复核关闭条件');
      await save();
      await p.reload();
      const reopened=await state();
      assert.ok(!reopened.nodes[furthest]);
      assert.equal(reopened.nodeRollbacks.at(-1).key,furthest);
      trace.push(step);
      step='redo '+furthest;
      await act('detail');
      await act('progress');
      await f.locator('[name=node][value='+furthest+']').check();
      await fill('completed-'+furthest,original.nodes[furthest]);
      await f.evaluate((form,k)=>{
        for(const e of form.elements) if(e.name?.startsWith('review-'+k+'-') && e.offsetWidth){
          if(e.options) e.value=Array.from(e.options).find(o=>o.value)?.value;
          if(e.type==='checkbox')e.checked=true;
          if(e.type==='textarea')e.value='重新核验';
          e.dispatchEvent(new Event('change',{bubbles:true}));
        }
      },furthest);
      await save();
      assert.deepEqual((await state()).nodes,original.nodes,await p.locator('#editor .validation').allTextContents().then(a=>a.join()));
      await edit();
    }
    const terminal = await state();
    assert.ok(terminal.nodes[furthest==='terminate'?'terminate':'close']);
    assert.equal(await p.locator('[data-action=progress]:visible').getByText('推进节点').count(), 0);
    step='terminal backup';
    await p.reload();
    await p.click('#open-offline-backup');
    const [backup]=await Promise.all([p.waitForEvent('download'),p.click('#export-backup')]);
    await p.evaluate(k=>localStorage.removeItem(k),key);
    await p.reload();
    await p.click('#open-offline-backup');
    await p.setInputFiles('#backup-file',{name:'terminal.json',mimeType:'application/json',buffer:fs.readFileSync(await backup.path())});
    p.once('dialog',d=>d.accept());
    await p.click('#import-backup');
    await waitState(p,k=>!!localStorage.getItem(k),key);
    await p.reload();
    const restored=await state();
    for(const name of ['nodes','contract','effectiveEvents','financialAdjustments','deliveryActuals','nodeRollbacks','subcontracts'])
      assert.deepEqual(restored[name],terminal[name],name);
    await act('detail');
    await act('edit');
    assert.equal(await f.locator('[name=manager]').inputValue(),terminal.manager);
    mode.restored=true;
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ ...mode, trace, ok: true }));
  } catch (e) {
    process.exitCode = 1;
    console.log(
      JSON.stringify({
        ...mode,
        trace,
        step,
        error: e.message.slice(0, 230),
        msg: (
          await p
            .locator('#editor')
            .innerText()
            .catch(() => '')
        ).slice(0, 155),
        invalid: await p.evaluate(() => Array.from(document.querySelectorAll(':invalid')).map((e) => e.name)),
      }),
    );
  } finally {
    await p.close();
  }
}
(async () => {
  const H = await import('../dist/history.mjs'),
    M = await import('../dist/model.mjs'),
    cases = [];
  for (const level of M.levels) {
    let a = H.historyApplicableNodes(level);
    for (let furthest of process.argv[3]==='platform'?a:['new', ...a])
      for (let before of furthest === 'terminate'
        ? H.historyMarketingNodes.filter((x) => a.includes(x))
        : [''])
        cases.push({ level, furthest, before });
  }
  const filter = new RegExp(process.argv[2] || '.');
  const expected = cases.filter(c => filter.test(c.furthest)).length;
  assert.ok(expected, 'empty lifecycle selection');
  if (process.env.REQUIRE_CASES) assert.equal(expected, Number(process.env.REQUIRE_CASES));
  let completed = 0;
  let b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--disable-gpu'] });
  await Promise.all(
    Array.from({ length: Number(process.env.WORKERS) || 5 }, async () => {
      while (cases.length) {
        let c = cases.shift();
        if (c && filter.test(c.furthest)) {
          await verify(b, process.env.CROSS_URL || pathToFileURL('build/package/Open-Offline.html').href, c);
          completed++;
        }
      }
    }),
  );
  await b.close();
  assert.equal(completed, expected);
  assert.ok(!process.exitCode, 'failed lifecycle cases');
})();
