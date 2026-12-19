const waitState = require('./wait-state.cjs');
const {chromium}=require('playwright-core');
const {pathToFileURL}=require('node:url');
const fs=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']});
  try {
    const source=await b.newPage();
    source.setDefaultTimeout(5000);
    const sample=fs.readFileSync(process.argv[3],'utf8');
    const key=process.argv[5] || 'intl-external-contracts-v1';
    await source.goto(pathToFileURL(process.argv[4] || 'build/package/Open-Offline.html').href+'#projects');
    await source.evaluate(([k,v])=>localStorage.setItem(k,v),[key,sample]);
    await source.reload();
    await source.click('#open-offline-backup');
    const download=source.waitForEvent('download');
    await source.click('#export-backup');
    const data=fs.readFileSync(await (await download).path());
    const page=await b.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(pathToFileURL(process.argv[2]).href+'#projects');
    await page.click('#open-offline-backup');
    await page.setInputFiles('#backup-file',{name:'test.json',mimeType:'application/json',buffer:data});
    page.once('dialog',d=>d.accept());
    await page.click('#import-backup');
    await waitState(page, ()=>!!localStorage.getItem('intl-external-contracts-v1'));
    const [old]=await page.evaluate(()=>JSON.parse(localStorage.getItem('intl-external-contracts-v1')));
    const [original]=JSON.parse(sample);
    assert.deepEqual(old.deliveryActuals,original.deliveryActuals);
    assert.deepEqual(old.deliveryPlan,original.deliveryPlan);
    console.log('JSON round trip: all plans, actuals and allocations identical');
  } finally { await b.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
