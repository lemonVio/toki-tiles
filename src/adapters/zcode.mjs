import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getSqliteFingerprint, sameSqliteFingerprint } from '../core/cache.mjs';
import { normalizeEpochMs, recordEventToBuckets, toSafeInt } from '../core/utils.mjs';

function readUsage(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const columns = new Set(db.prepare('PRAGMA table_info(model_usage)').all().map(c => c.name));
    if (!['id','session_id','model_id','input_tokens','output_tokens'].every(k => columns.has(k)) ||
        !columns.has('started_at') && !columns.has('completed_at')) throw Error('Unsupported ZCode schema');
    const fields = ['id','session_id','model_id','started_at','completed_at','input_tokens','output_tokens',
      'cache_read_input_tokens','cache_creation_input_tokens','provider_total_tokens','computed_total_tokens'];
    // turn_usage and rollout files can describe the same calls. Read one ledger only.
    const rows = db.prepare('SELECT ' + fields.filter(k => columns.has(k)).join(',') + ' FROM model_usage');
    const seen = new Set(), events = [];
    let skipped = false;
    for (const r of rows.iterate()) {
      const input = toSafeInt(r.input_tokens), output = toSafeInt(r.output_tokens);
      const total = toSafeInt(r.provider_total_tokens) || toSafeInt(r.computed_total_tokens) || input + output;
      if (!total || seen.has(r.id)) continue;
      const ms = normalizeEpochMs(r.completed_at) || normalizeEpochMs(r.started_at);
      if (!r.id || !r.session_id || !ms || ms > 8.64e15 || total < output) { skipped = true; continue; }
      seen.add(r.id);
      // ZCode's total already covers reasoning and cached input.
      const cached = Math.min(total - output, toSafeInt(r.cache_read_input_tokens) + toSafeInt(r.cache_creation_input_tokens));
      events.push([r.session_id, ms, r.model_id || 'unknown', total - output - cached, cached, output]);
    }
    return { events, skipped };
  } finally { db.close(); }
}

export function collectZCode({ cache, recentCutoffMs, overrides = {} }) {
  const file = overrides.zcodeDb ?? path.join(overrides.homeDir || os.homedir(), '.zcode', 'cli', 'db', 'db.sqlite');
  const key = 'zcode:db:' + file;
  const result = { entries: [], detected: [], warnings: [], cacheDirty: false };
  if (!file || !fs.existsSync(file)) {
    result.cacheDirty = Object.hasOwn(cache.files, key);
    delete cache.files[key];
    return result;
  }
  result.detected.push('zcode');
  try {
    const fp = getSqliteFingerprint(file);
    let record = cache.files[key];
    if (!record || !sameSqliteFingerprint(record.fp, fp)) {
      record = cache.files[key] = { fp, ...readUsage(file) };
      result.cacheDirty = true;
    }
    if (record.skipped) result.warnings.push('zcode:incomplete');
    const sessions = new Map();
    for (const [id, ...event] of record.events) {
      if (!sessions.has(id)) sessions.set(id, {
        key, source: 'zcode', sessionId: id, rootId: 'zcode:' + id,
        title: 'ZCode · ' + String(id).replace(/^sess_/, '').slice(0, 8), daily: {}, hourly: {}, recentEvents: [],
      });
      const e = sessions.get(id);
      recordEventToBuckets(e.daily, e.recentEvents, recentCutoffMs, ...event, e.hourly);
    }
    result.entries = [...sessions.values()];
  } catch { result.warnings.push('zcode:database'); }
  return result;
}
