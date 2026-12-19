const waitState = require('./wait-state.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const contract=(id,vendor,amount,currency='人民币',month='2025-04')=>({id,vendor,title:'采购合同-'+id,month,currency,amount,status:'已履约',content:'设备集成'});
const project=(id,name,department,subcontracts)=>({id,name,department,subcontracts,level:'一般项目',businessCategory:'信息工程',country:'示例国',owner:'客户',manager:'甲',plan:{},nodes:{filed:'2020-01',signed:'2021-03',effective:'2021-05',transfer:'2021-06',budget:'2021-07'}});
const rows=[
 project('1','一期设备采购','非洲一部',[contract('A01','远航信息技术有限公司',2100000),contract('A02','远航信息技术有限公司',300000),contract('A03','嘉和工程有限公司',1600000),contract('A04','嘉和工程有限公司',30000,'美元')]),
 project('2','二期工程建设','欧亚部',[contract('B01','远航信息技术有限公司 ',600000,'人民币','2024-09'),contract('B02','明川电子有限公司',400000),contract('B03','明川电子有限公司',13000,'欧元')])
];
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']});
 try {
 const p=await browser.newPage({viewport:{width:1440,height:960},locale:'zh-CN'});
 p.setDefaultTimeout(4000);
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 const target=process.argv[2]||pathToFileURL('build/package/Open-Offline.html').href;
 const trial=process.env.TRIAL_HTML;
 const key=trial ? process.env.TRIAL_KEY : 'intl-external-contracts-v1';
 await p.goto(trial ? pathToFileURL(trial).href+'#projects' : target);
 await p.evaluate(([key,data])=>localStorage.setItem(key,JSON.stringify(data)),[key,rows]);
 await p.reload();
 if(trial){
   await p.click('#open-offline-backup');
   const [download]=await Promise.all([p.waitForEvent('download'),p.click('#export-backup')]);
   const buffer=fs.readFileSync(await download.path());
   await p.goto(target+'#projects');
   await p.click('#open-offline-backup');
   await p.setInputFiles('#backup-file',{name:'trial.json',mimeType:'application/json',buffer});
   p.once('dialog',d=>d.accept());
   await p.click('#import-backup');
   await waitState(p, ()=>JSON.parse(localStorage.getItem('intl-external-contracts-v1')||'[]').length===2);
   await p.goto(target); await p.reload();
 }
 const panel=p.locator('.vendor-panel');
 const toggle=panel.locator(":scope > summary");
 const filters=panel.locator(".vendor-filters");
 for(const width of [390,1440]){
   await p.setViewportSize({width,height:960});
   assert.equal(await filters.isVisible(),false);
   await panel.screenshot({path:"build/collapsed-"+width+".png"});
   await toggle.click();
   assert.ok(await filters.isVisible());
   await toggle.click();
 }
 await toggle.click();
 const filter=(name,value)=>panel.locator('[data-filter='+name+']').selectOption(value);
 const first=panel.locator('.vendor-list summary').first();
 assert.match(await panel.innerText(),/5,000,000.00/);
 assert.match(await first.innerText(),/60.0%/);
 await first.click();
 assert.equal(await panel.locator('.vendor-detail:visible').count(),3);
 for(const width of [1440,390]){
   await p.setViewportSize({width,height:960});
   await panel.evaluate(el=>el.scrollIntoView({block:'center'}));
   await panel.screenshot({path:'build/vendors-'+width+'.png'});
   assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 }
 await p.setViewportSize({width:1440,height:960});
 await filter('year','2025');
 assert.match(await panel.innerText(),/4,400,000.00/);
 await filter('department','非洲一部');
 assert.match(await panel.innerText(),/4,000,000.00/);
 await panel.locator('[data-vendor-currency="美元"]').click();
 assert.match(await first.innerText(),/30,000.00/);
 await panel.locator('input').fill('远航');
 assert.equal(await panel.locator('.vendor-list summary').count(),0);
 await panel.locator('[data-vendor-reset]').click();
 await first.click();
 await panel.locator('.vendor-detail button').first().click();
 assert.match(await p.locator('#editor').innerText(),/一期设备采购/);
 assert.deepEqual(errors,[]);
 console.log('PASS vendor dashboard');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
