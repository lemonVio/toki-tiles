import { collectAntigravity } from './antigravity.mjs';
import { collectCodex } from './codex.mjs';
import { collectGrok } from './grok.mjs';
import { collectDsh } from './dsh.mjs';
import { collectClaudeCode } from './claude-code.mjs';
import { collectMimocode } from './mimocode.mjs';
import { collectCliSessions } from './cli-sessions.mjs';
import { collectZCode } from './zcode.mjs';
import { collectVSCode } from './vscode.mjs';
import { collectUsageCsv } from './usage-csv.mjs';

export const ADAPTERS = [
  { id: 'vscode', collect: collectVSCode },
  { id: 'zcode', collect: collectZCode },
  { id: 'csv', collect: collectUsageCsv },
  { id: 'cli-sessions', collect: collectCliSessions },
  { id: 'antigravity', collect: collectAntigravity },
  { id: 'codex', collect: collectCodex },
  { id: 'grok', collect: collectGrok },
  { id: 'dsh', collect: collectDsh },
  { id: 'claude-code', collect: collectClaudeCode },
  { id: 'mimocode', collect: collectMimocode },
];

export async function collectAllEntries({ cache, recentCutoffMs, nowMs, overrides = {} }) {
  const results = await Promise.all(
    ADAPTERS.map(async (a) => {
      try {
        return await a.collect({ cache, recentCutoffMs, nowMs, overrides });
      } catch {
        return { entries: [], warnings: [a.id + ':unavailable'] };
      }
    })
  );

  let cacheDirty = false;
  const rawEntries = [];
  for (const res of results) {
    if (res?.cacheDirty) cacheDirty = true;
    if (Array.isArray(res?.entries)) {
      for (const e of res.entries) rawEntries.push(e);
    }
  }

  // Deduplicate imported Claude Code sessions (e.g. from mimocode external_import) against native Claude Code files
  const nativeClaudeUuids = new Set();
  for (const e of rawEntries) {
    if (e.source === 'claude-code' && e.key.startsWith('claude-code:') && e.externalUuid) {
      nativeClaudeUuids.add(e.externalUuid);
    }
  }

  const deduped = rawEntries.filter((e) => {
    if (e.source === 'claude-code' && !e.key.startsWith('claude-code:') && e.externalUuid) {
      if (nativeClaudeUuids.has(e.externalUuid)) return false;
      nativeClaudeUuids.add(e.externalUuid);
    }
    return true;
  });

  return { entries: deduped, cacheDirty, detected: results.flatMap(r => r.detected || []),
    warnings: results.flatMap(r => r.warnings || []) };
}
