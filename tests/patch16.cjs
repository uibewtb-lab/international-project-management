const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');

(async()=>{
  const html=readFileSync('build/package/Open-Offline.html');
  const server=createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(html)});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/';
  const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']});
  try {
    const context=await browser.newContext({permissions:['clipboard-read','clipboard-write']});
    const errors=[];
    context.on('page',page=>page.on('pageerror',e=>errors.push(e.message)));
    const p=await context.newPage();
    p.setDefaultTimeout(5000);
    const key='intl-project-desk-v1';
    const base={id:'one',level:'一般项目',department:'非洲一部',name:'校验样例',country:'示例国',
      manager:'甲',owner:'乙',plan:{},teams:{},intakeNode:'filed',signingOrigin:'filing',
      businessCategory:'信息工程',nodes:{filed:'2024-01',approved:'2024-02',estimate:'2024-03',signed:'2024-04',effective:'2024-05'},
      contract:{amount:100,currency:'美元'},reviews:{estimate:{contractAmount:100,contractCurrency:'美元',profitRate:10}}};
    const full={...base,effectiveActualMoney:{amount:100,currency:'美元'}};
    const split={...base,effectiveEvents:[{month:'2024-05',amount:100}]};
    const action=(page,a)=>page.locator('[data-action="'+a+'"]:visible').first().click();
    const save=page=>page.click('#editor .dialog-head button[type=submit]');
    const field=(page,name)=>page.locator('#editor [name="'+name+'"]:visible').first();
    const state=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k))[0],key);
    const seed=async(rows,view='projects')=>{
      await p.evaluate(([k,rows])=>localStorage.setItem(k,JSON.stringify(rows)),[key,rows]);
      await p.goto(url+'#'+view); await p.reload();
    };
    const open=async(page,mode='edit')=>{await action(page,'detail');await action(page,mode)};
    await p.goto(url);
    const euro={...full,contract:{amount:100,currency:'欧元',usd:110},
      effectiveActualMoney:{amount:60,currency:'欧元'}};
    const chart=()=>p.locator('.signing-chart svg').getAttribute('aria-label');
    for(const currency of ['美元','欧元','人民币']){
      const fx=currency!=='美元';
      const signed={...base,nodes:{...base.nodes,effective:undefined},contract:{amount:100,currency,...(fx?{usd:110}:{})}};
      await seed([signed]);await open(p,'progress');
      await p.locator('#editor [name=node][value=effective]').check();
      await field(p,'completed-effective').fill('2024-05');
      await field(p,'fullEffective').check();
      assert.equal(await field(p,'effectiveActualAmount').inputValue(),'100.00');
      assert.equal(await field(p,'effectiveActualCurrency').inputValue(),currency);
      const usd=field(p,'effectiveActualUsd');
      assert.equal(await usd.count(),Number(fx));
      if(fx){
        assert.equal(await usd.inputValue(),'110.00');
        await usd.fill('');
        await save(p);
        assert.equal((await state()).nodes.effective,undefined);
        await usd.fill('111.55');
      }
      await save(p);
      assert.deepEqual((await state()).effectiveActualMoney,{amount:100,currency,...(fx?{usd:111.55}:{})});
    }
    await seed([{...euro,contract:{amount:100,currency:'欧元'}}]);await open(p);
    await field(p,'fullEffective').check();
    assert.equal(await field(p,'effectiveActualUsd').inputValue(),'');
    assert.ok(await field(p,'effectiveActualUsd').evaluate(el=>el.validity.valueMissing));
    await seed([{...euro,contractRevisions:[{id:'a',month:'2024-05',delta:20,currency:'欧元',note:'增签'}]}]);
    await open(p);
    await field(p,'fullEffective').check();
    assert.equal(await field(p,'effectiveActualAmount').inputValue(),'120.00');
    assert.equal(await field(p,'effectiveActualUsd').inputValue(),'132.00');
    await field(p,'fullEffective').uncheck();
    assert.equal(await field(p,'effectiveActualAmount').inputValue(),'60.00');
    assert.equal(await field(p,'effectiveActualUsd').inputValue(),'');
    await field(p,'fullEffective').check();
    await field(p,'effectiveActualUsd').fill('131');
    await save(p);
    assert.equal((await state()).effectiveActualMoney.usd,131);
    await seed([split]);await open(p);
    assert.ok(await field(p,'fullEffective').isDisabled());
    console.log('Full effective PASS currencies, mandatory USD, override, revision, cancel, split guard');
    await seed([euro],'overview');
    await p.click('[data-action=operating-metric][data-id=effective]');
    assert.match(await chart(),/2024 年 \$0.00，1 笔生效或撤销待折算/);
    await p.click('[data-action=operating-currency][data-id=欧元]');
    assert.match(await chart(),/2024 年 €60.00/);
    await p.click('[data-action=operating-currency][data-id=""]');
    assert.match(await chart(),/全部（折合美元）/);
    await seed([euro]);await open(p);
    const single=field(p,'effectiveActualUsd');
    assert.equal(await single.inputValue(),'');
    await field(p,'effectiveActualAmount').fill('50');
    assert.equal(await single.inputValue(),'55.00');
    await single.fill('56');
    const receipts=p.locator('[data-history-receipts]');
    await receipts.locator('summary').first().click();
    await receipts.locator('[data-action=add-delivery-plan]').click();
    await field(p,'actual-batch-receipts-name').fill('第一笔');
    await field(p,'actual-batch-receipts-month').fill('2024-08');
    await field(p,'actual-batch-receipts-amount').fill('30');
    await field(p,'actual-batch-receipts-usd').fill('34');
    await save(p);
    assert.equal((await state()).effectiveActualMoney?.usd,56,await p.locator('#editor .validation').allTextContents());
    assert.equal((await state()).deliveryActuals.receipts[0].usd,34);
    await p.reload();await open(p,'progress');
    await field(p,'effectiveFollowUp').check();
    await action(p,'increase-effective');
    const rows=p.locator('[data-effective-row]');
    assert.equal(await rows.first().locator('[name=effectiveEventUsd]').inputValue(),'56.00');
    await rows.last().locator('[name=effectiveEventMonth]').fill('2025-01');
    await rows.last().locator('[name=effectiveEventAmount]').fill('40');
    assert.equal(await rows.last().locator('[name=effectiveEventUsd]').inputValue(),'44.00');
    await action(p,'add-effective-event');
    await rows.last().locator('[name=effectiveEventMonth]').fill('2025-02');
    await rows.last().locator('[name=effectiveEventKind]').selectOption('撤销');
    await rows.last().locator('[name=effectiveEventAmount]').fill('10');
    await rows.last().locator('[name=effectiveEventUsd]').fill('12');
    await save(p);
    const stored=await state();
    assert.deepEqual(stored.effectiveEvents?.map(e=>e.usd),[56,44,12],await p.locator('#editor .validation').allTextContents());
    const {isProject}=await import('../dist/backup-data.mjs');
    assert.ok(isProject(JSON.parse(JSON.stringify(stored))));
    await p.goto(url+'#overview');await p.reload();
    await p.click('[data-action=operating-metric][data-id=effective]');
    assert.match(await chart(),/2024 年 \$56.00.*2025 年 \$32.00/);
    await p.click('[data-action=operating-currency][data-id=欧元]');
    assert.match(await chart(),/2025 年 €30.00/);
    await p.click('[data-action=operating-metric][data-id=receipts]');
    assert.match(await chart(),/2024 年 \$34.00/);
    console.log('USD browser PASS historical, edit, receipt, progress, reversal, original and USD views');
    for(const row of [full,split]){
      await seed([row]);await open(p);
      await field(p,'actual').fill('90');await save(p);
      assert.match(await p.locator('#editor .validation').first().innerText(),/生效/);
      assert.deepEqual(await state(),row);
      await field(p,'actual').fill('110');await save(p);
      assert.equal((await state()).contract.amount,110);
    }
    await seed([{...full,contract:{amount:90,currency:'美元'}}],'alerts');
    assert.match(await p.locator('body').innerText(),/生效额待核对/);
    await seed([full]);await open(p,'progress');
    await field(p,'reviseContract').check();
    const r=p.locator('[data-revision-row]').last();
    await r.locator('[type=month]').fill('2025-05');
    await r.locator('[value=是]').check();
    await r.locator('textarea').fill('调减合同额');
    await r.locator('select').selectOption('调减');
    const money=r.locator('[data-money]');
    for(const paste of [true,false]){
      for(const [raw,expected] of [['12,50'],['1.234,56'],['1 2'],['12.349'],['1,234.56','1,234.56'],['0.09','0.09'],['10','10.00']]){
        await money.fill('');
        if(paste){
          await p.evaluate(v=>navigator.clipboard.writeText(v),raw);
          await money.press('Control+v');
        } else await money.pressSequentially(raw);
        await money.blur();
        assert.equal(await money.inputValue(),expected??raw);
        assert.equal(await money.evaluate(e=>e.validity.valid),!!expected);
        if(!expected){await save(p);assert.deepEqual(await state(),full)}
      }
    }
    await save(p);
    assert.equal((await state()).contractRevisions[0].delta,-10);
    assert.deepEqual((await state()).effectiveActualMoney,full.effectiveActualMoney);
    await p.goto(url+'#alerts');await p.reload();
    assert.match(await p.locator('body').innerText(),/超过现行合同额 10.00/);
    for(const currency of ['美元','欧元','人民币']){
      const a={...split,contract:{amount:100,currency,usd:100},effectiveEvents:[...split.effectiveEvents,{month:'2025-01',amount:-100}]};
      const b={...a,id:'two',name:'对照项目',businessCategory:'其他',department:'非洲二部',nodes:{...base.nodes,effective:'2025-01'},effectiveEvents:[{month:'2025-01',amount:100}]};
      await seed([a,b],'overview');
      await p.click('[data-action=operating-metric][data-id=effective]');
      await p.click('[data-action=operating-currency][data-id="'+currency+'"]');
      for(const label of ['非洲一部','信息工程','全部地区部']){
        await p.locator('button.signing-tab').filter({hasText:label}).click();
        const points=await p.locator('.signing-value').evaluateAll(es=>es.map(e=>[e.textContent,+e.getAttribute('y')]));
        assert.ok(points.some(([label])=>label==='-100.00 '+currency));
        assert.ok(points.every(([,y])=>y>=0 && y<260));
      }
    }
    for(const width of [390,1024,1440]){
      await p.setViewportSize({width,height:900});
      await p.locator('.signing-panel').screenshot({path:'build/scope-'+width+'.png'});
    }
    const q=await context.newPage();
    q.setDefaultTimeout(5000);
    let message='';
    q.on('dialog',async d=>{message=d.message();await d.dismiss()});
    for(const other of ['name','manager']){
      await seed([full]);await q.goto(url+'#projects');await q.reload();
      await open(p);await open(q);
      await field(p,'manager').fill('第一位');
      await field(q,other).fill('第二位');
      await save(p);
      await p.locator('#editor form').waitFor({state:'detached'});
      await save(q);
      if (other==='name') await q.locator('#editor form').waitFor({state:'detached'});
      else await require('./wait-state.cjs')(q,()=>document.querySelector('#editor form')!==null);
      if (other==='manager') for(let i=0;!message && i<50;i++)await new Promise(resolve=>setTimeout(resolve,50));
      assert.equal((await state()).manager,'第一位');
      if(other==='name')assert.equal((await state()).name,'第二位');
      else {assert.match(message,/其他页面/);assert.equal(await field(q,'manager').inputValue(),'第二位')}
    }
    assert.deepEqual(errors,[]);
    console.log('Patch16 PASS effective 2 legacy 1 money 14 reduction 1 chart 9 tabs 2');
  } finally {await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exit(1)});
