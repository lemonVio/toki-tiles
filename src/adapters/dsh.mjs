import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import { pruneStaleRecentEvents } from '../core/cache.mjs';
import { cleanPromptTitle, copyDailyBuckets, normalizeEpochMs, recordEventToBuckets, toSafeInt } from '../core/utils.mjs';

const PREFIX = 'dsh:';
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

function versionRank(filename) {
  if (filename === 'session.jsonl.zstd') return 0;
  const m = /^session\.v(\d+)\.jsonl\.zstd$/.exec(filename);
  return m ? Number(m[1]) : -1;
}

function discoverDshFiles(sessionsDir) {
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
      let files;
      try {
        files = fs.readdirSync(sessDir);
      } catch {
        continue;
      }

      // Pick ONLY the highest schema version in each session folder to avoid double-counting migrations
      let bestFile = null;
      let bestRank = -1;
      for (const f of files) {
        const rank = versionRank(f);
        if (rank > bestRank) {
          bestRank = rank;
          bestFile = f;
        }
      }
      if (bestFile) {
        results.push({
          sessionId: sess.name,
          filePath: path.join(sessDir, bestFile),
        });
      }
    }
  }
  return results;
}

// RFC 8878 §3.1.1. Node can return partial output for a truncated frame.
// Check framing before decoding rather than searching inside compressed data.
function frameEnd(buf, start) {
  if (start + 5 > buf.length) return 0;
  const flags = buf[start + 4];
  if (flags & 8) return 0;
  const single = !!(flags & 32);
  const dictionaryBytes = [0,1,2,4][flags & 3];
  const sizeBytes = [single ? 1 : 0,2,4,8][flags >>> 6];
  let pos = start + 5 + (single ? 0 : 1) + dictionaryBytes + sizeBytes;
  while (pos + 3 <= buf.length) {
    const header = buf.readUIntLE(pos,3);
    const kind = (header >>> 1) & 3;
    if (kind === 3) return 0;
    pos += 3 + (kind === 1 ? 1 : header >>> 3);
    if (header & 1) {
      if (flags & 4) pos += 4;
      return pos <= buf.length ? pos : 0;
    }
  }
  return 0;
}

export function forEachZstdFrame(rawBuf, onText) {
  if (!Buffer.isBuffer(rawBuf) || !rawBuf.length) return false;
  const decoder = new StringDecoder('utf8');
  let complete = true, pos = 0;
  while (pos < rawBuf.length) {
    const start = rawBuf.indexOf(ZSTD_MAGIC,pos);
    if (start < 0) return false;
    if (start !== pos) complete = false;
    const end = frameEnd(rawBuf,start);
    if (!end) {
      complete = false;
      pos = start + 4;
      continue;
    }
    pos = end;
    let bytes;
    try {
      bytes = zlib.zstdDecompressSync(rawBuf.subarray(start,end),{maxOutputLength:64*1024*1024});
    } catch {
      complete = false;
      continue;
    }
    onText(decoder.write(bytes));
  }
  const tail = decoder.end();
  if (tail) onText(tail);
  return complete && !tail;
}

export function decompressMultiFrameZstd(rawBuf) {
  const chunks = [];
  forEachZstdFrame(rawBuf, (txt) => chunks.push(txt));
  return chunks.join('');
}

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

function parseDshSessionFile(filePath, sessionId, recentCutoffMs, prev) {
  const raw = fs.readFileSync(filePath);
  // Only resume at a complete record and frame boundary. A rewritten or
  // truncated session must be replayed from scratch, even if it grew in size.
  const resume = prev?.checkpoint && raw.length > prev.size &&
    raw.subarray(prev.size,prev.size+4).equals(ZSTD_MAGIC) &&
    digest(raw.subarray(0,prev.size)) === prev.checkpoint.digest;
  const daily = resume ? copyDailyBuckets(prev.daily) : {};
  const hourly = resume ? { ...prev.hourly } : {};
  const recentEvents = resume ? prev.recentEvents.filter(e => e.ts >= recentCutoffMs) : [];
  let title = resume && prev.checkpoint.hasTitle ? prev.title : '';
  let lastModel = resume ? prev.checkpoint.lastModel : '';
  let reasoningEffort = resume ? prev.reasoningEffort : '';
  let firstUserPrompt = resume && !title && prev.checkpoint.hasPrompt ? prev.title : '';
  let pending = '';

  const processLine = (line) => {
    if (!line || !line.trim()) return;
    if (
      !line.includes('"assistant/message"') &&
      !line.includes('"session/title"') &&
      !line.includes('"model/selection"') &&
      (firstUserPrompt || !line.includes('"user/message"'))
    ) {
      return;
    }

    let o;
    try {
      o = JSON.parse(line);
    } catch {
      return;
    }

    if (o.type === 'session/title' && o.data?.title) {
      title = cleanPromptTitle(o.data.title);
    } else if (o.type === 'model/selection') {
      if (o.data?.model) lastModel = String(o.data.model).trim();
      if (typeof o.data?.reasoningEffort === 'string') {
        const ef = o.data.reasoningEffort.trim().toLowerCase();
        if (['low', 'medium', 'high', 'xhigh', 'max'].includes(ef)) reasoningEffort = ef;
      }
    } else if (!firstUserPrompt && o.type === 'user/message') {
      const parts = o.data?.message?.content;
      if (Array.isArray(parts)) {
        const textPart = parts.find((p) => p?.type === 'text' && typeof p.text === 'string');
        if (textPart) firstUserPrompt = cleanPromptTitle(textPart.text);
      } else if (typeof parts === 'string') {
        firstUserPrompt = cleanPromptTitle(parts);
      }
    } else if (o.type === 'assistant/message') {
      const u = o.data?.usage || o.usage;
      const model =
        (typeof o.data?.message?.source?.model === 'string' && o.data.message.source.model.trim()) ||
        lastModel ||
        'deepseek';
      if (model) lastModel = model;
      if (!u) return;

      const rawIn = toSafeInt(u.inputTokens ?? u.input_tokens);
      const crRead = toSafeInt(u.cacheReadTokens ?? u.cache_read_tokens);
      const crWrite = toSafeInt(u.cacheWriteTokens ?? u.cache_write_tokens);
      const outTok = toSafeInt(u.outputTokens ?? u.output_tokens);
      const total = toSafeInt(u.totalTokens ?? u.total_tokens);
      const input = total >= outTok && total > 0 ? total - outTok : rawIn + crRead + crWrite;
      const cached = Math.min(input, crRead + crWrite);
      const inTok = input - cached;

      const ms = normalizeEpochMs(o.time ?? o.timestamp);
      recordEventToBuckets(daily, recentEvents, recentCutoffMs, ms, model, inTok, cached, outTok, hourly);
    }
  };

  const complete = forEachZstdFrame(resume ? raw.subarray(prev.size) : raw, (chunk) => {
    const combined = pending + chunk;
    const lines = combined.split(/\r?\n/);
    pending = lines.pop() || '';
    for (const line of lines) processLine(line);
  });
  if (pending) processLine(pending);

  return {
    checkpoint: complete && !pending ? { digest:digest(raw), lastModel, hasTitle:!!title, hasPrompt:!!firstUserPrompt } : null,
    incomplete: !complete && raw.length > 0,
    sessionId,
    title: title || firstUserPrompt || sessionId.replace(/^session-/, '').slice(0, 8),
    reasoningEffort,
    daily,
    hourly,
    recentEvents,
  };
}

export async function collectDsh({ cache, recentCutoffMs, overrides = {} } = {}) {
  if (overrides.dshSessionsDir === false) {
    return { entries: [], cacheDirty: false };
  }
  const sessionsDir = overrides.dshSessionsDir
    ? path.resolve(overrides.dshSessionsDir)
    : path.join(overrides.homeDir || os.homedir(), '.dsh', 'sessions');

  const files = discoverDshFiles(sessionsDir);
  const seenKeys = new Set();
  const warnings = new Set();
  let cacheDirty = false;

  for (const item of files) {
    const key = `${PREFIX}${item.filePath}`;
    seenKeys.add(key);
    let stat;
    try {
      stat = fs.statSync(item.filePath);
    } catch {
      warnings.add('dsh:file');
      seenKeys.delete(key);
      continue;
    }

    const prev = cache.files[key];
    if (prev?.usageSchema === 2 && prev.mtimeMs === stat.mtimeMs && prev.size === stat.size) {
      if (pruneStaleRecentEvents(prev, recentCutoffMs)) cacheDirty = true;
      continue;
    }

    try {
      const parsed = parseDshSessionFile(item.filePath, item.sessionId, recentCutoffMs, prev);
      cache.files[key] = {
        usageSchema: 2,
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        ...parsed,
      };
      cacheDirty = true;
    } catch {
      warnings.add('dsh:file');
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
    if (rec.incomplete) warnings.add('dsh:incomplete');
    entries.push({
      key,
      source: 'dsh',
      sessionId: rec.sessionId,
      rootId: `dsh:${rec.sessionId}`,
      title: rec.title,
      reasoningEffort: rec.reasoningEffort || '',
      daily: rec.daily || {},
      hourly: rec.hourly || {},
      recentEvents: rec.recentEvents || [],
    });
  }

  return { entries, cacheDirty, detected: files.length ? ['dsh'] : [], warnings: [...warnings] };
}
