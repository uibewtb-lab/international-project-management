const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const url = require('node:url').pathToFileURL(require('node:path').resolve('build/package/Open-Offline.html')).href;
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--no-sandbox']});
 try {
 for(const width of [1440,1024,390]) {
 const p=await browser.newPage({viewport:{width,height:900},locale:'zh-CN'});
 p.setDefaultTimeout(3000);
 p.on('pageerror',console.error);
 await p.goto(url+'#projects');
 await p.locator('[data-action=history]:visible').first().click();
 await p.locator('[data-action=history-manual][data-id=B]').click();
 const f=p.locator('#history-manual');
 await f.locator('[name=level]').selectOption('重点项目');
 await f.locator('[name=furthest]').selectOption('forecast');
 const d=p.locator('#editor');
 const measure=()=>d.evaluate(el=>[el.offsetWidth,el.scrollWidth-el.clientWidth,el.querySelector('form').offsetWidth]);
 const before=await measure();
 await d.screenshot({path:'build/basic'+width+'.png'});
 const nav=p.locator('.form-index button');
 console.log(width,before,await nav.count());
 if(width===1440) await nav.filter({hasText:'概算信息'}).first().click();
 else await f.locator('[data-history-financial=estimate]').first().evaluate(el=>el.scrollIntoView());
 await d.screenshot({path:'build/fields'+width+'.png'});
 const top=f.locator('details:is([data-history-receipts],[data-unified-history-plan],[data-history-delivery])');
 assert.deepEqual(await top.locator(':scope > summary').allTextContents(),['实际收汇','里程碑计划','实际交付进度']);
 assert.equal(await f.locator('[data-history-signing] summary,details[open].history-section').count(),0);
 assert.equal(await f.locator('[data-history-signing] input[name=actual]').isVisible(),true);
 await top.first().evaluate(el=>el.scrollIntoView({block:'start'}));
 await d.screenshot({path:'build/fold'+width+'.png'});
 await f.locator('[data-history-receipts] summary').first().click();
 const after=await measure();
 console.log(after);
 assert.deepEqual(before,after);
 assert.equal(after[1],0);
 if (width===1440) {
   await nav.last().click();
   assert.equal(await nav.last().getAttribute('aria-current'),'location');
 }
 const plan=f.locator('[data-unified-history-plan]');
 await plan.locator('summary').first().click();
 await plan.evaluate(el=>el.scrollIntoView({block:'start'}));
 const sections=plan.locator(':scope > fieldset.fieldset');
 assert.deepEqual(await sections.locator(':scope > h3').allTextContents(),['推销计划（至生效）','执行计划（至最终验收）']);
 const boxes=await sections.evaluateAll(items=>items.map(el=>[el.offsetLeft,el.offsetWidth,getComputedStyle(el).padding]));
 assert.deepEqual(boxes[0],boxes[1]);
 await d.screenshot({path:'build/plan'+width+'.png'});
 await plan.locator('[data-execution-plan]').evaluate(el=>el.scrollIntoView({block:'start'}));
 await d.screenshot({path:'build/execution'+width+'.png'});
 const delivery=f.locator('[data-history-delivery]');
 if(width===1440) await nav.filter({hasText:'实际交付进度'}).click();
 else await delivery.locator('summary').first().click();
 assert.equal(await delivery.evaluate(el=>el.open),true);
 await delivery.evaluate(el=>el.scrollIntoView({block:'start'}));
 await d.screenshot({path:'build/pair'+width+'.png'});
 for(const [key,kind] of [['optional-training','training'],['plan-factory-applicability','factory']]){
   const choice=delivery.locator('[name="'+key+'"]');
   assert.equal(await f.locator('[name="'+key+'"]').count(),1);
   for(const status of ['notApplicable','applicable','']){
     await choice.selectOption(status);
     for(const area of [delivery,plan]){
       const card=area.locator('[data-delivery-plan="'+kind+'"]');
       assert.equal(await card.isVisible(),status!=='notApplicable');
       assert.equal(await card.evaluate(el=>el.disabled),status==='notApplicable');
     }
   }
 }
 await f.locator('[name=optional-training]').selectOption('notApplicable');
 const actual=f.locator('.fieldset[data-history-delivery]');
 await actual.evaluate(el=>el.scrollIntoView({block:'start'}));
 const nodes=actual.locator('[data-actual-batches]:visible');
 assert.equal(await nodes.count(),4);
 assert.equal(await nav.filter({hasText:/实际(发货|培训|工厂验收|最终验收|临时验收)/}).count(),0);
 const cols=await nodes.evaluateAll(items=>new Set(items.map(el=>el.offsetLeft)).size);
 assert.equal(cols,width===390?1:2);
 assert.equal((await measure())[1],0);
 await d.screenshot({path:'build/actual'+width+'.png'});
 await p.close();
 }
 } finally {await browser.close()}
})();
