import {chromium} from 'playwright-core';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {levels} from '../../dist/catalog.mjs';
const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-gpu']});
const key='intl-external-contracts-v1';
let count=0;
try {
  for(const level of levels){
    const p=await browser.newPage();
    p.setDefaultTimeout(4500);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(pathToFileURL('build/package/Open-Offline.html').href+'#projects');
    const source={id:'cancel',name:'样例',department:'非洲一部',manager:'甲',level,
      country:'示例国',owner:'业主',nodes:{filed:'2021-01'},plan:{}};
    await p.evaluate(([k,data])=>localStorage.setItem(k,JSON.stringify([data])),[key,source]);
    const read=()=>p.evaluate(k=>localStorage.getItem(k),key);
    const original=await read();
    const act=a=>p.locator('[data-action="'+a+'"]:visible').first().click();
    for(const action of ['new','edit','progress']){
      await p.reload();
      if(action!=='new')await act('detail'); else await act('history');
      await act(action);
      if(action==='new')await p.selectOption('#editor [name=level]',level);
      const field=p.locator('#editor '+(action==='progress'?'textarea:visible':'[name=manager]:visible')).first();
      await field.fill('待放弃修改');
      await act('cancel');
      await p.click('#keep-editing');
      assert.equal(await field.inputValue(),'待放弃修改');
      await act('cancel');
      await p.click('#discard-edits');
      assert.equal(await read(),original);
      await p.reload();
      assert.equal(await read(),original);
      count++;
    }
    await p.click('#open-offline-backup');
    await p.setInputFiles('#backup-file',{name:'cancel.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify([{...source,id:'other',name:'取消新增'}]))});
    const confirm=p.waitForEvent('dialog');
    const submit=p.click('#import-backup');
    const dialog=await confirm;
    await dialog.dismiss();
    await submit;
    assert.equal(await read(),original);
    await p.reload();
    assert.equal(await read(),original);
    assert.deepEqual(errors,[]);
    count++;
    await p.close();
  }
} finally {await browser.close();}
assert.equal(count,12);
console.log('Lifecycle cancel PASS',count);
