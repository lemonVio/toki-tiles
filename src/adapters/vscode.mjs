import fs from 'node:fs';
import { logLines } from '../core/log-lines.mjs';
import os from 'node:os';
import path from 'node:path';
import { normalizeEpochMs, recordEventToBuckets } from '../core/utils.mjs';

// VS Code stores either a snapshot or an append-only sequence of edits.
// Replay only request fields needed for usage. Never follow arbitrary patch paths.
function readSession(file) {
  let requests = [], id = path.parse(file).name, malformed = false;
  for (const line of file.endsWith('.jsonl') ? logLines(file) : [fs.readFileSync(file,'utf8')]) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      const { kind, k = [], v, i } = row;
      if (kind === 0 || kind == null) {
        const doc = kind === 0 ? v : row;
        if (typeof doc.sessionId === 'string' && doc.sessionId) id = doc.sessionId;
        requests = Array.isArray(doc.requests) ? doc.requests : [];
      } else if (k[0] === 'requests') {
        const [, index, field, group, key] = k;
        if (k.length === 1) {
          if (kind === 2) requests = requests.slice(0, i ?? requests.length).concat(v ?? []);
          if (kind === 1) requests = Array.isArray(v) ? v : [];
        } else if (kind === 1 && Number.isInteger(index) && index >= 0 && index < requests.length) {
          const q = requests[index];
          if (k.length === 2) requests[index] = v;
          else if (k.length === 3 && ['result','modelId','timestamp','requestId'].includes(field)) q[field] = v;
          else if (field === 'result' && ['metadata','usage'].includes(group)) {
            q.result ??= {};
            if (k.length === 4) q.result[group] = v;
            else if (k.length === 5 && ['promptTokens','completionTokens','outputTokens','resolvedModel'].includes(key)) {
              (q.result[group] ??= {})[key] = v;
            }
          }
        }
      }
    } catch { malformed = true; }
  }
  const events = [];
  for (const [index, q] of requests.entries()) {
    const ms = normalizeEpochMs(q?.timestamp);
    if (!ms || ms > 8.64e15 || !q?.result) continue;
    const { usage, metadata } = q.result;
    const pair = [[usage?.promptTokens, usage?.completionTokens], [metadata?.promptTokens, metadata?.outputTokens]]
      .find(p => p.every(n => Number.isSafeInteger(n) && n >= 0) && p[0] + p[1] > 0);
    if (!pair) continue;
    const model = [metadata?.resolvedModel, q.modelId].find(m => typeof m === 'string' && m)?.replace(/^copilot\//, '');
    events.push([typeof q.requestId === 'string' && q.requestId || index, ms,
      model && model !== 'auto' ? model : 'unknown', pair[0], 0, pair[1]]);
  }
  return { id, events, malformed };
}

export function collectVSCode({ cache, recentCutoffMs, overrides = {} }) {
  const home = overrides.homeDir || os.homedir();
  const env = overrides.env ?? (overrides.homeDir ? {} : process.env);
  const config = process.platform === 'win32' ? env.APPDATA || path.join(home,'AppData','Roaming')
    : process.platform === 'darwin' ? path.join(home,'Library','Application Support')
    : env.XDG_CONFIG_HOME || path.join(home,'.config');
  const root = overrides.vscodeUserDir ?? path.join(config,'Code','User');
  const warnings = new Set(), seen = new Set(), sessions = new Map();
  let cacheDirty = false;
  function list(dir) {
    try { return fs.readdirSync(dir, { withFileTypes: true }); }
    catch (err) { if (err.code !== 'ENOENT') warnings.add('vscode:directory'); return []; }
  }
  const storage = path.join(root,'workspaceStorage');
  const dirs = list(storage).filter(d => d.isDirectory()).map(d => path.join(storage,d.name,'chatSessions'));
  dirs.push(path.join(root,'globalStorage','emptyWindowChatSessions'));
  for (const dir of dirs) for (const item of list(dir)) {
    if (!item.isFile() || !/\.jsonl?$/.test(item.name)) continue;
    const file = path.join(dir,item.name), key = 'vscode:' + file;
    seen.add(key);
    try {
      const { mtimeMs, size } = fs.statSync(file);
      let rec = cache.files[key];
      if (!rec || rec.mtimeMs !== mtimeMs || rec.size !== size) {
        rec = cache.files[key] = { ...readSession(file), size, mtimeMs };
        cacheDirty = true;
      }
      if (rec.malformed) warnings.add('vscode:file');
      if (!sessions.has(rec.id)) sessions.set(rec.id, new Map());
      const requests = sessions.get(rec.id);
      for (const [id,...event] of rec.events) {
        if (!(requests.get(id)?.mtimeMs > mtimeMs)) requests.set(id, { mtimeMs, event });
      }
    } catch { warnings.add('vscode:file'); }
  }
  for (const key of Object.keys(cache.files)) {
    if (key.startsWith('vscode:') && !seen.has(key)) { delete cache.files[key]; cacheDirty = true; }
  }
  const entries = [];
  for (const [sessionId, requests] of sessions) {
    if (!requests.size) continue;
    const daily = {}, hourly = {}, recentEvents = [], key = 'vscode:' + sessionId;
    for (const { event } of requests.values()) recordEventToBuckets(daily, recentEvents, recentCutoffMs, ...event, hourly);
    entries.push({ key, rootId:key, source:'vscode', sessionId, title:sessionId.slice(0,8), daily, hourly, recentEvents });
  }
  return { entries, detected:seen.size ? ['vscode'] : [], warnings:[...warnings], cacheDirty };
}
