import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { classifyPool, FAMILIES } from './families.mjs';
export { classifyPool, modelVendor } from './families.mjs';
export const POOLS = Object.keys(FAMILIES);

export const DAY_MS = 24 * 60 * 60 * 1000;
export const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
export const RECENT_CUTOFF_DAYS = 8;

export const SOURCE_META = {
  zcode: { id: 'zcode', label: 'ZCode', shortLabel: 'ZCode' },
  qwen: { id: 'qwen', label: 'Qwen Code', shortLabel: 'Qwen' },
  vscode: { id: 'vscode', label: 'VS Code Chat', shortLabel: 'VS Code' },
  copilot: { id: 'copilot', label: 'Copilot CLI', shortLabel: 'Copilot' },
  cursor: { id: 'cursor', label: 'Cursor CSV', shortLabel: 'Cursor' },
  csv: { id: 'csv', label: 'Imported CSV', shortLabel: 'CSV' },
  pi: { id: 'pi', label: 'Pi', shortLabel: 'Pi' },
  openclaw: { id: 'openclaw', label: 'OpenClaw', shortLabel: 'OpenClaw' },
  'gemini-cli': { id: 'gemini-cli', label: 'Gemini CLI', shortLabel: 'Gemini' },
  antigravity: { id: 'antigravity', label: 'Antigravity', shortLabel: 'AGY' },
  codex: { id: 'codex', label: 'Codex', shortLabel: 'Codex' },
  grok: { id: 'grok', label: 'Grok', shortLabel: 'Grok' },
  dsh: { id: 'dsh', label: 'DSH', shortLabel: 'DSH' },
  'claude-code': { id: 'claude-code', label: 'Claude Code', shortLabel: 'CC' },
  mimocode: { id: 'mimocode', label: 'MiMoCode', shortLabel: 'MiMo' },
  kimi: { id: 'kimi', label: 'Kimi CLI', shortLabel: 'Kimi' },
  opencode: { id: 'opencode', label: 'OpenCode', shortLabel: 'OC' },
};

export const VALID_SOURCES = new Set(['all', ...Object.keys(SOURCE_META)]);

export function formatLocalDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalDateKey(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function getMondayOfWeek(date) {
  const dow = (date.getDay() + 6) % 7; // 0=Mon .. 6=Sun
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - dow);
}

export function toSafeInt(val) {
  const n = Number(val);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

export function emptyBreakdown() {
  return { in: 0, cr: 0, out: 0 };
}

export function emptyPoolMap(initFn) {
  const map = {};
  for (const p of POOLS) map[p] = initFn();
  return map;
}

export function countTokens(b, includeCache = true) {
  return includeCache ? b.in + b.cr + b.out : b.in + b.out;
}

export function cleanPromptTitle(text) {
  if (!text) return '';
  let s = String(text)
    .replace(/<\/?USER_REQUEST>/gi, ' ')
    .replace(/<ADDITIONAL_METADATA>[\s\S]*$/i, ' ')
    .replace(/<system[-_]reminder>[\s\S]*?<\/system[-_]reminder>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length > 56) s = s.slice(0, 55).trimEnd() + '…';
  return s;
}

export function formatCompactTokens(num) {
  const n = Math.round(Math.max(0, Number(num) || 0));
  if (n < 1000) return String(n);
  const tiers = [
    [1e12, 'T', 2],
    [1e9, 'B', 2],
    [1e6, 'M', null],
    [1e3, 'K', null],
  ];
  for (let i = tiers.length - 1; i >= 0; i--) {
    const [unit, suffix, fixed] = tiers[i];
    const scaled = n / unit;
    const digits = fixed ?? (scaled >= 99.95 ? 0 : 1);
    const val = Number(scaled.toFixed(digits));
    if (val >= 1000 && i > 0) continue;
    return `${val.toFixed(digits)}${suffix}`;
  }
  return `${(n / 1e12).toFixed(2)}T`;
}

export function shortModelName(id) {
  const s = String(id || '');
  if (!s) return '';
  return s
    .split('-')
    .filter((p) => !/^(high|medium|low|tiered)$/i.test(p))
    .map((p) => (/^\d/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(' ');
}

export function computeDynamicThresholds(nonZeroValues) {
  if (!nonZeroValues || nonZeroValues.length === 0) return [0, 0, 0];
  const sorted = [...nonZeroValues].filter((v) => v > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return [0, 0, 0];

  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  if (sorted.length < 4 || min === max) {
    return [max * 0.25, max * 0.5, max * 0.75];
  }

  const q = (p) => {
    const idx = (sorted.length - 1) * p;
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  };

  let q25 = q(0.25);
  let q50 = q(0.5);
  let q75 = q(0.75);

  if (!(q25 < q50 && q50 < q75)) {
    const span = max - min;
    q25 = min + span * 0.25;
    q50 = min + span * 0.5;
    q75 = min + span * 0.75;
  }

  return [q25, q50, q75];
}

export function levelForValue(val, thresholds) {
  if (!val || val <= 0) return 0;
  const [t1, t2, t3] = thresholds;
  if (t3 <= 0) return 4;
  if (val <= t1) return 1;
  if (val <= t2) return 2;
  if (val <= t3) return 3;
  return 4;
}

// JSON and structured cloning restore Object.prototype. Rebuild a dictionary
// for model names (including "constructor") before adding to cached buckets.
export function copyDailyBuckets(daily) {
  const copy = {};
  for (const [date, models] of Object.entries(daily)) {
    const bucket = Object.create(null);
    for (const [model, tuple] of Object.entries(models)) bucket[model] = [...tuple];
    copy[date] = bucket;
  }
  return copy;
}

export function recordEventToBuckets(daily, recentEvents, recentCutoffMs, ms, model, inTok, crTok, outTok, hourly = null) {
  if (!Number.isFinite(ms) || ms <= 0 || ms > 8.64e15) return;
  const total = inTok + crTok + outTok;
  if (!Number.isSafeInteger(total) || total <= 0) return;
  const m = typeof model === 'string' && model.trim() ? model.trim() : 'unknown';
  const dt = new Date(ms);
  const dateKey = formatLocalDate(dt);
  if (!daily[dateKey]) daily[dateKey] = Object.create(null);
  if (!daily[dateKey][m]) daily[dateKey][m] = [0, 0, 0];
  daily[dateKey][m][0] += inTok;
  daily[dateKey][m][1] += crTok;
  daily[dateKey][m][2] += outTok;

  if (hourly) {
    const hr = [dateKey, classifyPool(m), dt.getHours()].join("|");
    hourly[hr] = (hourly[hr] || 0) + total;
  }

  if (ms >= recentCutoffMs) {
    recentEvents.push({ ts: ms, model: m, in: inTok, cr: crTok, out: outTok });
  }
}

export function listInstalledSkills(homeDir = os.homedir()) {
  const roots = [
    ['Agents', '.agents', 'skills'],
    ['Antigravity', '.gemini', 'antigravity', 'builtin', 'skills'],
    ['Antigravity CLI', '.gemini', 'antigravity-cli', 'builtin', 'skills'],
    ['Antigravity', '.gemini', 'antigravity', 'skills'],
    ['Codex', '.codex', 'skills'],
    ['Codex', '.codex', 'skills', '.system'],
    ['Agents', '.agents', 'skills', '.system'],
    ['Grok', '.grok', 'bundled', 'skills'],
    ['Claude Code', '.claude', 'skills'],
    ['Gemini CLI', '.gemini', 'skills'],
    ['Kimi CLI', '.kimi', 'skills'],
  ];
  const directories = roots.map(([source, ...parts]) => [source, path.join(homeDir, ...parts)]);
  function children(dir) {
    try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  }
  // Codex keeps old builds and staging copies. Only use the latest local version
  // of a plugin explicitly enabled in the user's config.
  const codex = path.join(homeDir, '.codex');
  let settings = '';
  try { settings = fs.readFileSync(path.join(codex, 'config.toml'), 'utf8'); } catch {}
  for (const section of settings.split(/(?=^\[)/m)) {
    const plugin = section.match(/^\[plugins\.["']([a-z0-9][a-z0-9_.-]*)@([a-z0-9][a-z0-9_.-]*)["']\]/i);
    if (!plugin || !/^[ \t]*enabled\s*=\s*true\s*(?:#.*)?$/m.test(section)) continue;
    const [, name, marketplace] = plugin;
    const root = path.join(codex, 'plugins', 'cache', marketplace, name);
    const versions = children(root).filter(d => d.isDirectory() && /^\d+(?:\.\d+)*$/.test(d.name));
    versions.sort((a,b) => b.name.localeCompare(a.name, 'en', { numeric: true }));
    if (versions.length) directories.push(['Codex · ' + name, path.join(root, versions[0].name, 'skills')]);
  }
  const config = path.join(homeDir, '.gemini', 'config');
  for (const plugin of children(path.join(config, 'plugins'))) {
    if (plugin.name.startsWith('.') || !(plugin.isDirectory() || plugin.isSymbolicLink())) continue;
    directories.push(['Antigravity · ' + plugin.name, path.join(config, 'plugins', plugin.name, 'skills')]);
  }
  // Only inspect explicit local project skill directories. Never walk repositories or plugin caches.
  const projects = new Set();
  for (const file of children(path.join(config, 'projects'))) {
    if (!file.isFile() || !file.name.endsWith('.json')) continue;
    let resources;
    try {
      resources = JSON.parse(fs.readFileSync(path.join(config, 'projects', file.name), 'utf8')).projectResources?.resources;
    } catch { continue; }
    if (!Array.isArray(resources)) continue;
    for (const res of resources) {
      try {
        const url = new URL(res.folderUri);
        if (url.protocol !== 'file:' || url.hostname) continue;
        url.pathname = url.pathname.replace(/^\/([a-z])%3a\//i, '/$1:/');
        const folder = path.resolve(fileURLToPath(url));
        if (path.relative(homeDir, folder).startsWith('..') || path.isAbsolute(path.relative(homeDir, folder))) continue;
        if (folder !== homeDir) projects.add(folder);
      } catch { continue; }
    }
  }
  for (const folder of projects) {
    for (const dir of ['.agents', '.agent', '.gemini', '.claude', '.codex']) {
      directories.push(['Project · ' + path.basename(folder), path.join(folder, dir, 'skills')]);
    }
  }
  const skills = new Map();
  for (const [source, root] of directories) {
    for (const dir of children(root)) {
      if (dir.name.startsWith('.') || !(dir.isDirectory() || dir.isSymbolicLink())) continue;
      const manifest = path.join(root, dir.name, 'SKILL.md');
      try {
        if (!fs.statSync(manifest, { throwIfNoEntry: false })?.isFile()) continue;
      } catch {
        continue;
      }
      if (!skills.has(dir.name)) skills.set(dir.name, { name: dir.name, sources: [] });
      const sources = skills.get(dir.name).sources;
      if (!sources.includes(source)) sources.push(source);
    }
  }
  return [...skills.values()].sort((a,b) => a.name.localeCompare(b.name, 'en'));
}

export function countInstalledSkills(homeDir) {
  return listInstalledSkills(homeDir).length;
}

export function normalizeEpochMs(val) {
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || val <= 0) return 0;
    return val > 1e12 ? val : val * 1000;
  }
  if (typeof val === 'string' && val.trim()) {
    const num = Number(val);
    if (Number.isFinite(num) && num > 0) return num > 1e12 ? num : num * 1000;
    const ms = Date.parse(val);
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  }
  return 0;
}
