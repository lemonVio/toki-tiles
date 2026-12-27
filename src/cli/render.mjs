import { SOURCE_META, formatCompactTokens } from '../core/utils.mjs';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

import { FAMILIES } from '../core/families.mjs';
const POOL_META = Object.fromEntries(Object.entries(FAMILIES).map(([id, f]) =>
  [id, { label: f.label, rgb: f.dark.slice(1).match(/../g).map(v => parseInt(v, 16)) }]));

const LEVEL_RGB = [
  [31, 51, 64],    // level 0
  [22, 57, 84],    // level 1
  [34, 92, 143],   // level 2
  [57, 137, 207],  // level 3
  [165, 216, 255], // level 4
];

const INACTIVE_RGB = [22, 35, 44];
const ASCII_LEVELS = ['·', '░', '▒', '▓', '█'];

function fgRgb(rgb, text, useColor) {
  if (!useColor) return text;
  return `\x1b[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m${text}\x1b[0m`;
}

function bold(text, useColor) {
  return useColor ? `\x1b[1m${text}\x1b[0m` : text;
}

function dim(text, useColor) {
  return useColor ? `\x1b[2m${text}\x1b[0m` : text;
}

function buildMonthAxis(days, weekCount, cellWidth) {
  const width = weekCount * cellWidth;
  const buf = new Array(width).fill(' ');
  let lastMonth = -1;
  let lastEnd = -4;

  for (let w = 0; w < weekCount; w++) {
    let refDay = null;
    for (let r = 0; r < 7; r++) {
      const c = days[w * 7 + r];
      if (c && !c.inactive) {
        refDay = c;
        break;
      }
    }
    if (!refDay) continue;
    const m = Number(refDay.d.slice(5, 7)) - 1;
    if (m !== lastMonth) {
      const lbl = MONTHS[m] || '';
      const pos = Math.min(w * cellWidth, Math.max(0, width - lbl.length));
      if (pos >= lastEnd + 2) {
        for (let i = 0; i < lbl.length && pos + i < width; i++) {
          buf[pos + i] = lbl[i];
        }
        lastEnd = pos + lbl.length;
      }
      lastMonth = m;
    }
  }
  return buf.join('').trimEnd();
}

export function renderTerminalOutput(data, { summaryOnly = false, color = null } = {}) {
  const useColor = color ?? (Boolean(process.stdout.isTTY) && !process.env.NO_COLOR);
  const cols = process.stdout.columns || 120;
  const lines = [];

  const srcLabel =
    data.source && data.source !== 'all'
      ? SOURCE_META[data.source]?.label || data.source
      : 'All Tools';
  const rangeLabel = data.range === 'rolling52w' ? 'Last 52 Weeks' : data.range;

  lines.push('');
  lines.push(
    `  ${bold('toki-tiles', useColor)}  ${dim('·', useColor)}  ${dim(`${rangeLabel} · ${srcLabel}`, useColor)}`
  );

  if (!summaryOnly && Array.isArray(data.days) && data.days.length > 0) {
    const weekCount = data.weekCount || Math.ceil(data.days.length / 7);
    const wide = cols >= weekCount * 2 + 8;
    const cellWidth = wide ? 2 : 1;
    const glyph = useColor ? '■' : null;

    lines.push('');
    for (let row = 0; row < 7; row++) {
      let rowStr = '  ';
      for (let w = 0; w < weekCount; w++) {
        const cell = data.days[w * 7 + row];
        if (!cell || cell.inactive || cell.future) {
          rowStr += useColor ? fgRgb(INACTIVE_RGB, '·', true) : ' ';
        } else {
          const lvl = Math.max(0, Math.min(4, cell.l || 0));
          rowStr += useColor ? fgRgb(LEVEL_RGB[lvl], glyph, true) : ASCII_LEVELS[lvl];
        }
        if (wide && w + 1 < weekCount) rowStr += ' ';
      }
      lines.push(rowStr);
    }

    const axis = buildMonthAxis(data.days, weekCount, cellWidth);
    lines.push(`  ${dim(axis, useColor)}`);
  }

  // Metrics strip
  lines.push('');
  const metrics = [
    `Today ${bold(formatCompactTokens(data.quota?.today?.total || 0), useColor)}`,
    `Week ${bold(formatCompactTokens(data.quota?.thisWeek?.total || 0), useColor)}`,
    `Month ${bold(formatCompactTokens(data.quota?.thisMonth?.total || 0), useColor)}`,
    `Total ${bold(formatCompactTokens(data.stats?.totalTokens || 0), useColor)}`,
    `Best streak ${bold(`${data.stats?.longestStreak || 0}d`, useColor)}`,
    `Active ${bold(`${data.stats?.activeDays || 0}d`, useColor)}`,
  ];
  lines.push(`  ${metrics.join(dim('  ·  ', useColor))}`);

  const vendor = data.stats?.topVendor;
  if (vendor) lines.push('  Top model vendor · ' + vendor.name + ' · ' + (vendor.share * 100).toFixed(1) + '%');
  if (data.stats?.estimatedTokens) lines.push('  Estimated by date · ' + formatCompactTokens(data.stats.estimatedTokens));
  if (data.warnings?.length) lines.push('  Partial results · ' + data.warnings.join(', '));

  // Vendor bar + legend (unified with desktop)
  const activePools = data.quota?.activePools || [];
  const poolTotals = data.stats?.pools || {};
  const vendorMap = new Map();
  for (const p of activePools) {
    const val = poolTotals[p] || 0;
    if (val <= 0) continue;
    const vendorName = FAMILIES[p]?.vendor || 'Other';
    const existing = vendorMap.get(vendorName);
    if (existing) existing.total += val;
    else vendorMap.set(vendorName, { label: vendorName, rgb: (POOL_META[p] || POOL_META.other).rgb, total: val });
  }
  const activeVendors = [...vendorMap.values()].sort(
    (a, b) => Number(a.label === 'Other') - Number(b.label === 'Other') || b.total - a.total
  );
  const totalPoolTok = activeVendors.reduce((acc, v) => acc + v.total, 0);

  if (totalPoolTok > 0) {
    const barWidth = Math.min(56, Math.max(30, cols - 8));
    let barStr = '  ';
    let used = 0;
    activeVendors.forEach((v, idx) => {
      const share = v.total / totalPoolTok;
      const w =
        idx === activeVendors.length - 1
          ? Math.max(1, barWidth - used)
          : Math.max(1, Math.round(share * barWidth));
      used += w;
      barStr += fgRgb(v.rgb, '━'.repeat(w), useColor);
    });
    lines.push('');
    lines.push(barStr);

    const legend = activeVendors.map((v) => {
      const pct = ((v.total / totalPoolTok) * 100).toFixed(1);
      const dot = fgRgb(v.rgb, '●', useColor);
      return `${dot} ${v.label} ${dim(`${formatCompactTokens(v.total)} (${pct}%)`, useColor)}`;
    });
    lines.push(`  ${legend.join('   ')}`);
  }

  // Sources breakdown
  const sources = data.availableSources || [];
  if (sources.length > 0) {
    lines.push('');
    const parts = sources.map(
      (s) => `${s.label} ${bold(formatCompactTokens(s.totalTokens), useColor)} ${dim(`(${s.sessions})`, useColor)}`
    );
    lines.push(`  ${dim('Sources:', useColor)} ${parts.join(dim('  ·  ', useColor))}`);
  }

  lines.push('');
  lines.push(`  ${dim('Run "toki-tiles ui" to open the interactive desktop window.', useColor)}`);
  lines.push('');

  return lines.join('\n');
}
