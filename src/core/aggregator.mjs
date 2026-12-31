import { isYearPair } from './share-years.mjs';
import { groupFor, vendorGroups } from './families.mjs';
import os from 'node:os';
import { sourcePaths } from './source-paths.mjs';
import { createInsights } from './insights.mjs';
import { collectAllEntries } from '../adapters/index.mjs';
import { getLocalTzSignature, loadTraceCache, saveTraceCache } from './cache.mjs';
import {
  DAY_MS,
  FIVE_HOURS_MS,
  POOLS,
  RECENT_CUTOFF_DAYS,
  SOURCE_META,
  classifyPool,
  computeDynamicThresholds,
  listInstalledSkills,
  countTokens,
  emptyBreakdown,
  emptyPoolMap,
  formatLocalDate,
  getMondayOfWeek,
  levelForValue,
  toSafeInt,
} from './utils.mjs';

function buildRangeGrid(range, now, earliestDateKey = null) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (range === 'all' && typeof earliestDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(earliestDateKey)) {
    const [ey, em, ed] = earliestDateKey.split('-').map(Number);
    const firstDt = new Date(ey, em - 1, ed);
    if (firstDt <= today) {
      const startMonday = getMondayOfWeek(firstDt);
      const endSunday = new Date(getMondayOfWeek(today).getTime() + 6 * DAY_MS);
      const totalDays = Math.round((endSunday - startMonday) / DAY_MS) + 1;
      const weekCount = Math.ceil(totalDays / 7);
      const cells = [];
      for (let i = 0; i < weekCount * 7; i++) {
        const d = new Date(startMonday.getFullYear(), startMonday.getMonth(), startMonday.getDate() + i);
        cells.push({
          date: d,
          dateKey: formatLocalDate(d),
          weekIdx: Math.floor(i / 7),
          dow: i % 7,
          inactive: d < firstDt,
          future: d >= firstDt && d > today,
        });
      }
      return { cells, weekCount, rangeStart: firstDt, rangeEnd: today };
    }
  }

  if (/^\d{4}$/.test(range) || isYearPair(range)) {
    const year = Number(range.slice(0,4));
    const lastYear = Number(range.slice(-4));
    const jan1 = new Date(year, 0, 1);
    const dec31 = new Date(lastYear, 11, 31);
    const startMonday = getMondayOfWeek(jan1);
    const endSunday = new Date(getMondayOfWeek(dec31).getTime() + 6 * DAY_MS);
    const totalDays = Math.round((endSunday - startMonday) / DAY_MS) + 1;
    const weekCount = Math.ceil(totalDays / 7);
    const cells = [];
    for (let i = 0; i < weekCount * 7; i++) {
      const d = new Date(startMonday.getFullYear(), startMonday.getMonth(), startMonday.getDate() + i);
      const inYear = d >= jan1 && d <= dec31;
      const isFuture = d > today;
      cells.push({
        date: d,
        dateKey: formatLocalDate(d),
        weekIdx: Math.floor(i / 7),
        dow: i % 7,
        inactive: !inYear,
        future: inYear && isFuture,
      });
    }
    return { cells, weekCount, rangeStart: jan1, rangeEnd: dec31 < today ? dec31 : today };
  }

  const currentMonday = getMondayOfWeek(today);
  const startMonday = new Date(currentMonday.getFullYear(), currentMonday.getMonth(), currentMonday.getDate() - 51 * 7);
  const weekCount = 52;
  const cells = [];
  for (let i = 0; i < weekCount * 7; i++) {
    const d = new Date(startMonday.getFullYear(), startMonday.getMonth(), startMonday.getDate() + i);
    cells.push({
      date: d,
      dateKey: formatLocalDate(d),
      weekIdx: Math.floor(i / 7),
      dow: i % 7,
      inactive: false,
      future: d > today,
    });
  }
  return { cells, weekCount, rangeStart: startMonday, rangeEnd: today };
}

function summarizeEntryTokens(entry, includeCache, info, today) {
  let total = 0;
  for (const [day, modelsObj] of Object.entries(entry.daily || {})) {
    if (day > today) continue;
    const before = total;
    for (const tuple of Object.values(modelsObj)) {
      total += countTokens({ in: toSafeInt(tuple[0]), cr: toSafeInt(tuple[1]), out: toSafeInt(tuple[2]) }, includeCache);
    }
    if (total > before) {
      if (!info.first || day < info.first) info.first = day;
      if (!info.last || day > info.last) info.last = day;
    }
  }
  return total;
}

export async function readTilesSnapshot({
  dataDir,
  nowMs = Date.now(),
  skipCacheWrite = false,
  overrides = {},
} = {}) {
  const recentCutoffMs = nowMs - RECENT_CUTOFF_DAYS * DAY_MS;
  const paths = sourcePaths(dataDir, overrides);

  const cache = dataDir ? loadTraceCache(dataDir) : { version: 1, tzSig: getLocalTzSignature(), files: {} };
  const { entries: allEntries, cacheDirty, warnings, detected } = await collectAllEntries({
    cache,
    recentCutoffMs,
    nowMs,
    overrides: { ...paths.options, dataDir, codexHistoryDir: dataDir, skipCacheWrite },
  });
  warnings.push(...paths.warnings);

  if (cacheDirty && dataDir && !skipCacheWrite) {
    saveTraceCache(dataDir, cache);
  }

  const skills = overrides.installedSkills === undefined ? listInstalledSkills(overrides.homeDir || os.homedir()) : [];
  return { allEntries, warnings, detected, skills, installedSkills: overrides.installedSkills ?? skills.length, nowMs };
}

export async function aggregateTilesData(options = {}) {
  const snapshot = options.snapshot ?? await readTilesSnapshot(options);
  const { allEntries, warnings, skills, installedSkills, nowMs } = snapshot;
  const { source = 'all', range = 'rolling52w', includeCache = true, recordedOnly = false } = options;
  const now = new Date(nowMs);
  const todayKey = formatLocalDate(now);
  const coverage = Object.values(SOURCE_META).filter(({id}) =>
    !['zcode','kimi','openclaw','csv','cursor'].includes(id) || snapshot.detected?.includes(id) ||
    allEntries.some(e=>e.source===id) || warnings?.some(w=>w.startsWith(id+':'))).map(({id,label}) => ({
    id, label, detected: snapshot.detected?.includes(id) || false,
    issues: (warnings || []).filter(w => w.startsWith(id + ':')).map(w => w.slice(id.length + 1)),
    recorded: 0, turns: 0, updated: 0, shutdown: 0, sharedSessions: 0,
  }));
  const byId = new Map(coverage.map(c => [c.id, c]));
  const shared = new Set();
  // Compute machine-wide source totals before applying source filter so dropdown & summary stay complete
  const sourceTotalsMap = new Map();
  const sourceSessionsMap = new Map();
  for (const entry of allEntries) {
    const info = byId.get(entry.source) || {};
    const tok = summarizeEntryTokens(entry, includeCache, info, todayKey);
    if (tok <= 0) continue;
    info.detected = true;
    const bucket = entry.timing || (entry.estimated ? 'updated' : 'recorded');
    info[bucket] += tok;
    if (entry.inheritedTurns) info.inheritedTurns = (info.inheritedTurns || 0) + entry.inheritedTurns;
    if (entry.sharedTurns && !shared.has(entry.rootId)) {
      shared.add(entry.rootId);
      info.sharedSessions++;
    }
    if (recordedOnly && (entry.estimated || entry.timing === 'shutdown')) continue;
    sourceTotalsMap.set(entry.source, (sourceTotalsMap.get(entry.source) || 0) + tok);
    if (!sourceSessionsMap.has(entry.source)) sourceSessionsMap.set(entry.source, new Set());
    if (!entry.noSessions) sourceSessionsMap.get(entry.source).add(entry.rootId || entry.sessionId);
  }

  const availableSources = [...sourceTotalsMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, totalTokens]) => {
      const meta = SOURCE_META[id] || { id, label: id, shortLabel: id };
      return {
        id,
        label: meta.label,
        shortLabel: meta.shortLabel,
        totalTokens,
        sessions: sourceSessionsMap.get(id)?.size || 0,
      };
    });

  const activeSource = source && source !== 'all' ? source : 'all';
  const filteredEntries = allEntries.filter(e => (activeSource === 'all' || e.source === activeSource) &&
    (!recordedOnly || (!e.estimated && e.timing !== 'shutdown')));

  let earliestDateKey = null;
  for (const entry of filteredEntries) {
    for (const [dk, modelsObj] of Object.entries(entry.daily || {})) {
      if (dk > todayKey) continue;
      if (earliestDateKey && dk >= earliestDateKey) continue;
      let tok = 0;
      for (const tuple of Object.values(modelsObj)) {
        tok += countTokens({ in: toSafeInt(tuple[0]), cr: toSafeInt(tuple[1]), out: toSafeInt(tuple[2]) }, includeCache);
        if (tok > 0) break;
      }
      if (tok > 0) earliestDateKey = dk;
    }
  }

  const { cells, weekCount, rangeStart, rangeEnd } = buildRangeGrid(range, now, earliestDateKey);
  const insights = createInsights(cells, todayKey);
  const monthPrefix = todayKey.slice(0, 8);
  const dayMap = new Map();
  const allTimeMap = new Map();
  const allTimePools = emptyPoolMap(() => 0);
  const availableYearsSet = new Set([now.getFullYear()]);
  const past5h = { ...emptyBreakdown(), pools: emptyPoolMap(() => 0) };
  const thisWeek = { ...emptyBreakdown(), pools: emptyPoolMap(() => 0) };
  const fiveHoursAgoMs = nowMs - FIVE_HOURS_MS;
  const mondayKey = formatLocalDate(getMondayOfWeek(now));

  for (const entry of filteredEntries) {
    const usedPools = new Set();
    const srcMeta = SOURCE_META[entry.source] || { id: entry.source, label: entry.source, shortLabel: entry.source };
    const rootId = entry.rootId || `${entry.source}:${entry.sessionId}`;

    for (const ev of entry.recentEvents || []) {
      const pool = classifyPool(ev.model);
      const tok = countTokens(ev, includeCache);
      if (ev.ts >= fiveHoursAgoMs && ev.ts <= nowMs) {
        past5h.in += ev.in;
        past5h.cr += ev.cr;
        past5h.out += ev.out;
        past5h.pools[pool] += tok;
      }
    }

    for (const [dateKey, modelsObj] of Object.entries(entry.daily || {})) {
      if (dateKey > todayKey) continue;
      const yr = Number(dateKey.slice(0, 4));
      if (Number.isFinite(yr) && yr > 2000) availableYearsSet.add(yr);

      const inRange = insights.dates.has(dateKey);
      let allRec = allTimeMap.get(dateKey);
      for (const [model, tuple] of Object.entries(modelsObj)) {
        const b = { in: toSafeInt(tuple[0]), cr: toSafeInt(tuple[1]), out: toSafeInt(tuple[2]) };
        const tok = countTokens(b, includeCache);
        if (tok <= 0) continue;
        const pool = classifyPool(model);
        if (!allRec) {
          allRec = { t: 0, p: {} };
          allTimeMap.set(dateKey, allRec);
        }
        allRec.t += tok;
        allRec.p[pool] = (allRec.p[pool] || 0) + tok;
        allTimePools[pool] += tok;
      }
      if (!inRange && dateKey < mondayKey && !dateKey.startsWith(monthPrefix)) continue;
      let dayRec = dayMap.get(dateKey);
      if (!dayRec) {
        dayRec = {
          in: 0,
          cr: 0,
          out: 0,
          estimated: 0,
          pools: emptyPoolMap(emptyBreakdown),
          models: new Map(),
          poolSessions: {},
          sessions: new Map(),
        };
        dayMap.set(dateKey, dayRec);
      }

      for (const [model, tuple] of Object.entries(modelsObj)) {
        const b = { in: toSafeInt(tuple[0]), cr: toSafeInt(tuple[1]), out: toSafeInt(tuple[2]) };
        const tok = countTokens(b, includeCache);
        if (tok === 0 && b.in + b.cr + b.out === 0) continue;

        const pool = classifyPool(model);
        dayRec.in += b.in;
        dayRec.cr += b.cr;
        dayRec.out += b.out;
        if (entry.estimated) {
          dayRec.estimated += tok;
          const estimates = dayRec.estimatedPools ??= {};
          estimates[pool] = (estimates[pool] || 0) + tok;
        }
        if (dateKey >= mondayKey) {
          thisWeek.in += b.in;
          thisWeek.cr += b.cr;
          thisWeek.out += b.out;
          thisWeek.pools[pool] += tok;
        }

        dayRec.pools[pool].in += b.in;
        dayRec.pools[pool].cr += b.cr;
        dayRec.pools[pool].out += b.out;

        if (!inRange || !tok) continue;
        insights.record(entry, rootId, model, pool, b, tok);
        usedPools.add(pool);
        dayRec.models.set(model, (dayRec.models.get(model) || 0) + tok);
        if (entry.noSessions) continue;
        dayRec.poolSessions[pool] ??= new Map();
        const buckets=[dayRec.sessions,dayRec.poolSessions[pool]];
        if(groupFor[pool]) buckets.push(dayRec.poolSessions[groupFor[pool]] ??= new Map());
        for (const sessions of buckets) {
          if (!sessions.has(rootId)) sessions.set(rootId, {
            id: rootId, title: entry.title, source: entry.source, sourceShort: srcMeta.shortLabel,
            tokens: 0, topModel: model, pool, modelTotals: new Map(),
          });
          const session = sessions.get(rootId);
          session.tokens += tok;
          session.modelTotals.set(model, (session.modelTotals.get(model) || 0) + tok);
          if (session.modelTotals.get(model) > session.modelTotals.get(session.topModel)) {
            session.topModel = model;
            session.pool = pool;
          }
        }
      }
    }
    insights.recordHours(entry, usedPools);
  }

  const nonZeroTotals = [];
  const nonZeroByPool = emptyPoolMap(() => []);

  for (const cell of cells) {
    if (cell.inactive || cell.future) continue;
    const rec = dayMap.get(cell.dateKey);
    if (!rec) continue;
    const total = countTokens(rec, includeCache);
    if (total > 0) nonZeroTotals.push(total);
    for (const pool of POOLS) {
      const pt = countTokens(rec.pools[pool], includeCache);
      if (pt > 0) nonZeroByPool[pool].push(pt);
    }
  }

  const globalThresholds = computeDynamicThresholds(nonZeroTotals);
  const poolThresholds = {};
  for (const pool of POOLS) {
    poolThresholds[pool] = computeDynamicThresholds(nonZeroByPool[pool]);
  }

  const days = [];
  const weeks = Array.from({ length: weekCount }, () => ({
    startDate: '',
    endDate: '',
    total: 0,
    in: 0,
    cr: 0,
    out: 0,
    pools: emptyPoolMap(() => 0),
  }));
  const dayDetails = {};
  const rangePools = emptyPoolMap(() => 0);
  const bestSessions = (sessions) => [...sessions.values()]
    .sort((a, b) => b.tokens - a.tokens).slice(0, 3).map(({ modelTotals, ...info }) => info);

  for (const cell of cells) {
    const wk = weeks[cell.weekIdx];
    if (!wk.startDate) wk.startDate = cell.dateKey;
    wk.endDate = cell.dateKey;

    if (cell.inactive || cell.future) {
      days.push({
        d: cell.dateKey,
        t: 0,
        in: 0,
        cr: 0,
        out: 0,
        l: 0,
        p: emptyPoolMap(() => 0),
        pl: emptyPoolMap(() => 0),
        inactive: cell.inactive || undefined,
        future: cell.future || undefined,
      });
      continue;
    }

    const rec = dayMap.get(cell.dateKey);
    const dayIn = rec ? rec.in : 0;
    const dayCr = rec ? rec.cr : 0;
    const dayOut = rec ? rec.out : 0;
    const dayTotal = rec ? countTokens(rec, includeCache) : 0;

    const pObj = emptyPoolMap(() => 0);
    const plObj = emptyPoolMap(() => 0);

    if (rec) {
      for (const pool of POOLS) {
        const pt = countTokens(rec.pools[pool], includeCache);
        pObj[pool] = pt;
        plObj[pool] = levelForValue(pt, poolThresholds[pool]);
        rangePools[pool] += pt;
        wk.pools[pool] += pt;
      }
    }

    const lvl = levelForValue(dayTotal, globalThresholds);
    days.push({
      d: cell.dateKey,
      t: dayTotal,
      estimated: rec?.estimated || 0,
      estimatedPools: rec?.estimatedPools,
      in: dayIn,
      cr: dayCr,
      out: dayOut,
      l: lvl,
      p: pObj,
      pl: plObj,
    });

    wk.total += dayTotal;
    wk.estimated = (wk.estimated || 0) + (rec?.estimated || 0);
    if (rec?.estimatedPools) {
      const estimates = wk.estimatedPools ??= {};
      for (const [pool, tokens] of Object.entries(rec.estimatedPools)) {
        estimates[pool] = (estimates[pool] || 0) + tokens;
      }
    }
    wk.in += dayIn;
    wk.cr += dayCr;
    wk.out += dayOut;

    if (dayTotal > 0) {
      const models = [...rec.models].sort((a, b) => b[1] - a[1])
        .map(([name, tokens]) => ({ name, pool: classifyPool(name), tokens }));
      dayDetails[cell.dateKey] = {
        topModel: models[0].name, models, sessions: bestSessions(rec.sessions),
        poolSessions: Object.fromEntries([...POOLS.filter(p=>pObj[p]),...Object.keys(vendorGroups).filter(k=>rec.poolSessions[k])].map(p=>[p,rec.poolSessions[p]?bestSessions(rec.poolSessions[p]):[]])),
      };
    }
  }

  const maxWeekTokens = Math.max(...weeks.map(w => w.total));
  const todayRec = dayMap.get(todayKey);
  const todayPools = emptyPoolMap(() => 0);
  if (todayRec) {
    for (const pool of POOLS) todayPools[pool] = countTokens(todayRec.pools[pool], includeCache);
  }
  const todaySummary = {
    total: todayRec ? countTokens(todayRec, includeCache) : 0,
    pools: todayPools,
  };

  const monthSummary = { total: 0, pools: emptyPoolMap(() => 0) };
  for (const [dk, rec] of dayMap) {
    if (!dk.startsWith(monthPrefix)) continue;
    monthSummary.total += countTokens(rec, includeCache);
    for (const pool of POOLS) monthSummary.pools[pool] += countTokens(rec.pools[pool], includeCache);
  }

  const activePools = POOLS.filter(
    (p) => rangePools[p] > 0 || past5h.pools[p] > 0 || thisWeek.pools[p] > 0
  );

  const availableYears = [...availableYearsSet].sort((a, b) => b - a).map(String);
  const rangeStartKey = formatLocalDate(rangeStart);
  const rangeEndKey = formatLocalDate(rangeEnd);
  const allTimeDates = [...allTimeMap.keys()].sort();
  const allTimeDays = allTimeDates.map((d) => {
    const rec = allTimeMap.get(d);
    return { d, t: rec.t, p: rec.p };
  });
  const allTime = {
    startDate: allTimeDates[0] || rangeStartKey,
    endDate: allTimeDates.at(-1) || rangeEndKey,
    hasOtherDates: Boolean(
      allTimeDates.length && (allTimeDates[0] < rangeStartKey || allTimeDates.at(-1) > rangeEndKey)
    ),
    totalTokens: allTimeDays.reduce((sum, d) => sum + d.t, 0),
    pools: allTimePools,
    days: allTimeDays,
  };

  const { stats, poolStats, vendorScopes } = insights.finish(days, activePools);
  for(const [id,scope] of Object.entries(vendorScopes)) {
    const values=days.map(d=>vendorGroups[id].reduce((n,k)=>n+d.p[k],0));
    const thresholds=computeDynamicThresholds(values.filter(n=>n>0));
    scope.levels=values.map(n=>levelForValue(n,thresholds));
  }

  return {
    generatedAt: new Date(nowMs).toISOString(),
    coverage, recordedOnly,
    range,
    source: activeSource,
    rangeStart: rangeStartKey,
    rangeEnd: rangeEndKey,
    includeCache,
    availableYears,
    availableSources,
    allTime,
    weekCount,
    days,
    weeks,
    dayDetails,
    warnings,
    stats: { ...stats, maxDayTokens: stats.peakDay?.tokens || 0, maxWeekTokens, installedSkills, skills, pools: rangePools },
    poolStats, vendorScopes,
    quota: {
      mode: 'offline',
      past5h: {
        total: countTokens(past5h, includeCache),
        in: past5h.in,
        cr: past5h.cr,
        out: past5h.out,
        pools: past5h.pools,
      },
      thisWeek: {
        total: countTokens(thisWeek, includeCache),
        in: thisWeek.in,
        cr: thisWeek.cr,
        out: thisWeek.out,
        pools: thisWeek.pools,
        weekStart: formatLocalDate(getMondayOfWeek(now)),
      },
      today: todaySummary,
      thisMonth: monthSummary,
      activePools,
    },
  };
}
