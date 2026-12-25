const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { pathToFileURL } = require('node:url');
const { mkdirSync } = require('node:fs');

(async () => {
  const {executionPlanIssues,updateAcceptance} = await import('../dist/model.mjs');
  const {detailTimeline}=await import('../dist/view-details.mjs');
  const base={
    id:'unified',name:'验收演练',level:'小额纯贸易',department:'非洲一部',country:'示例国',owner:'甲',manager:'乙',
    nodes:{filed:'2024-01',estimate:'2024-02',signed:'2024-03',effective:'2024-04',transfer:'2024-04',budget:'2024-04',shipment:'2024-05'},
    contract:{currency:'美元',amount:100,usd:100},plan:{},optionalExecution:{factoryAcceptance:'notApplicable'},
    subcontracts:['设备','安装与调试服务合同及配件采购与服务项目','培训'].map((title,i)=>({title,id:'s'+i,vendor:'模拟单位'+i,amount:10,currency:'美元',month:'2024-05',status:'履约中',content:title}))
  };
  const row={id:'r',name:'设备验收',month:'2024-06'};
  const deliveryPlan={shipments:[row],receipts:[row]};
  assert.equal(executionPlanIssues({...base,deliveryPlan}).length,1);
  for(const k of ['provisional','finalAcceptance'])
    assert.deepEqual(executionPlanIssues({...base,deliveryPlan:{...deliveryPlan,[k]:[row]}}),[]);
  const split={provisional:[row],finalAcceptance:[{...row,id:'s',month:'2024-08'}]};
  assert.ok(updateAcceptance(base,split,'2024-09','2024-08').issues.length);
  assert.ok(updateAcceptance(base,split,'2024-04','2024-08').issues.length);
  const previous=updateAcceptance(base,split,'2024-06','2024-08').project;
  assert.equal(previous.nodes.finalAcceptance,'2024-08');
  assert.equal(updateAcceptance(previous,split,'2024-09','2024-10').project.nodes.acceptance,'2024-09');
  assert.ok(updateAcceptance(previous,split,'2024-06','').issues.length);
  const timeline=detailTimeline({...previous,nodes:{...previous.nodes,forecast:'2024-07',final:'2024-07'}},false).map(r=>r.key);
  assert.ok(timeline.indexOf('acceptance')<timeline.indexOf('forecast')&&timeline.indexOf('final')<timeline.indexOf('finalAcceptance'));
  const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']});
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(7000);
  mkdirSync('build/screens',{recursive:true});
  const key='intl-project-desk-v1';
  const state=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k))[0],key);
  const act=a=>page.locator('[data-action="'+a+'"]:visible').first().click();
  const form=page.locator('#editor form');
  const save=async(expected=0)=>{
    await page.locator('#editor .dialog-head button[type=submit]').click();
    assert.equal(await form.count(),expected,await page.locator('#editor').innerText());
  };
  const open=async mode=>{
    await page.reload();await act('detail');await act(mode);
  };
  try {
    await page.goto(pathToFileURL('build/package/Open-Offline.html').href+'#projects');
    for(const width of [1440,1024,390]){
      await page.setViewportSize({width,height:930});
      await page.evaluate(([k,v])=>localStorage.setItem(k,JSON.stringify([v])),[key,base]);
      await open('edit');
      const buttons=form.locator('.subcontract-line [data-action=settlement-detail]');
      assert.equal(await buttons.count(),3);
      const positions=await buttons.evaluateAll(bs=>bs.map(b=>b.getBoundingClientRect().x));
      assert.ok(Math.max(...positions)-Math.min(...positions)<1);
      await buttons.first().scrollIntoViewIfNeeded();
      await page.screenshot({path:'build/screens/columns-'+width+'.png'});
      await form.locator('[data-unified-history-plan] > summary').click();
      const card=form.locator('.acceptance-card');
      assert.equal(await card.locator('h3').innerText(),'验收计划');
      await card.locator('[data-action=add-delivery-plan]').click();
      await card.locator('[name=finalAcceptance-name]').fill('一次交验');
      await card.locator('[name=finalAcceptance-month]').fill('2024-07');
      await page.screenshot({path:'build/screens/plan-'+width+'.png'});
      await save();
      assert.equal((await state()).plan.finalAcceptance,'2024-07');
      await open('progress');
      await form.locator('[name=batchNode][value=provisional]').check();
      assert.equal(await card.locator('h3').innerText(),'实际验收');
      await card.locator('[data-plan-source]').selectOption({index:1});
      await card.locator('[data-action=add-planned-actual]').click();
      await card.locator('[name=actual-batch-finalAcceptance-month]').fill('2024-08');
      await card.locator('[name=node][value=finalAcceptance]').check();
      await card.locator('[name=completed-finalAcceptance]').fill('2024-08');
      await card.scrollIntoViewIfNeeded();
      assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await page.screenshot({path:'build/screens/actual-'+width+'.png'});
      await save();
      const p=await state();
      assert.equal(p.nodes.acceptance,'2024-08');
      assert.equal(p.nodes.finalAcceptance,'2024-08');
      assert.equal(p.deliveryActuals.finalAcceptance[0].planId,p.deliveryPlan.finalAcceptance[0].id);
      assert.deepEqual(detailTimeline(p,false).filter(r=>r.label.includes('验收') && r.key!=='factoryAcceptance').map(r=>r.label),['验收']);
      await open('edit');
      await form.locator('[data-edit-delivery] > summary').click();
      await act('acceptance-provisional');
      assert.equal(await card.locator('.delivery-plan-row').count(),1);
      await card.locator('[name=actual-batch-finalAcceptance-month]').fill('2024-07');
      await card.locator('[name=actual-finalAcceptance]').fill('2024-07');
      await save(1);
      assert.equal((await state()).nodes.acceptance,'2024-07');
      await page.evaluate(()=>location.hash='matrix');
      await page.reload();
      await page.waitForSelector('.matrix-actual-row');
      const info=await page.evaluate(()=>['plan','actual'].map(type=>[...document.querySelectorAll('.matrix-'+type+'-row template')].flatMap(t=>[...t.content.querySelectorAll('.matrix-entry')].map(e=>e.title)).filter(x=>x.includes('一次交验'))));
      assert.deepEqual(info.map(x=>x.length),[1,1],JSON.stringify(info));
      const completions=await page.evaluate(()=>[...document.querySelectorAll('.matrix-actual-row template')].flatMap(t=>[...t.content.querySelectorAll('.matrix-entry')].map(e=>e.title)).filter(x=>x.includes('验收')&&x.includes('整项完成')));
      assert.equal(completions.length,1,JSON.stringify(completions));
      assert.match(info[0][0],/计划／截止 2024-07/);
      assert.match(info[1][0],/实际 2024-07/);
      await page.evaluate(()=>location.hash='projects');
      console.log('PASS unified acceptance, matrix and contract alignment',width);
    }
    assert.deepEqual(errors,[]);
  }catch(e){console.error(errors);await page.screenshot({path:'build/screens/unified-failed.png'});throw e}
  finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
