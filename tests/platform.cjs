const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
(async()=>{
 const {isProject}=await import('../dist/backup-data.mjs');
 const {nextStep}=await import('../dist/workflow.mjs');
 const b=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']});
 try{
 const page=await b.newPage({viewport:{width:1440,height:900}});
 page.setDefaultTimeout(3500);
 const errors=[]; page.on('pageerror',e=>errors.push(e.message));
 const state=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('intl-external-contracts-v1')||'[]').at(-1));
 const act=a=>page.locator('[data-action="'+a+'"]:visible').first().click();
 const form=page.locator('#history-manual');
 const field=k=>form.locator('[name="'+k+'"]').first();
 const save=async()=>{
  await page.click('#editor .dialog-head button[type=submit]');
  if(await form.count()) throw Error(JSON.stringify(await form.evaluate(f=>[Array.from(f.querySelectorAll(':invalid'),e=>e.name),f.innerText.slice(0,230)])));
 };
 await page.goto(pathToFileURL('build/package/Open-Offline.html').href+'#projects');
 for(const level of ['', '一般项目','小额纯贸易','重点项目']){
  let keys;
  for(let i=0;!keys||i<keys.length;i++){
   await page.reload();
   await act('history');
   if(!level&&!i) await page.screenshot({path:'build/platform.png'});
   await page.click('[data-action=history-manual][data-id=platform]');
   if(level) await field('level').selectOption(level);
   keys??=await field('furthest').evaluate(e=>Array.from(e.options,o=>o.value).filter(Boolean));
   const key=keys[i];
   const name='转入'+level+key;
   console.log(name);
   await field('name').fill(name);
   await field('furthest').selectOption(key);
   await save();
   const p=await state();
   assert.equal(p.name,name);
   assert.equal(p.history.platformTransfer,true);
   assert.equal(p.history.furthest,key);
   assert.deepEqual(p.nodes,{});
   assert.ok(isProject(p),name);
   if(['budget','forecast','final'].includes(key)) assert.notEqual(nextStep(p),'生效');
   await act('edit');
   assert.equal(await field('furthest').inputValue(),key);
   if(key==='budget'){
    await form.locator('[data-unified-history-plan] summary').first().click();
    const group=form.locator('[data-execution-plan] [data-delivery-plan=shipments]');
    await group.locator('[data-action=add-delivery-plan]').click();
    await group.locator('[name$="-name"]').fill('首批发货');
    await group.locator('[name$="-month"]').fill('2025-03');
    await save();
    assert.equal((await state()).deliveryPlan.shipments[0].month,'2025-03');
    await act('progress');
    await page.locator('[name=batchNode][value=shipments]').check();
    const actual=page.locator('#progress-batch-shipments');
    await actual.locator('[data-action=add-delivery-plan]').click();
    await actual.locator('[name$="-name"]').last().fill('首批发货');
    await actual.locator('[name$="-month"]').last().fill('2025-04');
    await save();
    assert.equal((await state()).deliveryActuals?.shipments?.[0]?.month,'2025-04',await page.locator('#editor').innerText().then(t=>t.slice(0,160)));
    await page.goto(pathToFileURL('build/package/Open-Offline.html').href+'#matrix');
    await page.reload();
    await page.waitForSelector('.matrix-actual-row');
    const titles=await page.evaluate(()=>['plan','actual'].map(type=>
      [...document.querySelectorAll('.matrix-'+type+'-row template')].flatMap(t=>
        [...t.content.querySelectorAll('.matrix-entry')].map(e=>e.title))));
    assert.ok(titles[0].some(t=>t.includes('首批发货') && t.includes('2025-03')));
    assert.ok(titles[1].some(t=>t.includes('首批发货') && t.includes('2025-04')));
    await page.goto(pathToFileURL('build/package/Open-Offline.html').href+'#projects');
    continue;
   }
   await field('actual-filed').fill('2021-01');
   await save();
   assert.equal((await state()).nodes.filed,'2021-01');
  }
 }
 assert.deepEqual(errors,[]);
 }finally{await b.close()}
})();
