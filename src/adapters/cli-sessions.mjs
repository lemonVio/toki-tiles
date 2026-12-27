import fs from 'node:fs';
import { logLines } from '../core/log-lines.mjs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { zstdDecompressSync } from 'node:zlib';
import { getSqliteFingerprint, sameSqliteFingerprint } from '../core/cache.mjs';
import { normalizeEpochMs, recordEventToBuckets, toSafeInt } from '../core/utils.mjs';

function piEvent(row) {
  const m = row?.message, u = m?.usage;
  if (row?.type !== 'message' || m?.role !== 'assistant' || !u) return;
  const ms = normalizeEpochMs(row.timestamp ?? m.timestamp);
  if (!ms || ms > 8.64e15) return;
  const cache = toSafeInt(u.cacheRead) + toSafeInt(u.cacheWrite);
  const out = toSafeInt(u.output);
  const total = toSafeInt(u.totalTokens) || toSafeInt(u.input) + cache + out;
  const input = Math.max(0, total - out);
  const cached = Math.min(input, cache);
  if (total) return [row.id || m.id, ms, m.model || 'unknown', input - cached, cached, total - input];
}

function readOpenClawDb(file) {
  const db = new DatabaseSync(file,{readOnly:true});
  try {
    const columns = new Set(db.prepare('PRAGMA table_info(transcript_events)').all().map(c => c.name));
    const compressed = columns.has('event_zstd') ? 'event_zstd' : 'NULL';
    const rows = db.prepare('SELECT session_id, seq, event_json, ' + compressed + ' AS packed FROM transcript_events');
    const events = [];
    let malformed = false;
    for (const row of rows.iterate()) {
      try {
        const raw = row.packed?.length
          ? zstdDecompressSync(row.packed,{maxOutputLength:32*1024*1024}).toString('utf8') : row.event_json;
        const event = piEvent(JSON.parse(raw));
        if (event && row.session_id) events.push([row.session_id, event[0] || row.seq, ...event.slice(1)]);
      } catch { malformed = true; }
    }
    return { events, malformed };
  } finally { db.close(); }
}

// Keep only usage fields in the trace cache. Context and user messages are not needed.
function parse(file, source) {
  const kimiAgent = source === 'kimi' && path.basename(path.dirname(path.dirname(file))) === 'agents';
  const legacy = file.endsWith('.json');
  const doc = legacy ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  const rows = legacy ? doc.messages : logLines(file);
  let id = legacy ? doc.sessionId : ['kimi','copilot'].includes(source) ? path.basename(path.dirname(file)) : '';
  const agent = kimiAgent ? id : null;
  if (kimiAgent) id = path.basename(path.resolve(file,'../../..'));
  const events = [];
  let malformed = false;
  for (const line of rows) {
    if (!line) continue;
    let row;
    try { row = legacy ? line : JSON.parse(line); } catch { malformed = true; continue; }
    if (!row) continue;
    if (source === 'gemini-cli' || source === 'qwen') id ||= row.sessionId;
    const pi = source === 'pi' || source === 'openclaw';
    if (pi && row.type === 'session') id ||= row.id;
    const ms = normalizeEpochMs(kimiAgent ? row.time : row.timestamp ?? row.message?.timestamp);
    if (!ms || ms > 8.64e15) continue;
    if (pi) {
      const event = piEvent(row);
      if (event) events.push(event);
    } else if (source === 'copilot' && row.type === 'session.shutdown') {
      // Session summaries already include calls from the same run. Do not add assistant.message.
      const data = row.data || {};
      for (const [model, metric] of Object.entries(data.modelMetrics || {})) {
        const u = metric?.usage;
        if (!u) continue;
        const input = toSafeInt(u.inputTokens);
        const cached = Math.min(input, toSafeInt(u.cacheReadTokens) + toSafeInt(u.cacheWriteTokens));
        events.push([String(data.sessionStartTime || id) + ':' + model, ms, model, input - cached, cached, toSafeInt(u.outputTokens)]);
      }
    } else if (source === 'qwen' && row.usageMetadata && (row.type === 'assistant' || row.message?.role === 'model')) {
      const u = row.usageMetadata;
      const out = toSafeInt(u.candidatesTokenCount) + toSafeInt(u.thoughtsTokenCount);
      const total = toSafeInt(u.totalTokenCount) || toSafeInt(u.promptTokenCount) + out;
      const input = Math.max(0, total - out);
      const cached = Math.min(input, toSafeInt(u.cachedContentTokenCount));
      events.push([row.uuid || row.id || row.messageId, ms, row.model || 'unknown', input - cached, cached, total - input]);
    } else if (kimiAgent) {
      // Kimi Code persists one usage.record per call. Context messages can
      // repeat those counts. Equal calls in the same millisecond are valid.
      if (row.type !== 'usage.record' || !row.usage) continue;
      const u = row.usage;
      if (u.source === 'estimated') continue;
      const model = typeof row.model === 'string' ? row.model : 'unknown';
      events.push([JSON.stringify([agent,events.length]), ms, model, toSafeInt(u.inputOther),
        toSafeInt(u.inputCacheRead) + toSafeInt(u.inputCacheCreation), toSafeInt(u.output)]);
    } else if (source === 'kimi') {
      const msg = row.message;
      if (msg?.type !== 'StatusUpdate') continue;
      const p = msg.payload, u = p?.token_usage;
      if (!u) continue;
      // Kimi CLI supports third-party providers. Never infer the model from the client.
      const model = typeof p.model === 'string' ? p.model : 'unknown';
      events.push([p.message_id, ms, model, toSafeInt(u.input_other),
        toSafeInt(u.input_cache_read) + toSafeInt(u.input_cache_creation), toSafeInt(u.output)]);
    } else if (source === 'gemini-cli' && row.type === 'gemini' && row.tokens) {
      const t = row.tokens;
      const total = toSafeInt(t.total) || toSafeInt(t.input) + toSafeInt(t.output) + toSafeInt(t.thoughts) + toSafeInt(t.tool);
      const out = Math.min(total, toSafeInt(t.output) + toSafeInt(t.thoughts));
      const cached = Math.min(total - out, toSafeInt(t.cached));
      events.push([row.id, ms, row.model || 'gemini', total - out - cached, cached, out]);
    }
  }
  return { id: id || (['qwen','pi','openclaw'].includes(source) ? path.basename(file, '.jsonl') : ''), events, malformed };
}

// A Qwen run may include background calls absent from the visible transcript.
// Match recorded calls first. Only the remainder gets the less precise end date.
function addQwenRemainders(file, groups, warnings) {
  if (!file || !fs.existsSync(file)) return;
  const runs = new Map(), claimed = new Set();
  for (const line of logLines(file)) {
    if (!line.trim()) continue;
    let r;
    try { r = JSON.parse(line); } catch { warnings.add('qwen:file'); continue; }
    if (r?.runScoped !== true || typeof r.sessionId !== 'string' || !r.sessionId) continue;
    const start = normalizeEpochMs(r.startTime), end = normalizeEpochMs(r.timestamp);
    if (!start || !end || end < start || end > 8.64e15 || !r.models) continue;
    const key = r.sessionId + ':' + start;
    if (!(runs.get(key)?.end > end)) runs.set(key, { id:r.sessionId, start, end, models:r.models,
      ids:Array.isArray(r.requestExecutionIds) ? r.requestExecutionIds : [] });
  }
  const previousEnd = new Map();
  for (const { id, start, end, models, ids } of [...runs.values()].sort((a,b) => a.start-b.start)) {
    if (ids.some(i => claimed.has(i)) || start < previousEnd.get(id)) {
      warnings.add('qwen:overlapping runs');
      continue;
    }
    ids.forEach(i => claimed.add(i));
    const rootId = 'qwen:' + id, key = 'qwen-run:' + id;
    const recorded = new Map();
    for (const [ms, model, input, cached, output] of groups.get(rootId)?.events.values() || []) {
      if (ms < start || ms > end || ms === previousEnd.get(id)) continue;
      const sum = recorded.get(model) || [0,0,0];
      sum[0] += input;
      sum[1] += cached;
      sum[2] += output;
      recorded.set(model, sum);
    }
    previousEnd.set(id,end);
    for (const [model,u] of Object.entries(models)) {
      const total = toSafeInt(u?.totalTokens);
      const [input,cached,output] = recorded.get(model) || [0,0,0];
      const gap = total - input - cached - output;
      if (gap <= 0) continue;
      if (!recorded.has(model) && [...recorded.keys()].some(m => !Object.hasOwn(models,m))) {
        warnings.add('qwen:model mismatch');
        continue;
      }
      const out = Math.min(gap, Math.max(0,toSafeInt(u.outputTokens) + toSafeInt(u.thoughtsTokens) - output));
      const read = Math.min(gap-out, Math.max(0,toSafeInt(u.cachedTokens)-cached));
      if (!groups.has(key)) groups.set(key, { source:'qwen', rootId, key, sessionId:id, timing:'shutdown', events:new Map() });
      groups.get(key).events.set(start + ':' + model, [end,model,gap-out-read,read,out]);
    }
  }
}

export function collectCliSessions({ cache, recentCutoffMs, overrides = {} }) {
  const home = overrides.homeDir || os.homedir();
  const env = overrides.env ?? (overrides.homeDir ? {} : process.env);
  const roots = [
    ['pi', overrides.piSessionsDir ?? path.join(env.PI_CODING_AGENT_DIR || path.join(home, '.pi','agent'), 'sessions')],
    ['openclaw', overrides.openclawAgentsDir ?? path.join(env.OPENCLAW_STATE_DIR || path.join(home,'.openclaw'), 'agents')],
    ['qwen', overrides.qwenProjectsDir ?? path.join(env.QWEN_DATA_DIR || path.join(home, '.qwen'), 'projects')],
    ['copilot', overrides.copilotSessionsDir ?? path.join(home, '.copilot', 'session-state')],
    ['kimi', overrides.kimiSessionsDir ?? path.join(home, '.kimi', 'sessions')],
    ['kimi', overrides.kimiCodeSessionsDir ?? (overrides.kimiSessionsDir === false ? false :
      path.join(env.KIMI_CODE_HOME || path.join(home, '.kimi-code'), 'sessions'))],
    ['gemini-cli', overrides.geminiTmpDir ?? path.join(home, '.gemini', 'tmp')],
  ];
  const groups = new Map(), warnings = new Set(), seen = new Set();
  const detected = [];
  let cacheDirty = false;
  for (const [source, root] of roots) {
    if (!root || !fs.existsSync(root)) continue;
    if (!detected.includes(source)) detected.push(source);
    const list = dir => {
      try { return fs.readdirSync(dir, { withFileTypes: true }); }
      catch { warnings.add(source + ':directory'); return []; }
    };
    for (const project of list(root)) {
      if (!project.isDirectory()) continue;
      const projectDir = path.join(root, project.name);
      const dbFile = path.join(projectDir,'agent','openclaw-agent.sqlite');
      if (source === 'openclaw' && fs.existsSync(dbFile)) {
        const key = 'cli-log:openclaw:db:' + dbFile;
        seen.add(key);
        try {
          const fp = getSqliteFingerprint(dbFile);
          let rec = cache.files[key];
          if (!rec || !sameSqliteFingerprint(rec.fp,fp)) {
            rec = cache.files[key] = {fp,...readOpenClawDb(dbFile)};
            cacheDirty = true;
          }
          if (rec.malformed) warnings.add('openclaw:file');
          for (const [sessionId,id,...event] of rec.events) {
            const rootId = source + ':' + sessionId;
            if (!groups.has(rootId)) groups.set(rootId,{source,rootId,key,sessionId,events:new Map()});
            groups.get(rootId).events.set(id,event);
          }
        } catch { warnings.add('openclaw:database'); }
        // The legacy transcript may still exist after migration.
        continue;
      }
      const dir = path.join(projectDir, source === 'openclaw' ? 'sessions' :
        ['kimi','copilot','pi'].includes(source) ? '' : 'chats');
      if (!fs.existsSync(dir)) continue;
      const files = [];
      for (const child of list(dir)) {
        if (source === 'kimi' && child.isDirectory()) {
          const folder = path.join(dir,child.name);
          const agents = path.join(folder,'agents');
          if (fs.existsSync(agents)) {
            for (const agent of list(agents)) {
              if (agent.isDirectory()) files.push(path.join(agents,agent.name,'wire.jsonl'));
            }
          } else files.push(path.join(folder,'wire.jsonl'));
        }
        if (source === 'qwen' && child.name === 'archive' && child.isDirectory()) {
          for (const item of list(path.join(dir,'archive'))) {
            if (item.isFile() && item.name.endsWith('.jsonl')) files.push(path.join(dir,'archive',item.name));
          }
        }
        if (!child.isFile()) continue;
        if ((source === 'copilot' && child.name === 'events.jsonl') ||
            (['qwen','pi','openclaw'].includes(source) && child.name.endsWith('.jsonl')) ||
            (source === 'gemini-cli' && /^session-.*\.jsonl?$/.test(child.name))) files.push(path.join(dir, child.name));
      }
      for (const file of files) {
        if (source === 'kimi' && !fs.existsSync(file)) continue;
        const key = 'cli-log:' + source + ':' + file;
        seen.add(key);
        try {
          const { size, mtimeMs } = fs.statSync(file);
          let rec = cache.files[key];
          if (!rec || size !== rec.size || mtimeMs !== rec.mtimeMs) {
            rec = cache.files[key] = { ...parse(file, source), size, mtimeMs };
            cacheDirty = true;
          }
          if (rec.malformed) warnings.add(source + ':file');
          if (!rec.id || !rec.events.length) continue;
          const rootId = source + ':' + rec.id;
          if (!groups.has(rootId)) groups.set(rootId, { source, rootId, key, sessionId: rec.id, events: new Map() });
          const events = groups.get(rootId).events;
          for (const [id, ...ev] of rec.events) events.set(id || JSON.stringify(ev), ev);
        } catch { warnings.add(source + ':file'); }
      }
    }
  }
  const projects = roots.find(([id]) => id === 'qwen')[1];
  try {
    addQwenRemainders(overrides.qwenUsageFile ?? (projects && path.join(projects,'..','usage_record.jsonl')), groups, warnings);
  } catch { warnings.add('qwen:file'); }
  for (const key of Object.keys(cache.files)) {
    if (key.startsWith('cli-log:') && !seen.has(key)) { delete cache.files[key]; cacheDirty = true; }
  }
  const entries = [];
  for (const { events, ...entry } of groups.values()) {
    const daily = {}, hourly = {}, recentEvents = [];
    for (const ev of events.values()) recordEventToBuckets(daily, recentEvents, recentCutoffMs, ...ev, hourly);
    if (Object.keys(daily).length) entries.push({ ...entry, title: String(entry.sessionId).slice(0, 8), daily, hourly, recentEvents,
      ...(entry.source === 'copilot' || entry.timing === 'shutdown' ? { timing: 'shutdown', hourly: {}, recentEvents: [] } : {}) });
  }
  return { entries, detected, cacheDirty, warnings: [...warnings] };
}
