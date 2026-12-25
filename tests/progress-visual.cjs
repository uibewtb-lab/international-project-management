const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const url=pathToFileURL(require('node:path').resolve(process.argv[2]||'build/package/Open-Offline.html')).href;
const key='intl-project-desk-v1';
const out=process.env.OUT||'build/visual';
fs.mkdirSync(out,{recursive:true});
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME});
 try{
 for(const [index,level] of ['重点项目','一般项目','小额纯贸易'].entries()){
 const p=await b.newPage({viewport:{width:1440,height:900},locale:'zh-CN'});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(3000);
 await p.addInitScript(()=>{let id=0;crypto.randomUUID=()=> 'test-'+(++id)});
 await p.clock.setFixedTime(new Date('2026-12-15T08:00:00Z'));
 const act=a=>p.locator('[data-action="'+a+'"]:visible').first().click();
 const form=p.locator('#editor form');
 const field=n=>form.locator('[name="'+n+'"]:visible').first();
 const save=()=>p.locator('#editor .dialog-head button[type=submit]').click();
 const shot=async(name,card)=>{
   if(card)await card.evaluate(el=>el.scrollIntoView({block:'start'}));
   await p.locator('#editor').screenshot({path:out+'/'+index+'-'+name+'.png'});
 };
 const state=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k))[0],key);
 await p.goto(url+'#projects');await act('history'); await act('new');
 await field('level').selectOption(level);
 for(const [k,v] of Object.entries({filed:'2021-01',name:level+'测试',country:'示例国',owner:'业主',manager:'负责人'})) await field(k).fill(v);
 if(index===2)for(const n of ['estimate','signed','effective']) await field('plan-'+n).fill('2024-02');
 await shot('filed');await save();await act('progress');
 if(index!==2){
 await form.locator('[value=approved][name=node]').check();
 await field('completed-approved').fill('2021-02');
 await field('review-approved-initialTech').selectOption('评审通过');
 if(!index)await form.locator('[name=approvalTeam][value=established]').check();
 for(const [k,v] of Object.entries({memberName:'成员',memberRole:'经理',approvalAmount:'100','plan-estimate':'2024-02','plan-signed':'2024-03','plan-effective':'2024-04'}))await field(k).fill(v);
 await field('approvalCurrency').selectOption('美元');await field('approvalTender').selectOption('否');
 await shot('approval',form.locator('[data-lifecycle=approved] .fieldset').first());
 await shot('plan',form.locator('#progress-plan .fieldset').first());
 await save();assert.ok((await state()).nodes.approved,await p.locator('#editor').innerText());
 await act('progress');
 }
 const data=await state();
 const results={data};
 async function inspect(stage){
 const checks=form.locator('input:is([name=node],[name=batchNode],[name=effectiveFollowUp]):visible');
 const values=await checks.evaluateAll(xs=>xs.map(x=>[x.name,x.value]));
 for(const [name,v] of values){
 const check=form.locator('[name="'+name+'"][value="'+v+'"]');
 await check.check();
 const target=name==='batchNode'?'#progress-batch-'+v:({signed:'#progress-contract .fieldset',effective:'#progress-effective',deliveryTeam:'[data-team-panel] .fieldset',settlement:'#settlement-section'}[v]||'[data-lifecycle="'+v+'"] .fieldset');
 const card=form.locator(target).first();
 results[stage+v]=await form.evaluate(el=>[...new FormData(el)]);
 if(await card.isVisible()){
 if(name==="batchNode"){await card.evaluate(el=>el.closest("details").open=false); await form.locator('[data-action="progress-jump"][data-id="progress-batch-'+v+'"]').click(); assert.ok(await card.isVisible());}
 if(!index)await shot(stage+v,card);
 }else console.log(level,v,'inline');
 for(const width of [1440,390]){
 await p.setViewportSize({width,height:900});
 const overflow=await form.evaluate(el=>el.scrollWidth-el.clientWidth);
 assert.ok(overflow<=1, [level,v,width,overflow].join(' '));
 }
 await p.setViewportSize({width:1440,height:900});
 await check.uncheck();
 }
 console.log(level,stage,values.map(x=>x[1]).join(','));
 }
 await inspect('start');
 // Simulate an existing signed ledger for repeated execution entries.
 const signed={...data,nodes:{...data.nodes,estimate:'2024-02',signed:'2024-03',effective:'2024-04',budget:'2024-05'},contract:{amount:100,currency:'美元',usd:100},subcontracts:[{id:'s1',vendor:'示例单位',number:'AB01',month:'2024-06',amount:65,currency:'美元'}]};
 await p.evaluate(([k,row])=>localStorage.setItem(k,JSON.stringify([row])),[key,signed]);
 await p.reload();await act('detail');results.detail=await p.locator('#editor').innerText();await act('progress');
 await inspect('later');
 for(const kind of ['factory','shipments','provisional','finalAcceptance']){
   const targetKind=kind==='finalAcceptance'?'provisional':kind;
   const check=form.locator('[name=batchNode][value="'+targetKind+'"]');
   await check.check();
   const card=form.locator('#progress-batch-'+targetKind);
   await card.locator('[data-action=add-delivery-plan]').click();
   if(targetKind==='provisional')await card.locator('[data-acceptance-kind]').last().selectOption(kind);
   await card.locator('[name$="-name"]').last().fill('批次一');
   await card.locator('[name$="-month"]').last().fill('2025-02');
   if(kind==='shipments'){
     await check.uncheck();
     await check.check();
     assert.equal(await card.locator('[name$="-month"]').last().inputValue(),'2025-02');
   }
 }
 await shot('multi',form.locator('#progress-batch-factory'));
 await save();
 results.saved=await state();
 assert.equal(results.saved.deliveryActuals?.shipments?.[0]?.month,'2025-02',await p.locator('#editor').innerText());
 await p.reload();await act('detail');
 results.updated=await p.locator('#editor').innerText();
 for(const view of ['matrix','overview']){
 await p.goto(url+'#'+view);await p.reload();await p.waitForSelector('#content h1');
 results[view]=await p.locator('#content').innerText();
 }
 assert.deepEqual(errors,[]);
 fs.writeFileSync(out+'/'+index+'.json',JSON.stringify(results,null,2));
 await p.close();
 }
 }finally{await b.close()}
})();
