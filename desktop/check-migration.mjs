import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import assert from 'node:assert/strict';

const live = process.argv.includes('--migrate-project');
const root = live ? 'data' : mkdtempSync('desktop/target/migration-');
const tables = ['projects','chapters','glossaries','characters','presets','settings','translation_memory'];
const grouped = ['chapters','glossaries','characters'];
const run = input => execFileSync('desktop/target/release/library.exe',[root],{input,encoding:'utf8'});
try {
  if (!live) for (const t of tables) {
    const name = grouped.includes(t) ? t : t+'.json';
    cpSync('data/'+name,root+'/'+name,{recursive:true});
  }
  run('');
  const db = new DatabaseSync(root+'/lingua.sqlite3',{readOnly:true});
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    for (const t of tables) {
      const files = grouped.includes(t) ? readdirSync(root+'/'+t).filter(f=>f.endsWith('.json')) : [t+'.json'];
      let count=0;
      for (const file of files) {
        const project = grouped.includes(t) ? file.slice(0,-5) : '';
        const source = JSON.parse(readFileSync(root+'/'+(grouped.includes(t)?t+'/':'')+file,'utf8'));
        const rows = db.prepare(`SELECT payload FROM ${t} WHERE project=? ORDER BY pos`).all(project).map(r=>JSON.parse(r.payload));
        assert.ok(isDeepStrictEqual(['settings','translation_memory'].includes(t)?rows[0]:rows,source),t+' mismatch');
        count+=rows.length;
      }
      assert.equal(db.prepare(`SELECT count(*) AS n FROM ${t}`).get().n,count);
      console.log(t,count);
    }
  } finally { db.close(); }
  if (!live) {
    const request = a=>JSON.parse(run(JSON.stringify(a)+'\n').trim().split('\n')[1]);
    assert.equal(request({op:'set',table:'projects',value:[{id:'new'}]}).value,null);
    assert.ok(request({op:'restore',value:{projects:[],chapters:[{}]}}).error);
    assert.deepEqual(request({op:'get',table:'projects'}).value,[{id:'new'}]);
    console.log('Restart and rollback passed');
  }
} finally { if (!live) rmSync(root,{recursive:true,force:true}); }
