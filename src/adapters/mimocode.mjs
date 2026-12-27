import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getSqliteFingerprint, pruneStaleRecentEvents, sameSqliteFingerprint } from '../core/cache.mjs';
import { cleanPromptTitle, normalizeEpochMs, recordEventToBuckets, toSafeInt } from '../core/utils.mjs';

const DB_PREFIX = 'mimocode:db:';

function getDbTargets(overrides = {}) {
  if (Array.isArray(overrides.mimocodeDbs)) return overrides.mimocodeDbs;
  const home = overrides.homeDir || os.homedir();
  const env = overrides.env ?? (overrides.homeDir ? {} : process.env);
  const data = env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  return [
    { source: 'mimocode', dbPath: overrides.mimocodeDb || path.join(data, 'mimocode', 'mimocode.db') },
    { source: 'opencode', dbPath: overrides.opencodeDb || path.join(data, 'opencode', 'opencode.db') },
  ];
}

async function readSqliteSessions(dbPath, defaultSource, recentCutoffMs) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const tables = new Set(
      db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name)
    );
    if (!tables.has('session') || !tables.has('message')) {
      throw new Error('Unsupported session database');
    }

    const sessionMeta = new Map();
    for (const row of db.prepare('SELECT id, title, parent_id FROM session').all()) {
      const id = String(row.id || '');
      if (!id) continue;
      sessionMeta.set(id, {
        title: cleanPromptTitle(row.title || ''),
        parentId: row.parent_id ? String(row.parent_id) : '',
      });
    }

    const importedCc = new Map(); // session_id -> externalUuid (source_key)
    if (tables.has('external_import')) {
      for (const row of db.prepare('SELECT source, source_key, session_id FROM external_import').all()) {
        if (row.source === 'cc' && row.session_id) {
          importedCc.set(String(row.session_id), String(row.source_key || row.session_id));
        }
      }
    }

    const perSession = new Map();
    const ensureBucket = (sid) => {
      let b = perSession.get(sid);
      if (!b) {
        const extUuid = importedCc.get(sid) || '';
        const meta = sessionMeta.get(sid) || { title: '', parentId: '' };
        b = {
          sessionId: sid,
          source: extUuid ? 'claude-code' : defaultSource,
          externalUuid: extUuid || undefined,
          parentId: meta.parentId,
          title: meta.title || sid.slice(0, 8),
          daily: {},
          hourly: {},
          recentEvents: [],
        };
        perSession.set(sid, b);
      }
      return b;
    };

    for (const row of db.prepare('SELECT session_id, time_created, data FROM message').iterate()) {
      const sid = String(row.session_id || '');
      if (!sid || typeof row.data !== 'string') continue;
      let d;
      try {
        d = JSON.parse(row.data);
      } catch {
        continue;
      }
      if (d?.role !== 'assistant' || !d.tokens) continue;

      const t = d.tokens;
      const inTok = toSafeInt(t.input);
      const crRead = toSafeInt(t.cache?.read);
      const crWrite = toSafeInt(t.cache?.write);
      const outOnly = toSafeInt(t.output);
      const reas = toSafeInt(t.reasoning);
      const total = toSafeInt(t.total);

      const crTok = crRead + crWrite;
      // Avoid double-counting reasoning when total already equals input + output + cache, or vice versa
      const outTok = total > 0 && inTok + outOnly + crTok === total ? outOnly : outOnly + reas;

      if (inTok === 0 && crTok === 0 && outTok === 0) continue;

      const ms = normalizeEpochMs(d.time?.completed || d.time?.created || row.time_created);
      const model = (typeof d.modelID === 'string' && d.modelID.trim()) || defaultSource;
      const bucket = ensureBucket(sid);
      recordEventToBuckets(bucket.daily, bucket.recentEvents, recentCutoffMs, ms, model, inTok, crTok, outTok, bucket.hourly);
    }

    const resolveRoot = (sid) => {
      let curr = sid;
      const seen = new Set([curr]);
      for (let i = 0; i < 8; i++) {
        const p = sessionMeta.get(curr)?.parentId;
        if (!p || seen.has(p)) break;
        seen.add(p);
        curr = p;
      }
      return curr;
    };

    const records = [];
    for (const b of perSession.values()) {
      if (Object.keys(b.daily).length === 0) continue;
      const rootSid = b.externalUuid ? b.externalUuid : resolveRoot(b.sessionId);
      records.push({
        source: b.source,
        sessionId: b.sessionId,
        rootId: b.externalUuid ? `cc:${b.externalUuid}` : `${defaultSource}:${rootSid}`,
        externalUuid: b.externalUuid,
        title: sessionMeta.get(rootSid)?.title || b.title,
        daily: b.daily,
        hourly: b.hourly,
        recentEvents: b.recentEvents,
      });
    }
    return records;
  } finally {
    db.close();
  }
}

export async function collectMimocode({ cache, recentCutoffMs, overrides = {} } = {}) {
  if (overrides.mimocodeDbs === false) {
    return { entries: [], cacheDirty: false };
  }
  const targets = getDbTargets(overrides);
  const detected = [];
  const warnings = [];
  const seenKeys = new Set();
  const entries = [];
  let cacheDirty = false;

  for (const target of targets) {
    if (!target.dbPath || !fs.existsSync(target.dbPath)) continue;
    detected.push(target.source);
    const key = `${DB_PREFIX}${target.source}:${target.dbPath}`;
    seenKeys.add(key);

    const fp = getSqliteFingerprint(target.dbPath);
    let cached = cache.files[key];

    if (!cached || !sameSqliteFingerprint(cached.fp, fp)) {
      try {
        const records = await readSqliteSessions(target.dbPath, target.source, recentCutoffMs);
        cached = { fp, records };
        cache.files[key] = cached;
        cacheDirty = true;
      } catch {
        warnings.push(target.source + ':database');
        cached = null;
      }
    } else if (Array.isArray(cached.records)) {
      for (const r of cached.records) {
        if (pruneStaleRecentEvents(r, recentCutoffMs)) cacheDirty = true;
      }
    }

    if (cached?.records) {
      for (const r of cached.records) {
        entries.push({
          key: `${key}:${r.sessionId}`,
          source: r.source,
          sessionId: r.sessionId,
          rootId: r.rootId,
          externalUuid: r.externalUuid,
          title: r.title,
          daily: r.daily || {},
          hourly: r.hourly || {},
          recentEvents: r.recentEvents || [],
        });
      }
    }
  }

  for (const key of Object.keys(cache.files)) {
    if (key.startsWith(DB_PREFIX) && !seenKeys.has(key)) {
      delete cache.files[key];
      cacheDirty = true;
    }
  }

  return { entries, cacheDirty, detected, warnings };
}
