import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
import {levels} from '../../dist/catalog.mjs';
import {historyApplicableNodes,historyMarketingNodes} from '../../dist/history.mjs';
const report=[];
mkdirSync('build',{recursive:true});
const routes=[['.', 'platform',48],['.', 'manual',51],['.', 'excel',51],['.', 'json',51],['^new$','legacy',3]];
const shard=process.argv[2];
assert.ok(!shard || routes.some(([,name])=>name===shard),'unknown lifecycle route');
for(const [filter,route,count] of routes){
  if(shard && shard!==route) continue;
  const args=['tests/cross.cjs',filter];
  if(route!=='manual')args.push(route);
  const run=spawnSync(process.execPath,args,{env:{...process.env,REQUIRE_CASES:String(count)},encoding:'utf8',stdio:['ignore','pipe','inherit']});
  process.stdout.write(run.stdout||'');
  assert.equal(run.status,0,route+' failed '+run.signal);
  const expected=new Set();
  for(const level of levels){
    const nodes=historyApplicableNodes(level);
    for(const start of route==='legacy'?['new']:route==='platform'?nodes:['new',...nodes])
      for(const before of start==='terminate'?historyMarketingNodes.filter(k=>nodes.includes(k)):[''])
        expected.add([level,start,before].join('/'));
  }
  assert.equal(expected.size,count);
  for(const line of run.stdout.trim().split('\n')){
    const r=JSON.parse(line);
    assert.ok(r.ok && r.route===route && r.trace.length && r.restored && r.revisionCases===4*r.trace.filter(t=>t.endsWith(' edit')).length);
    assert.equal(r.signingCases,r.revisionCases);
    assert.ok(expected.delete([r.level,r.furthest,r.before].join('/')),line);
    assert.equal(r.trace.at(-1),r.furthest==='terminate'?'redo terminate edit':'redo close edit');
    for(const [i,t] of r.trace.entries()) if(t.startsWith('rollback ')) assert.equal(r.trace[i+1],'redo '+t.slice(9)+' edit');
    report.push(r);
  }
  assert.equal(expected.size,0);
}
assert.equal(report.length,shard ? routes.find(([,name])=>name===shard)[2] : 204);
writeFileSync('build/lifecycle-browser.json',JSON.stringify(report,null,2));
console.log('Lifecycle browser PASS',report.length);
