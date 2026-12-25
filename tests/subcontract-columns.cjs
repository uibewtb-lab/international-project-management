const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { pathToFileURL } = require('node:url');
const { mkdirSync } = require('node:fs');

(async () => {
  const base={
    id:'columns',name:'分包布局演练',level:'小额纯贸易',department:'非洲一部',country:'示例国',owner:'甲',manager:'乙',
    nodes:{filed:'2024-01',estimate:'2024-02',signed:'2024-03',effective:'2024-04',transfer:'2024-04',budget:'2024-04',shipment:'2024-05'},
    contract:{currency:'美元',amount:100,usd:100},plan:{},optionalExecution:{factoryAcceptance:'notApplicable'},
    subcontracts:['设备','安装与调试服务合同及配件采购与服务项目','培训'].map((title,i)=>({title,id:'s'+i,vendor:'模拟单位'+i,amount:10,currency:'美元',month:'2024-05',status:'履约中',content:title}))
  };
  const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']});
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(7000);
  mkdirSync('build/screens',{recursive:true});
  const key='intl-project-desk-v1';
  const act=a=>page.locator('[data-action="'+a+'"]:visible').first().click();
  const form=page.locator('#editor form');
  const open=async mode=>{
    await page.reload();await act('detail');await act(mode);
  };
  try {
    await page.goto(pathToFileURL('build/package/Open-Offline.html').href+'#projects');
    for(const width of [1440,1024,390]){
      await page.setViewportSize({width,height:930});
      await page.evaluate(([k,v])=>localStorage.setItem(k,JSON.stringify([v])),[key,base]);
      await open('edit');
      for (const action of ['settlement-detail','correct-contract']) {
        const buttons=form.locator('.contract-list [data-action="'+action+'"]');
        assert.equal(await buttons.count(),3);
        const positions=await buttons.evaluateAll(bs=>bs.map(b=>b.getBoundingClientRect().x));
        assert.ok(Math.max(...positions)-Math.min(...positions)<1,action+' '+width);
        assert.deepEqual(await buttons.evaluateAll(bs=>bs.map(b=>b.dataset.contractId)),['s0','s1','s2']);
      }
      const rows=form.locator('.contract-list > li:has([data-action=correct-contract])');
      assert.ok(await rows.evaluateAll(items=>items.every(li=>{
        const a=li.querySelector('[data-action=settlement-detail]').getBoundingClientRect();
        const b=li.querySelector('[data-action=correct-contract]').getBoundingClientRect();
        return a.right<=b.left && li.scrollWidth<=li.clientWidth+1;
      })));
      await rows.nth(1).scrollIntoViewIfNeeded();
      await page.screenshot({path:'build/screens/columns-'+width+'.png'});
      assert.equal(await form.locator('[data-execution-plan] [data-delivery-plan=provisional]').count(),1);
      assert.equal(await form.locator('[data-execution-plan] [data-delivery-plan=finalAcceptance]').count(),1);
      assert.equal(await form.locator('[data-action=acceptance-provisional]').count(),1);
      assert.equal(await form.locator('[data-action=acceptance-finalAcceptance]').count(),1);
      console.log('PASS subcontract columns and separate acceptance',width);
    }
    assert.deepEqual(errors,[]);
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
