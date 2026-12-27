import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { collectCliSessions } from '../src/adapters/cli-sessions.mjs';

// Install the pinned clients separately as described in docs/coverage.md.
const modules = path.resolve('node_modules/.toki-lab/node_modules');
const model = 'qwen3-coder';
const usage = { prompt_tokens:120, completion_tokens:15, total_tokens:135, prompt_tokens_details:{ cached_tokens:30 } };
let calls = 0;
const server = http.createServer(async (req,res) => {
  for await (const chunk of req) { /* discard prompt */ }
  if (req.url === '/v1/models') return res.end(JSON.stringify({ data:[{id:model}] }));
  if (req.url !== '/v1/chat/completions') return res.writeHead(404).end();
  calls++;
  res.writeHead(200, { 'Content-Type':'text/event-stream' });
  const base = { id:'chatcmpl-' + calls, model, created:Math.floor(Date.now()/1000), object:'chat.completion.chunk' };
  const chunks = [
    { choices:[{ index:0, delta:{ role:'assistant', content:'ok' }, finish_reason:null }] },
    { choices:[{ index:0, delta:{}, finish_reason:'stop' }] },
    { choices:[], usage },
  ];
  for (const chunk of chunks) res.write('data: ' + JSON.stringify({...base,...chunk}) + '\n\n');
  res.end('data: [DONE]\n\n');
});

async function verify(name, baseUrl) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(),'toki-client-'));
  try {
    const cwd = path.join(home,'work');
    fs.mkdirSync(cwd);
    const env = {
      HOME:home, USERPROFILE:home, APPDATA:home, LOCALAPPDATA:home, TEMP:home, TMP:home,
      NO_PROXY:'127.0.0.1,localhost', CI:'true', OPENAI_API_KEY:'local-test', OPENAI_BASE_URL:baseUrl,
      OPENAI_MODEL:model, PI_SKIP_VERSION_CHECK:'1', QWEN_DISABLE_TELEMETRY:'1', DO_NOT_TRACK:'1'
    };
    for (const k of ['SystemRoot','PATH','ComSpec','PATHEXT']) if (process.env[k]) env[k] = process.env[k];
    const pi = path.join(home,'.pi','agent');
    fs.mkdirSync(pi,{recursive:true});
    const local = {baseUrl,api:'openai-completions',apiKey:'local-test',
      models:[{id:model,name:'Mock',compat:{supportsUsageInStreaming:true}}]};
    fs.writeFileSync(path.join(pi,'models.json'),JSON.stringify({providers:{local}}));
    const bin = path.join(modules,name === 'pi' ? '@mariozechner/pi-coding-agent/dist/cli.js' : '@qwen-code/qwen-code/cli-entry.js');
    const args = name === 'pi' ? ['--provider','local','--no-tools','--no-extensions','--no-skills']
      : ['--auth-type','openai','--openai-base-url',baseUrl,'--openai-api-key','local-test'];
    calls = 0;
    const child = spawn(process.execPath,[bin,...args,'--model',model,'-p','Only reply ok'],
      {env,cwd,timeout:60000,windowsHide:true,stdio:'ignore'});
    const code = await new Promise((resolve,reject) => child.on('error',reject).on('close',resolve));
    assert.equal(code,0,name);
    assert.ok(calls > 0);
    const cache = {files:{}};
    for (let pass = 0; pass < 2; pass++) {
      const {entries,warnings} = collectCliSessions({cache,overrides:{homeDir:home},recentCutoffMs:0});
      assert.deepEqual(warnings,[]);
      const totals = [0,0,0];
      for (const entry of entries) for (const day of Object.values(entry.daily)) {
        assert.equal(entry.source,name);
        day[model].forEach((n,i) => totals[i] += n);
      }
      assert.deepEqual(totals,[90*calls,30*calls,15*calls]);
    }
    console.log(name,calls,'requests,',135*calls,'tokens');
  } finally {
    fs.rmSync(home,{recursive:true,force:true,maxRetries:3});
  }
}

await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
try {
  for (const name of ['pi','qwen']) await verify(name,'http://127.0.0.1:' + server.address().port + '/v1');
} finally {
  server.close();
}
