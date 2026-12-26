import test from 'node:test';
import assert from 'node:assert/strict';
import { scanGlossary } from '../utils/autoGlossary.ts';

const term = (original,translation,category='place') => ({original,translation,category});
const reply = (...entries) => JSON.stringify({entries});
test('scan all chapters before review, lock saved terms and exclude names, duplicates and inventions',async()=>{
  const saved = [{original:'Tower',translation:'Keep'}];
  const calls = [];
  const result = await scanGlossary(['Tower Hill Bai Seal','Hill Seal'], 'English',saved,['Bai'],async(prompt,i)=>{
    calls.push(i);
    if(i) return reply(term('Hill','Knoll'),term('Seal','Sigil','artifact'));
    assert.match(prompt,/Keep/);
    return reply(term('Tower','Fort'),term('Hill','Mound'),term('Bai','White'),term('Seal','Sigil','artifact'),term('Ghost','Ghost'),term('Bai','B','character'));
  },new AbortController().signal,async items=>{
    assert.deepEqual(calls,[0,1]);
    assert.equal(items[0].saved,'Keep');
    assert.deepEqual(items[1].choices,['Mound','Knoll']);
    return [{original:'Hill',translation:'Knoll'}];
  });
  assert.deepEqual(result,[{original:'Seal',translation:'Sigil'},{original:'Hill',translation:'Knoll'}]);
  assert.deepEqual(saved,[{original:'Tower',translation:'Keep'}]);
});
test('malformed or cancelled scans never yield partial additions',async()=>{
  const controller = new AbortController();
  const scan = request => scanGlossary(['A','B'],'English',[],[],request,controller.signal);
  await assert.rejects(scan(async(_,i)=>i?'invalid':reply(term('A','Alpha'))),/chapter 2/);
  await assert.rejects(scan(async()=>{controller.abort();return reply();}),{name:'AbortError'});
});
