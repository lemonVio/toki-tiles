import { groupFor, vendorGroups } from './families.mjs';
import { classifyPool, modelVendor, SOURCE_META } from './utils.mjs';

function add(map, key, count) {
  map.set(key, (map.get(key) || 0) + count);
}

function ranking(map, total) {
  return [...map].sort((a, b) => b[1] - a[1])
    .map(([name, tokens]) => ({ name, tokens, share: total ? tokens / total : 0 }));
}

function scope() {
  return {
    models: new Map(), vendors: new Map(), tools: new Map(), efforts: new Map(),
    sessions: new Set(), estimated: new Set(), imported: new Set(), hours: Array(24).fill(0),
    totalIn: 0, totalCr: 0, totalOut: 0, estimatedTokens: 0,
  };
}

// Receive the same normalized buckets as the heatmap. Each event contributes
// once to the overall totals and once to the corresponding model family.
export function createInsights(cells, today) {
  const dates = new Set(cells.filter(d => !d.inactive && !d.future).map(d => d.dateKey));
  const all = scope(), families = new Map();
  function record(entry, id, name, pool, b, tokens) {
    if (!families.has(pool)) families.set(pool, scope());
    const vendor = modelVendor(name);
    const group=groupFor[pool];
    const targets=[all,families.get(pool)];
    if(group) {
      if(!families.has(group)) families.set(group,scope());
      targets.push(families.get(group));
    }
    for (const target of targets) {
      add(target.models, name, tokens);
      add(target.vendors, vendor, tokens);
      add(target.tools, entry.source, tokens);
      if (!entry.noSessions && !target.sessions.has(id)) {
        target.sessions.add(id);
        if (entry.reasoningEffort) add(target.efforts, entry.reasoningEffort, 1);
      }
      if (entry.source === 'claude-code' && entry.key.startsWith('mimocode:')) target.imported.add(id);
      if (entry.estimated) {
        target.estimated.add(id);
        target.estimatedTokens += tokens;
      } else {
        target.totalIn += b.in;
        target.totalCr += b.cr;
        target.totalOut += b.out;
      }
    }
  }
  function recordHours(entry, usedPools) {
    if (!usedPools.size || entry.estimated || entry.timing === 'shutdown') return;
    for (const [key, n] of Object.entries(entry.hourly || {})) {
      const [date, family, hour] = key.split('|');
      if (!dates.has(date) || !usedPools.has(family)) continue;
      all.hours[Number(hour)] += n;
      families.get(family).hours[Number(hour)] += n;
      if(groupFor[family]) families.get(groupFor[family]).hours[Number(hour)] += n;
    }
  }
  function finish(days, activePools) {
    const stats = summarize(all, days, null, today);
    const poolStats = Object.fromEntries(activePools.map(id =>
      [id, summarize(families.get(id) || scope(), days, id, today)]));
    const vendorScopes={};
    for(const [id,members] of Object.entries(vendorGroups)) {
      if(!families.has(id)) continue;
      const combined=days.map(d=>({...d,
        t:members.reduce((n,k)=>n+d.p[k],0),
        estimated:members.reduce((n,k)=>n+(d.estimatedPools?.[k]||0),0)
      }));
      vendorScopes[id]=summarize(families.get(id),combined,null,today);
    }
    return { stats, poolStats, vendorScopes };
  }
  return { dates, record, recordHours, finish };
}

function summarize(target, days, pool, today) {
  const { models, vendors, tools, efforts, sessions, estimated, imported, hours,
    totalIn, totalCr, totalOut, estimatedTokens } = target;
  const weekdays = Array.from({ length: 7 }, (_, dow) => ({ dow, totalTokens: 0, count: 0 }));
  let totalTokens = 0;
  let activeDays = 0, longestStreak = 0, currentStreak = 0, peakDay = null, peakEstimatedTokens = 0;
  let longestStart, longestEnd, currentStart, currentEnd;
  days.forEach((day, index) => {
    if (day.inactive || day.future) return;
    const value = pool ? day.p[pool] : day.t;
    if (!value) {
      if (day.d !== today) currentStreak = 0;
      return;
    }
    activeDays++;
    totalTokens += value;
    if (!peakDay || value > peakDay.tokens) {
      peakDay = { date: day.d, tokens: value };
      peakEstimatedTokens = (pool ? day.estimatedPools?.[pool] : day.estimated) || 0;
    }
    if (currentStreak === 0) currentStart = day.d;
    currentEnd = day.d;
    if (++currentStreak > longestStreak) {
      longestStreak = currentStreak;
      longestStart = currentStart;
      longestEnd = currentEnd;
    }
    weekdays[index % 7].count++;
    weekdays[index % 7].totalTokens += value;
  });
  if (!days.some(d => !d.inactive && d.d === today)) currentStreak = 0;

  const topModels = ranking(models, totalTokens).map(m => ({ ...m, pool: classifyPool(m.name) }));
  const topVendors = ranking(vendors, totalTokens);
  const topSources = ranking(tools, totalTokens).map(({ name: id, ...rest }) =>
    ({ id, label: SOURCE_META[id]?.label || id, ...rest }));
  const weekdayRanking = weekdays.map(w => ({
    ...w, avgTokens: w.count ? Math.round(w.totalTokens / w.count) : 0,
    share: totalTokens ? w.totalTokens / totalTokens : 0,
  })).sort((a, b) => b.avgTokens - a.avgTokens);
  const hourTotal = hours.reduce((a, b) => a + b, 0);
  const peakHour = hours.indexOf(Math.max(...hours));
  const label = peakHour >= 22 || peakHour <= 5 ? 'nightOwl'
    : peakHour <= 11 ? 'earlyBird' : peakHour <= 17 ? 'dayBuilder' : 'eveningCoder';
  const effortTotal = [...efforts.values()].reduce((a, b) => a + b, 0);
  const effortRanking = ranking(efforts, effortTotal);

  return {
    totalTokens, totalIn, totalCr, totalOut, activeDays, longestStreak, currentStreak,
    longestPeriod: longestStreak ? [longestStart, longestEnd] : null,
    currentPeriod: currentStreak ? [currentStart, currentEnd] : null,
    peakDay, peakEstimatedTokens, dailyAvg: activeDays ? Math.round(totalTokens / activeDays) : 0,
    totalSessions: sessions.size, estimatedSessions: estimated.size, estimatedTokens,
    importedSessions: imported.size,
    cacheHitRate: totalIn + totalCr ? totalCr / (totalIn + totalCr) : null,
    peakWeekday: totalTokens ? weekdayRanking[0] : null, weekdayRanking,
    codingRhythm: hourTotal ? { peakHour, label, share: hours[peakHour] / hourTotal, hours } : null,
    reasoningEffort: effortTotal ? { top: effortRanking[0].name, share: effortRanking[0].share,
      total: effortTotal, ranking: effortRanking } : null,
    topSource: topSources[0] || null, topSources, topModels,
    topVendor: topVendors.find(v => v.name) || null, topVendors,
  };
}
