import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { selectRelease } from '../desktop/update.js';
import { extract, replace } from '../desktop/install.js';

test('only newer stable Windows assets with a digest are eligible', () => {
  const asset = {name:'Lingua-Scripter-Windows-x64.zip',digest:'sha256:'+'a'.repeat(64),size:42};
  const release = {tag_name:'v1.10.0',assets:[asset]};
  assert.equal(selectRelease(release,'1.9.9').version,'1.10.0');
  for (const version of ['1.10.0','2.0.0']) assert.equal(selectRelease(release,version),undefined);
  for (const change of [{draft:true},{prerelease:true},{tag_name:'v1.10.0-beta'}]) assert.equal(selectRelease({...release,...change},'1.0.0'),undefined);
  assert.throws(()=>selectRelease({...release,assets:[]},'1.0.0'));
  assert.throws(()=>selectRelease({...release,assets:[{...asset,digest:null}]},'1.0.0'));
});

test('verify archive, roll back a partial swap, then upgrade without changing data', async t => {
  const root = mkdtempSync(join(tmpdir(),'lingua-update-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const zip = new JSZip();
  const exe = 'Lingua Scripter.exe';
  for (const name of [exe,'WebView2Loader.dll','runtime/node.exe','runtime/library.exe','runtime/worker.cjs','runtime/install.cjs','runtime/Node-LICENSE.txt','runtime/dist/index.html']) zip.file(name,'new');
  const digest = b => 'sha256:'+createHash('sha256').update(b).digest('hex');
  const next = join(root,'next');
  const bytes = await zip.generateAsync({type:'nodebuffer'});
  await assert.rejects(extract(bytes,'bad',next),/Checksum/);
  zip.file('data/lingua.sqlite3','bad');
  const extra = await zip.generateAsync({type:'nodebuffer'});
  await assert.rejects(extract(extra,digest(extra),join(root,'invalid')),/Unexpected/);
  await extract(bytes,digest(bytes),next);
  mkdirSync(join(root,'runtime'));
  mkdirSync(join(root,'data'));
  for (const file of [exe,'WebView2Loader.dll','data/lingua.sqlite3','use-project-library.local']) writeFileSync(join(root,file),'old');
  rmSync(join(next,exe));
  assert.throws(()=>replace(root,next,join(root,'failed')));
  assert.equal(readFileSync(join(root,exe),'utf8'),'old');
  writeFileSync(join(next,exe),'new');
  replace(root,next,join(root,'backup'));
  assert.equal(readFileSync(join(root,exe),'utf8'),'new');
  for (const file of ['data/lingua.sqlite3','use-project-library.local']) assert.equal(readFileSync(join(root,file),'utf8'),'old');
});
