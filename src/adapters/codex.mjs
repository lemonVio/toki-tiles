import fs from 'node:fs';
import { logLines } from '../core/log-lines.mjs';
import os from 'node:os';
import path from 'node:path';
import { reconcileHistory } from '../core/codex-history.mjs';
import { getSqliteFingerprint, sameSqliteFingerprint } from '../core/cache.mjs';
import { cleanPromptTitle, copyDailyBuckets, formatLocalDate, normalizeEpochMs, recordEventToBuckets, toSafeInt } from '../core/utils.mjs';

const JSONL_PREFIX = 'codex:jsonl:';
const DB_PREFIX = 'codex:db:';
const HIST_PREFIX = 'codex:hist:';

function discoverCodexDirs(homeDir, env) {
  const dirs = env.CODEX_HOME ? [path.resolve(env.CODEX_HOME)] : [];
  if (!fs.existsSync(homeDir)) return dirs;
  try {
    for (const entry of fs.readdirSync(homeDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (!/^\.codex($|-)/.test(entry.name)) continue;
      const full = path.join(homeDir, entry.name);
      if (
        fs.existsSync(path.join(full, 'sessions')) ||
        fs.existsSync(path.join(full, 'archived_sessions')) ||
        fs.readdirSync(full).some(name => /^state_\d+\.sqlite$/.test(name))
      ) {
        dirs.push(full);
      }
    }
  } catch {
    // Ignore unreadable home dir
  }
  return [...new Set(dirs)];
}

function walkJsonlFiles(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkJsonlFiles(p, acc);
    else if (e.isFile() && e.name.endsWith('.jsonl')) acc.push(p);
  }
  return acc;
}

function loadSessionIndexTitles(codexDir, titlesMap) {
  const idxPath = path.join(codexDir, 'session_index.jsonl');
  if (!fs.existsSync(idxPath)) return;
  try {
    for (const line of logLines(idxPath)) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line);
        const id = String(obj.id || '').trim();
        const name = cleanPromptTitle(obj.thread_name || obj.title || '');
        if (id && name) titlesMap.set(id, name);
      } catch {
        // Ignore malformed line
      }
    }
  } catch {
    // Ignore unreadable index
  }
}

function extractUserText(obj) {
  if (obj.type === 'event_msg' && obj.payload?.type === 'user_message' && typeof obj.payload?.message === 'string') {
    return cleanPromptTitle(obj.payload.message);
  }
  if (obj.type === 'response_item' && obj.payload?.type === 'message' && obj.payload?.role === 'user') {
    const content = obj.payload.content;
    if (typeof content === 'string') return cleanPromptTitle(content);
    if (Array.isArray(content)) {
      for (const part of content) {
        if (typeof part?.text === 'string' && !part.text.startsWith('<environment_context>')) {
          const cleaned = cleanPromptTitle(part.text);
          if (cleaned) return cleaned;
        }
      }
    }
  }
  return '';
}

function normalizeEffort(val) {
  const s = String(val || '').trim().toLowerCase();
  if (['low', 'medium', 'high', 'xhigh', 'max'].includes(s)) return s;
  return '';
}

function parseCodexJsonl(filePath) {
  const samples = [];
  let threadId = '';
  let excluded = false;
  let currentModel = '';
  let effort = '';
  let firstPrompt = '';
  let firstModel = '';

  let malformed = false;
  for (const line of logLines(filePath)) {
    if (!line || !line.trim()) continue;
    // Most rollout bytes are tool output and reasoning, unrelated to usage.
    if (firstPrompt && line.includes('"response_item"') &&
        !/"(?:token_count|turn_context|session_meta)"/.test(line)) continue;
    let obj;
    try {
      obj = JSON.parse(line);
      if (!obj || typeof obj !== 'object') { malformed = true; continue; }
    } catch {
      malformed = true;
      continue;
    }

    if (obj.type === 'session_meta') {
      const id = String(obj.payload?.id || '').trim();
      if (id && !threadId) {
        threadId = id;
        const { thread_source, source } = obj.payload;
        excluded = thread_source === 'subagent' || thread_source === 'guardian_review' ||
          Boolean(source?.subagent?.thread_spawn || source?.subagent?.guardian);
      }
    }

    if (obj.type === 'turn_context') {
      const m = typeof obj.payload?.model === 'string' ? obj.payload.model.trim() : '';
      const ef = normalizeEffort(obj.payload?.effort || obj.payload?.reasoning_effort);
      if (ef) effort = ef;
      if (m) {
        currentModel = m;
        firstModel ||= m;
      }
    }

    if (!firstPrompt) {
      const prompt = extractUserText(obj);
      if (prompt) firstPrompt = prompt;
    }

    if (obj.type === 'event_msg' && obj.payload?.type === 'token_count' && obj.payload?.info) {
      const info = obj.payload.info;
      const tot = info.total_token_usage;
      const ms = Date.parse(obj.timestamp || '');
      if (!tot || !Number.isFinite(ms)) continue;

      const input = toSafeInt(tot.input_tokens);
      const output = toSafeInt(tot.output_tokens);
      const total = toSafeInt(tot.total_tokens) || input + output;
      if (!total || samples.at(-1)?.total === total) continue;
      samples.push({ ms, model: currentModel, total, output,
        fresh: total === toSafeInt(info.last_token_usage?.total_tokens),
        cached: toSafeInt(tot.cached_input_tokens), write: toSafeInt(tot.cache_write_input_tokens) });
    }
  }

  if (!threadId) {
    const base = path.basename(filePath, '.jsonl');
    const m = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(base);
    threadId = m ? m[1] : base;
  }

  for (const sample of samples) sample.model ||= firstModel;
  return { threadId, effort, firstPrompt, samples, excluded, malformed };
}

// Resumed and archived rollouts can share both the thread ID and cumulative counters.
// Merge their checkpoints before taking deltas, including overlaps between copies.
function mergeSamples(samples, fallbackModel, recentCutoffMs, prior) {
  const daily = prior ? copyDailyBuckets(prior) : {}, hourly = {}, recentEvents = [];
  const zero = { total: 0, cached: 0, write: 0, output: 0 };
  let prev = { ...zero };
  for (const models of Object.values(daily)) {
    for (const [input, cached, output] of Object.values(models)) {
      prev.total += input + cached + output;
      prev.cached += cached;
      prev.output += output;
    }
  }
  let recovering = Boolean(prior);
  for (const cur of samples.sort((a, b) => a.ms - b.ms || a.total - b.total)) {
    // A decrease alone can be a stale status line. Require confirmation
    // that this request accounts for the entire new cumulative total.
    if (recovering && cur.total <= prev.total) continue;
    recovering = false;
    if (cur.total < prev.total && cur.fresh) prev = zero;
    if (cur.total <= prev.total) continue;
    // Counters can be corrected independently across resumes. The reported
    // total delta is the maximum budget for the three non-overlapping buckets.
    const delta = cur.total - prev.total;
    const output = Math.min(delta, Math.max(0, cur.output - prev.output));
    const cached = Math.min(delta - output, Math.max(0, cur.cached - prev.cached) + Math.max(0, cur.write - prev.write));
    const input = delta - cached - output;
    recordEventToBuckets(daily, recentEvents, recentCutoffMs, cur.ms,
      cur.model || fallbackModel, input, cached, output, hourly);
    prev = cur;
  }
  return { daily, hourly, recentEvents };
}

async function readCodexSqliteThreads(dbPath) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const cols = new Set(db.prepare('PRAGMA table_info(threads)').all().map((r) => r.name));
    if (!cols.has('id') || !cols.has('tokens_used')) throw new Error('Unsupported threads schema');
    const fields = ['id', 'source', 'thread_source', 'reasoning_effort', 'tokens_used', 'model',
      'title', 'first_user_message', 'created_at', 'updated_at', 'created_at_ms', 'updated_at_ms'];
    return db.prepare('SELECT ' + fields.filter(k => cols.has(k)).join(', ') +
      ' FROM threads WHERE id IS NOT NULL').all();
  } finally {
    db.close();
  }
}

async function readCodexTurnHistory(histDbPath) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(histDbPath, { readOnly: true });
  try {
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
    if (!tables.has('thread_turns')) return {};
    const cols = new Set(db.prepare('PRAGMA table_info(thread_turns)').all().map(c => c.name));
    const items = new Set(db.prepare('PRAGMA table_info(thread_items)').all().map(c => c.name));
    const canJoin = cols.has('first_user_item_id') && cols.has('turn_id') &&
      ['thread_id','turn_id','item_id','created_at_ms'].every(k => items.has(k));
    const fields = ['thread_id','started_at','turn_id','completed_at','duration_ms'].filter(k => cols.has(k)).map(k => 't.' + k);
    if (canJoin) fields.push('i.created_at_ms AS first_ms');
    const join = canJoin ? ' LEFT JOIN thread_items i ON i.thread_id=t.thread_id AND i.turn_id=t.turn_id AND i.item_id=t.first_user_item_id' +
      (cols.has('started_at') ? ' AND COALESCE(t.started_at,0)<=0' : '') : '';
    const rows = db.prepare('SELECT ' + fields.join(',') + ' FROM thread_turns t' + join +
      ' WHERE t.thread_id IS NOT NULL' + (cols.has('started_at') ? ' ORDER BY t.started_at DESC' : '')).all();
    const byThread = Object.create(null), seen = new Map();
    for (const r of rows) {
      const end = normalizeEpochMs(r.completed_at);
      const first = normalizeEpochMs(r.first_ms);
      const inferredStart = end - toSafeInt(r.duration_ms);
      const ms = normalizeEpochMs(r.started_at) || (first && (!end || first <= end + 1000) ? first : 0) ||
        (inferredStart > 0 ? inferredStart : end);
      if (!ms || ms > 8.64e15) continue;
      const dt = new Date(ms);
      const dk = formatLocalDate(dt);
      const tid = String(r.thread_id);
      if (r.turn_id) {
        if (!seen.has(tid)) seen.set(tid, new Map());
        if (seen.get(tid).has(r.turn_id)) continue;
        seen.get(tid).set(r.turn_id, dk);
      }
      if (!byThread[tid]) byThread[tid] = { total: 0, days: {} };
      byThread[tid].total += 1;
      byThread[tid].days[dk] = (byThread[tid].days[dk] || 0) + 1;
    }
    for (const [id, turns] of seen) byThread[id].turns = [...turns];
    return byThread;
  } finally {
    db.close();
  }
}

export async function collectCodex({ cache, recentCutoffMs, overrides = {} } = {}) {
  if (overrides.codexDirs === false) {
    return { entries: [], cacheDirty: false };
  }
  const codexDirs = Array.isArray(overrides.codexDirs)
    ? overrides.codexDirs
    : [...new Set([...discoverCodexDirs(overrides.homeDir || os.homedir(), overrides.env ?? (overrides.homeDir ? {} : process.env)),
        ...(overrides.extraCodexDirs || [])])];

  const seenJsonlKeys = new Set();
  const seenDbKeys = new Set();
  const seenHistKeys = new Set();
  const titlesMap = new Map();
  const dbModelsMap = new Map();
  const effortMap = new Map();
  const excludedJsonlThreadIds = new Set();
  const turnHistoryMap = new Map();
  const jsonlRecords = new Map();
  const warnings = new Set();
  const dbFallbacks = [];
  let cacheDirty = false;

  for (const dir of codexDirs) {
    if (!fs.existsSync(dir)) continue;
    let names;
    try {
      names = fs.readdirSync(dir);
    } catch {
      warnings.add('codex:directory');
      continue;
    }
    loadSessionIndexTitles(dir, titlesMap);

    const latest = prefix => names.filter(name => name.startsWith(prefix) && /^\d+\.sqlite$/.test(name.slice(prefix.length)))
      .sort((a, b) => parseInt(b.slice(prefix.length)) - parseInt(a.slice(prefix.length)))[0];
    const histDbPath = path.join(dir, latest('thread_history_') || 'thread_history_1.sqlite');
    if (fs.existsSync(histDbPath)) {
      const histKey = `${HIST_PREFIX}${histDbPath}`;
      seenHistKeys.add(histKey);
      const fp = getSqliteFingerprint(histDbPath);
      let cachedHist = cache.files[histKey];
      if (cachedHist?.timeSchema !== 3 || !sameSqliteFingerprint(cachedHist.fp, fp)) {
        try {
          const byThread = await readCodexTurnHistory(histDbPath);
          cachedHist = { fp, byThread, timeSchema: 3 };
          cache.files[histKey] = cachedHist;
          cacheDirty = true;
        } catch {
          warnings.add('codex:history');
          cachedHist = null;
        }
      }
      if (cachedHist?.byThread) {
        for (const [tid, dist] of Object.entries(cachedHist.byThread)) {
          if (!turnHistoryMap.has(tid) || dist.total > turnHistoryMap.get(tid).total) turnHistoryMap.set(tid, dist);
        }
      }
    }

    const stateFile = latest('state_');
    const dbPath = path.join(dir, stateFile || 'state_5.sqlite');
    if (!fs.existsSync(dbPath)) continue;

    const dbKey = `${DB_PREFIX}${dbPath}`;
    seenDbKeys.add(dbKey);
    const fp = getSqliteFingerprint(dbPath);
    let cachedDb = cache.files[dbKey];

    if (cachedDb?.timeSchema !== 3 || !sameSqliteFingerprint(cachedDb.fp, fp)) {
      try {
        const rows = await readCodexSqliteThreads(dbPath);
        const compactRows = [];
        for (const r of rows) {
          const id = String(r.id || '').trim();
          if (!id) continue;
          const srcStr = typeof r.source === 'string' ? r.source : '';
          const tsType = typeof r.thread_source === 'string' ? r.thread_source : '';
          // Exclude cloned subagent threads whose tokens_used copies parent context & guardian auto-reviews
          const isSubagent = tsType === 'subagent' || srcStr.includes('"thread_spawn"');
          const isGuardian = tsType === 'guardian_review' || srcStr.includes('"guardian"');
          const model = typeof r.model === 'string' && r.model.trim() ? r.model.trim() : '';
          const title = cleanPromptTitle(r.title || r.first_user_message || '');
          const tok = toSafeInt(r.tokens_used);
          const created = normalizeEpochMs(r.created_at_ms) || normalizeEpochMs(r.created_at);
          const createdDay = created && created <= 8.64e15 ? formatLocalDate(new Date(created)) : '';
          const tsMs = normalizeEpochMs(r.updated_at_ms) || normalizeEpochMs(r.updated_at) || created;
          const effort = !isSubagent && !isGuardian ? normalizeEffort(r.reasoning_effort) : '';
          compactRows.push({ id, tok, model, title, tsMs, createdDay, effort, isSubagent, isGuardian });
        }
        cachedDb = { fp, rows: compactRows, timeSchema: 3 };
        cache.files[dbKey] = cachedDb;
        cacheDirty = true;
      } catch {
        warnings.add('codex:database');
        cachedDb = null;
      }
    }

    if (cachedDb?.rows) {
      for (const r of cachedDb.rows) {
        if (r.title && !titlesMap.has(r.id)) titlesMap.set(r.id, r.title);
        if (r.model && !dbModelsMap.has(r.id)) dbModelsMap.set(r.id, r.model);
        if (r.effort && !effortMap.has(r.id)) effortMap.set(r.id, r.effort);
        if (r.isSubagent || r.isGuardian) excludedJsonlThreadIds.add(r.id);
        if (!r.isSubagent && !r.isGuardian && r.tok > 0 && !(r.tok <= 10 && !r.model)) {
          dbFallbacks.push(r);
        }
      }
    }
  }

  // Pass 1: JSONL rollouts
  for (const dir of codexDirs) {
    const files = [
      ...walkJsonlFiles(path.join(dir, 'sessions')),
      ...walkJsonlFiles(path.join(dir, 'archived_sessions')),
    ];
    for (const filePath of files) {
      const key = `${JSONL_PREFIX}${filePath}`;
      seenJsonlKeys.add(key);
      let stat;
      try {
        stat = fs.statSync(filePath);
      } catch {
        warnings.add('codex:file');
        continue;
      }

      let rec = cache.files[key];
      if (!rec?.samples || rec.excluded === undefined || rec.mtimeMs !== stat.mtimeMs || rec.size !== stat.size || rec.ctimeMs !== stat.ctimeMs) {
        try {
          rec = { ...parseCodexJsonl(filePath), mtimeMs: stat.mtimeMs, size: stat.size, ctimeMs: stat.ctimeMs };
          cache.files[key] = rec;
          cacheDirty = true;
        } catch {
          warnings.add('codex:file');
          continue;
        }
      }
      if (rec.malformed) warnings.add('codex:file');
      if (rec.excluded) excludedJsonlThreadIds.add(rec.threadId);
      if (rec.excluded || !rec.samples.length) continue;
      const tid = rec.threadId;
      let group = jsonlRecords.get(tid);
      if (!group) jsonlRecords.set(tid, group = { key, dir, samples: [] });
      for (const sample of rec.samples) group.samples.push(sample);
      group.firstPrompt ||= rec.firstPrompt;
      group.effort ||= rec.effort;
    }
  }

  for (const key of Object.keys(cache.files)) {
    if (key.startsWith(JSONL_PREFIX) && !seenJsonlKeys.has(key)) {
      delete cache.files[key];
      cacheDirty = true;
    } else if (key.startsWith(DB_PREFIX) && !seenDbKeys.has(key)) {
      delete cache.files[key];
      cacheDirty = true;
    } else if (key.startsWith(HIST_PREFIX) && !seenHistKeys.has(key)) {
      delete cache.files[key];
      cacheDirty = true;
    }
  }

  const entries = [];
  for (const [tid, rec] of jsonlRecords) {
    if (excludedJsonlThreadIds.has(tid)) continue;
    entries.push({
      key: rec.key,
      source: 'codex',
      sessionId: tid,
      rootId: `codex:${tid}`,
      title: titlesMap.get(tid) || rec.firstPrompt || tid.slice(0, 8),
      reasoningEffort: rec.effort || effortMap.get(tid) || '',
      ...mergeSamples(rec.samples, dbModelsMap.get(tid) || 'unknown', recentCutoffMs),
    });
  }

  const restored = reconcileHistory({
    overrides, dirs: codexDirs, entries, excluded: excludedJsonlThreadIds, rows: dbFallbacks, warnings,
    owners: jsonlRecords,
    resume: (id, prior) => mergeSamples(jsonlRecords.get(id).samples, dbModelsMap.get(id) || 'unknown', recentCutoffMs, prior),
  });
  // Use the largest database snapshot once, even if several profiles contain the thread.
  dbFallbacks.sort((a, b) => b.tok - a.tok);
  // Only a matching ID and date in a thread already alive that day can
  // establish that the earlier turn was inherited. Keep the cached days intact.
  const originals = new Map();
  for (const {id,createdDay} of dbFallbacks) {
    if (!createdDay || excludedJsonlThreadIds.has(id)) continue;
    for (const [turn,day] of turnHistoryMap.get(id)?.turns || []) {
      if (day >= createdDay) originals.set(JSON.stringify([turn,day]),id);
    }
  }
  const emittedDbIds = new Set();
  for (const r of dbFallbacks) {
    if (jsonlRecords.has(r.id) || excludedJsonlThreadIds.has(r.id) || emittedDbIds.has(r.id)) continue;
    emittedDbIds.add(r.id);

    const model = r.model || 'unknown';
    const daily = {};
    const hourly = {};
    const recentEvents = [];
    const saved = restored.get(r.id);
    const remaining = r.tok - (saved?.total || 0);
    if (remaining <= 0) continue;
    const history = turnHistoryMap.get(r.id);
    const weights = {...history?.days};
    let inheritedTurns = 0;
    for (const [turn,day] of history?.turns || []) {
      if (!r.createdDay || day >= r.createdDay || (saved && day < saved.last)) continue;
      const owner = originals.get(JSON.stringify([turn,day]));
      if (owner !== undefined && owner !== r.id && weights[day] > 0) {
        weights[day]--;
        inheritedTurns++;
      }
    }
    const days = Object.entries(weights)
      .filter(([day,count]) => count && (!saved || day >= saved.last)).sort();
    const totalTurns = days.reduce((sum, [, count]) => sum + count, 0);

    if (totalTurns > 0) {
      // Round cumulative shares, so even tiny totals are conserved exactly.
      let turns = 0, allocated = 0;
      for (const [dk, cnt] of days) {
        turns += cnt;
        const next = Math.round(remaining * turns / totalTurns);
        if (next > allocated) daily[dk] = { [model]: [next - allocated, 0, 0] };
        allocated = next;
      }
    } else if (Number.isFinite(r.tsMs) && r.tsMs > 0 && r.tsMs <= 8.64e15) {
      // A thread update only supplies a fallback date, never an observed hour.
      const updated = formatLocalDate(new Date(r.tsMs));
      const date = [updated, r.createdDay, saved?.last || ''].sort().at(-1);
      daily[date] = { [model]: [remaining, 0, 0] };
    } else {
      continue;
    }

    entries.push({
      key: `${DB_PREFIX}${r.id}`,
      estimated: true,
      inheritedTurns,
      timing: totalTurns ? 'turns' : 'updated',
      source: 'codex',
      sessionId: r.id,
      rootId: `codex:${r.id}`,
      title: r.title || r.id.slice(0, 8),
      reasoningEffort: r.effort || '',
      daily,
      hourly,
      recentEvents,
    });
  }

  // A fork can carry the same turn IDs as its parent. Flag overlap, never subtract
  // an unknown token amount from an independently recorded thread total.
  const first = new Map(), shared = new Set();
  for (const entry of entries) {
    for (const [turn] of turnHistoryMap.get(entry.sessionId)?.turns || []) {
      const owner = first.get(turn);
      if (!owner) first.set(turn, entry.sessionId);
      else if (owner !== entry.sessionId) { shared.add(owner); shared.add(entry.sessionId); }
    }
  }
  for (const entry of entries) if (shared.has(entry.sessionId)) entry.sharedTurns = true;
  return { entries, cacheDirty, detected: codexDirs.length ? ['codex'] : [], warnings: [...warnings] };
}
