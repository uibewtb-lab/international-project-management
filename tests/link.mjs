import {readdirSync, readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const modules = new Map();
for (const file of readdirSync('dist').filter(f=>f.endsWith('.mjs'))) {
  const name='./'+file;
  modules.set(name,new vm.SourceTextModule(readFileSync('dist/'+file,'utf8'),{identifier:name}));
}
await modules.get('./app.mjs').link(name=>modules.get(name));
for (const [name,mod] of modules) {
  assert.equal(mod.status,'linked',name);
  console.log(name,mod.dependencySpecifiers.join(' '));
}
