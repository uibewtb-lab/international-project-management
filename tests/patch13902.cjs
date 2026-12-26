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
    const context=await browser.newContext();
    const errors=[];
    context.on('page',page=>page.on('pageerror',e=>errors.push(e.message)));
    const p=await context.newPage();
    const failures=[];
    p.on("console",msg=>{if(msg.type()==="error")errors.push(msg.text())});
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
    const check=async(name,fn)=>{
      try {await fn()} catch(e){failures.push([name,e.message]);console.error(name,e.message)}
    };
    for(const width of [1440,1024,390]){
      await p.setViewportSize({width,height:900});
      await check('sample '+width,async()=>{
        await seed([euro],'overview');
        const totals=p.locator('.amount-panel');
        const expected=await totals.innerText();
        assert.match(expected,/\$110\.00/);
        assert.match(expected,/€100\.00/);
        await seed([euro,{...full,id:'demo',sample:true},{...euro,id:'example',sample:true,contract:{amount:8,currency:'欧元'}}],'overview');
        assert.equal(await totals.innerText(),expected);
      });
      await check('recalculate '+width,async()=>{
        const revised={...euro,contractRevisions:[{id:'a',month:'2024-06',delta:20,currency:'欧元',note:'增签'}]};
        await seed([revised]);await open(p);
        await field(p,'fullEffective').check();
        const usd=field(p,'effectiveActualUsd');
        await usd.fill('109.25');
        await field(p,'actual-effective').fill('2024-06');
        assert.equal(await field(p,'effectiveActualAmount').inputValue(),'120.00');
        assert.equal(await usd.inputValue(),'132.00');
        await usd.fill('129.22');
        await field(p,'actual-effective').fill('2024-07');
        assert.equal(await usd.evaluate(e=>Number(e.value)),129.22);
        await field(p,'actual').fill('110');
        assert.equal(await field(p,'effectiveActualAmount').inputValue(),'130.00');
        assert.equal(await usd.inputValue(),'130.00');
        await usd.fill('131');
        await field(p,'actual-effective').fill('2024-05');
        assert.equal(await usd.inputValue(),'110.00');
        await seed([{...revised,nodes:{...base.nodes,effective:undefined},effectiveActualMoney:undefined}]);
        await open(p,'progress');
        await p.locator('#editor [name=node][value=effective]').check();
        await field(p,'completed-effective').fill('2024-05');
        await field(p,'fullEffective').check();
        await field(p,'effectiveActualUsd').fill('109');
        await field(p,'completed-effective').fill('2024-06');
        assert.equal(await field(p,'effectiveActualUsd').inputValue(),'132.00');
        await save(p);
        assert.equal((await state()).effectiveActualMoney.usd,132);
      });
      await check('negative zero '+width,async()=>{
        await seed([full]);await open(p);
        const amount=field(p,'actual');
        for(const raw of ['-0','-0.0','-0.00']){
          await amount.fill(raw);await amount.blur();
          assert.ok(await amount.evaluate(e=>e.validity.customError));
          await save(p);assert.deepEqual(await state(),full);
        }
        await amount.fill('100');await amount.blur();
        assert.ok(await amount.evaluate(e=>e.validity.valid));
      });
      await check('chart '+width,async()=>{
        await seed([{...split,effectiveEvents:[...split.effectiveEvents,{month:'2025-01',amount:-100}]}],'overview');
        await p.click('[data-action=operating-metric][data-id=effective]');
        const labels=await p.locator('.signing-value').evaluateAll(es=>es.map((e,i)=>{
          const bar=e.ownerSVGElement.querySelectorAll('.signing-bar')[i];
          return {text:e.textContent,y:+e.getAttribute('y'),top:+bar.getAttribute('y'),bottom:e.getBBox().y+e.getBBox().height};
        }));
        assert.ok(labels.some(v=>v.text.startsWith('-100.00')));
        assert.ok(labels.every(v=>v.y>=0 && v.y<260));
        for(const v of labels){
          assert.equal(v.y,v.top-12);
          assert.ok(v.bottom<=v.top);
        }
        await p.locator('.signing-panel').screenshot({path:'build/negative-'+width+'.png'});
      });
      console.log('Checked 139.0.2 width',width);
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(failures,[]);
    console.log('PASS V139.0.2 browser 12 groups, zero console and page errors');
  } finally {await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exit(1)});
