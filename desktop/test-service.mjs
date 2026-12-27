import assert from 'node:assert/strict';
import https from 'node:https';
import { createHash } from 'node:crypto';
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
  assert.equal((await api('projects','POST',{id:'book',name:'Sample',createdAt:1,updatedAt:1})).status,201);
  const rows = ['one','two'].map(id=>({id,projectId:'book',title:id,createdAt:1,updatedAt:2,originalText:'漢字',translatedText:''}));
  assert.equal((await api('chapters/batch','POST',{chapters:rows})).status,201);
  assert.equal((await api('chapters/one','PUT',{projectId:'book',translatedText:'Hello'})).status,200);
  const saved = await (await api('chapters/project/book')).json();
  assert.equal(saved[0].translatedText,'Hello');
  assert.deepEqual(saved[1],{...rows[1],chapterNumber:2});
  const backup=(await api('library/snapshot','POST',{})).json();
  assert.equal((await api('chapters/two','DELETE')).status,204);
  assert.equal((await api('library/trash','POST',{})).json()[0].title,'two');
  assert.equal((await api('library/trash','POST',{project:'book',id:'two'})).status,200);
  assert.equal((await api('library/recover','POST',{id:backup.name})).status,200);
  assert.deepEqual((await api('library/export','POST',{})).json().chapters,saved);
  assert.equal((await api('restore-full-backup','POST',{projects:[],chapters:[]})).status,400);
  const cloud=(await api('library/drive','POST',{})).json();
  assert.equal(cloud.settings.apiKey,undefined);
  assert.deepEqual((await api('library/drive','POST',{incoming:cloud})).json().chapters,saved);
  cloud.chapters.pop();
  assert.equal((await api('library/drive','POST',{incoming:cloud})).status,409);
  const exchangeLibrary=data=>api('library/exchange','POST',data);
  const meta=(await exchangeLibrary({action:'begin'})).json();
  assert.equal(meta.settings.apiKey,undefined);
  assert.equal((await exchangeLibrary({action:'commit',id:meta.id,count:0,meta})).status,200);
  assert.deepEqual((await exchangeLibrary({action:'read',id:meta.id,keys:['book/one']})).json().rows,[saved[0]]);
  const stale=(await exchangeLibrary({action:'begin'})).json();
  await api('projects/book','PUT',{lastChapterId:'one'});
  assert.equal((await exchangeLibrary({action:'commit',id:stale.id,count:0,meta:stale})).status,409);
  const sync = versions=>api('chapters/sync/book','POST',{versions,chapters:saved});
  assert.equal((await sync([])).status,409);
  assert.equal((await sync(saved.map(c=>[c.id,c.updatedAt]))).status,200);
  for (const table of ['characters','glossaries']) {
    assert.equal((await api(table+'/book','PUT',[{name:'example'}])).status,200);
    assert.deepEqual(await (await api(table+'/all')).json(),{book:[{name:'example'}]});
  }
  const term = {original:'玄山',translation:'Mystic Mountain'};
  const append = () => api('glossaries/book/append','POST',{expected:[{name:'example'}],additions:[term]});
  assert.equal((await append()).status,200);
  assert.equal((await append()).status,409);
  assert.deepEqual((await api('glossaries/all')).json().book,[{name:'example'},term]);
  const missing = await api('auto-glossary','POST',{isGlossaryModelEnabled:true,glossaryProvider:'deepseek',glossaryModel:'test',prompt:'test'});
  assert.match(missing.json().error,/DeepSeek API Key is missing/);
  // Opt in because this opens the real temporary LAN listener on port 39471.
  if (process.argv.includes('--wireless')) {
    const start = await api('wireless/start','POST',{id:'book'});
    assert.equal(start.status,200);
    const [host,pin,token] = start.json().pair.split('/');
    function exchange(data) {
      return new Promise((resolve,reject)=>{
        const req = https.request({host,port:39471,path:'/book',method:'POST',agent:false,
          rejectUnauthorized:false,headers:{authorization:'Bearer '+token,'content-type':'application/json'}},res=>{
          let body='';
          res.setEncoding('utf8').on('data',chunk=>body+=chunk).on('end',()=>resolve({status:res.statusCode,body}));
        });
        req.on('error',reject).on('socket',socket=>socket.once('secureConnect',()=>{
          const fingerprint=createHash('sha256').update(socket.getPeerCertificate().raw).digest('base64url');
          if (fingerprint!==pin) return req.destroy(Error('Wrong pairing certificate'));
          req.end(JSON.stringify(data));
        }));
      });
    }
    const download=await exchange({});
    assert.equal(download.status,200);
    const {revision,book}=JSON.parse(download.body);
    const upload=JSON.parse(book);
    assert.equal(upload.chapters[0].translatedText,'Hello');
    upload.project.lastChapterId='two';
    upload.chapters[1].translatedText='World';
    upload.chapters[1].updatedAt=Date.now();
    assert.equal((await exchange({revision,upload})).status,200);
    assert.equal((await exchange({revision,upload})).status,409);
    assert.equal((await api('wireless/stop','POST',{})).status,200);
    assert.equal((await api('chapters/project/book')).json()[1].translatedText,'World');
    const startLibrary=async()=> (await api('wireless/start','POST',{id:'all',library:true})).json().pair;
    const first=await startLibrary();assert.ok(first);
    await api('wireless/stop','POST',{});
    assert.equal(await startLibrary(),first);
    await api('wireless/forget','POST',{});
    assert.notEqual(await startLibrary(),first);
    await api('wireless/stop','POST',{});
  }
} finally {
  child.stdin.end();
  const [code] = await exit;
  clearTimeout(timer);
  rmSync(data, { recursive: true, force: true });
  assert.equal(code, 0, 'Service must exit cleanly on host shutdown');
}
console.log('Packaged assets, isolated library and shutdown passed.');
