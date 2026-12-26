const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');

(async()=>{
  const html=readFileSync('build/package/Open-Offline.html');
  const server=createServer((req,res)=>{
    if(req.url==='/excel'){res.setHeader('Content-Type','text/html');res.end('<title>Workbook</title>');return;}
    if (/^\/[a-z0-9-]+\.mjs$/.test(req.url)) {
      res.writeHead(200,{'Content-Type':'text/javascript'});res.end(readFileSync('dist'+req.url));return;
    }
    if(req.url==='/') res.setHeader('Content-Type','text/html;charset=utf-8');
    res.end(req.url==='/template'?readFileSync('dist/historical-import-template.xlsx'):html);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/';
  const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']});
  try {
    const context=await browser.newContext();
    const errors=[];
    context.on('page',page=>page.on('pageerror',e=>errors.push(e.message)));
    const p=await context.newPage();
    p.on("console",msg=>{if(msg.type()==="error")errors.push(msg.text())});
    p.setDefaultTimeout(5000);
    const key='intl-project-desk-v1';
    const base={id:'one',level:'一般项目',department:'非洲一部',name:'校验样例',country:'示例国',
      manager:'甲',owner:'乙',plan:{},teams:{},intakeNode:'filed',signingOrigin:'filing',
      businessCategory:'信息工程',nodes:{filed:'2024-01',approved:'2024-02',estimate:'2024-03',signed:'2024-04',effective:'2024-05'},
      contract:{amount:100,currency:'美元'},reviews:{estimate:{contractAmount:100,contractCurrency:'美元',profitRate:10}}};
    const full={...base,effectiveActualMoney:{amount:100,currency:'美元'}};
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
    const euro={...full,contract:{amount:100,currency:'欧元',usd:110},effectiveActualMoney:{amount:60,currency:'欧元'}};
    for(const width of [1440,1024,390]){
      await p.setViewportSize({width,height:900});
      await seed([euro]);await open(p);
      const usd=field(p,'effectiveActualUsd'), amount=field(p,'effectiveActualAmount');
      assert.equal(await field(p,'fullEffective').isChecked(),false);
      await usd.fill('69');await amount.fill('80');await amount.blur();
      assert.equal(await usd.inputValue(),'88.00');
      await usd.fill('85');await amount.fill('80.0');await amount.blur();
      assert.equal(await usd.inputValue(),'85.00');
      await save(p);
      assert.equal((await state()).effectiveActualMoney.usd,85);
      await seed([await state()]);await open(p);
      assert.equal(await usd.inputValue(),'85.00');
      await field(p,'effectiveActualCurrency').selectOption({label:'人民币'});
      assert.equal(await usd.inputValue(),'');
      await field(p,'effectiveActualCurrency').selectOption({label:'欧元'});
      assert.equal(await usd.inputValue(),'88.00');
      await seed([{...euro,effectiveEvents:[{month:'2024-05',amount:40,usd:45},{month:'2024-06',amount:-10,usd:11}]}]);
      await open(p);
      const amounts=p.locator('[name=effectiveEventAmount]'), dollars=p.locator('[name=effectiveEventUsd]');
      await dollars.last().fill('13');
      await amounts.last().fill('20');
      assert.equal(await dollars.last().inputValue(),'22.00');
      assert.equal(await dollars.first().inputValue(),'45.00');
      await seed([{...euro,nodes:{...base.nodes,effective:undefined},effectiveActualMoney:undefined}]);
      await open(p,'progress');
      await p.locator('#editor [name=node][value=effective]').check();
      await field(p,'completed-effective').fill('2024-05');
      await field(p,'effectiveActualCurrency').selectOption({label:'欧元'});
      await amount.fill('50');await usd.fill('52');await amount.fill('70');
      assert.equal(await usd.inputValue(),'77.00');
      await save(p);assert.equal((await state()).effectiveActualMoney,undefined);
      await amount.fill('100');assert.equal(await usd.inputValue(),'110.00');
      await save(p);assert.equal((await state()).effectiveActualMoney.usd,110);
      console.log('PASS beta03 edit split progress',width);
    }
    await p.goto(url+'excel');
    const members=[{name:'甲',role:'负责人'},{name:'乙',role:'技术'}];
    const original=await p.evaluate(async members=>{
      const api=await import('/historical-xlsx.mjs');
      const template=new File([await (await fetch('/template')).blob()],'input.xlsx');
      const example={level:'一般项目',department:'非洲一部',country:'示例国',owner:'甲',manager:'乙',
        nodes:{filed:'2025-01',approved:'2025-01',estimate:'2025-01',signed:'2025-02',effective:'2025-03',transfer:'2025-04',budget:'2025-04'},
        plan:{},teams:{},subcontracts:[],contract:{currency:'美元',amount:1100},
        reviews:{approved:{},budget:{profitRate:10},estimate:{contractAmount:1000,contractCurrency:'欧元',contractAmountUsd:1100,profitRate:10},transfer:{executionMembers:members}}};
      const a={amount:1050,currency:'欧元',profitRate:10,month:'2025-01',usd:1155};
      const b={...a,month:'2025-02',amount:1080,usd:1188};
      const file=await api.writeHistoricalWorkbook(template,[
        {...example,id:'one',name:'测试甲',financialAdjustments:{estimate:{...b,earlier:[a]}}},
        {...example,id:'two',name:'测试乙'}]);
      return await new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.readAsDataURL(file)});
    },members);
    async function preflight(raw, token='[1155,1188]'){
      const input=require('node:child_process').execFileSync(process.env.PYTHON||'python3',['-c',`
import io,zipfile,sys
output=io.BytesIO()
count=0
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as source,zipfile.ZipFile(output,'w',8) as target:
 for f in source.namelist():
  data=source.read(f)
  if f.startswith('xl/worksheets/'):
   count+=data.count(sys.argv[1].encode())
   data=data.replace(sys.argv[1].encode(),sys.argv[2].encode())
  target.writestr(f,data)
assert count==1
sys.stdout.buffer.write(output.getvalue())
`,token,raw],{input:Buffer.from(original,'base64')});
      return p.evaluate(async data=>{
        const api=await import('/historical-xlsx.mjs');
        const file=new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],'test.xlsx');
        return api.preflightHistory(await api.readHistoricalWorkbook(file),[]);
      },input.toString('base64'));
    }
    for(const value of ['[1155,1188]','1155\n1188','1155\r\n1188','\n1188']){
      const {accepted,results}=await preflight(value);
      assert.equal(accepted.length,2,JSON.stringify(results));
      assert.deepEqual(accepted[0].reviews.transfer.executionMembers,members);
      const estimate=accepted[0].financialAdjustments.estimate;
      assert.equal(estimate.earlier[0].usd,value.startsWith('\n')?undefined:1155);
      assert.equal(estimate.usd,1188);
      assert.ok(!accepted[1].financialAdjustments?.estimate);
    }
    for(const value of ['[1150','1155\n1188\n1210','1155','[true,1188]','[1155]','[1155,{}]']){
      const {accepted,results}=await preflight(value);
      assert.deepEqual(accepted.map(x=>x.name),['测试乙']);
      assert.ok(results[0].errors.some(e=>e.field==='概预算调整' && e.message.includes('概算调整折合美元金额')));
    }
    const orphan=await preflight('1200','[]');
    assert.deepEqual(orphan.accepted.map(x=>x.name),['测试甲']);
    assert.match(orphan.results[1].errors.map(e=>e.message).join(''),/行数/);
    assert.deepEqual(errors,[]);
    console.log('PASS beta03 Excel 11 workbooks, zero console and page errors');
  } finally {await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exit(1)});
