import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

mkdirSync('desktop/target', { recursive: true });
const data = mkdtempSync(resolve('desktop/target/test-'));
const runtime = process.argv[2] || 'Windows/runtime';
const child = spawn(resolve(runtime, 'node.exe'), ['worker.cjs'], {
  cwd: runtime, env: { ...process.env, LINGUA_DESKTOP_DATA: data }, stdio: ['pipe', 'pipe', 'inherit'],
});
const exit = once(child, 'exit');
const timer = setTimeout(() => child.kill(), 25000);
try {
  const lines = createInterface({ input: child.stdout });
  const iter = lines[Symbol.asyncIterator]();
  assert.equal((await iter.next()).value,'LINGUA_READY');
  async function api(path,method='GET',data) {
    child.stdin.write(JSON.stringify({id:1,url:'/api/'+path,method,body:JSON.stringify(data)})+'\n');
    const chunks=[];
    let status;
    while(true) {
      const r=JSON.parse((await iter.next()).value);
      assert.ok(!r.error);
      if(r.status) status=r.status;
      if(r.chunk) chunks.push(Buffer.from(r.chunk,'base64'));
      if(r.end) return {status,json:()=>JSON.parse(Buffer.concat(chunks).toString())};
    }
  }
  assert.deepEqual((await api('projects')).json(), []);
  const rows = ['one','two'].map(id=>({id,projectId:'book',title:id,createdAt:1,updatedAt:2,originalText:'漢字',translatedText:''}));
  assert.equal((await api('chapters/batch','POST',{chapters:rows})).status,201);
  assert.equal((await api('chapters/one','PUT',{projectId:'book',translatedText:'Hello'})).status,200);
  const saved = await (await api('chapters/project/book')).json();
  assert.equal(saved[0].translatedText,'Hello');
  assert.deepEqual(saved[1],{...rows[1],chapterNumber:2});
  const sync = versions=>api('chapters/sync/book','POST',{versions,chapters:saved});
  assert.equal((await sync([])).status,409);
  assert.equal((await sync(saved.map(c=>[c.id,c.updatedAt]))).status,200);
  for (const table of ['characters','glossaries']) {
    assert.equal((await api(table+'/book','PUT',[{name:'example'}])).status,200);
    assert.deepEqual(await (await api(table+'/all')).json(),{book:[{name:'example'}]});
  }
} finally {
  child.stdin.end();
  const [code] = await exit;
  clearTimeout(timer);
  rmSync(data, { recursive: true, force: true });
  assert.equal(code, 0, 'Service must exit cleanly on host shutdown');
}
console.log('Packaged assets, isolated library and shutdown passed.');
