import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { createTilesService } from '../src/server/tiles-service.mjs';
import { startWebServer } from '../src/server/web.mjs';
import { aggregateTilesData } from '../src/core/aggregator.mjs';
import { logLines } from '../src/core/log-lines.mjs';
import { decompressMultiFrameZstd } from '../src/adapters/dsh.mjs';
import { writeJsonAtomic } from '../src/core/cache.mjs';

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'toki-engine-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  return dir;
}

const at = +new Date(2026,11,18,12);
function snapshot(nowMs=at,allEntries=[]) {
  return { nowMs, allEntries, warnings:[], skills:[], installedSkills:0 };
}

test('parallel refreshes share one scan, filters reuse complete views, failed scans can retry', async () => {
  let now = at;
  const requests = [];
  const service = createTilesService({},{
    clock:()=>now, scan:()=>new Promise((resolve,reject)=>requests.push({resolve,reject})),
  });
  const first = service.query(), second = service.query({filter:true,source:'codex'});
  assert.equal(requests.length,1);
  requests[0].resolve(snapshot());
  const result = await first;
  assert.equal((await second).source,'codex');
  assert.equal(await service.query({filter:true}),result);
  assert.notEqual(await service.query({filter:true,recordedOnly:true}),result);
  const update = service.query();
  assert.equal(await service.query({filter:true}),result);
  requests[1].reject(Error('busy'));
  await assert.rejects(update,/busy/);
  assert.equal(await service.query({filter:true}),result);
  now += 60001;
  const retry = service.query({filter:true});
  assert.equal(requests.length,3);
  requests[2].resolve(snapshot(now));
  assert.notEqual(await retry,result);
});

test('an import during a scan invalidates its result and two waiters share the replacement',async () => {
  let count = 0, release;
  const service = createTilesService({},{
    clock:()=>at,scan:()=>++count === 1 ? new Promise(resolve=>{release=resolve;}) : snapshot(at),
  });
  const a = service.query();
  service.invalidate();
  const b = service.query({filter:true});
  release(snapshot(at-500));
  assert.equal((await a).generatedAt,new Date(at).toISOString());
  assert.equal(await a,await b);
  assert.equal(count,2);
});

test('a filter after local midnight gets a fresh date even within one minute', async () => {
  let now = +new Date(2026,11,31,23,59,50);
  const service = createTilesService({},{clock:()=>now,scan:()=>snapshot(now)});
  assert.equal((await service.query()).rangeEnd,'2026-12-31');
  now += 15000;
  assert.equal((await service.query({filter:true})).rangeEnd,'2027-01-01');
});

test('streaming preserves split UTF-8, CRLF, BOM and unterminated final records', t => {
  const file = path.join(temp(t),'events.jsonl');
  const long = 'x'.repeat(128 * 1024 - 4) + '樱🌸';
  fs.writeFileSync(file,'\ufeff' + long + '\r\n\nlast');
  assert.deepEqual([...logLines(file)],[long,'','last']);
  const text = Buffer.from('模型名称 🌸');
  const frames = [text.subarray(0,2),text.subarray(2)].map(x=>zlib.zstdCompressSync(x));
  assert.equal(decompressMultiFrameZstd(Buffer.concat(frames)),text.toString());
});

test('source totals, pool views, sessions, hours and estimates agree across years',async () => {
  const entry = {key:'codex:one',rootId:'codex:one',source:'codex',reasoningEffort:'high'};
  const data = snapshot(at,[
    {...entry,daily:{'2025-12-31':{'gpt-5':[13,0,0]},
      '2026-01-01':{'gpt-5':[1,4,2],'kimi-k2':[2,0,3]}},
      hourly:{'2025-12-31|openai|9':13,'2026-01-01|openai|10':7,'2026-01-01|kimi|11':5}},
    {...entry,estimated:true,timing:'turns',daily:{'2026-01-01':{'gpt-5':[9,0,0]}}},
    {key:'export',source:'cursor',noSessions:true,daily:{'2026-01-02':{'kimi-k2':[8,0,0]}}},
  ]);
  const a = await aggregateTilesData({snapshot:data,range:'2026'});
  assert.equal(a.stats.totalTokens,29);
  assert.equal(a.stats.totalSessions,1);
  assert.equal(a.stats.peakEstimatedTokens,9);
  assert.equal(a.poolStats.openai.totalTokens,16);
  assert.equal(a.poolStats.kimi.totalTokens,13);
  assert.equal(a.poolStats.openai.codingRhythm.peakHour,10);
  assert.equal(a.poolStats.kimi.codingRhythm.peakHour,11);
  assert.equal(a.stats.reasoningEffort.total,1);
  assert.deepEqual(a.dayDetails['2026-01-02'].poolSessions.kimi,[]);
  assert.equal(a.stats.totalTokens,a.weeks.reduce((sum,w)=>sum+w.total,0));
  assert.equal(a.stats.totalTokens,a.days.reduce((sum,d)=>sum+d.t,0));
  const old = await aggregateTilesData({snapshot:data,range:'2025'});
  assert.equal(old.stats.totalTokens,13);
  assert.equal(old.poolStats.openai.codingRhythm.peakHour,9);
  const filtered = await aggregateTilesData({snapshot:data,range:'2026',recordedOnly:true,source:'codex'});
  assert.equal(filtered.stats.totalTokens,12);
  assert.equal(filtered.stats.estimatedTokens,0);
});

test('Grok retains small differences without attributing them to a recorded hour', async t => {
  const homeDir = temp(t);
  const file = path.join(homeDir,'.grok','sessions','work','s','usage.json');
  writeJsonAtomic(file,{session:{totalTokens:55},updatedAt:new Date(at).toISOString(),
    turns:[{inputTokens:20,cachedReadTokens:8,outputTokens:10,endedAt:new Date(at-3600000).toISOString()},
      {inputTokens:10,outputTokens:1}]});
  const opts={overrides:{homeDir},dataDir:homeDir,nowMs:at};
  const full=await aggregateTilesData(opts);
  assert.equal(full.stats.totalTokens,55);
  assert.equal(full.stats.totalSessions,1);
  assert.equal(full.stats.estimatedTokens,25);
  assert.equal(full.quota.past5h.total,30);
  assert.equal(full.stats.codingRhythm.peakHour,11);
  assert.equal((await aggregateTilesData({...opts,recordedOnly:true})).stats.totalTokens,30);
});

test('local server protects usage data and reports invalid or oversized requests',async t=>{
  const homeDir=temp(t);
  const server=await startWebServer({dataDir:homeDir,overrides:{homeDir}});
  t.after(()=>server.close());
  const url=server.url+'api/';
  assert.equal((await fetch(url+'data',{headers:{origin:'http://localhost:9999'}})).status,403);
  assert.equal((await fetch(url+'prefs',{method:'POST',body:'{'})).status,400);
  assert.equal((await fetch(url+'prefs',{method:'POST',body:'x'.repeat(17000)})).status,413);
  const a=await (await fetch(url+'data')).json();
  assert.equal(a.stats.totalTokens,0);
  assert.equal(a.generatedAt,(await (await fetch(url+'data?filter=1')).json()).generatedAt);
});

test('DSH append, replacement, truncation and interrupted writes agree with full replay', async t => {
  const {collectDsh} = await import('../src/adapters/dsh.mjs');
  const homeDir=temp(t);
  const file=path.join(homeDir,'.dsh','sessions','work','s','session.jsonl.zstd');
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const frame=obj=>zlib.zstdCompressSync(Buffer.from(JSON.stringify(obj)+'\n'));
  const model=frame({type:'model/selection',data:{model:'kimi-k2',reasoningEffort:'high'}});
  const turn=n=>frame({type:'assistant/message',time:at,
    data:{usage:{inputTokens:n,outputTokens:3,cacheReadTokens:2,cacheWriteTokens:1,totalTokens:n+3}}});
  const cache={files:{}};
  const scan=state=>collectDsh({cache:state,recentCutoffMs:0,overrides:{homeDir}});
  async function verify(n) {
    const a=await scan(cache), b=await scan({files:{}});
    assert.deepEqual(a.entries,b.entries);
    assert.equal(a.entries[0].reasoningEffort,'high');
    assert.equal(a.entries[0].recentEvents.reduce((s,e)=>s+e.in+e.cr+e.out,0),n);
    assert.equal((await scan(cache)).cacheDirty,false);
    return a.warnings;
  }
  fs.writeFileSync(file,Buffer.concat([model,turn(10)]));
  await verify(13);
  assert.ok(Object.values(cache.files)[0].checkpoint);
  fs.appendFileSync(file,turn(20));
  await verify(36);
  fs.writeFileSync(file,Buffer.concat([model,turn(50),turn(60),turn(70)]));
  await verify(189);
  fs.writeFileSync(file,Buffer.concat([model,turn(5)]));
  await verify(8);
  const last=turn(25);
  fs.appendFileSync(file,last.subarray(0,12));
  assert.deepEqual(await verify(8),['dsh:incomplete']);
  fs.appendFileSync(file,last.subarray(12));
  assert.deepEqual(await verify(36),[]);
});

test('Codex keeps valid rows through a partial write and a broken cache, then recovers',async t=>{
  const homeDir=temp(t),dir=path.join(homeDir,'.codex','sessions');
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,'rollout-s.jsonl');
  const row=n=>JSON.stringify({type:'event_msg',timestamp:new Date(at).toISOString(),
    payload:{type:'token_count',info:{total_token_usage:{total_tokens:n,output_tokens:10}}}});
  const opts={nowMs:at,dataDir:homeDir,overrides:{homeDir}};
  fs.writeFileSync(file,[JSON.stringify({type:'turn_context',payload:{model:'gpt-5'}}),row(123),row(456).slice(0,24)].join('\n'));
  fs.writeFileSync(path.join(homeDir,'toki-cache.v3.json'),'{');
  const a=await aggregateTilesData(opts);
  assert.equal(a.stats.totalTokens,123);
  assert.ok(a.warnings.includes('codex:file'));
  fs.appendFileSync(file,row(456).slice(24));
  const b=await aggregateTilesData(opts);
  assert.equal(b.stats.totalTokens,456);
  assert.deepEqual(b.warnings,[]);
  assert.deepEqual(b,await aggregateTilesData(opts));
});

test('MCP and CLI agree on imported data, respect --no-cache and drain responses at EOF', t => {
  const home = temp(t);
  const dir = path.join(home,'imports','cursor');
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'data.csv'),'Date,Model,Input Tokens,Output Tokens\n2020-04-03T12:00:00Z,gpt-5,123,4');
  const run = (args,input) => {
    const env = {HOME:home, USERPROFILE:home, APPDATA:home, LOCALAPPDATA:home};
    for (const k of ['SystemRoot','PATH','ComSpec','PATHEXT']) if (process.env[k]) env[k] = process.env[k];
    const r = spawnSync(process.execPath,['bin/toki-tiles.mjs',...args,'--no-cache','--data-dir='+home],
      {env, input, encoding:'utf8', windowsHide:true, timeout:15000, maxBuffer:4*1024*1024});
    assert.equal(r.status,0,r.stderr || r.error?.message);
    return r.stdout;
  };
  const cli = JSON.parse(run(['--json','--source=cursor','--year=2020']));
  const calls = ['open_tiles','get_tiles_data'].map((name,id)=>JSON.stringify({
    id, jsonrpc:'2.0', method:'tools/call', params:{name,arguments:{
      range:'2020',source:'cursor',...(id ? {recordedOnly:true,filter:true} : {}),
    }},
  }));
  const results = run(['mcp'],calls.join('\n')+'\n').trim().split('\n').map(line=>JSON.parse(line).result.structuredContent);
  assert.equal(results.length,2);
  assert.equal(results[0].generatedAt,results[1].generatedAt);
  assert.equal(results[1].recordedOnly,true);
  assert.equal(cli.stats.totalTokens,127);
  for (const r of results) assert.deepEqual(r.stats,cli.stats);
  assert.equal(fs.existsSync(path.join(home,'toki-cache.v3.json')),false);
});

test('universal CSV preview, usage dialects, overlap and date-only rows',async t=>{
  const {importUsageCsv}=await import('../src/adapters/usage-csv.mjs');
  const homeDir=temp(t);
  const usage='\ufefftimestamp,model,prompt_tokens,completion_tokens,cached_tokens,total_tokens,email\r\n2026-12-17T01:00:00Z,gpt-5,80,20,25,100,secret@example.org';
  const preview=importUsageCsv(homeDir,usage,{preview:true});
  assert.deepEqual(preview,{source:'csv',rows:1,total:100,duplicate:false});
  assert.equal(fs.existsSync(path.join(homeDir,'imports')),false);
  assert.equal(importUsageCsv(homeDir,usage).duplicate,false);
  assert.equal(importUsageCsv(homeDir,usage).duplicate,true);
  const cn='日期;模型;输入;输出;缓存读取;缓存写入\n2026-12-17;deepseek-v4;50;10;20;5';
  assert.equal(importUsageCsv(homeDir,cn).total,85);
  const cursor='Date,Model,Input Tokens (w/ Cache Write),Input Tokens (w/o Cache Write),Cache Read,Output Tokens,Total Tokens\n2026-12-17T01:00:00Z,gpt-5,5,55,20,20,100';
  assert.equal(importUsageCsv(homeDir,cursor).source,'cursor');
  assert.throws(()=>importUsageCsv(homeDir,cursor.replace(',20,100',',20,75')));
  const tsv='date\tmodel\tinput_tokens\toutput_tokens\tcache_read\n2026-12-17\tdeepseek-v4\t50\t10\t25';
  assert.equal(importUsageCsv(homeDir,tsv).total,85);
  for(const bad of [usage.replace('25,100','25,999'),cn.replace('12-17','02-31'),cn.replace(';50;',';-1;'),cn.replace(';50;',';;')]){
    assert.throws(()=>importUsageCsv(homeDir,bad));
  }
  const data=await aggregateTilesData({dataDir:homeDir,overrides:{homeDir},nowMs:at});
  assert.equal(data.stats.totalTokens,185);
  assert.equal(data.stats.totalCr,50);
  assert.equal(data.stats.totalSessions,0);
  assert.equal(data.poolStats.deepseek.codingRhythm,null);
  assert.equal(data.quota.past5h.total,0);
  const folder=path.join(homeDir,'imports','csv');
  for(const file of fs.readdirSync(folder)) assert.ok(!fs.readFileSync(path.join(folder,file),'utf8').includes('secret'));
});

test('Claude partial mirrors share usage across ID types and refresh after edits',async t=>{
  const {collectClaudeCode}=await import('../src/adapters/claude-code.mjs');
  const dir=temp(t);
  const cache={files:{}};
  const opts={cache,recentCutoffMs:0,overrides:{claudeProjectsDirs:[dir]}};
  const row=(requestId,id,uuid,n)=>JSON.stringify({sessionId:'s',type:'assistant',
    timestamp:new Date(at).toISOString(),requestId,uuid,message:{id,model:'claude',usage:{output_tokens:n}}});
  const file=path.join(dir,'original.jsonl');
  fs.writeFileSync(path.join(dir,'mirror.jsonl'),[row(null,'a','x',3),row(null,null,'x',2)].join('\n'));
  fs.writeFileSync(file,[row('r1','a','x',8),row('r2','b','y',5),row('r3','b','z',4)].join('\n'));
  const total=async()=> (await collectClaudeCode(opts)).entries[0].recentEvents.reduce((n,e)=>n+e.out,0);
  assert.equal(await total(),17);
  assert.equal((await collectClaudeCode(opts)).cacheDirty,false);
  fs.appendFileSync(file,'\n'+row('r1','a','x',10));
  assert.equal(await total(),19);
  fs.unlinkSync(file);
  assert.equal(await total(),3);
  assert.equal(Object.keys(cache.files).length,1);
});

test('Claude desktop sandbox, custom directories and AGY CLI mirrors use the same snapshot',async t=>{
  const homeDir=temp(t);
  const write=(parts,record)=>{
    const file=path.join(homeDir,...parts);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,JSON.stringify(record)+'\n');
  };
  const claude={sessionId:'s1',requestId:'r1',timestamp:new Date(at).toISOString(),type:'assistant',
    message:{model:'claude-sonnet',usage:{input_tokens:50,output_tokens:7}}};
  const sandbox=['desktop','local-agent-mode-sessions','org','space','local_123','.claude','projects','project'];
  write([...sandbox,'chat.jsonl'],claude);
  write(['custom','p','chat.jsonl'],claude);
  write([...sandbox,'extra.jsonl'],{...claude,requestId:'r2'});
  write(['desktop','uploads','unrelated.jsonl'],{...claude,requestId:'r3'});
  const agy={type:'PLANNER_RESPONSE',created_at:new Date(at).toISOString(),model:'gemini-3',
    input_tokens:25,cache_read_tokens:32,output_tokens:3};
  const log=['.system_generated','logs','transcript.jsonl'];
  write(['.gemini','antigravity-cli','brain','abc',...log],agy);
  write(['.gemini','antigravity','brain','abc',...log],agy);
  write(['alt-agy','brain','def',...log],agy);
  write(['.gemini','antigravity-backup','brain','ignored',...log],agy);
  write(['sources.json'],{'claude-desktop':'~/desktop','claude-code':['~/custom'],antigravity:'~/alt-agy'});
  const opts={dataDir:homeDir,overrides:{homeDir},nowMs:at};
  const data=await aggregateTilesData(opts);
  assert.deepEqual(data.warnings,[]);
  assert.equal(data.stats.totalTokens,114+120);
  assert.equal(data.stats.totalSessions,3);
  assert.equal(data.poolStats.claude.totalTokens,114);
  assert.equal(data.poolStats.gemini.totalTokens,120);
  assert.deepEqual(await aggregateTilesData(opts),data);
  write(['sources.json'],{codex:'relative',invalid:123});
  const invalid=await aggregateTilesData(opts);
  assert.equal(invalid.stats.totalTokens,60);
  assert.equal(invalid.warnings.length,2);
});

test('unverified sources stay disabled by default and do not affect model recognition',async t=>{
  const homeDir=temp(t),dbPath=path.join(homeDir,'.zcode','cli','db','db.sqlite');
  fs.mkdirSync(path.dirname(dbPath),{recursive:true});
  fs.writeFileSync(dbPath,'unreadable');
  const opts={dataDir:homeDir,overrides:{homeDir},nowMs:at};
  const a=await aggregateTilesData(opts);
  assert.deepEqual(a.warnings,[]);
  assert.ok(!a.coverage.some(c=>['zcode','kimi','openclaw'].includes(c.id)));
  writeJsonAtomic(path.join(homeDir,'sources.json'),{zcode:dbPath});
  assert.deepEqual((await aggregateTilesData(opts)).warnings,['zcode:database']);
});

test('vendor combines family usage without double counting sessions or hours',async()=>{
  const {prepareVendors,rankedVendors}=await import('../ui/src/pool-picker.js');
  const base={key:'codex:mixed',rootId:'codex:mixed',source:'codex',reasoningEffort:'high'};
  const data=snapshot(at,[
    {...base,daily:{'2026-01-01':{'gemini-pro':[40,0,0],'gemma-3':[30,0,0],'gpt-5':[60,0,0]}},
      hourly:{'2026-01-01|gemini|9':40,'2026-01-01|gemma|9':30,'2026-01-01|openai|9':60}},
    {...base,estimated:true,daily:{'2026-01-02':{'gemma-3':[7,0,0]}}}
  ]);
  const result=prepareVendors(JSON.parse(JSON.stringify(await aggregateTilesData({snapshot:data,range:'2026'}))));
  const google=result.poolStats.vendor_gemini;
  assert.equal(google.totalTokens,77);
  assert.equal(google.totalSessions,1);
  assert.equal(google.activeDays,2);
  assert.equal(google.codingRhythm.hours[9],70);
  assert.equal(google.estimatedTokens,7);
  assert.equal(result.dayDetails['2026-01-01'].poolSessions.vendor_gemini[0].tokens,70);
  assert.equal(result.weeks.reduce((n,w)=>n+w.pools.vendor_gemini,0),77);
  assert.equal(result.days.reduce((n,d)=>n+d.p.vendor_gemini,0),77);
  assert.equal(result.stats.totalTokens,137);
  assert.deepEqual(rankedVendors(result),['vendor_gemini','openai']);
  assert.equal(result.stats.pools.gemini,40);
  assert.equal(result.stats.pools.gemma,37);
});
