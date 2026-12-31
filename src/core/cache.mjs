import { normalizeInk, usesThemeInk } from './signature-ink.mjs';
import { validMetrics } from './display-metrics.mjs';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { classifyPool, VALID_SOURCES } from './utils.mjs';

export const DEFAULT_PREFS = Object.freeze({
  locale: 'en',
  viewMode: 'daily',
  range: 'rolling52w',
  source: 'all',
  colorScheme: 'auto',
  themePreset: 'celadon',
  customBg: '',
  customAccent: '',
  savedBg: '',
  savedAccent: '',
  signatureInk: Object.freeze(normalizeInk()),
});

const VALID_LOCALES = new Set(['en', 'zh-CN']);
const VALID_VIEWS = new Set(['daily', 'weekly', 'total']);
const VALID_SCHEMES = new Set(['auto', 'dark', 'light']);
const VALID_PRESETS = new Set(['glacier', 'celadon', 'moss', 'violet', 'sakura']);
const LEGACY_PRESETS = { amber: 'celadon', github: 'moss', tokyo: 'violet', mono: 'glacier', silver: 'glacier', solarized: 'glacier' };
const YEAR_RE = /^\d{4}$/;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

export function resolveDataDir(argv = process.argv.slice(2)) {
  for (const arg of argv) {
    if (arg.startsWith('--data-dir=')) {
      const val = arg.slice('--data-dir='.length).trim();
      if (val && !val.includes('${PLUGIN_DATA}')) {
        return path.resolve(val);
      }
    }
  }
  const envToki = process.env.TOKI_TILES_DATA_DIR?.trim();
  if (envToki) return path.resolve(envToki);

  const envPlugin = process.env.PLUGIN_DATA?.trim();
  if (envPlugin && !envPlugin.includes('${PLUGIN_DATA}')) {
    return path.resolve(envPlugin);
  }
  return path.join(os.homedir(), '.toki-tiles');
}

export function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function writeJsonAtomic(filePath, data) {
  writeTextAtomic(filePath, JSON.stringify(data));
}

export function writeTextAtomic(filePath, text) {
  ensureDir(path.dirname(filePath));
  const tmpPath = filePath + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmpPath, text, { flag:'wx', mode:0o600 });
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    if (err.code !== 'EEXIST') {
      try { fs.unlinkSync(tmpPath); } catch { /* no temporary file */ }
    }
    throw err;
  }
}

function scopedInks(input, legacy) {
  if (!input || typeof input !== 'object') {
    // An absent map tells the UI to migrate a non-default global ink.
    return legacy.mode === 'solid' && legacy.start === '#ffffff' && usesThemeInk(legacy) ? {} : undefined;
  }
  const inks = {};
  for (const theme of [...VALID_PRESETS, 'custom']) {
    for (const scheme of ['dark', 'light']) {
      const key = theme + '-' + scheme;
      if (Object.hasOwn(input, key)) inks[key] = normalizeInk(input[key]);
    }
  }
  return inks;
}

export function sanitizePrefs(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const rangeVal =
    typeof input.range === 'string' && (input.range === 'rolling52w' || input.range === 'all' || YEAR_RE.test(input.range))
      ? input.range
      : DEFAULT_PREFS.range;

  const normalizeHex = (v) => (typeof v === 'string' && HEX_COLOR_RE.test(v.trim()) ? v.trim().toLowerCase() : '');
  const legacyInk = normalizeInk(input.signatureInk);
  const signatureInks = scopedInks(input.signatureInks, legacyInk);
  const mappedPreset = LEGACY_PRESETS[input.themePreset] || input.themePreset;

  return {
    ...(validMetrics(input.metrics) ? {metrics:[...input.metrics]} : {}),
    locale: VALID_LOCALES.has(input.locale) ? input.locale : DEFAULT_PREFS.locale,
    viewMode: VALID_VIEWS.has(input.viewMode) ? input.viewMode : DEFAULT_PREFS.viewMode,
    range: rangeVal,
    source: VALID_SOURCES.has(input.source) ? input.source : DEFAULT_PREFS.source,
    colorScheme: VALID_SCHEMES.has(input.colorScheme) ? input.colorScheme : DEFAULT_PREFS.colorScheme,
    themePreset: VALID_PRESETS.has(mappedPreset) ? mappedPreset : DEFAULT_PREFS.themePreset,
    signatureInk: legacyInk,
    ...(signatureInks && { signatureInks }),
    customBg: normalizeHex(input.customBg),
    customAccent: normalizeHex(input.customAccent),
    savedBg: normalizeHex(input.savedBg) || normalizeHex(input.customBg),
    savedAccent: normalizeHex(input.savedAccent) || normalizeHex(input.customAccent),
  };
}

export function loadPrefs(dataDir) {
  const filePath = path.join(dataDir, 'prefs.json');
  const parsed = readJsonSafe(filePath);
  return sanitizePrefs(parsed);
}

export function savePrefs(dataDir, patch) {
  const current = loadPrefs(dataDir);
  const next = sanitizePrefs({ ...current, ...(patch && typeof patch === 'object' ? patch : {}) });
  try {
    writeJsonAtomic(path.join(dataDir, 'prefs.json'), next);
  } catch (err) {
    console.error('[toki-tiles] failed to write prefs.json:', err?.message || err);
  }
  return next;
}

export function getLocalTzSignature() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    return `${tz}|${new Date().getTimezoneOffset()}`;
  } catch {
    return `offset|${new Date().getTimezoneOffset()}`;
  }
}

export function getSqliteFingerprint(dbPath) {
  let dbStat;
  try {
    dbStat = fs.statSync(dbPath);
  } catch {
    return null;
  }
  let walMtime = 0;
  let walSize = 0;
  try {
    const ws = fs.statSync(`${dbPath}-wal`);
    walMtime = ws.mtimeMs;
    walSize = ws.size;
  } catch {
    // WAL file optional
  }
  return {
    mtimeMs: dbStat.mtimeMs,
    size: dbStat.size,
    walMtime,
    walSize,
  };
}

export function sameSqliteFingerprint(prev, fp) {
  if (!prev || !fp) return false;
  return (
    prev.mtimeMs === fp.mtimeMs &&
    prev.size === fp.size &&
    prev.walMtime === fp.walMtime &&
    prev.walSize === fp.walSize
  );
}

export function pruneStaleRecentEvents(entry, recentCutoffMs) {
  if (!Array.isArray(entry?.recentEvents) || entry.recentEvents.length === 0) return false;
  const filtered = entry.recentEvents.filter((ev) => ev.ts >= recentCutoffMs);
  if (filtered.length !== entry.recentEvents.length) {
    entry.recentEvents = filtered;
    return true;
  }
  return false;
}

export function loadTraceCache(dataDir) {
  const filePath = path.join(dataDir, 'toki-cache.v3.json');
  const tzSig = getLocalTzSignature();
  const parsed = readJsonSafe(filePath);
  if (!parsed || parsed.version !== 3 || ![2,3].includes(parsed.familySchema) || parsed.tzSig !== tzSig ||
      typeof parsed.files !== 'object' || !parsed.files || Array.isArray(parsed.files)) {
    return { version: 3, familySchema: 3, tzSig, files: {} };
  }
  if (parsed.familySchema === 2) {
    // Only precomputed hourly buckets store family IDs. Preserve unrelated
    // indexes, especially compressed sessions that are costly to replay.
    const added = new Set(['nemotron','phi','nova','granite','jamba','sonar','yi','ling']);
    const changed = rec => rec?.hourly && Object.values(rec.daily || {}).some(day =>
      Object.keys(day || {}).some(model => added.has(classifyPool(model))));
    for (const [key,rec] of Object.entries(parsed.files)) {
      if (changed(rec) || (Array.isArray(rec?.records) && rec.records.some(changed))) delete parsed.files[key];
    }
    parsed.familySchema = 3;
  }
  return parsed;
}

export function saveTraceCache(dataDir, cache) {
  try {
    writeJsonAtomic(path.join(dataDir, 'toki-cache.v3.json'), cache);
  } catch (err) {
    console.error('[toki-tiles] failed to write toki-cache.v3.json:', err?.message || err);
  }
}
