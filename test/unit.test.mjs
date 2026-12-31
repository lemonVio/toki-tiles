import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { THEME_PRESETS, dayMarkInk, hexLuminance, resolveSharePalette } from '../ui/src/themes.js';
import { surfaceLayer } from '../ui/src/surfaces.js';
import { inkKey, resolveInk, inkStops } from '../src/core/signature-ink.mjs';
import { shareYears, yearCardRange, yearGrids, isYearPair } from '../src/core/share-years.mjs';

test('share headings use active years without widening the dashboard filter', () => {
  const data = {range:'rolling52w', rangeStart:'2025-12-29', rangeEnd:'2026-12-20', days:[
    {d:'2025-12-29',t:0}, {d:'2026-02-01',t:7,p:{a:7}}, {d:'2027-01-01',t:9,future:true},
    {d:'2024-12-31',t:5,inactive:true},
  ]};
  assert.equal(shareYears(data), '2026');
  data.days[0] = {d:'2025-12-29',t:4,p:{b:4}};
  assert.equal(shareYears(data), '2025\u20132026');
  assert.equal(shareYears(data,'a'), '2026');
  assert.equal(shareYears(data,'b'), '2025');
  assert.equal(shareYears({...data,range:'2025'}), '2025');
  assert.equal(shareYears({...data,range:'all',days:[]}), '2025\u20132026');
});

test('every preset has distinct light and dark artwork', () => {
  const layers = new Set();
  for (const {id} of THEME_PRESETS) {
    for (const light of [true, false]) {
      const layer = surfaceLayer(id, light);
      assert.ok(layer.startsWith('data:image/svg+xml'));
      layers.add(layer);
    }
  }
  assert.equal(layers.size, 2 * THEME_PRESETS.length);
  assert.equal(surfaceLayer('plain', false), null);
});

test('every preset uses the same artwork on the dashboard and across export shapes', () => {
  const inner = url => {
    const svg = decodeURIComponent(url);
    return svg.slice(svg.indexOf('>') + 1);
  };
  for (const {id} of THEME_PRESETS) {
    for (const light of [true, false]) {
      const dashboard = inner(surfaceLayer(id, light, {dashboard:true}));
      for (const height of [688, 800, 1600]) {
        assert.equal(inner(surfaceLayer(id, light, {width:1600, height})), dashboard, id);
      }
    }
  }
});

test('Sakura scales the wash but preserves petal proportions across share formats', () => {
  for (const height of [688, 800, 1600]) {
    const layer = surfaceLayer('sakura', false, {width:1600, height});
    const svg = decodeURIComponent(layer);
    assert.ok(svg.includes(`width="1600" height="${height}"`));
    assert.ok(svg.includes('preserveAspectRatio="xMaxYMax meet"'));
    assert.ok(svg.includes('fill="url(#petal)"'));
  }
});

test('theme ramps progress consistently and inset preview dots stay legible', () => {
  for (const { id } of THEME_PRESETS) {
    for (const mode of ['dark', 'light']) {
      const { levels } = resolveSharePalette({themePreset:id}, mode);
      for (const [index, tile] of levels.slice(1).entries()) {
        const delta = hexLuminance(tile) - hexLuminance(levels[index]);
        assert.ok(mode === 'dark' ? delta > 0 : delta < 0, [id, mode, tile].join(' '));
        const ratio = (hexLuminance(dayMarkInk(tile)) + .05) / (hexLuminance(tile) + .05);
        assert.ok(Math.max(ratio, 1 / ratio) >= 4, [id, mode, tile].join(' '));
      }
    }
  }
});

import { collectCodex } from '../src/adapters/codex.mjs';
import { collectCliSessions } from '../src/adapters/cli-sessions.mjs';
import { collectZCode } from '../src/adapters/zcode.mjs';
import { formatCompactTokens, modelVendor } from '../src/core/utils.mjs';
import { FAMILIES } from '../src/core/families.mjs';
import { prepareVendors, rankedPools, rankedVendors, shareVendors } from '../ui/src/pool-picker.js';
import { defaults as metrics } from '../src/core/display-metrics.mjs';

test('dashboard slots persist only complete, distinct known selections', () => {
  assert.deepEqual(sanitizePrefs({metrics}).metrics, metrics);
  for (const bad of [metrics.slice(1), [...metrics,'peakDay'], metrics.with(1,'totalTokens'), metrics.with(1,'constructor')]) {
    assert.equal(sanitizePrefs({metrics:bad}).metrics, undefined);
  }
});

test('five vendor slots rank combined usage cleanly without sub-family duplication', () => {
  const pools = {other:90,openai:60,gemini:40,gemma:30,claude:20,kimi:5,glm:2,qwen:1,grok:0};
  const data=prepareVendors({stats:{pools},poolStats:{},weeks:[],days:[],quota:{},vendorScopes:{vendor_gemini:{totalTokens:70}}});
  assert.deepEqual(rankedVendors(data),['vendor_gemini','openai','claude','kimi','glm','qwen','other']);
  assert.deepEqual(rankedPools(data),['vendor_gemini','openai','claude','kimi','glm','qwen','other']);
  assert.equal(Object.values(pools).reduce((a,b)=>a+b,0),248);
});

test('formatCompactTokens rolls over cleanly at boundaries and supports T tier', () => {
  const cases = [
    [999, '999'],
    [999.6, '1.0K'],
    [99_949, '99.9K'],
    [99_950, '100K'],
    [999_499, '999K'],
    [999_500, '1.0M'],
    [999_499_999, '999M'],
    [999_500_000, '1.00B'],
    [999_995_000_000, '1.00T'],
    [1.5e12, '1.50T'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(formatCompactTokens(input), expected, `core formatCompactTokens(${input})`);
  }
});

test('aggregateTilesData returns allTime spanning multiple years and prepareVendors rolls up vendors', async () => {
  const entries = [
    { key: 'a', source: 'codex', daily: { '2024-06-15': { 'gemini-pro': [100, 0, 0] } } },
    { key: 'b', source: 'codex', daily: { '2025-03-10': { 'gemma-3': [50, 0, 0] } } },
    { key: 'c', source: 'codex', daily: { '2026-01-05': { 'gpt-5': [200, 0, 0], 'gemini-pro': [25, 0, 0] } } },
  ];
  const nowMs = new Date(2026, 0, 10, 12, 0, 0).getTime();
  const data = await aggregateTilesData({
    snapshot: { allEntries: entries, warnings: [], skills: [], installedSkills: 0, nowMs },
    range: '2026',
  });
  assert.equal(data.allTime.hasOtherDates, true);
  assert.equal(data.allTime.startDate, '2024-06-15');
  assert.equal(data.allTime.endDate, '2026-01-05');
  assert.equal(data.allTime.totalTokens, 375);
  assert.equal(data.allTime.days.length, 3);
  const prepared = prepareVendors(JSON.parse(JSON.stringify(data)));
  assert.equal(prepared.allTime.pools.vendor_gemini, 175);
  assert.equal(prepared.allTime.days[0].p.vendor_gemini, 100);
  assert.equal(prepared.allTime.days[1].p.vendor_gemini, 50);
  assert.equal(prepared.allTime.days[2].p.vendor_gemini, 25);
  assert.equal(Object.values(prepared.allTime.pools).reduce((a, b) => a + b, 0), 375);
});

test('model dots and bars retain contrast on both reference surfaces', () => {
  function luminance(hex) {
    assert.match(hex, /^#[0-9a-f]{6}$/i);
    const [r, g, b] = hex.slice(1).match(/../g).map(c => {
      const v = parseInt(c, 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  for (const f of Object.values(FAMILIES)) {
    assert.ok((luminance(f.dark) + 0.05) / (luminance('#101720') + 0.05) >= 3.5, f.label + ' dark');
    assert.ok((luminance('#f7f9fc') + 0.05) / (luminance(f.light) + 0.05) >= 3.5, f.label + ' light');
  }
});
import { collectDsh } from '../src/adapters/dsh.mjs';
import { collectGrok } from '../src/adapters/grok.mjs';
import { aggregateTilesData } from '../src/core/aggregator.mjs';
import { sanitizePrefs } from '../src/core/cache.mjs';
import { exportShareCardPng, sanitizePngFilename } from '../src/core/export.mjs';
import { classifyPool, computeDynamicThresholds, levelForValue, listInstalledSkills } from '../src/core/utils.mjs';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function emptyCache() {
  return { version: 1, tzSig: 'test', files: {} };
}

test('ZCode reads unique usage IDs, ignores zero attempts and never adds turn totals twice', async () => {
  const homeDir = makeTempDir('toki-zcode-');
  try {
    const folder = path.join(homeDir,'.zcode','cli','db');
    fs.mkdirSync(folder,{recursive:true});
    const file = path.join(folder,'db.sqlite');
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE model_usage(id,session_id,model_id,started_at,input_tokens,output_tokens,reasoning_tokens,cache_read_input_tokens,cache_creation_input_tokens,computed_total_tokens); CREATE TABLE turn_usage(computed_total_tokens); INSERT INTO turn_usage VALUES(200)');
    const put = db.prepare('INSERT INTO model_usage VALUES(?,?,?,?,?,?,?,?,?,?)');
    const ms = +new Date(2026,6,1,12);
    for (const id of ['a','a','b']) put.run(id,'s','GLM-5.3',ms,80,20,12,30,10,100);
    put.run('c','s','GLM-5.3',ms,0,0,0,0,0,0);
    db.close();
    const opts = {cache:emptyCache(),recentCutoffMs:0,overrides:{homeDir}};
    const r = collectZCode(opts);
    assert.deepEqual(r.warnings,[]);
    assert.deepEqual(r.entries[0].daily['2026-07-01']['GLM-5.3'],[80,80,40]);
    assert.equal(collectZCode(opts).cacheDirty,false);
    const data = await aggregateTilesData({nowMs:ms,overrides:{homeDir,zcodeDb:file},source:'zcode'});
    assert.equal(data.poolStats.glm.totalTokens,200);
    assert.equal(data.stats.totalSessions,1);
    const bad = new DatabaseSync(file);
    bad.exec('DROP TABLE model_usage');
    bad.close();
    assert.deepEqual(collectZCode(opts).warnings,['zcode:database']);
  } finally { fs.rmSync(homeDir,{recursive:true,force:true}); }
});

test('Qwen, Copilot and Cursor imports reconcile cached input and overlapping copies', async () => {
  const homeDir = makeTempDir('toki-more-');
  try {
    const write = (rel,body) => {
      const file = path.join(homeDir, rel);
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file,body);
    };
    const timestamp = new Date(2026,6,1,12).toISOString();
    const q = JSON.stringify({timestamp,sessionId:'a',uuid:'q',type:'assistant',model:'qwen3-coder',
      usageMetadata:{promptTokenCount:90,cachedContentTokenCount:60,candidatesTokenCount:10,totalTokenCount:100}});
    for (const f of ['a.jsonl','archive/a.jsonl']) write('.qwen/projects/one/chats/'+f,q);
    const shutdown = {type:'session.shutdown',timestamp,data:{sessionStartTime:1,
      modelMetrics:{'gpt-5':{usage:{inputTokens:180,cacheReadTokens:60,cacheWriteTokens:40,outputTokens:20}}}}};
    write('.copilot/session-state/b/events.jsonl',[shutdown,shutdown].map(x=>JSON.stringify(x)).join('\n'));
    const csv = 'Date,Model,Kind,Input Tokens (w/ Cache Write),Input Tokens (w/o Cache Write),Cache Read,Output Tokens,Total Tokens\n';
    const row = timestamp + ',kimi-k2,"Test, quoted",30,50,15,5,100\n';
    write('imports/cursor/a.csv',csv+row+row);
    write('imports/cursor/b.csv',csv+row);
    const opts = {dataDir:homeDir,nowMs:Date.parse(timestamp),overrides:{homeDir}};
    const a = await aggregateTilesData(opts);
    assert.equal(a.stats.totalTokens,500);
    assert.equal(a.stats.totalSessions,2);
    assert.equal(a.poolStats.openai.totalCr,100);
    assert.equal(a.poolStats.kimi.totalCr,90);
    assert.equal(a.coverage.find(c=>c.id==='copilot').shutdown,200);
    const b = await aggregateTilesData({...opts,recordedOnly:true});
    assert.equal(b.stats.totalTokens,300);
    assert.deepEqual(b.coverage,a.coverage);
    assert.equal(b.availableSources.length,2);
  } finally { fs.rmSync(homeDir,{recursive:true,force:true}); }
});

test('Pi and OpenClaw count assistant usage only, preferring SQLite after migration', async () => {
  const homeDir=makeTempDir('toki-pi-');
  try {
    const pi=path.join(homeDir,'.pi','agent','sessions','project');
    const agent=path.join(homeDir,'.openclaw','agents','main');
    for (const [dir,id] of [[pi,'pi'],[path.join(agent,'sessions'),'claw']]) {
      fs.mkdirSync(dir,{recursive:true});
      const row={id:'1',timestamp:new Date(),type:'message',message:{role:'assistant',model:'kimi-k2',
        usage:{input:20,output:10,cacheRead:65,cacheWrite:5,totalTokens:100}}};
      fs.writeFileSync(path.join(dir,'session.jsonl'),[{type:'session',id},row,row].map(x=>JSON.stringify(x)).join('\n'));
    }
    const opts={cache:emptyCache(),recentCutoffMs:0,overrides:{homeDir}};
    const result=collectCliSessions(opts);
    assert.equal(result.entries.length,2);
    for (const e of result.entries) assert.deepEqual(Object.values(e.daily)[0]['kimi-k2'],[20,70,10]);
    fs.mkdirSync(path.join(agent,'agent'));
    fs.writeFileSync(path.join(agent,'agent','openclaw-agent.sqlite'),'');
    const migrated=collectCliSessions(opts);
    assert.equal(migrated.entries.length,1);
    assert.match(migrated.warnings[0],/openclaw/);
    const db = new DatabaseSync(path.join(agent,'agent','openclaw-agent.sqlite'));
    try {
      db.exec('PRAGMA journal_mode=WAL; CREATE TABLE transcript_events(session_id TEXT, seq INTEGER, event_json TEXT, event_zstd BLOB)');
      const insert = db.prepare("INSERT INTO transcript_events VALUES ('claw',?,?,?)");
      const message = id => JSON.stringify({type:'message',id,timestamp:Date.now(),
        message:{role:'assistant',model:'kimi-k2',content:'private',usage:{input:5,cacheRead:2,output:3}}});
      insert.run(1,message('a'),null);
      insert.run(2,null,zlib.zstdCompressSync(message('a')));
      const scan = () => collectCliSessions(opts).entries.find(e=>e.source==='openclaw');
      assert.deepEqual(Object.values(scan().daily)[0]['kimi-k2'],[5,2,3]);
      insert.run(3,null,zlib.zstdCompressSync(message('b')));
      assert.deepEqual(Object.values(scan().daily)[0]['kimi-k2'],[10,4,6]);
      assert.equal(JSON.stringify(opts.cache).includes('private'),false);
      assert.equal(collectCliSessions(opts).cacheDirty,false);
    } finally { db.close(); }
  } finally { fs.rmSync(homeDir,{recursive:true,force:true}); }
});

test('Codex restores missing turn dates, counts repeated rows once and reports shared turns', async () => {
  const homeDir = makeTempDir('toki-turns-');
  try {
    const folder = path.join(homeDir,'.codex');
    fs.mkdirSync(folder);
    const db = new DatabaseSync(path.join(folder,'state_5.sqlite'));
    db.exec("CREATE TABLE threads(id,tokens_used,model); INSERT INTO threads VALUES('a',120,'gpt-5'),('b',20,'gpt-5')");
    db.close();
    const h = new DatabaseSync(path.join(folder,'thread_history_1.sqlite'));
    h.exec('CREATE TABLE thread_turns(thread_id,turn_id,first_user_item_id,started_at,completed_at,duration_ms); CREATE TABLE thread_items(thread_id,turn_id,item_id,created_at_ms)');
    const day = +new Date(2026,5,3,12);
    h.prepare('INSERT INTO thread_items VALUES(?,?,?,?)').run('a','1','m',day);
    const insert = h.prepare('INSERT INTO thread_turns VALUES(?,?,?,?,?,?)');
    for (let i=0;i<2;i++) insert.run('a','1','m',null,null,null);
    insert.run('a','2',null,null,(day+86400000)/1000,10000);
    insert.run('b','1',null,day/1000,null,null);
    h.close();
    const opts = {nowMs:day+86400000,overrides:{homeDir}};
    const a = await aggregateTilesData(opts);
    assert.equal(a.stats.estimatedTokens,140);
    assert.equal(a.days.find(d=>d.d==='2026-06-03').t,80);
    const c = a.coverage.find(c=>c.id==='codex');
    assert.equal(c.turns,140);
    assert.equal(c.sharedSessions,2);
    assert.equal((await aggregateTilesData({...opts,recordedOnly:true})).stats.totalTokens,0);
  } finally { fs.rmSync(homeDir,{recursive:true,force:true}); }
});

test('Codex allocates fork totals to local days, preserves unmatched turns and never mutates cache weights', async t => {
  const dir = makeTempDir('toki-forks-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const a = +new Date(2026,2,1,12), b = +new Date(2026,2,4,12);
  const db = new DatabaseSync(path.join(dir,'state_5.sqlite'));
  db.exec('CREATE TABLE threads(id,tokens_used,created_at_ms,updated_at_ms)');
  const insert = db.prepare('INSERT INTO threads VALUES(?,?,?,?)');
  insert.run('original',100,a,a);
  for (const id of ['fork','inherited-only','unknown']) insert.run(id,60,b,b);
  db.close();
  const history = new DatabaseSync(path.join(dir,'thread_history_1.sqlite'));
  history.exec('CREATE TABLE thread_turns(thread_id,turn_id,first_user_item_id); CREATE TABLE thread_items(thread_id,turn_id,item_id,created_at_ms)');
  function turn(id,key,ms) {
    history.prepare('INSERT INTO thread_turns VALUES(?,?,?)').run(id,key,key);
    history.prepare('INSERT INTO thread_items VALUES(?,?,?,?)').run(id,key,key,ms);
  }
  for (const id of ['original','fork','inherited-only']) turn(id,'old',a);
  turn('fork','new',b);
  turn('unknown','unmatched',a);
  turn('unknown','old',a+86400000);
  history.close();
  const cache=emptyCache();
  for(let pass=0;pass<2;pass++){
    const result=await collectCodex({cache,overrides:{codexDirs:[dir]}});
    assert.equal(result.cacheDirty,pass===0);
    assert.deepEqual(result.warnings,[]);
    const rows=new Map(result.entries.map(e=>[e.sessionId,e]));
    assert.equal(rows.get('fork').inheritedTurns,1);
    assert.deepEqual(rows.get('fork').daily,{'2026-03-04':{unknown:[60,0,0]}});
    assert.equal(rows.get('inherited-only').timing,'updated');
    assert.deepEqual(rows.get('inherited-only').daily,rows.get('fork').daily);
    assert.equal(rows.get('unknown').inheritedTurns,0);
    assert.equal(Object.keys(rows.get('unknown').daily).length,2);
    assert.equal(result.entries.flatMap(e=>Object.values(e.daily)).reduce((s,d)=>s+d.unknown[0],0),280);
  }
});

test('pool classification and dynamic thresholds', () => {
  for (const [name, vendor] of Object.entries({
    'nvidia/llama-3.1-nemotron-70b-instruct':'NVIDIA', 'microsoft/Phi-4-mini-instruct':'Microsoft',
    'us.amazon.nova-2-lite-v1:0':'Amazon', 'ibm-granite/granite-3.3-8b-instruct':'IBM',
    'ai21.jamba-1-5-large-v1:0':'AI21 Labs', 'perplexity/sonar-pro':'Perplexity',
    '01-ai/Yi-1.5-34B-Chat':'01.AI', 'inclusionAI/Ling-flash-2.0':'InclusionAI',
    'openai/phi-4':'Microsoft','nvidia/qwen3-coder':'Alibaba',
    'sonarqube':null, 'sphinx-3':null, 'spring-2.0':null,
  })) assert.equal(modelVendor(name), vendor, name);
  for (const [name, pool] of Object.entries({
    'openai/moonshotai/kimi-k2.5': 'kimi', 'moonshot-v1-128k': 'kimi', 'qwen3-coder': 'qwen',
    'z-ai/glm-5': 'glm', 'xiaomi/mimo-v2': 'mimo', 'MiniMax-M2.5': 'minimax',
    'meta-llama/llama-4': 'llama', 'mistralai/devstral': 'mistral', 'doubao-seed-2': 'doubao',
    'hunyuan-t1': 'hunyuan', 'ernie-4': 'ernie', 'google/gemma-3': 'gemma', 'command-r': 'command',
  })) assert.equal(classifyPool(name), pool);
  assert.equal(modelVendor('openai/kimi-k2.5'), 'Moonshot AI');
  assert.equal(classifyPool('gpt-6.1-sol'), 'openai');
  assert.equal(classifyPool('codex-auto-review'), 'openai');
  assert.equal(classifyPool('gemini-4-neon'), 'gemini');
  assert.equal(classifyPool('claude-opus-5-5'), 'claude');
  assert.equal(classifyPool('claude-fable-5[1m]'), 'claude');
  assert.equal(classifyPool('grok-4.7-build'), 'grok');
  assert.equal(classifyPool('deepseek-v4-flash'), 'deepseek');
  assert.equal(classifyPool('mystery-model'), 'other');

  const th = computeDynamicThresholds([100, 400, 900, 1600, 2500]);
  assert.equal(th.length, 3);
  assert.ok(th[0] < th[1] && th[1] < th[2]);
  assert.equal(levelForValue(0, th), 0);
  assert.equal(levelForValue(100, th), 1);
  assert.equal(levelForValue(2500, th), 4);
});

test('CLI usage ignores context, deduplicates messages and keeps cached input within the total', async () => {
  const homeDir = makeTempDir('toki-cli-');
  try {
    const kd = path.join(homeDir,'.kimi','sessions','project','chat');
    const gd = path.join(homeDir,'.gemini','tmp','project','chats');
    for (const d of [kd,gd]) fs.mkdirSync(d,{recursive:true});
    const timestamp = new Date(2026,5,4,12).getTime();
    const event = { timestamp: timestamp/1000, message: { type:'StatusUpdate', payload: {
      message_id:'m', model:'kimi-k2', token_usage:{input_other:10,input_cache_read:20,input_cache_creation:4,output:6},
    } } };
    fs.writeFileSync(path.join(kd,'wire.jsonl'),[event,event,{message:{type:'TurnBegin',payload:'secret'}}].map(x=>JSON.stringify(x)).join('\n'));
    const gem = { id:'g', timestamp, type:'gemini', model:'gemini-3', tokens:{input:100,output:20,thoughts:5,cached:70,total:125} };
    fs.writeFileSync(path.join(gd,'session-a.json'),JSON.stringify({sessionId:'a',messages:[gem]}));
    fs.writeFileSync(path.join(gd,'session-a.jsonl'),JSON.stringify({sessionId:'a'})+'\n'+JSON.stringify(gem));
    const cache = emptyCache();
    const scan = () => collectCliSessions({cache, recentCutoffMs:0,overrides:{homeDir}});
    const { entries, warnings } = scan();
    assert.deepEqual(warnings, []);
    assert.equal(entries.length,2);
    assert.equal(scan().cacheDirty,false);
    assert.ok(!JSON.stringify(cache).includes('secret'));
    const data = await aggregateTilesData({snapshot:{allEntries:entries,nowMs:timestamp,skills:[],warnings,installedSkills:0}});
    assert.equal(data.stats.totalTokens,165);
    assert.equal(data.poolStats.kimi.totalTokens,40);
    assert.equal(data.poolStats.gemini.totalCr,70);
    assert.equal(data.poolStats.gemini.totalOut,25);
    assert.equal(data.poolStats.kimi.topVendor.name,'Moonshot AI');
  } finally { fs.rmSync(homeDir,{recursive:true,force:true}); }
});

test('Codex history survives a partial rollout, a new profile and a growing resumed counter', async () => {
  const dir = makeTempDir('toki-resume-');
  try {
    const base = path.join(dir,'profile'), extra = path.join(dir,'second');
    const file = path.join(base,'sessions','partial.jsonl');
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.mkdirSync(extra);
    const write = samples => fs.writeFileSync(file,[
      {type:'session_meta',payload:{id:'partial'}},
      ...samples.map(([day,total,output])=>({timestamp:new Date(2026,4,day,12),type:'event_msg',
        payload:{type:'token_count',info:{total_token_usage:{total_tokens:total,output_tokens:output}}}})),
    ].map(r=>JSON.stringify(r)).join('\n'));
    const scan = async dirs => (await collectCodex({cache:emptyCache(),recentCutoffMs:0,
      overrides:{codexDirs:dirs,codexHistoryDir:dir}})).entries.map(e=>structuredClone(e.daily));
    write([[1,100,10],[2,130,14]]);
    const original = await scan([base]);
    assert.equal(Object.keys(original[0]).length,2);
    write([[2,30,4]]);
    assert.deepEqual(await scan([base,extra]),original);
    write([[3,160,18]]);
    const resumed = await scan([base,extra]);
    assert.deepEqual(resumed[0]['2026-05-03'].unknown,[26,0,4]);
    fs.renameSync(file,file+'.gone');
    assert.deepEqual(await scan([base]),resumed);
    assert.deepEqual(await scan([extra]),[]);
    const fileName=fs.readdirSync(dir).find(n=>n.startsWith('codex-history.v1.') &&
      Object.keys(JSON.parse(fs.readFileSync(path.join(dir,n),'utf8'))).length);
    const archive=path.join(dir,fileName);
    const damaged=JSON.stringify({['a'.repeat(64)]:{'2026-02-31':{unknown:[7,0,0]}},
      ...JSON.parse(fs.readFileSync(archive,'utf8'))});
    fs.writeFileSync(archive,damaged);
    const read=await collectCodex({cache:emptyCache(),overrides:{codexDirs:[base],codexHistoryDir:dir}});
    assert.ok(read.warnings.includes('codex:history-read'));
    assert.deepEqual(read.entries.map(e=>e.daily),resumed);
    assert.equal(fs.readFileSync(archive,'utf8'),damaged);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

test('codex adapter handles monotonic JSONL deltas and state_5.sqlite fallback deduplication', async () => {
  const dir = makeTempDir('toki-codex-');
  try {
    const sessDir = path.join(dir, 'sessions', '2026', '12');
    fs.mkdirSync(sessDir, { recursive: true });
    const tid1 = '11111111-1111-1111-1111-111111111111';
    const tid2 = '22222222-2222-2222-2222-222222222222';
    const tidStub = '33333333-3333-3333-3333-333333333333';
    const tidSub = '44444444-4444-4444-4444-444444444444';

    fs.writeFileSync(
      path.join(sessDir, `rollout-2026-12-10-${tid1}.jsonl`),
      [
        JSON.stringify({ type: 'session_meta', payload: { id: tid1 } }),
        JSON.stringify({ type: 'turn_context', payload: { model: 'gpt-6.1-sol', effort: 'high' } }),
        // Duplicate status lines with same total_tokens (500) must count once
        JSON.stringify({
          timestamp: '2026-12-10T10:00:00Z',
          type: 'event_msg',
          payload: {
            type: 'token_count',
            info: {
              total_token_usage: { input_tokens: 400, cached_input_tokens: 300, cache_write_input_tokens: 0, output_tokens: 100, total_tokens: 500 },
            },
          },
        }),
        JSON.stringify({
          timestamp: '2026-12-10T10:00:05Z',
          type: 'event_msg',
          payload: {
            type: 'token_count',
            info: {
              total_token_usage: { input_tokens: 400, cached_input_tokens: 300, cache_write_input_tokens: 0, output_tokens: 100, total_tokens: 500 },
            },
          },
        }),
        // Next turn adds 200 more input (150 cached) + 50 output => 750 total
        JSON.stringify({
          timestamp: '2026-12-10T10:01:00Z',
          type: 'event_msg',
          payload: {
            type: 'token_count',
            info: {
              total_token_usage: { input_tokens: 600, cached_input_tokens: 450, cache_write_input_tokens: 0, output_tokens: 150, total_tokens: 750 },
            },
          },
        }),
      ].join('\n'),
      'utf8'
    );

    const dbPath = path.join(dir, 'state_5.sqlite');
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE threads (
        id TEXT PRIMARY KEY,
        source TEXT,
        thread_source TEXT,
        reasoning_effort TEXT,
        tokens_used INTEGER,
        model TEXT,
        title TEXT,
        first_user_message TEXT,
        created_at INTEGER,
        updated_at INTEGER
      );
    `);
    const ins = db.prepare('INSERT INTO threads VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    // tid1 exists in JSONL -> must NOT double-count from SQLite
    ins.run(tid1, 'vscode', 'user', 'high', 750, 'gpt-6.1-sol', 'Live JSONL Session', '', 1796800000, 1796900000);
    // tid2 was pruned -> must recover from SQLite and distribute across thread_turns days
    ins.run(tid2, 'vscode', 'user', 'xhigh', 12000, 'gpt-5.6-sol', 'Pruned History', '', 1796000000, 1796000500);
    // tidStub has tokens_used=5 and model=null -> external import stub, skip
    ins.run(tidStub, 'vscode', 'user', null, 5, null, 'OK confirmation', '', 1796000000, 1796000000);
    // tidSub is a cloned subagent thread -> must be excluded from Pass 2 fallback
    ins.run(tidSub, '{"subagent":{"thread_spawn":{}}}', 'subagent', 'low', 999999, 'gpt-5.6-sol', 'Cloned Subagent', '', 1796000000, 1796000500);
    db.close();

    // thread_history_1.sqlite splits tid2 (12000 tokens) across 2 days (1 turn vs 3 turns -> 3000 & 9000)
    const histDbPath = path.join(dir, 'thread_history_1.sqlite');
    const hdb = new DatabaseSync(histDbPath);
    hdb.exec('CREATE TABLE thread_turns (thread_id TEXT, started_at INTEGER);');
    const hIns = hdb.prepare('INSERT INTO thread_turns VALUES (?, ?)');
    const day1 = Math.floor(Date.parse('2026-12-01T12:00:00Z') / 1000);
    const day2 = Math.floor(Date.parse('2026-12-02T12:00:00Z') / 1000);
    hIns.run(tid2, day1);
    hIns.run(tid2, day2);
    hIns.run(tid2, day2 + 60);
    hIns.run(tid2, day2 + 120);
    hdb.close();

    const cache = emptyCache();
    const res = await collectCodex({ cache, recentCutoffMs: 0, overrides: { codexDirs: [dir] } });
    assert.equal(res.entries.length, 2);

    const e1 = res.entries.find((e) => e.sessionId === tid1);
    assert.ok(e1);
    assert.equal(e1.reasoningEffort, 'high');
    // in = 600 - 450 = 150, cr = 450, out = 150 -> sum = 750
    const tuple1 = Object.values(Object.values(e1.daily)[0])[0];
    assert.deepEqual(tuple1, [150, 450, 150]);

    const e2 = res.entries.find((e) => e.sessionId === tid2);
    assert.ok(e2);
    assert.equal(e2.reasoningEffort, 'xhigh');
    assert.equal(Object.keys(e2.daily).length, 2);
    const dayTotals = Object.values(e2.daily).map((m) => Object.values(m)[0][0]).sort((a, b) => a - b);
    assert.deepEqual(dayTotals, [3000, 9000]);

    const codexHistoryDir = path.join(dir, 'history');
    const scan = async (skipCacheWrite = false) => (await collectCodex({
      cache: emptyCache(), recentCutoffMs: 0, overrides: { codexDirs: [dir], codexHistoryDir, skipCacheWrite },
    })).entries;
    await scan(true);
    assert.equal(fs.existsSync(codexHistoryDir), false);
    await scan();
    const file = path.join(codexHistoryDir, fs.readdirSync(codexHistoryDir)[0]);
    const raw = fs.readFileSync(file, 'utf8');
    assert.equal(Object.keys(JSON.parse(raw)).length, 1);
    assert.ok(!raw.includes(tid1) && !raw.includes('Live JSONL Session'));
    const log = path.join(sessDir, `rollout-2026-12-10-${tid1}.jsonl`);
    fs.renameSync(log, log + '.hidden');
    const saved = await scan();
    assert.equal(saved.length, 2);
    assert.deepEqual(saved.find(e => e.sessionId === tid1).daily, structuredClone(e1.daily));
    const newer = new DatabaseSync(dbPath);
    newer.prepare('UPDATE threads SET tokens_used=850 WHERE id=?').run(tid1);
    newer.close();
    const parts = (await scan()).filter(e => e.sessionId === tid1);
    assert.equal(parts.length, 2);
    assert.equal(new Set(parts.map(e => e.rootId)).size, 1);
    assert.deepEqual(Object.values(Object.values(parts.find(e => e.estimated).daily)[0])[0], [100, 0, 0]);
    assert.equal(fs.readFileSync(file, 'utf8'), raw);
    fs.renameSync(dbPath, dbPath + '.hidden');
    const orphaned = await scan();
    assert.equal(orphaned.length, 1);
    assert.deepEqual(orphaned[0].daily, structuredClone(e1.daily));
    fs.renameSync(log + '.hidden', log);
    assert.equal((await scan()).length, 1);
    fs.writeFileSync(file, '{broken');
    assert.equal((await scan())[0].sessionId, tid1);
    assert.equal(fs.readFileSync(file, 'utf8'), '{broken');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('dsh adapter decompresses multi-frame zstd, picks highest version, and handles v0/v4 math', async () => {
  const dir = makeTempDir('toki-dsh-');
  try {
    const sessDir = path.join(dir, 'ws', 'session-abc');
    fs.mkdirSync(sessDir, { recursive: true });

    // Legacy v0 file (must be ignored when v3 exists in same directory)
    const v0 = zlib.zstdCompressSync(
      Buffer.from(
        JSON.stringify({
          type: 'assistant/message',
          time: Date.parse('2026-12-10T08:00:00Z'),
          data: {
            message: { source: { model: 'deepseek-v4-flash-vision-exp' } },
            usage: { inputTokens: 99999, outputTokens: 1, cacheReadTokens: 0 },
          },
        }) + '\n'
      )
    );
    fs.writeFileSync(path.join(sessDir, 'session.jsonl.zstd'), v0);

    // Migrated multi-frame v3 file: frame 1 + frame 2 + frame 3
    const f1 = zlib.zstdCompressSync(Buffer.from(JSON.stringify({ type: 'session/title', data: { title: 'Test DSH' } }) + '\n'));
    const f2 = zlib.zstdCompressSync(
      Buffer.from(
        JSON.stringify({
          type: 'assistant/message',
          time: Date.parse('2026-12-10T08:05:00Z'),
          data: {
            message: { source: { model: 'deepseek-flash' } },
            usage: { inputTokens: 1559, outputTokens: 187, cacheReadTokens: 9344, cacheWriteTokens: 0, totalTokens: 11090 },
          },
        }) + '\n'
      )
    );
    const f3 = zlib.zstdCompressSync(
      Buffer.from(
        JSON.stringify({
          type: 'assistant/message',
          time: Date.parse('2026-12-10T08:06:00Z'),
          data: {
            message: { source: { model: 'deepseek-flash' } },
            // Case where totalTokens === inputTokens + outputTokens (inputTokens includes cacheRead)
            usage: { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 600, totalTokens: 1200 },
          },
        }) + '\n'
      )
    );
    fs.writeFileSync(path.join(sessDir, 'session.v3.jsonl.zstd'), Buffer.concat([f1, f2, f3]));

    const res = await collectDsh({ cache: emptyCache(), recentCutoffMs: 0, overrides: { dshSessionsDir: dir } });
    assert.equal(res.entries.length, 1);
    assert.equal(res.entries[0].title, 'Test DSH');
    const tuple = Object.values(Object.values(res.entries[0].daily)[0])[0];
    // Event 1: in=1559, cr=9344, out=187; Event 2: in=400, cr=600, out=200 => [1959, 9944, 387]
    assert.deepEqual(tuple, [1959, 9944, 387]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('grok adapter subtracts cachedReadTokens from inputTokens without double-counting', async () => {
  const dir = makeTempDir('toki-grok-');
  try {
    const sessDir = path.join(dir, 'ws', 'g1');
    fs.mkdirSync(sessDir, { recursive: true });
    fs.writeFileSync(
      path.join(sessDir, 'summary.json'),
      JSON.stringify({ session_summary: 'Grok Run', current_model_id: 'grok-4.7-build' })
    );
    fs.writeFileSync(
      path.join(sessDir, 'usage.json'),
      JSON.stringify({
        sessionId: 'g1',
        updatedAt: '2026-12-10T12:00:00Z',
        session: { primaryModelId: 'grok-4.7-build', totalTokens: 1500 },
        turns: [
          {
            turnNumber: 1,
            endedAt: '2026-12-10T11:59:00Z',
            inputTokens: 1400,
            cachedReadTokens: 1000,
            cacheCreationTokens: 0,
            outputTokens: 100,
            totalTokens: 1500,
          },
        ],
      })
    );

    const res = await collectGrok({ cache: emptyCache(), recentCutoffMs: 0, overrides: { grokSessionsDir: dir } });
    assert.equal(res.entries.length, 1);
    assert.equal(res.entries[0].title, 'Grok Run');
    const tuple = Object.values(Object.values(res.entries[0].daily)[0])[0];
    assert.deepEqual(tuple, [400, 1000, 100]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('aggregator re-attributes mimocode cc imports to claude-code and deduplicates native CC files', async () => {
  const dir = makeTempDir('toki-mimo-');
  try {
    const ccDir = path.join(dir, 'cc-projects', 'proj');
    fs.mkdirSync(ccDir, { recursive: true });
    const sharedUuid = 'aaaa1111-2222-3333-4444-555566667777';

    // Native Claude Code session
    fs.writeFileSync(
      path.join(ccDir, `${sharedUuid}.jsonl`),
      [
        JSON.stringify({
          type: 'assistant',
          sessionId: sharedUuid,
          requestId: 'req_1',
          timestamp: '2026-12-10T10:00:00Z',
          message: {
            id: 'msg_1',
            model: 'claude-opus-5',
            usage: { input_tokens: 100, cache_read_input_tokens: 400, cache_creation_input_tokens: 50, output_tokens: 20 },
          },
        }),
        // Duplicate streaming frame with larger output_tokens -> keep max (30)
        JSON.stringify({
          type: 'assistant',
          sessionId: sharedUuid,
          requestId: 'req_1',
          timestamp: '2026-12-10T10:00:01Z',
          message: {
            id: 'msg_1',
            model: 'claude-opus-5',
            usage: { input_tokens: 100, cache_read_input_tokens: 400, cache_creation_input_tokens: 50, output_tokens: 30 },
          },
        }),
      ].join('\n')
    );

    const mimoDbPath = path.join(dir, 'mimocode.db');
    const db = new DatabaseSync(mimoDbPath);
    db.exec(`
      CREATE TABLE session (id TEXT PRIMARY KEY, title TEXT, parent_id TEXT);
      CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, data TEXT);
      CREATE TABLE external_import (source TEXT, source_key TEXT, session_id TEXT);
    `);
    db.prepare('INSERT INTO session VALUES (?, ?, ?)').run('ses_dup', 'Dup CC', null);
    db.prepare('INSERT INTO session VALUES (?, ?, ?)').run('ses_old_cc', 'Recovered CC', null);
    db.prepare('INSERT INTO session VALUES (?, ?, ?)').run('ses_native', 'Native MiMo', null);
    db.prepare('INSERT INTO external_import VALUES (?, ?, ?)').run('cc', sharedUuid, 'ses_dup');
    db.prepare('INSERT INTO external_import VALUES (?, ?, ?)').run('cc', 'bbbb1111-2222-3333-4444-555566667777', 'ses_old_cc');

    const msgIns = db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)');
    // Duplicate CC session inside mimocode.db (must be ignored because native JSONL exists)
    msgIns.run(
      'm1',
      'ses_dup',
      Date.parse('2026-12-10T10:00:01Z'),
      JSON.stringify({ role: 'assistant', modelID: 'claude-opus-5', tokens: { input: 9999, output: 9999, cache: { read: 0, write: 0 } } })
    );
    // Recovered CC session (must appear under claude-code)
    msgIns.run(
      'm2',
      'ses_old_cc',
      Date.parse('2026-12-09T10:00:00Z'),
      JSON.stringify({ role: 'assistant', modelID: 'claude-opus-4-8', tokens: { input: 200, output: 50, reasoning: 10, cache: { read: 700, write: 40 } } })
    );
    // Native MiMo session (must appear under mimocode)
    msgIns.run(
      'm3',
      'ses_native',
      Date.parse('2026-12-11T10:00:00Z'),
      JSON.stringify({ role: 'assistant', modelID: 'deepseek-v4-flash', tokens: { input: 300, output: 100, reasoning: 0, cache: { read: 0, write: 0 } } })
    );
    db.close();

    const data = await aggregateTilesData({
      range: 'rolling52w',
      nowMs: Date.parse('2026-12-14T12:00:00Z'),
      skipCacheWrite: true,
      overrides: {
        homeDir: dir,
        antigravityAppDataDir: false,
        codexDirs: false,
        grokSessionsDir: false,
        dshSessionsDir: false,
        claudeProjectsDirs: [path.join(dir, 'cc-projects')],
        mimocodeDbs: [{ source: 'mimocode', dbPath: mimoDbPath }],
        installedSkills: 12,
      },
    });

    const ccSrc = data.availableSources.find((s) => s.id === 'claude-code');
    const mimoSrc = data.availableSources.find((s) => s.id === 'mimocode');
    assert.ok(ccSrc && mimoSrc);
    // Native CC: 100+400+50+30 = 580; Recovered CC: 200+50+10+700+40 = 1000 => 1580
    assert.equal(ccSrc.totalTokens, 1580);
    assert.equal(ccSrc.sessions, 2);
    // Native MiMoCode: 300+100 = 400
    assert.equal(mimoSrc.totalTokens, 400);
    assert.equal(mimoSrc.sessions, 1);

    // Insights assertions
    assert.deepEqual(data.stats.peakDay, { date: '2026-12-09', tokens: 1000 });
    assert.equal(data.stats.dailyAvg, Math.round(1980 / 3));
    assert.equal(data.stats.totalSessions, 3);
    assert.equal(data.stats.topSource.id, 'claude-code');
    assert.equal(data.stats.topModels[0].name, 'claude-opus-4-8');
    // detailedIn = 100 + 200 + 300 = 600, detailedCr = 450 + 740 + 0 = 1190 -> 1190 / 1790
    assert.ok(Math.abs(data.stats.cacheHitRate - 1190 / 1790) < 1e-6);
    assert.ok(data.stats.peakWeekday && data.stats.peakWeekday.avgTokens === 1000);
    assert.equal(data.stats.weekdayRanking.length, 7);
    assert.equal(data.stats.weekdayRanking.filter((r) => r.avgTokens > 0).length, 3);
    assert.ok(data.stats.codingRhythm && data.stats.codingRhythm.label);
    assert.equal(data.stats.installedSkills, 12);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('exportShareCardPng validates PNG magic bytes and writes safely inside downloadsDir', () => {
  const dir = makeTempDir('toki-export-');
  try {
    assert.equal(sanitizePngFilename('../../evil\\card'), 'card.png');
    assert.throws(() => exportShareCardPng({ pngBase64: 'not-a-png', downloadsDir: dir }), /Invalid PNG/);

    const fakePng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    const res = exportShareCardPng({
      pngBase64: `data:image/png;base64,${fakePng.toString('base64')}`,
      filename: '../nested/share.png',
      downloadsDir: dir,
    });
    assert.equal(path.dirname(res.savedPath), path.resolve(dir));
    assert.equal(path.basename(res.savedPath), 'share.png');
    assert.ok(fs.existsSync(res.savedPath));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sanitizePrefs validates theme mode, presets, and hex colors', () => {
  assert.deepEqual(sanitizePrefs({ themePreset: 'sakura', sakuraStyle: 'bloom' }), sanitizePrefs({ themePreset: 'sakura' }));
  const clean = sanitizePrefs({
    colorScheme: 'dark',
    themePreset: 'sakura',
    customBg: '#112233',
    customAccent: 'not-a-hex',
  });
  assert.equal(clean.colorScheme, 'dark');
  assert.equal(clean.themePreset, 'sakura');
  assert.equal(clean.customBg, '#112233');
  assert.equal(clean.customAccent, '');

  const legacy = sanitizePrefs({ themePreset: 'tokyo' });
  assert.equal(legacy.themePreset, 'violet');

  assert.equal(sanitizePrefs({ themePreset: 'celadon' }).themePreset, 'celadon');
  assert.equal(sanitizePrefs({ themePreset: 'moss' }).themePreset, 'moss');
  assert.equal(sanitizePrefs({ themePreset: 'amber' }).themePreset, 'celadon');
  assert.equal(sanitizePrefs({ themePreset: 'github' }).themePreset, 'moss');

  const fallback = sanitizePrefs({ colorScheme: 'bogus', themePreset: 'unknown' });
  assert.equal(fallback.colorScheme, 'auto');
  assert.equal(fallback.themePreset, 'celadon');
});

test('Codex combines resumed rollouts, mirrored archives and confirmed counter resets', async () => {
  const homeDir = makeTempDir('toki-resume-');
  try {
    const root = path.join(homeDir, '自定义 Codex');
    const config = { homeDir, env: { CODEX_HOME: root } };
    const sample = (second, total, cached, last = 0) => ({
      timestamp: new Date(2026, 11, 10, 9, 0, second),
      type: 'event_msg', payload: { type: 'token_count', info: {
        total_token_usage: { total_tokens: total, input_tokens: total, cached_input_tokens: cached },
        last_token_usage: { total_tokens: last },
      } },
    });
    const save = (folder, file, events) => {
      fs.mkdirSync(path.join(root, folder), { recursive: true });
      fs.writeFileSync(path.join(root, folder, file + '.jsonl'), [
        { type: 'session_meta', payload: { id: 'resumed' } },
        { type: 'turn_context', payload: { model: 'gpt-5' } }, ...events,
      ].map(o => JSON.stringify(o)).join('\n'));
    };
    save('sessions', 'b', [sample(2, 152, 128), sample(3, 80), sample(4, 25, 0, 25), sample(5, 75, 0)]);
    save('archived_sessions', 'a', [sample(1, 100, 0), sample(2, 152, 128)]);
    const options = { dataDir: homeDir, overrides: config, nowMs: +new Date(2026, 11, 11, 20) };
    for (let pass = 0; pass < 2; pass++) {
      const data = await aggregateTilesData(options);
      assert.deepEqual(data.warnings, []);
      assert.equal(data.stats.totalSessions, 1);
      assert.equal(data.stats.totalTokens, 227);
      assert.equal(data.stats.totalCr, 52);
      assert.equal(data.stats.topVendor.name, 'OpenAI');
      assert.equal(data.stats.codingRhythm.peakHour, 9);
      assert.equal(data.quota.thisWeek.total, 227);
    }
  } finally {
    fs.rmSync(homeDir, { recursive: true, force: true });
  }
});

test('Custom Claude paths, mirrored requests, year and pool filters keep matching insights', async () => {
  const homeDir = makeTempDir('toki-claude-home-');
  try {
    const custom = path.join(homeDir, '另一个配置');
    const records = [
      ['a', 'claude-sonnet', 30, new Date(2026, 0, 4, 10)],
      ['b', 'gemini-pro', 20, new Date(2026, 0, 4, 11)],
      ['c', 'deepseek-v4', 7000, new Date(2025, 8, 1, 15)],
      ['d', 'unmapped', 5, new Date(2026, 0, 5, 11)],
    ].map(([requestId, model, input_tokens, timestamp]) => JSON.stringify({
      type: 'assistant', requestId, sessionId: 'same', timestamp, message: { model, usage: { input_tokens } },
    }));
    for (const dir of [custom, path.join(homeDir, '.claude')]) {
      fs.mkdirSync(path.join(dir, 'projects'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'projects', 'test.jsonl'), records.join('\n'));
    }
    const data = await aggregateTilesData({ range: '2026', nowMs: +new Date(2026, 0, 5, 15),
      overrides: { homeDir, env: { CLAUDE_CONFIG_DIR: custom } } });
    assert.equal(data.stats.totalTokens, 55);
    assert.equal(data.stats.topVendor.name, 'Anthropic');
    assert.equal(data.stats.topVendors.at(-1).name, null);
    assert.equal(data.stats.codingRhythm.peakHour, 10);
    assert.equal(data.poolStats.gemini.codingRhythm.peakHour, 11);
    assert.equal(data.poolStats.gemini.activeDays, 1);
    assert.equal(data.poolStats.gemini.totalTokens, 20);
    assert.equal(data.poolStats.gemini.topVendor.name, 'Google');
    assert.equal(data.dayDetails['2026-01-04'].poolSessions.gemini[0].tokens, 20);
    assert.equal(data.stats.currentStreak, 2);
  } finally {
    fs.rmSync(homeDir, { recursive: true, force: true });
  }
});

test('Codex excludes orphaned review and spawn logs, and merges archived copies', async t => {
  const dir = makeTempDir('toki-orphan-');
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  const logs = [
    {id:'main', thread_source:'user'},
    {id:'review', thread_source:'guardian_review'},
    {id:'child', source:{subagent:{thread_spawn:{}}}},
  ];
  for (const root of ['sessions','archived_sessions']) {
    fs.mkdirSync(path.join(dir,root));
    for (const payload of logs) {
      const rows = [{type:'session_meta',payload}, {type:'event_msg',timestamp:'2026-12-10T12:00:00Z',
        payload:{type:'token_count',info:{total_token_usage:{total_tokens:400}}}}];
      fs.writeFileSync(path.join(dir, root, payload.id+'.jsonl'),rows.map(x=>JSON.stringify(x)).join('\n'));
    }
  }
  const cache = emptyCache();
  for (let i=0; i<2; i++) {
    const {entries}=await collectCodex({cache,recentCutoffMs:0,overrides:{codexDirs:[dir]}});
    assert.deepEqual(entries.map(e=>e.sessionId), ['main']);
    assert.equal(entries[0].recentEvents.length,1);
    assert.equal(entries[0].recentEvents[0].in,400);
  }
});

test('Versioned Codex DB fallback survives empty rollouts and reports estimates and broken sources', async () => {
  const homeDir = makeTempDir('toki-fallback-');
  try {
    const root = path.join(homeDir, '.codex');
    fs.mkdirSync(path.join(root, 'sessions'), { recursive: true });
    fs.writeFileSync(path.join(root, 'sessions', 'stub.jsonl'), JSON.stringify({type:'session_meta',payload:{id:'stub'}}));
    const db = new DatabaseSync(path.join(root, 'state_9.sqlite'));
    db.exec('CREATE TABLE threads (id TEXT, tokens_used INTEGER, updated_at INTEGER, model TEXT)');
    db.prepare('INSERT INTO threads VALUES (?, ?, ?, ?)').run('stub', 132, +new Date(2026, 11, 10, 12), 'gpt-5');
    db.close();
    const dbPath = path.join(homeDir, 'unsupported.db');
    fs.writeFileSync(dbPath, 'invalid database');
    const data = await aggregateTilesData({ nowMs: +new Date(2026, 11, 10, 13),
      overrides: { homeDir, mimocodeDbs: [{source:'opencode',dbPath}] } });
    assert.deepEqual(data.warnings, ['opencode:database']);
    assert.equal(data.stats.estimatedTokens, 132);
    assert.equal(data.stats.peakEstimatedTokens, 132);
    assert.equal(data.poolStats.openai.peakEstimatedTokens, 132);
    assert.equal(data.quota.past5h.total, 0);
    assert.deepEqual(data.days.find(d=>d.t).estimatedPools, {openai:132});
    assert.deepEqual(data.weeks.find(w=>w.total).estimatedPools, {openai:132});
    assert.equal(data.stats.totalTokens, 132);
    assert.equal(data.stats.codingRhythm, null);
    assert.equal(data.stats.cacheHitRate, null);
    assert.equal(data.stats.totalIn, 0);
    assert.equal(data.stats.estimatedSessions, 1);
    assert.equal(data.quota.thisWeek.total, 132);
  } finally {
    fs.rmSync(homeDir, { recursive: true, force: true });
  }
});

test('installed skills require a manifest and group shared names by source', t => {
  const home = makeTempDir('toki-skills-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  for (const root of ['.agents', '.codex']) {
    const skills = path.join(home, root, 'skills');
    fs.mkdirSync(path.join(skills, 'empty'), {recursive: true});
    for (const name of ['.hidden', 'review']) {
      fs.mkdirSync(path.join(skills, name));
      fs.writeFileSync(path.join(skills, name, 'SKILL.md'), '# Review');
    }
  }
  assert.deepEqual(listInstalledSkills(home), [{name: 'review', sources: ['Agents', 'Codex']}]);
});

test('skills include plugin, system and registered project roots without counting cache copies', t => {
  const home = makeTempDir('toki-skill-roots-');
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const project = path.join(home, 'Test Project');
  const config = path.join(home, '.gemini', 'config');
  fs.mkdirSync(path.join(config, 'projects'), {recursive: true});
  fs.writeFileSync(path.join(config, 'projects', 'test.json'), JSON.stringify({
    projectResources: {resources: [{folderUri: pathToFileURL(project).href.replace(':/Test', '%3A/Test')}, {folderUri: 'https://example.org'}]},
  }));
  fs.writeFileSync(path.join(config, 'projects', 'partial.json'), '{');
  for (const loc of ['.agents/skills/.system/editor', '.gemini/config/plugins/demo/skills/math',
    'Test Project/.agents/skills/math', 'Test Project/.agent/skills/local', '.gemini/antigravity/cache/demo/skills/extra']) {
    fs.mkdirSync(path.join(home, loc), {recursive:true});
    fs.writeFileSync(path.join(home, loc, 'SKILL.md'), '# Example');
  }
  const skills = listInstalledSkills(home);
  assert.deepEqual(skills.map(it=>it.name), ['editor','local','math']);
  assert.equal(skills[2].sources.length, 2);
});

test('a filter reuses the same snapshot without changing totals or scanning again', async () => {
  const snapshot = { allEntries: [], warnings: [], skills: [], installedSkills: 0, nowMs: +new Date(2026, 2, 8) };
  const before = await aggregateTilesData({ snapshot });
  await aggregateTilesData({ snapshot, source: 'codex', range: '2025' });
  assert.deepEqual(await aggregateTilesData({ snapshot }), before);
});

test('only the latest build of enabled local Codex plugins contributes skills', t => {
  const home = makeTempDir('toki-plugin-');
  t.after(() => fs.rmSync(home, {recursive:true,force:true}));
  for (const [name,version,skill] of [['test','1.9','old'],['test','1.10','current'],['off','1.0','disabled']]) {
    const dir = path.join(home,'.codex','plugins','cache','market',name,version,'skills',skill);
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'SKILL.md'),'');
  }
  fs.writeFileSync(path.join(home,'.codex','config.toml'),'[plugins."test@market"]\nenabled = true\n[plugins."off@market"]\nenabled = false');
  assert.deepEqual(listInstalledSkills(home), [{name:'current',sources:['Codex · test']}]);
});

test('VS Code applies request edits once, handles truncation and caches no chat text', async t => {
  const { collectVSCode } = await import('../src/adapters/vscode.mjs');
  const root = makeTempDir('toki-vscode-');
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  const dir = path.join(root,'workspaceStorage','test','chatSessions');
  fs.mkdirSync(dir,{recursive:true});
  const q = {timestamp:Date.now(),requestId:'a',modelId:'copilot/auto',message:'private question'};
  const result = {metadata:{resolvedModel:'gpt-5', promptTokens:12, outputTokens:4},usage:{promptTokens:14,completionTokens:4}};
  fs.writeFileSync(path.join(dir,'a.json'),JSON.stringify({sessionId:'s',requests:[{...q,result}]}));
  const file = path.join(dir,'a.jsonl');
  fs.writeFileSync(file,[
    {kind:0,v:{sessionId:'s',requests:[]}},
    {kind:2,k:['requests'],v:[q,{...q,requestId:'b',result}]},
    {kind:1,k:['requests',0,'result'],v:result},
    {kind:2,k:['requests'],i:1,v:[{...q,requestId:'c',result:{metadata:result.metadata}}]},
    {kind:1,k:['requests',0,'__proto__','unsafe'],v:true},
  ].map(x=>JSON.stringify(x)).join('\n'));
  const cache=emptyCache(), scan=()=>collectVSCode({cache,recentCutoffMs:0,overrides:{vscodeUserDir:root}});
  assert.deepEqual(scan().entries[0].daily[Object.keys(scan().entries[0].daily)[0]]['gpt-5'],[26,0,8]);
  assert.equal(scan().cacheDirty,false);
  assert.equal(JSON.stringify(cache).includes('private question'),false);
  assert.equal({}.unsafe,undefined);
  fs.appendFileSync(file,'\n{');
  assert.deepEqual(scan().warnings,['vscode:file']);
});

test('Qwen run totals include background calls once and keep recorded message times', t => {
  const homeDir = makeTempDir('toki-qwen-run-');
  t.after(()=>fs.rmSync(homeDir,{recursive:true,force:true}));
  const dir=path.join(homeDir,'.qwen','projects','p','chats');
  fs.mkdirSync(dir,{recursive:true});
  const timestamp=Date.now(), model='qwen3-coder', sessionId='s';
  const msg={type:'assistant',uuid:'a',sessionId,model,timestamp,usageMetadata:{
    promptTokenCount:120,candidatesTokenCount:15,cachedContentTokenCount:30,totalTokenCount:135}};
  const run={sessionId,startTime:timestamp-100,timestamp:timestamp+10,runScoped:true,
    requestExecutionIds:['one','two'],models:{[model]:{totalTokens:270,cachedTokens:60,outputTokens:30}}};
  fs.writeFileSync(path.join(dir,'s.jsonl'),JSON.stringify(msg));
  fs.writeFileSync(path.join(homeDir,'.qwen','usage_record.jsonl'),
    [run,run,{...run,runScoped:false,startTime:timestamp-200}].map(x=>JSON.stringify(x)).join('\n'));
  const cache=emptyCache();
  for(let i=0;i<2;i++){
    const {entries,warnings}=collectCliSessions({cache,recentCutoffMs:0,overrides:{homeDir}});
    assert.deepEqual(warnings,[]);
    assert.equal(entries.length,2);
    assert.equal(entries[0].rootId,entries[1].rootId);
    assert.equal(entries[1].timing,'shutdown');
    assert.deepEqual(entries[1].recentEvents,[]);
    for(const e of entries) assert.deepEqual(Object.values(e.daily)[0][model],[90,30,15]);
  }
});

test('Kimi Code groups agent logs by session and counts only individual usage events', t => {
  const homeDir=makeTempDir('toki-kimi-');
  t.after(()=>fs.rmSync(homeDir,{recursive:true,force:true}));
  const root=path.join(homeDir,'custom');
  function write(agent,rows) {
    const dir=path.join(root,'sessions','workspace','s1','agents',agent);
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'wire.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n'));
  }
  const row={type:'usage.record',time:Date.now(),model:'kimi-k2.5',agentId:'main',usageScope:'turn',
    usage:{inputOther:10,inputCacheRead:3,inputCacheCreation:2,output:1}};
  write('main',[row,row,{...row,type:'context.message',text:'private'},{...row,usage:{output:100,source:'estimated'}}]);
  write('sub',[{...row,agentId:'sub',model:'microsoft/phi-4'}]);
  const opts={cache:emptyCache(),recentCutoffMs:0,overrides:{homeDir,env:{KIMI_CODE_HOME:root}}};
  const res=collectCliSessions(opts);
  assert.deepEqual(res.warnings,[]);
  assert.equal(res.entries.length,1);
  assert.equal(res.entries[0].rootId,'kimi:s1');
  const daily=Object.values(res.entries[0].daily)[0];
  assert.deepEqual(daily['kimi-k2.5'],[20,10,2]);
  assert.deepEqual(daily['microsoft/phi-4'],[10,5,1]);
  assert.ok(!JSON.stringify(opts.cache).includes('private'));
  assert.equal(collectCliSessions(opts).cacheDirty,false);
});

test('new families refresh affected hourly indexes and preserve unrelated records',async t=>{
  const dir=makeTempDir('toki-families-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const {loadTraceCache,saveTraceCache}=await import('../src/core/cache.mjs');
  const cache=loadTraceCache(dir);
  cache.familySchema=2;
  const record=model=>({daily:{'2026-01-01':{[model]:[12,3,1]}},hourly:{'2026-01-01|other|10':16}});
  cache.files={keep:record('gpt-5'),newFamily:record('phi-4'),db:{records:[record('sonar-pro')]}};
  saveTraceCache(dir,cache);
  assert.deepEqual(Object.keys(loadTraceCache(dir).files),['keep']);
});

test('share legend groups families before ranking and conserves every share',()=>{
  const rows=shareVendors({gemini:20,gemma:15,openai:30,claude:12,grok:10,kimi:7,qwen:4,other:2});
  assert.deepEqual(rows.map(r=>r.name),['Google','OpenAI','Anthropic','xAI','Moonshot AI','Other']);
  assert.equal(rows[0].fraction,.35);
  assert.equal(rows.at(-1).fraction,.06);
  assert.deepEqual(shareVendors({openai:0}),[]);
});

test('a small known vendor remains visible unless five others outrank it',()=>{
  const vendors = shareVendors({openai:999998,kimi:1,other:1});
  assert.deepEqual(vendors.map(v=>v.name),['OpenAI','Moonshot AI','Other']);
  assert.equal(vendors[1].fraction,1e-6);
});

test('signature colors stay independent of the theme and validate each endpoint',()=>{
  const ink={mode:'fade',start:'#092345',end:'#fe3467'};
  for(const colorScheme of ['dark','light']) {
    assert.deepEqual(sanitizePrefs({signatureInk:ink,colorScheme}).signatureInk,ink);
  }
  assert.deepEqual(sanitizePrefs({signatureInk:'auto'}).signatureInk,{mode:'solid',start:'#ffffff',end:'#ed287f'});
  assert.deepEqual(sanitizePrefs({signatureInk:{...ink,start:'invalid'}}).signatureInk,{...ink,start:'#000000'});
});

test('all-time range persists in prefs and aggregates every historical day', async () => {
  assert.equal(sanitizePrefs({ range: 'all' }).range, 'all');
  const snapshot = {
    allEntries: [
      {
        source: 'codex',
        key: 'codex:s-old',
        sessionId: 's-old',
        rootId: 'codex:s-old',
        title: 'Early work',
        daily: { '2024-03-10': { 'gpt-5': [1000, 200, 300] } },
      },
      {
        source: 'claude-code',
        key: 'claude-code:s-new',
        sessionId: 's-new',
        rootId: 'claude-code:s-new',
        title: 'Recent work',
        daily: { '2026-12-20': { 'claude-sonnet': [2000, 400, 100] } },
      },
    ],
    warnings: [],
    detected: ['codex', 'claude-code'],
    skills: [],
    installedSkills: 0,
    nowMs: new Date(2026, 11, 27, 12, 0, 0).getTime(),
  };
  const all = await aggregateTilesData({ snapshot, range: 'all' });
  assert.equal(all.range, 'all');
  assert.equal(all.rangeStart, '2024-03-10');
  assert.equal(all.stats.totalTokens, 4000);
  assert.equal(all.stats.activeDays, 2);
  assert.ok(all.dayDetails['2024-03-10']);
  assert.ok(all.dayDetails['2026-12-20']);
  assert.deepEqual(all.availableYears, ['2026', '2024']);
});

test('the signature editor and PNG use theme colors until an endpoint is edited', () => {
  for (const scheme of ['light','dark']) {
    const palette = resolveSharePalette({themePreset:'sakura'},scheme);
    const fade = resolveInk('fade', scheme, palette);
    assert.equal(fade.start, scheme === 'light' ? palette.levels[4] : palette.fg);
    assert.equal(fade.stop, palette.levels[3]+'a6');
    assert.equal(resolveInk('gradient',scheme,palette).stop,palette.levels[3]);
    assert.equal(resolveInk({custom:true,start:scheme==='light'?'#ffffff':'#000000'},scheme,palette).start,palette.fg);
    const custom = sanitizePrefs({signatureInk:{mode:'gradient',custom:true,start:'#ffffff',end:'#ed287f'}});
    assert.equal(resolveInk(custom.signatureInk,scheme,palette).stop,'#ed287f');
  }
});

test('ink settings are isolated by effective theme and scheme, including Custom', () => {
  const ink = {mode:'fade', start:'#abc123', end:'#def456', custom:true};
  const prefs = sanitizePrefs({themePreset:'moss',signatureInks:{
    'moss-light':ink, 'custom-dark':ink, 'other-light':ink, 'moss-auto':ink
  }});
  assert.deepEqual(Object.keys(prefs.signatureInks),['moss-light','custom-dark']);
  assert.deepEqual(prefs.signatureInks[inkKey(prefs,'light')],ink);
  assert.equal(prefs.signatureInks[inkKey(prefs,'dark')],undefined);
  assert.deepEqual(prefs.signatureInks[inkKey({...prefs,customAccent:'#fedcba'},'dark')],ink);
  assert.equal(sanitizePrefs({signatureInk:ink}).signatureInks,undefined);
  assert.deepEqual(sanitizePrefs({signatureInk:ink,signatureInks:{}}).signatureInks,{});
});

test('Custom backgrounds and signature ink use the active color pair', () => {
  assert.equal(sanitizePrefs({customPattern:'sakura'}).customPattern,undefined);
  for (const scheme of ['light','dark']) {
    const palette = resolveSharePalette({customAccent:'#c58033'},scheme);
    assert.equal(resolveInk('solid', scheme, palette).start,scheme === 'light' ? '#000000' : '#ffffff');
    assert.notEqual(palette.sky,palette.horizon);
    assert.equal(surfaceLayer('gradient',scheme === 'light'),null);
  }
});

test('Year uses calendar totals and trims both boundaries even from a rolling selection', async () => {
  const snapshot = {
    allEntries:[{source:'codex', key:'codex:annual', sessionId:'annual', rootId:'codex:annual',
      daily:Object.fromEntries(['2025-11-02','2026-01-01','2026-01-04','2026-12-31'].map(d=>[d,{'gpt-5':[100,0,0]}]))}],
    warnings:[], detected:['codex'], skills:[], installedSkills:0, nowMs:+new Date(2026,11,31,12)
  };
  const rolling = await aggregateTilesData({snapshot, range:'rolling52w'});
  assert.equal(rolling.rangeStart,'2026-01-05');
  assert.equal(rolling.stats.totalTokens,100);
  const annual = await aggregateTilesData({snapshot,range:yearCardRange(rolling)});
  assert.equal(annual.stats.totalTokens,300);
  const [grid] = yearGrids(annual);
  assert.equal(grid.weekCount,53);
  assert.equal(grid.days.filter(d=>!d.inactive).length,365);
  assert.ok(grid.days.slice(0,3).every(d=>d.inactive));
  assert.equal(grid.days[3].d,'2026-01-01');
  assert.equal(grid.days.at(-4).d,'2026-12-31');
  assert.ok(grid.days.slice(-3).every(d=>d.inactive));
  const pair = await aggregateTilesData({snapshot,range:'2025-2026'});
  assert.equal(pair.stats.totalTokens,400);
  assert.deepEqual(yearGrids(pair).map(g=>g.year),[2025,2026]);
  assert.equal(yearCardRange({...pair,range:'rolling52w'}),'2025-2026');
  assert.equal(isYearPair('2025-2099'),false);
  const [leap] = yearGrids({range:'2012',days:[],rangeEnd:'2012-12-31'});
  assert.equal(leap.weekCount,54);
  assert.equal(leap.days.filter(d=>!d.inactive).length,366);
});

test('ink midpoint is shared by the editor and export and survives prefs', () => {
  const palette = resolveSharePalette({themePreset:'sakura'},'dark');
  for (const [input,expected] of [[-1,5],[70,70],[101,95],[null,65],[50,50],[68,68]]) {
    const prefs = sanitizePrefs({signatureInks:{'sakura-dark':{mode:'fade',balance:input}}});
    const ink = resolveInk(prefs.signatureInks['sakura-dark'],'dark',palette);
    const stops = inkStops(ink);
    assert.ok(stops.some(([at])=>at === expected/100));
    assert.deepEqual(stops[0],[0,ink.start]);
    assert.deepEqual(stops.at(-1),[1,palette.levels[3]+'a6']);
    assert.ok(stops.every(([at],i)=>!i || at > stops[i-1][0]));
  }
});

test('a biased ink gradient holds one color and eases through the midpoint', () => {
  const ramp = balance => inkStops({start:'#ffffff',stop:'#000000',balance});
  assert.deepEqual(ramp(65)[1],[.3,'#ffffff']);
  assert.deepEqual(ramp(35).at(-2),[.7,'#000000']);
  assert.deepEqual(ramp(95)[1],[.9,'#ffffff']);
  assert.deepEqual(ramp(50)[6],[.25,'#d7d7d7ff']);
  assert.deepEqual(ramp(50)[12],[.5,'#808080ff']);
});
