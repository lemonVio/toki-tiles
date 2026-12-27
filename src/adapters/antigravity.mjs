import fs from 'node:fs';
import { logLines } from '../core/log-lines.mjs';
import os from 'node:os';
import path from 'node:path';
import { pruneStaleRecentEvents } from '../core/cache.mjs';
import { cleanPromptTitle, recordEventToBuckets, toSafeInt } from '../core/utils.mjs';

const PREFIX = 'antigravity:';

function dataDirs(overrides) {
  if (overrides.antigravityAppDataDir) return [path.resolve(overrides.antigravityAppDataDir)];
  const env = overrides.env ?? (overrides.homeDir ? {} : process.env);
  const base = path.join(overrides.homeDir || os.homedir(), '.gemini');
  return [...new Set([
    ...(overrides.extraAntigravityDirs || []),
    env.ANTIGRAVITY_APP_DATA_DIR, env.ANTIGRAVITY_EXECUTABLE_DATA_DIR,
    ...['antigravity','antigravity-cli','antigravity-ide'].map(name => path.join(base,name)),
  ].filter(Boolean).map(d => path.resolve(d)))];
}

function discoverTranscripts(appDataDir) {
  const brainDir = path.join(appDataDir, 'brain');
  const results = [];
  if (!fs.existsSync(brainDir)) return results;

  let entries;
  try {
    entries = fs.readdirSync(brainDir, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === 'tempmediaStorage') continue;

    if (entry.name === 'v1') {
      const v1Dir = path.join(brainDir, 'v1');
      try {
        for (const realm of fs.readdirSync(v1Dir, { withFileTypes: true })) {
          if (!realm.isDirectory()) continue;
          const realmDir = path.join(v1Dir, realm.name);
          for (const actor of fs.readdirSync(realmDir, { withFileTypes: true })) {
            if (!actor.isDirectory()) continue;
            const actorDir = path.join(realmDir, actor.name);
            for (const leaf of fs.readdirSync(actorDir, { withFileTypes: true })) {
              if (!leaf.isDirectory()) continue;
              const tPath = path.join(actorDir, leaf.name, '.system_generated', 'logs', 'transcript.jsonl');
              if (fs.existsSync(tPath)) {
                results.push({
                  conversationId: `v1/${realm.name}/${actor.name}/${leaf.name}`,
                  shortId: leaf.name,
                  filePath: tPath,
                });
              }
            }
          }
        }
      } catch {
        // Ignore unreadable nested dirs
      }
      continue;
    }

    const tPath = path.join(brainDir, entry.name, '.system_generated', 'logs', 'transcript.jsonl');
    if (fs.existsSync(tPath)) {
      results.push({
        conversationId: entry.name,
        shortId: entry.name,
        filePath: tPath,
      });
    }
  }

  return results;
}

function unescapePbtxtString(raw) {
  return raw
    .replace(/\\n/g, ' ')
    .replace(/\\t/g, ' ')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\')
    .trim();
}

async function loadConversationMeta(appDataDir) {
  const titles = new Map();
  const parents = new Map();

  const dbPath = path.join(appDataDir, 'conversation_summaries.db');
  if (fs.existsSync(dbPath)) {
    try {
      const { DatabaseSync } = await import('node:sqlite');
      const db = new DatabaseSync(dbPath, { readOnly: true });
      try {
        const rows = db
          .prepare('SELECT conversation_id, title, preview, parent_conversation_id FROM conversation_summaries')
          .all();
        for (const row of rows) {
          const cid = String(row.conversation_id || '');
          if (!cid) continue;
          const title = String(row.title || '').trim() || cleanPromptTitle(row.preview || '');
          if (title) titles.set(cid, title);
          const pid = String(row.parent_conversation_id || '').trim();
          if (pid && pid !== cid) parents.set(cid, pid);
        }
      } finally {
        db.close();
      }
    } catch {
      // Ignore sqlite read issues gracefully
    }
  }

  const annDir = path.join(appDataDir, 'annotations');
  if (fs.existsSync(annDir)) {
    try {
      for (const file of fs.readdirSync(annDir)) {
        if (!file.endsWith('.pbtxt')) continue;
        const cid = file.slice(0, -'.pbtxt'.length);
        if (titles.has(cid)) continue;
        try {
          const content = fs.readFileSync(path.join(annDir, file), 'utf8');
          const m = /title:\s*"((?:\\.|[^"\\])*)"/.exec(content);
          if (m && m[1]) {
            const parsedTitle = unescapePbtxtString(m[1]);
            if (parsedTitle) titles.set(cid, parsedTitle);
          }
        } catch {
          // Ignore unreadable annotation
        }
      }
    } catch {
      // Ignore unreadable annotations dir
    }
  }

  return { titles, parents };
}

function resolveRootId(cid, parents) {
  let curr = cid;
  const seen = new Set([curr]);
  for (let i = 0; i < 10; i++) {
    const p = parents.get(curr);
    if (!p || seen.has(p)) break;
    seen.add(p);
    curr = p;
  }
  return curr;
}

function parseTranscriptFile(filePath, recentCutoffMs) {
  const daily = {};
  const hourly = {};
  const recentEvents = [];
  const pendingEvents = [];
  let firstUserPrompt = '';
  let lastModel = '';

  for (const line of logLines(filePath)) {
    if (!line || !line.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }

    if (!obj || typeof obj !== 'object') continue;
    if (!firstUserPrompt && obj.type === 'USER_INPUT' && typeof obj.content === 'string') {
      firstUserPrompt = cleanPromptTitle(obj.content);
    }

    const explicitModel = typeof obj.model === 'string' && obj.model.trim() ? obj.model.trim() : '';
    if (explicitModel) {
      lastModel = explicitModel;
      if (pendingEvents.length > 0) {
        for (const ev of pendingEvents) {
          recordEventToBuckets(daily, recentEvents, recentCutoffMs, ev.ms, lastModel, ev.inTok, ev.crTok, ev.outTok, hourly);
        }
        pendingEvents.length = 0;
      }
    }

    const hasTokens =
      obj.input_tokens !== undefined ||
      obj.output_tokens !== undefined ||
      obj.cache_read_tokens !== undefined;
    if (!hasTokens) continue;

    const inTok = toSafeInt(obj.input_tokens);
    const crTok = toSafeInt(obj.cache_read_tokens);
    const outTok = toSafeInt(obj.output_tokens);
    if (inTok === 0 && crTok === 0 && outTok === 0) continue;

    if (typeof obj.created_at !== 'string') continue;
    const ms = Date.parse(obj.created_at);
    if (!Number.isFinite(ms)) continue;

    const model = explicitModel || lastModel;
    if (model) {
      recordEventToBuckets(daily, recentEvents, recentCutoffMs, ms, model, inTok, crTok, outTok, hourly);
    } else {
      pendingEvents.push({ ms, inTok, crTok, outTok });
    }
  }

  if (pendingEvents.length > 0) {
    const fallbackModel = lastModel || 'unknown';
    for (const ev of pendingEvents) {
      recordEventToBuckets(daily, recentEvents, recentCutoffMs, ev.ms, fallbackModel, ev.inTok, ev.crTok, ev.outTok, hourly);
    }
  }

  return { daily, hourly, recentEvents, firstUserPrompt };
}

export async function collectAntigravity({ cache, recentCutoffMs, overrides = {} } = {}) {
  if (overrides.antigravityAppDataDir === false) {
    return { entries: [], cacheDirty: false };
  }
  const transcripts = dataDirs(overrides).flatMap(dir =>
    discoverTranscripts(dir).map(item => ({...item,dir})));
  const origins = new Map();
  const seenKeys = new Set();
  const warnings = new Set();
  let cacheDirty = false;

  for (const item of transcripts) {
    const cacheKey = `${PREFIX}${item.filePath}`;
    origins.set(cacheKey,item.dir);
    seenKeys.add(cacheKey);
    let stat;
    try {
      stat = fs.statSync(item.filePath);
    } catch {
      warnings.add('antigravity:file');
      seenKeys.delete(cacheKey);
      continue;
    }

    const prev = cache.files[cacheKey];
    if (prev && prev.mtimeMs === stat.mtimeMs && prev.size === stat.size) {
      if (pruneStaleRecentEvents(prev, recentCutoffMs)) cacheDirty = true;
      continue;
    }

    try {
      const parsed = parseTranscriptFile(item.filePath, recentCutoffMs);
      cache.files[cacheKey] = {
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        conversationId: item.conversationId,
        shortId: item.shortId,
        firstUserPrompt: parsed.firstUserPrompt,
        daily: parsed.daily,
        hourly: parsed.hourly,
        recentEvents: parsed.recentEvents,
      };
      cacheDirty = true;
    } catch {
      warnings.add('antigravity:file');
      seenKeys.delete(cacheKey);
    }
  }

  for (const key of Object.keys(cache.files)) {
    if (key.startsWith(PREFIX) && !seenKeys.has(key)) {
      delete cache.files[key];
      cacheDirty = true;
    }
  }

  if (seenKeys.size === 0) {
    return { entries: [], cacheDirty, warnings: [...warnings] };
  }

  const meta = new Map(), sessions = new Map();

  for (const key of seenKeys) {
    const rec = cache.files[key];
    if (!rec) continue;
    const dir = origins.get(key);
    if (!meta.has(dir)) meta.set(dir,await loadConversationMeta(dir));
    const { titles, parents } = meta.get(dir);
    const cid = rec.conversationId;
    const rootId = resolveRootId(cid, parents);
    const title = titles.get(rootId) || titles.get(cid) || rec.firstUserPrompt || (rec.shortId || cid).slice(0, 8);
    // A migrated CLI/IDE transcript may also exist in the original brain.
    // Use one complete copy, not the sum of the mirrors.
    const total = Object.values(rec.hourly || {}).reduce((sum,n)=>sum+n,0);
    const identity = rec.shortId || cid;
    if (sessions.get(identity)?.total >= total) continue;
    sessions.set(identity,{total,entry:{
      key,
      source: 'antigravity',
      sessionId: cid,
      rootId: `agy:${rootId}`,
      title,
      daily: rec.daily || {},
      hourly: rec.hourly || {},
      recentEvents: rec.recentEvents || [],
    }});
  }

  return { entries:[...sessions.values()].map(s=>s.entry), cacheDirty, detected:['antigravity'], warnings: [...warnings] };
}
