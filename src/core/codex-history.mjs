import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { writeJsonAtomic } from './cache.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');

function measuredTotal(daily) {
  if (!daily || typeof daily !== 'object' || Array.isArray(daily)) throw Error('Invalid daily usage');
  let total = 0;
  for (const [day, models] of Object.entries(daily)) {
    const date = new Date(day + 'T00:00:00Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(+date) ||
        date.toISOString().slice(0,10) !== day) throw Error('Invalid day');
    if (!models || typeof models !== 'object' || Array.isArray(models)) throw Error('Invalid models');
    for (const tuple of Object.values(models)) {
      if (!Array.isArray(tuple) || tuple.length !== 3 ||
          !tuple.every(n => Number.isSafeInteger(n) && n >= 0)) throw Error('Invalid usage');
      total += tuple[0] + tuple[1] + tuple[2];
      if (!Number.isSafeInteger(total)) throw Error('Invalid total');
    }
  }
  return total;
}

// Only measured daily buckets enter this file. Never persist titles or database estimates.
export function reconcileHistory({ overrides, dirs, entries, excluded, rows, warnings, owners, resume }) {
  const { codexHistoryDir, skipCacheWrite } = overrides;
  const restored = new Map();
  if (!codexHistoryDir || !dirs.length || process.env.TOKI_TILES_CODEX_HISTORY === '0') return restored;
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const saved = new Map(), archives = new Map(), dirty = new Set();
    const blocked = new Set([...excluded].map(digest));
    const read = roots => {
      const scope = digest(JSON.stringify([zone, roots.map(d => path.resolve(d)).sort()]));
      const file = path.join(codexHistoryDir, 'codex-history.v1.' + scope + '.json');
      const records = new Map();
      if (fs.existsSync(file)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('Invalid archive');
          for (const [key, daily] of Object.entries(parsed)) {
            // One damaged session must not hide later valid ones. A warning
            // also prevents overwriting the original during this scan.
            try {
              if (!/^[a-f0-9]{64}$/.test(key)) throw Error('Invalid session key');
              const total = measuredTotal(daily);
              if (blocked.has(key)) { dirty.add(file); continue; }
              records.set(key, daily);
              if (total > measuredTotal(saved.get(key) || {})) saved.set(key, daily);
            } catch { warnings.add('codex:history-read'); }
          }
        } catch { warnings.add('codex:history-read'); }
      }
      archives.set(file, records);
      return file;
    };
    // Legacy combined snapshots have no owner information. Read only for the exact set.
    if (dirs.length > 1) read(dirs);
    const files = new Map(dirs.map(dir => [dir, read([dir])]));
    const live = new Set();
    for (const e of entries) {
      const key = digest(e.sessionId);
      live.add(key);
      const prior = saved.get(key);
      const total = measuredTotal(e.daily);
      if (prior && (total < measuredTotal(prior) || Object.keys(prior).some(day => !e.daily[day]))) {
        // Rebase on measured cumulative counters, not the date of the first surviving row.
        Object.assign(e, resume(e.sessionId, prior));
      }
      const file = files.get(owners?.get(e.sessionId)?.dir || dirs[0]);
      const records = archives.get(file);
      if (total && JSON.stringify(records.get(key)) !== JSON.stringify(e.daily)) {
        records.set(key, e.daily);
        dirty.add(file);
      }
    }
    const byHash = new Map(rows.map(row => [digest(row.id), row]));
    const additions = [];
    for (const [key, daily] of saved) {
      if (live.has(key)) continue;
      if (!/^[a-f0-9]{64}$/.test(key)) throw Error('Invalid session key');
      const total = measuredTotal(daily);
      const row = byHash.get(key);
      const id = row?.id || 'saved-' + key;
      if (row) restored.set(id, { total, last: Object.keys(daily).sort().at(-1) });
      additions.push({
        key: 'codex:saved:' + key, source: 'codex', sessionId: id, rootId: 'codex:' + id,
        title: row?.title || 'Saved Codex session', reasoningEffort: row?.effort || '',
        daily, hourly: {}, recentEvents: [],
      });
    }
    for (const entry of additions) entries.push(entry);
    if (!skipCacheWrite && !warnings.size) for (const file of dirty) {
      try { writeJsonAtomic(file, Object.fromEntries(archives.get(file))); }
      catch { warnings.add('codex:history-write'); }
    }
  } catch {
    warnings.add('codex:history-read');
    restored.clear();
  }
  return restored;
}
