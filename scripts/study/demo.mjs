import {buildMaterials} from './materials.mjs';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startWebServer } from '../../src/server/web.mjs';
import { savePrefs } from '../../src/core/cache.mjs';

import {gzipSync} from 'node:zlib';
const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'toki-browser-'));
const projects = path.join(homeDir, '.claude', 'projects', 'demo');
fs.mkdirSync(projects, { recursive: true });
const models = ['gpt-5', 'gemini-pro', 'claude-sonnet', 'deepseek-v4', 'grok-4', 'glm-5', 'gpt-4'];
for (const [i, model] of models.entries()) {
  const rows = [{ type: 'summary', summary: 'Building a local dashboard with activity and model details' }];
  for (let day = 0; day < 320; day++) {
    const noise = (Math.sin(day * 931.8) + 1) / 2;
    if (day === 92 || day === 122) continue;
    if ((day < 93 || day > 121) && day !== 15 && day > 4 && (noise < .08 || day % 13 === 6 || (day > 236 && day % 3))) continue;
    const timestamp = new Date();
    timestamp.setDate(timestamp.getDate() - day);
    if (day) timestamp.setHours((9 + (day * 7 + i) % 15 + (day % 5 === 0 ? 5 : 0)) % 24);
    const size = day === 15 ? 9000000 : Math.round(500 + noise ** 2 * 2100000 * (1 - day / 460));
    rows.push({ timestamp, type: 'assistant', requestId: String(day), message: { model,
      usage: { input_tokens: size * (7 - i), output_tokens: 2100, cache_read_input_tokens: size * 2 } } });
  }
  fs.writeFileSync(path.join(projects, i + '.jsonl'), rows.map(r => JSON.stringify(r)).join('\n'));
}
// Include a subpixel share for the overflow-filter study.
for (const [model,input_tokens] of [['gemma-3',18000000],['qwen3-coder',12800000],['MiniMax-M2',5600000],['kimi-k2',400]]) {
  fs.writeFileSync(path.join(projects,model+'.jsonl'),JSON.stringify({
    type:'assistant',timestamp:new Date(),requestId:model,
    message:{model,usage:{input_tokens,output_tokens:30}}
  }));
}
const sessions = path.join(homeDir, '.codex', 'sessions');
fs.mkdirSync(sessions, { recursive: true });
const zdir = path.join(homeDir,'.zcode','cli','db');
fs.mkdirSync(zdir,{recursive:true});
const zdb = new DatabaseSync(path.join(zdir,'db.sqlite'));
zdb.exec('CREATE TABLE model_usage(id, session_id, model_id, started_at, input_tokens, output_tokens)');
zdb.close();
const state = new DatabaseSync(path.join(homeDir,'.codex','state_5.sqlite'));
state.exec('CREATE TABLE threads(id,model,tokens_used,updated_at)');
state.prepare('INSERT INTO threads VALUES(?,?,?,?)').run('older','gpt-5',5000000,Date.now());
state.close();
fs.writeFileSync(path.join(sessions, 'demo.jsonl'), [
  { type: 'session_meta', payload: { id: 'demo' } },
  { type: 'turn_context', payload: { model: 'gpt-5', effort: 'high' } },
  { type: 'event_msg', timestamp: new Date(), payload: { type: 'token_count', info: {
    total_token_usage: { input_tokens: 15000000, output_tokens: 125000 },
  } } },
].map(r => JSON.stringify(r)).join('\n'));
savePrefs(homeDir, { locale: process.env.TEST_LANG || 'en', colorScheme: 'dark' });
for (const name of ['design','docs','git','localization','markdown','notes','pdf','slides','testing','web']) {
  for (const source of name === 'design' ? ['.agents','.codex'] : ['.codex']) {
    const dir = path.join(homeDir, source, 'skills', name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), '');
  }
}
const pluginSkill = path.join(homeDir,'.gemini','config','plugins','chrome-devtools-plugin','skills','a11y-debugging');
fs.mkdirSync(pluginSkill,{recursive:true});
fs.writeFileSync(path.join(pluginSkill,'SKILL.md'),'');
fs.mkdirSync(path.join(homeDir, '.codex', 'skills', 'shared'));
const server = await startWebServer({ dataDir: homeDir, overrides: { homeDir } });
try {
 const get=async(source,range,recorded=0)=>await (await fetch(new URL('/api/data?source='+source+'&range='+range+'&recorded='+recorded,server.url))).json();
 const data=await get('all','rolling52w');
 const sets={};
 console.log(data.availableSources.map(s=>s.id),data.availableYears);
 for(const source of ['all',...data.availableSources.map(s=>s.id)]) {
 for(const range of ['rolling52w',...data.availableYears]){
 for(const r of [0,1]){const raw=JSON.stringify(await get(source,range,r)).replaceAll(JSON.stringify(homeDir).slice(1,-1),'Demo');
 if(raw.includes(JSON.stringify(os.homedir()).slice(1,-1)))throw Error('Unredacted home directory');
 sets[source+'-'+range+'-'+r]=gzipSync(raw).toString('base64');}
 }}
 let html=fs.readFileSync('dist/app.html','utf8').replace('<title>toki-tiles</title>','<title>toki-tiles · Interactive demo</title>').replace('<link rel="alternate icon" href="/favicon.ico">','');
 const stub=`<script>
 (()=>{const sets=${JSON.stringify(sets)};window.EventSource=undefined;
 let prefs={};
 try {prefs=JSON.parse(localStorage.getItem('toki.demo')||'{}')} catch {}
 window.fetch=async (path,options)=>{
 const {pathname,searchParams:q}=new URL(path,'https://demo.invalid');
 if(pathname==='/api/prefs'){
   Object.assign(prefs,JSON.parse(options.body));
   try {localStorage.setItem('toki.demo',JSON.stringify(prefs))} catch {}
   return Response.json({prefs});
 }
 if(pathname!=='/api/data')throw Error('Offline demo');
 const key=(q.get('source')||'all')+'-'+(q.get('range')||'rolling52w')+'-'+(q.get('recorded')||'0');
 const bytes=Uint8Array.from(atob(sets[key]),c=>c.charCodeAt(0));
 const data=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
 Object.assign(data.prefs,prefs);
 return Response.json(data);
 };})();
 </script>`;
 html=html.replace('<body>',()=>'<body>'+stub);
 buildMaterials(html);
 const miniHost=fs.readFileSync('scripts/study/mini-host.html','utf8');
 const mini=html.replaceAll('toki.demo','toki.mini.demo')
   .replace('<body>',()=>'<body>'+miniHost);
 fs.writeFileSync('docs/previews/mini.html',mini);
 fs.writeFileSync('docs/previews/toki-tiles.html',html);
 fs.writeFileSync('docs/previews/dashboard-study.html',html);
 console.log(html.length);
}finally{await server.close();fs.rmSync(homeDir,{recursive:true,force:true});}
