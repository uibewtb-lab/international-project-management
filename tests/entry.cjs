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
   const cards=page.locator('.history-modes .team-card');
   assert.deepEqual(await cards.locator('h3').allTextContents(),['新备案项目','OA已备案未签约','已签约或正在执行','已完成履约关闭']);
   await page.screenshot({path:'build/entry-'+width+'.png'});
   await cards.nth(2).locator('button').click();
   await control('level').selectOption('一般项目');
   await control('furthest').selectOption('budget');
   assert.doesNotMatch(await form.innerText(), /历史项目|（选填）|（原币）|跟进事项/);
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
  }
  assert.deepEqual(errors,[]);
  console.log('Entry cards and currency switching PASS');
 }finally{await browser.close()}
})();
