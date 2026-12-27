import fs from 'node:fs';
import { logLines } from '../core/log-lines.mjs';
import os from 'node:os';
import path from 'node:path';
import { cleanPromptTitle, recordEventToBuckets, toSafeInt } from '../core/utils.mjs';

const PREFIX = 'claude-code:';

function children(dir) {
  try { return fs.readdirSync(dir,{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>path.join(dir,d.name)); }
  catch { return []; }
}

function desktopProjects(appDir) {
  // Follow only the known account / workspace / session structure, never
  // arbitrary uploaded folders, browser profiles, audit logs or VM images.
  const dirs = [];
  for (const name of ['local-agent-mode-sessions','claude-code-sessions']) {
    const spaces = children(path.join(appDir,name)).flatMap(children);
    for (const session of spaces.flatMap(children)) {
      if (!/^(?:local_[\w-]+|[a-f0-9]{8})$/i.test(path.basename(session))) continue;
      dirs.push(path.join(session,'.claude','projects'));
    }
  }
  return dirs;
}

function discoverClaudeProjectsDirs({ homeDir = os.homedir(), env = process.env, extraClaudeDirs = [], claudeDesktopDirs = [] }) {
  const local = env.LOCALAPPDATA || path.join(homeDir,'AppData','Local');
  const config = process.platform === 'win32' ? env.APPDATA || path.join(homeDir,'AppData','Roaming')
    : process.platform === 'darwin' ? path.join(homeDir,'Library','Application Support')
    : env.XDG_CONFIG_HOME || path.join(homeDir,'.config');
  const appDirs = [...claudeDesktopDirs,path.join(config,'Claude')];
  if (process.platform === 'win32') {
    appDirs.push(path.join(local,'Claude'));
    for (const pkg of children(path.join(local,'Packages'))) {
      if (/^Claude_/i.test(path.basename(pkg))) appDirs.push(path.join(pkg,'LocalCache','Roaming','Claude'));
    }
  }
  return [...new Set([
    ...extraClaudeDirs,
    ...appDirs.flatMap(desktopProjects),
    env.CLAUDE_CONFIG_DIR && path.resolve(env.CLAUDE_CONFIG_DIR, 'projects'),
    path.join(homeDir, '.claude', 'projects'),
    path.join(env.XDG_CONFIG_HOME || path.join(homeDir, '.config'), 'claude', 'projects'),
  ].filter(Boolean))];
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

function extractClaudeUserText(obj) {
  if (obj.type !== 'user') return '';
  const content = obj.message?.content;
  if (typeof content === 'string') return cleanPromptTitle(content);
  if (Array.isArray(content)) {
    for (const part of content) {
      if (part?.type === 'text' && typeof part.text === 'string') {
        const cleaned = cleanPromptTitle(part.text);
        if (cleaned) return cleaned;
      }
    }
  }
  return '';
}

function stableId(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function parseClaudeCodeFile(filePath) {
  let malformed = false;
  const byReq = new Map();
  let sessionId = path.basename(filePath, '.jsonl');
  let title = '';
  let firstPrompt = '';
  let anonIdx = 0;

  for (const line of logLines(filePath)) {
    if (!line || !line.trim()) continue;
    let obj;
    try {
      obj = JSON.parse(line);
      if (!obj || typeof obj !== 'object') { malformed = true; continue; }
    } catch {
      malformed = true;
      continue;
    }

    if (typeof obj.sessionId === 'string' && obj.sessionId.trim()) {
      sessionId = obj.sessionId.trim();
    }
    if (obj.type === 'summary' && typeof obj.summary === 'string') {
      const s = cleanPromptTitle(obj.summary);
      if (s) title = s;
    }
    if (!firstPrompt) {
      const p = extractClaudeUserText(obj);
      if (p) firstPrompt = p;
    }

    const msg = obj.message;
    const u = msg?.usage || obj.usage;
    if (obj.type !== 'assistant' || !u) continue;

    const inTok = toSafeInt(u.input_tokens);
    const crRead = toSafeInt(u.cache_read_input_tokens);
    const crWrite = toSafeInt(u.cache_creation_input_tokens);
    const outTok = toSafeInt(u.output_tokens);
    const crTok = crRead + crWrite;
    const score = inTok + crTok + outTok;
    if (score === 0) continue;

    const ms = Date.parse(obj.timestamp || '');
    if (!Number.isFinite(ms)) continue;

    const model = (typeof msg?.model === 'string' && msg.model.trim()) || 'unknown';
    const request = stableId(obj.requestId);
    const message = stableId(msg?.id);
    const uuid = stableId(obj.uuid);
    const dedupKey = request || message || uuid
      ? JSON.stringify([request, message, uuid]) : `anon_${anonIdx++}`;
    const prev = byReq.get(dedupKey);
    if (!prev || score >= prev.score) {
      byReq.set(dedupKey, { request, message, uuid, ms, model, inTok, crTok, outTok, score });
    }
  }

  return {
    sessionId,
    title: title || firstPrompt || sessionId.slice(0, 8),
    requestSchema: 2,
    requests: [...byReq.values()],
    malformed,
  };
}

export async function collectClaudeCode({ cache, recentCutoffMs, overrides = {} } = {}) {
  if (overrides.claudeProjectsDirs === false) {
    return { entries: [], cacheDirty: false };
  }
  const projectDirs = Array.isArray(overrides.claudeProjectsDirs)
    ? overrides.claudeProjectsDirs
    : discoverClaudeProjectsDirs({ ...overrides, env: overrides.env ?? (overrides.homeDir ? {} : process.env) });

  const files = [];
  for (const d of projectDirs) walkJsonlFiles(d, files);

  const seenKeys = new Set();
  const warnings = new Set();
  let cacheDirty = false;

  for (const filePath of files) {
    const key = `${PREFIX}${filePath}`;
    seenKeys.add(key);
    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch {
      seenKeys.delete(key);
      warnings.add('claude-code:file');
      continue;
    }

    const prev = cache.files[key];
    if (prev?.requestSchema === 2 && Array.isArray(prev.requests) &&
        prev.mtimeMs === stat.mtimeMs && prev.size === stat.size && prev.ctimeMs === stat.ctimeMs) continue;
    try {
      cache.files[key] = { mtimeMs: stat.mtimeMs, size: stat.size, ctimeMs: stat.ctimeMs, ...parseClaudeCodeFile(filePath) };
      cacheDirty = true;
    } catch {
      seenKeys.delete(key);
      warnings.add('claude-code:file');
    }
  }

  for (const key of Object.keys(cache.files)) {
    if (key.startsWith(PREFIX) && !seenKeys.has(key)) {
      delete cache.files[key];
      cacheDirty = true;
    }
  }

  // One request can be mirrored across project directories or subagent logs.
  const sessions = new Map();
  for (const key of seenKeys) {
    const rec = cache.files[key];
    if (rec?.malformed) warnings.add('claude-code:file');
    if (!rec?.requests?.length) continue;
    const { sessionId, title } = rec;
    if (!sessions.has(sessionId)) sessions.set(sessionId, { key, title, events: [] });
    const { events } = sessions.get(sessionId);
    for (const ev of rec.requests) events.push(ev);
  }

  const entries = [];
  for (const [sessionId, { key, title, events }] of sessions) {
    const daily = {}, hourly = {}, recentEvents = [];
    // Index stronger IDs first so a partial mirror can precede the original.
    // A reused message ID must never collapse two distinct request IDs.
    const messages = new Map(), uuids = new Map(), requests = new Map();
    const link = (map, id, value) => {
      if (id && value) map.set(id, map.has(id) && map.get(id) !== value ? null : value);
    };
    for (const ev of events) link(messages, ev.message, ev.request);
    const identity = ev => {
      const req = ev.request || messages.get(ev.message);
      return req ? 'r:' + req : ev.message ? 'm:' + ev.message : null;
    };
    for (const ev of events) link(uuids, ev.uuid, identity(ev));
    for (const ev of events) {
      const id = identity(ev) || (ev.uuid ? uuids.get(ev.uuid) || 'u:' + ev.uuid : ev);
      const prev = requests.get(id);
      if (!prev || ev.score > prev.score || (ev.score === prev.score && ev.ms < prev.ms)) requests.set(id, ev);
    }
    for (const ev of requests.values()) {
      recordEventToBuckets(daily, recentEvents, recentCutoffMs, ev.ms, ev.model, ev.inTok, ev.crTok, ev.outTok, hourly);
    }
    entries.push({ key, title, source: 'claude-code', sessionId, rootId: 'cc:' + sessionId,
      externalUuid: sessionId, daily, hourly, recentEvents });
  }

  return { entries, cacheDirty, detected: files.length ? ['claude-code'] : [], warnings: [...warnings] };
}
