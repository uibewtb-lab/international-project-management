const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']});
 try {
  const page=await browser.newPage();
  page.setDefaultTimeout(4000);
  const errors=[];
  page.on('pageerror', e=>errors.push(e.message));
  const form=page.locator('#editor form');
  const control=name=>form.locator('[name="'+name+'"]:visible').first();
  for(const width of [1440,1024,390]){
   await page.setViewportSize({width,height:900});
   await page.goto(pathToFileURL('build/package/Open-Offline.html').href+'#projects');
   await page.reload();
   assert.equal(await page.locator('.topbar [data-action=new]').count(),0);
   await page.click('.topbar [data-action=history]');
   const cards=page.locator('.history-modes .entry-card');
   assert.deepEqual(await cards.locator('strong').allTextContents(),['新项目备案','待签约项目录入','执行及关闭项目录入','转平台项目录入']);
   const sizes=await cards.evaluateAll(buttons=>buttons.map(b=>[b.offsetWidth,b.offsetHeight]));
   assert.deepEqual(sizes,Array(4).fill(sizes[0]),"项目录入按钮应等宽等高 "+width);
   await page.screenshot({path:'build/entry-'+width+'.png'});
   assert.doesNotMatch(await page.locator('#editor').innerText(),/补录|历史项目/);
   const [download]=await Promise.all([page.waitForEvent('download'),page.locator('.entry-files a').click()]);
   assert.equal(download.suggestedFilename(),'historical-import-template.xlsx');
   await cards.nth(1).click();
   for (const level of ['重点项目','小额纯贸易','一般项目']) {
     await control('level').selectOption(level);
     const nodes=await control('furthest').evaluate(el=>Array.from(el.options,o=>o.value).filter(Boolean));
     assert.deepEqual(nodes,['filed',...(level==='小额纯贸易'?[]:['approved']),...(level==='重点项目'?['salesTeam']:[]),'estimate']);
   }
   await page.reload();
   await page.click('.topbar [data-action=history]');
   await cards.nth(2).locator('.entry-copy').click();
   assert.equal(await control('furthest').inputValue(),'signed');
   await control('level').selectOption('一般项目');
   await control('furthest').selectOption('budget');
   assert.doesNotMatch(await form.innerText(), /补录|历史项目|（选填）|（原币）|跟进事项/);
   for(const [name,usd] of [['approvalCurrency','approvalUsd'],['history-estimate-contractCurrency','history-estimate-contractAmountUsd'],['currency','usd'],['history-budget-contractCurrency','history-budget-contractAmountUsd']]){
    const select=name==='currency'?form.locator('[data-history-signing] select[name=currency]'):control(name);
    const input=form.locator('[name="'+usd+'"]').first();
    for (const currency of ['美元','欧元','人民币','美元']){
      await select.selectOption(currency);
      const hidden=currency==='美元';
      assert.equal(await input.isVisible(),!hidden,usd);
      assert.equal(await input.isDisabled(),hidden,usd);
      if(!hidden) await input.fill('100');
      else assert.equal(await form.evaluate((f,k)=>new FormData(f).has(k),usd),false);
    }
   }
   const card=form.locator('[data-history-signing]');
   await card.scrollIntoViewIfNeeded();
   await page.screenshot({path:'build/fields-'+width+'.png'});
   assert.ok(await card.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
   const actual=form.locator('[data-history-delivery]');
   const plans=form.locator('[data-unified-history-plan]');
   for (const panel of [actual,plans]) {
    if (!await panel.evaluate(e=>e.open)) await panel.locator(':scope > summary').click();
    if(panel===actual) {
     await control('optional-training').selectOption('applicable');
     await control('plan-factory-applicability').selectOption('applicable');
    }
    for(const kind of ['training','factory','shipments','provisional','finalAcceptance']){
     const group=panel.locator('[data-delivery-plan="'+(kind==='finalAcceptance'?'provisional':kind)+'"]:visible');
     const add=group.locator('[data-action=add-delivery-plan]');
     const rows=group.locator('.delivery-plan-row:has(input[name$="'+kind+'-name"])');
     const count=kind==='training'?6:2;
     for(let i=1;i<=count;i++){
      await add.click();
      if(kind==='provisional'||kind==='finalAcceptance') await group.locator('[data-acceptance-kind]').last().selectOption(kind);
      await rows.last().locator('input[name$="-name"]').fill('批次样例 '+i);
      assert.ok(await add.evaluate(el=>{
       const last=el.closest('.delivery-plan').querySelector('[data-delivery-rows]').lastElementChild;
       const box=el.getBoundingClientRect();
       return last.getBoundingClientRect().bottom<=box.top && box.bottom<=el.closest('dialog').getBoundingClientRect().bottom+1;
      }),width+' '+kind);
     }
     await rows.first().locator('[data-action=remove-delivery-plan]').click();
     assert.equal(await rows.count(),count-1);
     assert.equal(await rows.first().locator('input[name$="-name"]').inputValue(),'批次样例 2');
     assert.ok(await group.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
     if(kind==='training'){
      await add.click();
      await page.screenshot({path:'build/batch-'+(panel===actual?'actual':'plan')+'-'+width+'.png'});
     }
    }
   }
  }
  assert.deepEqual(errors,[]);
  console.log('Entry cards and currency switching PASS');
 }finally{await browser.close()}
})();
