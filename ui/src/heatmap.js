import {
  formatCompactTokens,
  formatExactTokens,
  formatShortDate,
  formatTemplate,
} from './i18n.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CELL = 11.5;
const CORNER = 3.4;
const GAP = 3.5;
const STEP = CELL + GAP;
const PAD = 3;

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) el.setAttribute(k, String(v));
  }
  return el;
}

function buildMonotonePath(coords) {
  const n = coords.length;
  if (n < 2) return '';
  if (n === 2) {
    return `M${coords[0].x.toFixed(5)},${coords[0].y.toFixed(5)} L${coords[1].x.toFixed(5)},${coords[1].y.toFixed(5)}`;
  }

  const d = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    const dx = coords[i + 1].x - coords[i].x;
    d[i] = dx > 0 ? (coords[i + 1].y - coords[i].y) / dx : 0;
  }

  const m = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    m[i] = d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
  }

  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      const r = Math.hypot(a, b);
      if (r > 3) {
        const s = 3 / r;
        m[i] = s * a * d[i];
        m[i + 1] = s * b * d[i];
      }
    }
  }

  const parts = [`M${coords[0].x.toFixed(5)},${coords[0].y.toFixed(5)}`];
  for (let i = 0; i < n - 1; i++) {
    const dx3 = (coords[i + 1].x - coords[i].x) / 3;
    const c1x = coords[i].x + dx3;
    const c1y = coords[i].y + m[i] * dx3;
    const c2x = coords[i + 1].x - dx3;
    const c2y = coords[i + 1].y - m[i + 1] * dx3;
    parts.push(
      `C${c1x.toFixed(5)},${c1y.toFixed(5)} ${c2x.toFixed(5)},${c2y.toFixed(5)} ${coords[i + 1].x.toFixed(5)},${coords[i + 1].y.toFixed(5)}`
    );
  }
  return parts.join(' ');
}

export function getMonthMarkers(days, weekCount, monthsLabels) {
  const markers = [];
  let lastMonth = -1;
  let lastX = -999;
  const gridWidth = weekCount * STEP - GAP;

  for (let w = 0; w < weekCount; w++) {
    let refDay = null;
    for (let r = 0; r < 7; r++) {
      const cell = days[w * 7 + r];
      if (cell && !cell.inactive) {
        refDay = cell;
        break;
      }
    }
    if (!refDay) continue;
    const m = Number(refDay.d.slice(5, 7)) - 1;
    if (m !== lastMonth) {
      const x = w * STEP;
      // Let the first full month take precedence over a clipped opening week.
      if (markers.length === 1 && x - lastX < 26 && weekCount > 4) {
        markers.pop();
        lastX = -999;
      }
      const alignEnd = x > gridWidth - 28;
      if (alignEnd) {
        if (gridWidth - lastX >= 34) {
          markers.push({ weekIdx: w, label: monthsLabels[m] || '', alignEnd: true });
          lastX = gridWidth;
        }
      } else if (x - lastX >= 26) {
        markers.push({ weekIdx: w, label: monthsLabels[m] || '', alignEnd: false });
        lastX = x;
      }
      lastMonth = m;
    }
  }
  return markers;
}

function cellView(cell, ctx) {
  const pool = ctx.activePool;
  const tokens = pool ? cell.p?.[pool] || 0 : cell.t || 0;
  const level = pool ? cell.pl?.[pool] || 0 : cell.l || 0;
  return { tokens, level, dimmed: false };
}

function updateDaily(container) {
  const ctx = container.__ctx;
  const mark = container.__selectionMark;

  const todayMark = container.__todayMark;
  const todayKey = fmtLocalDate(new Date());
  let markedDate = null;
  let reflection = '';

  if (todayMark) todayMark.setAttribute('visibility', 'hidden');

  for (const { rect, idx } of container.__cells) {
    const cell = ctx.data.days[idx];
    const v = cellView(cell, ctx);
    rect.classList.toggle('dimmed', v.dimmed);
    const focused = ctx.focusRange && cell.d >= ctx.focusRange[0] && cell.d <= ctx.focusRange[1];
    const selected = ctx.selectedDate === cell.d;
    const hasSel = Boolean(ctx.selectedDate);
    const muted = !hasSel && ctx.focusRange && !focused;

    rect.style.setProperty('--day-fill', 'var(--hm-' + v.level + ')');
    rect.classList.toggle('empty-day', !v.level);
    rect.classList.toggle('focus-muted', Boolean(muted));

    rect.classList.toggle('focus-day', Boolean(focused));
    rect.classList.toggle('low-usage', v.level === 1);
    rect.classList.toggle('selected', selected);
    const bright = v.level === 4 && !v.dimmed && !cell.future && !cell.inactive;
    rect.classList.toggle('level-4-glow', bright);

    const x = Number(rect.getAttribute('x'));
    const y = Number(rect.getAttribute('y'));
    if (bright && !muted) reflection += `M${x} ${y}h${CELL}v${CELL}h-${CELL}Z`;

    if (selected) {
      markedDate = cell.d;
      mark.setAttribute('x', x + CELL - 3);
      mark.setAttribute('y', y - 1.8);
    } else if (todayMark && !cell.inactive && !cell.future && cell.d === todayKey) {
      todayMark.setAttribute('cx', x + CELL / 2);
      todayMark.setAttribute('cy', y + CELL + 1.8);
      todayMark.setAttribute('visibility', 'visible');
    }
  }
  if (container.__reflection.getAttribute('d') !== reflection) {
    container.__reflection.setAttribute('d', reflection);
  }
  if (container.__markedDate !== markedDate) {
    container.__markedDate = markedDate;
    mark.setAttribute('visibility', markedDate ? 'visible' : 'hidden');
    // Reappear at the destination without flying across unrelated dates.
    container.__markEntrance?.cancel();
    if (markedDate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      container.__markEntrance = mark.animate([
        { transform: 'scale(.62)', opacity: .25 },
        { transform: 'scale(1)', opacity: 1 },
      ], { duration: 185, easing: 'cubic-bezier(.2,.75,.25,1)' });
    }
  }
}

function buildDaily(container, svg, data) {
  container.__markEntrance = null;
  container.__markedDate = null;
  const decoration = { 'pointer-events': 'none', 'aria-hidden': 'true' };
  container.__reflection = svgEl('path', { class: 'day-reflection', ...decoration });
  // Crossfade locally, so a quick pointer move never drags light across the chart.
  const lights = [0, 1].map(() => svgEl('rect', {
    class: 'day-light', width: CELL, height: CELL, rx: CORNER, ...decoration,
  }));
  let current = 0;
  svg.append(container.__reflection, ...lights);
  const tileGroup = svgEl('g', { class: 'hm-tiles' });
  svg.appendChild(tileGroup);

  container.__cells = [];
  for (let idx = 0; idx < data.days.length; idx++) {
    const cell = data.days[idx];
    const w = Math.floor(idx / 7);
    const r = idx % 7;
    const rect = svgEl('rect', {
      'data-date': cell.d,
      x: w * STEP,
      y: r * STEP,
      width: CELL,
      height: CELL,
      rx: CORNER,
      class: ['hm-cell', cell.future ? 'future' : '', cell.inactive ? 'inactive' : ''].filter(Boolean).join(' '),
    });

    if (!cell.future && !cell.inactive) {
      rect.addEventListener('mouseenter', (ev) => {
        const ctx = container.__ctx;
        const cell = ctx.data.days[idx];
        const v = cellView(cell, ctx);
        if (v.tokens > 0) {
          current = 1 - current;
          const light = lights[current];
          light.setAttribute('x', rect.getAttribute('x'));
          light.setAttribute('y', rect.getAttribute('y'));
          light.classList.add('lit');
        }
        const estimated = ctx.activePool ? cell.estimatedPools?.[ctx.activePool] : cell.estimated;
        ctx.onHover(ev.currentTarget, {
          title: formatShortDate(cell.d, ctx.msg),
          value: formatTemplate(ctx.msg.tooltip.tokensLabel, {
            count: formatExactTokens(v.tokens, ctx.localeKey),
          }),
          bar: v.tokens > 0 && !ctx.activePool && !cell.estimated ? [cell.in, cell.cr, cell.out] : null,
          sub:
            estimated
              ? ctx.msg.insights.estimated + ' · ' + formatCompactTokens(estimated)
              : v.tokens > 0 && !ctx.activePool
              ? formatTemplate(ctx.msg.tooltip.breakdown, {
                  in: formatCompactTokens(cell.in),
                  cache: formatCompactTokens(cell.cr),
                  out: formatCompactTokens(cell.out),
                })
              : '',
        }, cell.d);
      });
      rect.addEventListener('mouseleave', () => {
        lights[current].classList.remove('lit');
        container.__ctx.onLeave();
      });
      rect.addEventListener('click', (ev) => {
        ev.stopPropagation();
        container.__ctx.onSelectDate(cell.d);
      });
    }

    tileGroup.appendChild(rect);
    container.__cells.push({ rect, idx });
  }
  container.__todayMark = svgEl('circle', {
    class: 'today-mark', r: 1, fill: 'var(--trace-accent)',
    'pointer-events': 'none', 'aria-hidden': 'true', visibility: 'hidden',
  });
  svg.appendChild(container.__todayMark);
  container.__selectionMark = svgEl('rect', {
    class: 'day-mark', width: 4.8, height: 4.8, rx: 1.5,
    'pointer-events': 'none', 'aria-hidden': 'true', visibility: 'hidden',
  });
  svg.appendChild(container.__selectionMark);
  updateDaily(container);
}

function updateWeekly(container, gridHeight) {
  const ctx = container.__ctx;
  const weeks = ctx.data.weeks || [];
  const valOf = (w) => (ctx.activePool ? w.pools?.[ctx.activePool] || 0 : w.total || 0);
  const maxW = weeks.reduce((m, w) => Math.max(m, valOf(w)), 0);

  for (const { bar, i } of container.__weekBars) {
    const wk = weeks[i];
    const val = valOf(wk);
    const isSelected = Boolean(ctx.selectedWeek && ctx.selectedWeek === wk.startDate && val > 0);
    const isMuted = Boolean(ctx.selectedWeek && ctx.selectedWeek !== wk.startDate && val > 0);
    bar.classList.toggle('selected', isSelected);
    bar.classList.toggle('week-muted', isMuted);
    bar.setAttribute('data-selected', isSelected ? 'true' : 'false');
    if (val > 0 && maxW > 0) {
      const ratio = val / maxW;
      const barH = Math.max(6, ratio * gridHeight);
      const lvl = ratio > 0.75 ? 4 : ratio > 0.5 ? 3 : ratio > 0.25 ? 2 : 1;
      bar.style.y = `${gridHeight - barH}px`;
      bar.style.height = `${barH}px`;
      bar.style.fill = `var(--hm-${lvl})`;
      bar.style.opacity = isMuted ? '0.34' : '1';
      bar.style.pointerEvents = 'auto';
    } else {
      bar.style.y = `${gridHeight}px`;
      bar.style.height = '0px';
      bar.style.opacity = '0';
      bar.style.pointerEvents = 'none';
    }
  }
}

function buildWeekly(container, svg, data, gridHeight) {
  const weeks = data.weeks || [];

  container.__weekBars = [];

  for (let i = 0; i < weeks.length; i++) {
    const wk = weeks[i];
    const x = i * STEP + 1.5;
    const barW = CELL - 3;

    const track = svgEl('rect', {
      x,
      y: 0,
      width: barW,
      height: gridHeight,
      rx: barW / 2,
      fill: 'var(--hm-0)',
      opacity: 0.55,
    });

    const bar = svgEl('rect', {
      x,
      y: gridHeight,
      width: barW,
      height: 0,
      rx: barW / 2,
      class: 'week-bar',
    });

    const hover = (ev) => {
      const ctx = container.__ctx;
      const wk = ctx.data.weeks[i];
      const estimated = ctx.activePool ? wk.estimatedPools?.[ctx.activePool] : wk.estimated;
      const val = ctx.activePool ? wk.pools?.[ctx.activePool] || 0 : wk.total || 0;
      ctx.onHover(ev.currentTarget, {
        title: formatTemplate(ctx.msg.tooltip.weekFormat, {
          start: formatShortDate(wk.startDate, ctx.msg),
          end: formatShortDate(wk.endDate, ctx.msg),
        }),
        value: formatTemplate(ctx.msg.tooltip.tokensLabel, { count: formatExactTokens(val, ctx.localeKey) }),
        bar: val > 0 && !ctx.activePool && !wk.estimated ? [wk.in, wk.cr, wk.out] : null,
        sub:
          estimated
            ? ctx.msg.insights.estimated + ' · ' + formatCompactTokens(estimated)
            : val > 0 && !ctx.activePool
            ? formatTemplate(ctx.msg.tooltip.breakdown, {
                in: formatCompactTokens(wk.in),
                cache: formatCompactTokens(wk.cr),
                out: formatCompactTokens(wk.out),
              })
            : '',
      });
    };

    track.addEventListener('mouseenter', hover);
    track.addEventListener('mouseleave', () => container.__ctx.onLeave());
    bar.addEventListener('mouseenter', hover);
    bar.addEventListener('mouseleave', () => container.__ctx.onLeave());

    for (const target of [track, bar]) target.addEventListener('click', ev => {
      ev.stopPropagation();
      const ctx = container.__ctx;
      const val = ctx.activePool ? wk.pools?.[ctx.activePool] || 0 : wk.total || 0;
      if (val > 0) ctx.onSelectWeek?.(wk.startDate);
    });
    svg.appendChild(track);
    svg.appendChild(bar);
    container.__weekBars.push({ bar, i });
  }

  updateWeekly(container, gridHeight);
}

function parseLocalDate(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function fmtLocalDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function renderChart({
  container,
  data,
  viewMode,
  compact = false,
  activePool,
  selectedDate,
  selectedWeek = null,
  focusRange,
  localeKey,
  msg,
  onSelectDate,
  onSelectWeek,
  onSelectTotalDate,
  onHover,
  onLeave,
}) {
  const ctx = {
    data,
    compact,
    activePool,
    selectedDate,
    selectedWeek,
    focusRange,
    localeKey,
    msg,
    onSelectDate,
    onSelectWeek,
    onSelectTotalDate,
    onHover,
    onLeave,
  };
  container.__ctx = ctx;

  if (!data || !Array.isArray(data.days) || data.days.length === 0) {
    container.__dailyKey = null;
    container.__weeklyKey = null;
    container.innerHTML = '';
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = msg.empty.noData;
    container.appendChild(empty);
    return;
  }

  const gridHeight = 7 * STEP - GAP;
  const key = [compact, viewMode, data.range, data.rangeStart, data.rangeEnd, data.days.length, msg.title].join("|");
  if (viewMode === 'daily' && container.__dailyKey === key && container.__cells) {
    updateDaily(container);
    return;
  }
  if (viewMode === 'weekly' && container.__weeklyKey === key && container.__weekBars) {
    updateWeekly(container, gridHeight);
    return;
  }
  container.__dailyKey = viewMode === 'daily' ? key : null;
  container.__weeklyKey = viewMode === 'weekly' ? key : null;
  container.__cells = null;
  container.__weekBars = null;
  container.innerHTML = '';

  const weekCount = data.weekCount || Math.ceil(data.days.length / 7);
  const layoutWeeks = viewMode === 'total' && data.range === 'all' ? 52 : weekCount;
  const gridWidth = layoutWeeks * STEP - GAP;
  const monthY = gridHeight + 17;
  const svgHeight = compact ? gridHeight : monthY + 5;

  const padX = 8;
  const padTop = 13;
  const padBottom = 5;
  const svg = svgEl('svg', {
    class: 'chart-svg',
    viewBox: `${-padX} ${-padTop} ${gridWidth + padX * 2} ${svgHeight + padTop + padBottom}`,
    role: 'img',
    'aria-label': msg.title,
  });

  if (viewMode === 'daily') {
    buildDaily(container, svg, data);
  } else if (viewMode === 'weekly') {
    buildWeekly(container, svg, data, gridHeight);
  } else {
    const isAllRange = data.range === 'all';
    const isYearRange = /^\d{4}$/.test(data.range);
    let points = [];
    let running = 0;
    let totalDayStep = 1;
    let customMarkers = null;
    let incompleteYearEnd = false;
    let captionText = '';

    if (isAllRange) {
      const activeDays = data.days.filter(d => !d.inactive && !d.future);
      const totalSpanDays = Math.max(1, activeDays.length);
      totalDayStep = gridWidth / Math.max(1, totalSpanDays - 1);
      if (totalSpanDays <= 1825) {
        points = activeDays.map((d, idx) => {
          const val = activePool ? d.p?.[activePool] || 0 : d.t || 0;
          running += val;
          return { date: d.d, cum: running, daily: val, x: idx * totalDayStep };
        });
      } else {
        const stride = Math.ceil(totalSpanDays / 1000);
        let bucketVal = 0;
        for (let i = 0; i < totalSpanDays; i++) {
          const d = activeDays[i];
          const val = activePool ? d.p?.[activePool] || 0 : d.t || 0;
          running += val;
          bucketVal += val;
          if (i === 0 || i === totalSpanDays - 1 || val > 0 || i % stride === 0) {
            points.push({ date: d.d, cum: running, daily: val || bucketVal, x: i * totalDayStep });
            bucketVal = 0;
          }
        }
      }

      // Build clean non-overlapping year/month axis markers across the multi-year span.
      customMarkers = [];
      let lastX = -999;
      let lastYear = '';
      let lastMonth = -1;
      for (const pt of points) {
        const yr = pt.date.slice(0, 4);
        const m = Number(pt.date.slice(5, 7)) - 1;
        const isYearStart = yr !== lastYear;
        const isMonthStart = m !== lastMonth;
        if (!isYearStart && !isMonthStart) continue;
        if (isYearStart) {
          if (pt.x - lastX >= 36 || lastX < 0) {
            customMarkers.push({ x: pt.x, label: yr, alignEnd: pt.x > gridWidth - 28 });
            lastX = pt.x;
            lastYear = yr;
            lastMonth = m;
          }
        } else if (totalSpanDays <= 900 && pt.x - lastX >= 42 && pt.x < gridWidth - 36) {
          customMarkers.push({ x: pt.x, label: msg.months[m] || '', alignEnd: false });
          lastX = pt.x;
          lastMonth = m;
        } else {
          lastMonth = m;
        }
      }
      if (customMarkers.length > 0 && customMarkers.at(-1).x < gridWidth - 44 && activeDays.length) {
        const endYr = activeDays.at(-1).d.slice(0, 4);
        if (customMarkers.at(-1).label !== endYr) {
          customMarkers.push({ x: gridWidth, label: endYr, alignEnd: true });
        }
      }
      if (activeDays.length) {
        const startKey = activeDays[0].d;
        const endKey = activeDays.at(-1).d;
        captionText = `${msg.ranges.all} · ${formatShortDate(startKey, msg)} ${startKey.slice(0, 4)} – ${formatShortDate(endKey, msg)} ${endKey.slice(0, 4)}`;
      }
    } else if (isYearRange) {
      const yearDays = data.days.filter(d => !d.inactive);
      const elapsedDays = yearDays.filter(d => !d.future);
      incompleteYearEnd = elapsedDays.length > 0 && elapsedDays.length < yearDays.length;
      totalDayStep = gridWidth / Math.max(1, yearDays.length - 1);
      points = elapsedDays.map((d, idx) => {
        const val = activePool ? d.p?.[activePool] || 0 : d.t || 0;
        running += val;
        return { date: d.d, cum: running, daily: val, x: idx * totalDayStep };
      });
      // Build full 12-month axis markers across Jan 1 – Dec 31
      customMarkers = [];
      let prevMonth = -1;
      for (let i = 0; i < yearDays.length; i++) {
        const m = Number(yearDays[i].d.slice(5, 7)) - 1;
        if (m !== prevMonth) {
          customMarkers.push({ x: i * totalDayStep, label: msg.months[m] || '', alignEnd: false });
          prevMonth = m;
        }
      }
      const startKey = yearDays[0]?.d;
      const endKey = elapsedDays.at(-1)?.d || startKey;
      if (startKey && endKey) {
        captionText = `${data.range} · ${formatShortDate(startKey, msg)} – ${formatShortDate(endKey, msg)}`;
      }
    } else {
      const activeDays = data.days.filter(d => !d.future && !d.inactive);
      const firstDay = data.days.indexOf(activeDays[0]);
      totalDayStep = gridWidth / Math.max(1, data.days.length - 1);
      points = activeDays.map((d, idx) => {
        const val = activePool ? d.p?.[activePool] || 0 : d.t || 0;
        running += val;
        return {
          date: d.d,
          cum: running,
          daily: val,
          x: (idx + firstDay) * totalDayStep,
        };
      });
      const totalVal = activePool ? data.stats?.pools?.[activePool] || 0 : data.stats?.totalTokens || 0;
      captionText = formatTemplate(msg.totalSummary, {
        total: formatCompactTokens(totalVal),
        streak: `${(data.poolStats?.[activePool] || data.stats)?.longestStreak || 0}${msg.units.days}`,
      });
    }
    const maxCum = running || 1;
    const topPad = 24;
    const usableH = gridHeight - topPad;

    const caption = svgEl('text', { x: 0, y: 11, class: 'total-caption' });
    caption.textContent = captionText;
    svg.appendChild(caption);

    const coords = points.map((pt) => ({ ...pt, y: gridHeight - (pt.cum / maxCum) * usableH }));

    const defs = svgEl('defs');
    const grad = svgEl('linearGradient', { id: 'trace-cum-grad', x1: '0', y1: '0', x2: '0', y2: '1' });
    grad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': 'var(--hm-3)', 'stop-opacity': '0.45' }));
    grad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': 'var(--hm-1)', 'stop-opacity': '0.02' }));
    defs.appendChild(grad);
    svg.appendChild(defs);

    if (coords.length > 1) {
      // Soften subpixel stair steps. Keep endpoints, long plateaus and large jumps.
      // Only the drawn y coordinates change. Tooltips use the original samples.
      const linePoints = coords.map((pt, i) => {
        if (i < 2 || i >= coords.length - 2) return pt;
        const prev = coords[i-1].y, next = coords[i+1].y;
        if (prev - pt.y > 1.6 || pt.y - next > 1.6) return pt;
        const avg = (coords[i-2].y + 4*prev + 6*pt.y + 4*next + coords[i+2].y) / 16;
        const y = Math.max(next, pt.y - .45, Math.min(prev, pt.y + .45, avg));
        return {...pt, y};
      });
      const lineD = buildMonotonePath(linePoints);
      const areaD = `${lineD} L${coords[coords.length - 1].x.toFixed(5)},${gridHeight} L${coords[0].x.toFixed(5)},${gridHeight} Z`;
      svg.appendChild(svgEl('path', { d: areaD, fill: 'url(#trace-cum-grad)' }));
      svg.appendChild(
        svgEl('path', {
          class: 'total-line',
          d: lineD,
          fill: 'none',
          stroke: 'var(--hm-4)',
          'stroke-width': 2,
          'shape-rendering': 'geometricPrecision',
          'vector-effect': 'non-scaling-stroke',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        })
      );

      // T2 incomplete-year baseline track: solid elapsed rail, vertical today anchor, dashed remaining year rail.
      if (incompleteYearEnd) {
        const endPt = coords[coords.length - 1];
        svg.appendChild(
          svgEl('line', {
            x1: 0,
            y1: gridHeight,
            x2: endPt.x,
            y2: gridHeight,
            stroke: 'var(--trace-border)',
            'stroke-width': 1,
            'pointer-events': 'none',
          })
        );
        svg.appendChild(
          svgEl('line', {
            x1: endPt.x,
            y1: Math.min(gridHeight, endPt.y + 4),
            x2: endPt.x,
            y2: gridHeight,
            stroke: 'var(--hm-4)',
            'stroke-opacity': 0.34,
            'stroke-width': 1,
            'stroke-dasharray': '2 3',
            'pointer-events': 'none',
          })
        );
        svg.appendChild(
          svgEl('line', {
            x1: endPt.x,
            y1: gridHeight,
            x2: gridWidth,
            y2: gridHeight,
            stroke: 'var(--trace-fg-faint)',
            'stroke-opacity': 0.48,
            'stroke-width': 1.25,
            'stroke-dasharray': '3.5 4',
            'pointer-events': 'none',
          })
        );
      }

      if (running > 0) {
        const endPt = coords[coords.length - 1];
        svg.appendChild(
          svgEl('circle', {
            cx: endPt.x,
            cy: endPt.y,
            r: 3,
            fill: 'var(--hm-4)',
            stroke: 'var(--trace-card)',
            'stroke-width': 1.4,
          })
        );
      }
    }

    const pinnedGuide = svgEl('line', {
      x1: 0,
      y1: topPad - 6,
      x2: 0,
      y2: gridHeight,
      stroke: 'var(--trace-fg)',
      'stroke-width': 1,
      opacity: 0,
      'pointer-events': 'none',
    });
    const pinnedHalo = svgEl('circle', {
      cx: 0,
      cy: 0,
      r: 6,
      fill: 'var(--hm-4)',
      opacity: 0,
      'pointer-events': 'none',
    });
    const pinnedDot = svgEl('circle', {
      cx: 0,
      cy: 0,
      r: 3.5,
      fill: 'var(--hm-4)',
      stroke: 'var(--trace-fg)',
      'stroke-width': 1.5,
      opacity: 0,
      'pointer-events': 'none',
    });
    const pinnedMatch = selectedDate ? coords.find((pt) => pt.date === selectedDate) : null;
    if (pinnedMatch) {
      pinnedGuide.setAttribute('x1', pinnedMatch.x);
      pinnedGuide.setAttribute('x2', pinnedMatch.x);
      pinnedGuide.setAttribute('opacity', '0.42');
      pinnedHalo.setAttribute('cx', pinnedMatch.x);
      pinnedHalo.setAttribute('cy', pinnedMatch.y);
      pinnedHalo.setAttribute('opacity', '0.24');
      pinnedDot.setAttribute('cx', pinnedMatch.x);
      pinnedDot.setAttribute('cy', pinnedMatch.y);
      pinnedDot.setAttribute('opacity', '1');
    }
    svg.appendChild(pinnedGuide);
    svg.appendChild(pinnedHalo);
    svg.appendChild(pinnedDot);

    const hoverGuide = svgEl('line', {
      x1: 0,
      y1: 0,
      x2: 0,
      y2: gridHeight,
      stroke: 'var(--trace-fg-faint)',
      'stroke-width': 1,
      'stroke-dasharray': '2,2',
      opacity: 0,
    });
    const hoverDot = svgEl('circle', {
      cx: 0,
      cy: 0,
      r: 3.5,
      fill: 'var(--hm-4)',
      stroke: 'var(--trace-card)',
      'stroke-width': 1.5,
      opacity: 0,
    });
    svg.appendChild(hoverGuide);
    svg.appendChild(hoverDot);

    if (coords.length === 1) {
      svg.appendChild(svgEl('circle', {cx: coords[0].x, cy: coords[0].y, r: 3, fill: 'var(--hm-4)'}));
    }
    const overlay = svgEl('rect', {
      x: coords.length ? coords[0].x - totalDayStep / 2 : 0,
      y: 0,
      width: coords.length ? (coords.at(-1).x - coords[0].x) + totalDayStep : 0,
      height: gridHeight,
      fill: 'transparent',
      style: 'cursor: pointer',
    });
    const inspectPoint = (ev) => {
      if (coords.length === 0) return;
      const rect = svg.getBoundingClientRect();
      const relX = ((ev.clientX - rect.left) / rect.width) * (gridWidth + padX * 2) - padX;
      let nearestIdx = 0;
      let best = Math.abs(relX - coords[0].x);
      for (let i = 1; i < coords.length; i++) {
        const dist = Math.abs(relX - coords[i].x);
        if (dist < best) {
          best = dist;
          nearestIdx = i;
        }
      }
      const nearest = coords[nearestIdx];
      if (ev.type === 'click') {
        ev.stopPropagation();
        let target = nearest;
        if (!target.daily) {
          for (let offset = 1; offset <= 2; offset++) {
            const left = coords[nearestIdx - offset];
            const right = coords[nearestIdx + offset];
            if (left?.daily) { target = left; break; }
            if (right?.daily) { target = right; break; }
          }
        }
        onSelectTotalDate?.(target.date);
        return;
      }
      hoverGuide.setAttribute('x1', nearest.x);
      hoverGuide.setAttribute('x2', nearest.x);
      hoverGuide.setAttribute('opacity', '0.7');
      hoverDot.setAttribute('cx', nearest.x);
      hoverDot.setAttribute('cy', nearest.y);
      hoverDot.setAttribute('opacity', '1');

      const title = isAllRange
        ? `${formatShortDate(nearest.date, msg)}, ${nearest.date.slice(0, 4)}`
        : formatShortDate(nearest.date, msg);
      onHover(hoverDot, {
        title,
        value: formatExactTokens(nearest.cum, localeKey),
        bar: null,
        sub: nearest.daily > 0 ? `+${formatExactTokens(nearest.daily, localeKey)}` : '',
      });
    };
    overlay.addEventListener('mousemove', inspectPoint);
    overlay.addEventListener('click', inspectPoint);
    overlay.addEventListener('mouseleave', () => {
      hoverGuide.setAttribute('opacity', '0');
      hoverDot.setAttribute('opacity', '0');
      onLeave();
    });
    svg.appendChild(overlay);

    if (customMarkers) {
      for (const mk of customMarkers) {
        const label = svgEl('text', {
          x: mk.alignEnd ? gridWidth : mk.x,
          y: monthY,
          'text-anchor': mk.alignEnd ? 'end' : 'start',
          class: 'month-label',
        });
        label.textContent = mk.label;
        svg.appendChild(label);
      }
      container.appendChild(svg);
      return;
    }
  }

  const markers = compact ? [] : getMonthMarkers(data.days, weekCount, msg.months);
  for (const mk of markers) {
    const label = svgEl('text', {
      x: mk.alignEnd ? gridWidth : mk.weekIdx * STEP,
      y: monthY,
      'text-anchor': mk.alignEnd ? 'end' : 'start',
      class: 'month-label',
    });
    label.textContent = mk.label;
    svg.appendChild(label);
  }

  container.appendChild(svg);
}
