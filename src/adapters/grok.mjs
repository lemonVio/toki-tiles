import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pruneStaleRecentEvents } from '../core/cache.mjs';
import { cleanPromptTitle, recordEventToBuckets, toSafeInt } from '../core/utils.mjs';

const PREFIX = 'grok:';

function discoverGrokUsageFiles(sessionsDir) {
  const results = [];
  if (!fs.existsSync(sessionsDir)) return results;

  let workspaces;
  try {
    workspaces = fs.readdirSync(sessionsDir, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const ws of workspaces) {
    if (!ws.isDirectory()) continue;
    const wsPath = path.join(sessionsDir, ws.name);
    let sessions;
    try {
      sessions = fs.readdirSync(wsPath, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const sess of sessions) {
      if (!sess.isDirectory()) continue;
      const sessDir = path.join(wsPath, sess.name);
      const usagePath = path.join(sessDir, 'usage.json');
      if (fs.existsSync(usagePath)) {
        results.push({
          sessionId: sess.name,
          usagePath,
          summaryPath: path.join(sessDir, 'summary.json'),
        });
      }
    }
  }
  return results;
}

function readSummaryMeta(summaryPath) {
  if (!fs.existsSync(summaryPath)) return { title: '', model: '' };
  try {
    const s = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
    return {
      title: cleanPromptTitle(s.session_summary || s.title || ''),
      model: typeof s.current_model_id === 'string' ? s.current_model_id.trim() : '',
    };
  } catch {
    return { title: '', model: '' };
  }
}

function parseUsageJson(item, recentCutoffMs) {
  const u = JSON.parse(fs.readFileSync(item.usagePath, 'utf8'));
  const summary = readSummaryMeta(item.summaryPath);
  const daily = {};
  const hourly = {};
  const recentEvents = [];

  const session = u.session || {};
  const defaultModel =
    (typeof session.primaryModelId === 'string' && session.primaryModelId.trim()) ||
    summary.model ||
    'grok';
  const sessionUpdatedMs = Date.parse(u.updatedAt || '') || 0;

  // Grok includes cache reads in input. A declared total also bounds the
  // split when a client version changes its cache-write convention.
  const fallback = {};
  let accounted = 0;
  function record(usage, model, ended, limit = Infinity) {
    const ms = ended || sessionUpdatedMs;
    if (!ms) return;
    const writes = toSafeInt(usage.cacheCreationTokens);
    const output = toSafeInt(usage.outputTokens);
    const total = Math.min(limit, toSafeInt(usage.totalTokens) || toSafeInt(usage.inputTokens) + writes + output);
    if (!total) return;
    const out = Math.min(total, output);
    const cached = Math.min(total - out, toSafeInt(usage.cachedReadTokens) + writes);
    recordEventToBuckets(ended ? daily : fallback, ended ? recentEvents : [], recentCutoffMs, ms,
      model, total - out - cached, cached, out, ended ? hourly : null);
    accounted += total;
  }
  for (const tr of Array.isArray(u.turns) ? u.turns : []) {
    if (!tr) continue;
    const model = (typeof tr.modelId === 'string' && tr.modelId.trim()) || defaultModel;
    record(tr, model, Date.parse(tr.endedAt || ''));
  }
  const total = toSafeInt(session.totalTokens);
  if (!accounted && sessionUpdatedMs) {
    for (const [model, usage] of Object.entries(session.modelUsage || {})) {
      if (usage) record(usage, model || defaultModel, 0, total ? total - accounted : Infinity);
    }
    if (!accounted) record(session, defaultModel, 0);
  }
  if (total > accounted && sessionUpdatedMs) {
    record({totalTokens:total-accounted},defaultModel,0);
  }

  return {
    fallback,
    sessionId: u.sessionId || item.sessionId,
    title: summary.title || item.sessionId.slice(0, 8),
    daily,
    hourly,
    recentEvents,
  };
}

export async function collectGrok({ cache, recentCutoffMs, overrides = {} } = {}) {
  if (overrides.grokSessionsDir === false) {
    return { entries: [], cacheDirty: false };
  }
  const sessionsDir = overrides.grokSessionsDir
    ? path.resolve(overrides.grokSessionsDir)
    : path.join(overrides.homeDir || os.homedir(), '.grok', 'sessions');

  const files = discoverGrokUsageFiles(sessionsDir);
  const seenKeys = new Set();
  const warnings = new Set();
  let cacheDirty = false;

  for (const item of files) {
    const key = `${PREFIX}${item.usagePath}`;
    seenKeys.add(key);
    let stat;
    try {
      stat = fs.statSync(item.usagePath);
    } catch {
      warnings.add('grok:file');
      seenKeys.delete(key);
      continue;
    }

    let summaryMtime = 0;
    try {
      if (fs.existsSync(item.summaryPath)) summaryMtime = fs.statSync(item.summaryPath).mtimeMs;
    } catch {
      // Optional summary.json
    }

    const prev = cache.files[key];
    if (prev?.fallback && prev.mtimeMs === stat.mtimeMs && prev.size === stat.size && prev.summaryMtime === summaryMtime) {
      if (pruneStaleRecentEvents(prev, recentCutoffMs)) cacheDirty = true;
      continue;
    }

    try {
      const parsed = parseUsageJson(item, recentCutoffMs);
      cache.files[key] = {
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        summaryMtime,
        fallback: parsed.fallback,
        sessionId: parsed.sessionId,
        title: parsed.title,
        daily: parsed.daily,
        hourly: parsed.hourly,
        recentEvents: parsed.recentEvents,
      };
      cacheDirty = true;
    } catch {
      warnings.add('grok:file');
      seenKeys.delete(key);
    }
  }

  for (const key of Object.keys(cache.files)) {
    if (key.startsWith(PREFIX) && !seenKeys.has(key)) {
      delete cache.files[key];
      cacheDirty = true;
    }
  }

  const entries = [];
  for (const key of seenKeys) {
    const rec = cache.files[key];
    if (!rec) continue;
    const base = {
      key,
      source: 'grok',
      sessionId: rec.sessionId,
      rootId: `grok:${rec.sessionId}`,
      title: rec.title,
    };
    if (Object.keys(rec.daily).length) entries.push({
      ...base, daily: rec.daily,
      hourly: rec.hourly || {},
      recentEvents: rec.recentEvents || [],
    });
    if (Object.keys(rec.fallback).length) entries.push({
      ...base, key:key + ':updated', estimated:true, timing:'updated',
      daily:rec.fallback, hourly:{}, recentEvents:[],
    });
  }

  return { entries, cacheDirty, detected:files.length ? ['grok'] : [], warnings: [...warnings] };
}
