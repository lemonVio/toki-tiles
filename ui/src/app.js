import { createInkEditor } from './ink-editor.js';
import { enhanceSelect, closeCustomSelects, isCustomSelectOpen } from './custom-select.js';
import {anchorPanel, createDashboard} from './dashboard.js';
import { rankedPools, rankedVendors, prepareVendors, createPoolPicker } from './pool-picker.js';
import {
  formatCompactTokens,
  formatExactTokens,
  formatShortDate,
  formatTemplate,
  getMessages,
  shortModelName,
} from './i18n.js';
import { renderChart } from './heatmap.js';
import { clearSignatureCache, renderShareCard, SHARE_FIELDS, DEFAULT_FIELDS } from './share-card.js';
import { createColorPicker } from './color-picker.js';
import {
  ACCENT_SWATCHES,
  BG_SWATCHES,
  THEME_PRESETS,
  applyThemeTokens,
  getEffectiveColors,
  resolveEffectiveScheme,
} from './themes.js';
import { createTransport } from './transport.js';

import { FAMILIES, vendorGroups, groupFor, matchesFilter, vendorLabel } from '../../src/core/families.mjs';
const POOL_COLORS = Object.fromEntries(Object.keys(FAMILIES).map(id => [id, 'var(--pool-' + id + ')']));

for(const [key,[first]] of Object.entries(vendorGroups)) POOL_COLORS[key]=POOL_COLORS[first];

const state = {
  data: null,
  prefs: {
    viewMode: 'daily',
    range: 'rolling52w',
    source: 'all',
    colorScheme: 'auto',
    themePreset: 'celadon',
    customBg: '',
    customAccent: '',
    ...JSON.parse(document.documentElement.dataset.appearance || '{}'),
  },
  hostContext: {},
  activePool: null,
  selectedDate: null,
  selectedWeek: null,
  lastGridRange: 'rolling52w',
  focusStat: null,
  openPopover: null, // 'source' | 'range' | 'theme' | 'pools' | null
  activeColorEditor: null, // 'customBg' | 'customAccent' | null
  shareCanvas: null,
};

const $ = (id) => document.getElementById(id);

function getLocaleKey() {
  return 'en';
}

function getMsg() {
  return getMessages(getLocaleKey());
}

function getColorScheme() {
  return resolveEffectiveScheme(state.prefs, state.hostContext);
}

const transport = createTransport({
  onData: (structured) => {
    const refresh = structured && state.data;
    if (structured) {
      state.data = prepareVendors(structured);
      if (structured.prefs) {
        state.prefs = { ...state.prefs, ...structured.prefs };
        if (state.prefs.range !== 'all') state.lastGridRange = state.prefs.range;
        else if (state.prefs.viewMode !== 'total') state.prefs.viewMode = 'total';
      }
    }
    if (refresh) transitionValues(renderAll, true);
    else renderAll();
  },
  onHostContext: (ctx) => {
    state.hostContext = { ...state.hostContext, ...ctx };
    renderAll();
  },
});

let saving = Promise.resolve();
function persistPrefs(patch) {
  state.prefs = { ...state.prefs, ...patch };
  // Serialize preference writes so slow responses cannot restore an older selection.
  saving = saving.then(() => transport.savePrefs(patch)).catch(() => {});
  return saving;
}

let loadSequence = 0;
let loading = false;
let lastRefresh = 0;
const busy = () => dashboard.editor.open || state.openPopover || pinned || $('source-details').open || !$('share-modal').classList.contains('hidden') ||
  $('tooltip').classList.contains('visible') || document.activeElement?.matches('input, textarea');
async function reloadData(overrides = {}) {
  const seq = ++loadSequence;
  loading = true;
  const filter = Boolean(overrides.source || overrides.range || overrides.recordedOnly !== undefined);
  try {
    const data = await transport.fetchData({
      range: overrides.range ?? (state.data && state.prefs.range),
      source: overrides.source ?? (state.data && state.prefs.source),
      filter,
      recordedOnly: overrides.recordedOnly ?? state.data?.recordedOnly ?? false,
    });
    if (seq !== loadSequence || !data) return;
    if (overrides.background && busy()) return;
    lastRefresh = Date.now();
    if (!state.data && data.prefs) {
      state.prefs = { ...state.prefs, ...data.prefs };
      if (state.prefs.range !== 'all') state.lastGridRange = state.prefs.range;
      else if (state.prefs.viewMode !== 'total') state.prefs.viewMode = 'total';
    }
    const refresh = Boolean(state.data);
    // Commit filter and displayed data together, after the winning request succeeds.
    if (overrides.selection) {
      state.activePool = state.focusStat = state.selectedDate = state.selectedWeek = null;
      if (overrides.source) persistPrefs({source:overrides.source});
      if (overrides.range) {
        if (overrides.range !== 'all') state.lastGridRange = overrides.range;
        const patch = {range:overrides.range};
        if (overrides.viewMode) patch.viewMode = overrides.viewMode;
        persistPrefs(patch);
      }
    }
    state.data = prepareVendors(data);
    if (state.activePool && !rankedPools(data).includes(state.activePool)) state.activePool = null;
    if (filter || refresh) transitionValues(renderAll, !filter);
    else renderAll();
  } catch {
    if (seq !== loadSequence) return;
    $('recorded-only').checked = Boolean(state.data?.recordedOnly);
    if (overrides.windowChanged && state.data) renderActiveChart();
    $('read-status').classList.remove('hidden');
    $('read-status').textContent = getMsg().insights.failed;
    if (!state.data) { $('card').classList.remove('reading-data'); $('chart-inner').replaceChildren(); }
  } finally {
    if (seq === loadSequence) loading = false;
  }
}

function setOpenPopover(name) {
  dismissDetail();
  state.openPopover = state.openPopover === name ? null : name;
  if (state.openPopover !== 'theme') state.activeColorEditor = null;
  syncPopoverVisibility();
}

function positionPopover(btn, menu, { align = 'left', preferAbove = false } = {}) {
  if (!btn || !menu || menu.classList.contains('hidden')) return;
  const r = btn.getBoundingClientRect();
  if (!r.width && !r.height) return;
  const caption = Math.max(8, $('titlebar').getBoundingClientRect().bottom);
  menu.style.position = 'fixed';
  menu.style.inset = 'auto';
  menu.style.zIndex = '45';
  menu.style.maxHeight = '';
  const w = Math.min(menu.offsetWidth || 200, innerWidth - 16);
  const h = menu.scrollHeight || menu.offsetHeight || 160;
  let left = align === 'right' ? r.right - w : r.left;
  left = Math.max(8, Math.min(innerWidth - w - 8, left));
  const belowRoom = innerHeight - 8 - (r.bottom + 7);
  const aboveRoom = r.top - 7 - caption;
  let top, maxH;
  if (preferAbove) {
    if (aboveRoom >= Math.min(h, 180) || aboveRoom >= belowRoom) {
      maxH = Math.max(120, aboveRoom);
      top = Math.max(caption, r.top - 7 - Math.min(h, maxH));
    } else {
      maxH = Math.max(120, belowRoom);
      top = r.bottom + 7;
    }
  } else if (belowRoom >= Math.min(h, 200) || belowRoom >= aboveRoom) {
    maxH = Math.max(140, belowRoom);
    top = r.bottom + 7;
  } else {
    maxH = Math.max(140, aboveRoom);
    top = Math.max(caption, r.top - 7 - Math.min(h, maxH));
  }
  menu.style.left = Math.round(left) + 'px';
  menu.style.top = Math.round(top) + 'px';
  menu.style.maxHeight = Math.round(Math.min(maxH, innerHeight - caption - 8)) + 'px';
}

function positionOpenPopover() {
  if (state.openPopover === 'theme') anchorPanel($('theme-popover'), $('btn-theme'));
  const map = {
    source: ['source-btn', 'source-menu', { align: 'left' }],
    range: ['range-btn', 'range-menu', { align: 'left' }],
    pools: ['pool-more', 'pool-menu', { align: 'right', preferAbove: true }],
  };
  const cfg = map[state.openPopover];
  if (cfg) positionPopover($(cfg[0]), $(cfg[1]), cfg[2]);
}

function closeAllPopovers() {
  closeCustomSelects();
  if (state.openPopover) {
    state.openPopover = null;
    state.activeColorEditor = null;
    syncPopoverVisibility();
  }
}

function syncPopoverVisibility() {
  const map = [
    ['source', 'source-btn', 'source-menu'],
    ['range', 'range-btn', 'range-menu'],
    ['pools', 'pool-more', 'pool-menu'],
  ];
  for (const [key, btnId, menuId] of map) {
    const open = state.openPopover === key;
    $(btnId)?.classList.toggle('open', open);
    $(menuId)?.classList.toggle('hidden', !open);
    if (key === 'pools') $(btnId)?.setAttribute('aria-expanded', String(open));
  }
  const themeOpen = state.openPopover === 'theme';
  $('btn-theme')?.classList.toggle('open', themeOpen);
  $('btn-theme').setAttribute('aria-expanded', String(themeOpen));
  $('theme-modal')?.classList.toggle('hidden', !themeOpen);
  $('theme-popover')?.classList.toggle('hidden', !themeOpen);
  positionOpenPopover();
}

let themeTransition;
function switchTheme(patch) {
  const apply = () => { persistPrefs(patch); renderAll(); };
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return apply();
  // The title bar, chart and background should change as one surface.
  themeTransition?.skipTransition();
  document.documentElement.classList.add('changing-theme');
  const transition = themeTransition = document.startViewTransition(apply);
  transition.ready.catch(()=>{});
  transition.finished.finally(()=>{
    if (themeTransition === transition) {
      document.documentElement.classList.remove('changing-theme');
      themeTransition = null;
    }
  });
}

function applyTheme() {
  const scheme = getColorScheme();
  document.documentElement.dataset.palette = state.prefs.customBg || state.prefs.customAccent
    ? state.prefs.customPattern || 'plain' : state.prefs.themePreset;
  for (const [id, family] of Object.entries(FAMILIES)) document.documentElement.style.setProperty('--pool-' + id, family[scheme]);
  transport.applyTheme({ ...state.hostContext, theme: scheme });
  applyThemeTokens(state.prefs, scheme);
}

function showTooltip(anchorEl, { title, value, sub, bar, items, skills, hours, months }, pin = false) {
  const tooltip = $('tooltip');
  if (!tooltip || !anchorEl || pinned || state.openPopover) return;
  clearTimeout(leaveTimer);
  clearTimeout(hoverTimer);
  previewGroup = null;

  const search = $('skill-filter');
  const searchable = Boolean(skills && pin && items?.length);
  tooltip.classList.toggle('day-tip', anchorEl.matches('.hm-cell'));
  tooltip.classList.toggle('calendar-tip', Boolean(months?.length));
  tooltip.classList.toggle('skill-detail', searchable);
  tooltip.setAttribute('role', searchable || (pin && months?.length) ? 'dialog' : 'tooltip');
  tooltip.setAttribute('aria-label', title || '');
  search.classList.toggle('hidden', !searchable);
  search.value = '';
  if (skills) {
    value = String(items.length);
    if (!pin && items.length > 5) {
      sub = 'Click to browse all skills';
      items = items.slice(0, 5);
    }
  }
  if (!pin && !skills && items?.length > 8) {
    const count = items.length;
    items = items.slice(0, 8);
    sub = [sub, 'Top 8 of ' + count].filter(Boolean).join(' · ');
  }
  $('tooltip-date').textContent = title || '';
  $('tooltip-count').textContent = value || '';

  const barEl = $('tooltip-bar');
  const total = bar ? bar.reduce((a, b) => a + (Number(b) || 0), 0) : 0;
  if (bar && total > 0) {
    const segs = barEl.children;
    for (let i = 0; i < 3; i++) {
      const v = Math.max(0, Number(bar[i]) || 0);
      segs[i].style.flexGrow = String(v);
      segs[i].style.display = v > 0 ? 'block' : 'none';
    }
    barEl.style.display = 'flex';
  } else {
    barEl.style.display = 'none';
  }

  const subEl = $('tooltip-sub');
  if (sub) {
    subEl.textContent = sub;
    subEl.style.display = 'block';
  } else {
    subEl.textContent = '';
    subEl.style.display = 'none';
  }

  const listEl = $('tooltip-list');
  listEl.innerHTML = '';
  if (months?.length) {
    const plot = document.createElement('div');
    plot.className = 'month-plot';
    const peak = Math.max(...months.map(([,info])=>info.days));
    const readout=document.createElement('div');
    readout.className='month-readout';
    readout.setAttribute('aria-live','polite');
    let selected;
    for (const [month, {days:count,tokens}] of months) {
      const col = document.createElement('button');
      col.type='button';
      col.tabIndex=pin?0:-1;
      const description=month+'  \u00b7  '+count+' active days  \u00b7  '+formatExactTokens(tokens,getLocaleKey())+' tokens';
      col.setAttribute('aria-label',description);
      col.setAttribute('aria-pressed','false');
      if (count === peak) col.className = 'peak';
      const bar = document.createElement('i');
      bar.style.height = Math.max(1, count * 1.6) + 'px';
      const label = getMsg().months[Number(month.slice(5)) - 1];
      col.append(String(count), bar, label);
      if (month.endsWith('-01') || month === months[0][0]) col.dataset.year = month.slice(0,4);
      col.onpointerenter=()=>{readout.textContent=description};
      col.onclick=()=>{
        selected?.setAttribute('aria-pressed','false');
        selected=col;
        col.setAttribute('aria-pressed','true');
        readout.textContent=description;
      };
      plot.append(col);
    }
    listEl.append(plot);
    if(pin){
      listEl.append(readout);
      plot.lastChild.click();
      plot.onpointerleave=()=>{readout.textContent=selected.getAttribute('aria-label')};
    }
  }
  if (hours?.length === 24) {
    const plot = document.createElement('div');
    plot.className = 'hour-plot';
    plot.setAttribute('aria-hidden', 'true');
    const peak = Math.max(1, ...hours);
    for (const tokens of hours) {
      const column = document.createElement('i');
      column.style.height = (tokens / peak * 100) + '%';
      if (tokens === peak) column.className = 'peak';
      plot.append(column);
    }
    const axis = document.createElement('div');
    axis.className = 'hour-axis';
    for (const hour of ['00', '06', '12', '18', '24']) {
      const tick = document.createElement('span');
      tick.textContent = hour;
      axis.append(tick);
    }
    listEl.append(plot, axis);
  }
  if (Array.isArray(items) && items.length > 0) {
    for (const it of items) {
      const row = document.createElement('div');
      row.className = skills ? 'tooltip-list-row skill-row' : 'tooltip-list-row';
      if (skills) row.title = it.label + ' · ' + it.val;
      if (Number.isFinite(it.share)) {
        row.classList.add('rank-row');
        row.style.setProperty('--portion', Math.min(100, Math.max(0, it.share * 100)) + '%');
        row.style.setProperty('--rank-color', it.color || 'var(--trace-accent)');
      }
      const left = document.createElement('span');
      left.className = 'tooltip-list-left';
      if (it.color) {
        const dot = document.createElement('span');
        dot.className = 'pool-dot';
        dot.style.background = it.color;
        left.appendChild(dot);
      }
      const lbl = document.createElement('span');
      lbl.textContent = it.label;
      left.appendChild(lbl);

      const val = document.createElement('span');
      val.className = 'tooltip-list-val';
      val.textContent = it.val;

      row.appendChild(left);
      row.appendChild(val);
      listEl.appendChild(row);
    }
  }
  listEl.style.display = listEl.childElementCount ? 'flex' : 'none';

  const a = (anchorEl.closest('.milestone-cell,.inline-stat') || anchorEl).getBoundingClientRect();
  tooltip.scrollTop = 0;
  const w = tooltip.offsetWidth;
  const monthPlot=listEl.querySelector('.month-plot');
  if(monthPlot) monthPlot.scrollLeft=monthPlot.scrollWidth;
  const h = tooltip.offsetHeight;
  const rightAlign = anchorEl.matches('.metric-val, .drawer-more-badge');
  let left = rightAlign ? a.right - w : a.left + a.width / 2 - w / 2;
  const inset = Math.max(8, $('titlebar').getBoundingClientRect().bottom);
  const preferBelow = Boolean(anchorEl.closest('#milestone-strip, .card-header'));
  let top;
  if (preferBelow) {
    top = a.bottom + 9;
    if (top + h > innerHeight - 8 && a.top - h - 9 >= inset) top = a.top - h - 9;
  } else {
    top = a.top - h - 9;
    if (top < inset && a.bottom + h + 9 <= innerHeight - 8) top = a.bottom + 9;
  }
  tooltip.style.left = Math.round(Math.max(8, Math.min(innerWidth - w - 8, left))) + 'px';
  tooltip.style.top = Math.round(Math.max(inset, Math.min(innerHeight - h - 8, top))) + 'px';
  tooltip.classList.add('visible');
}

let pinned = null;
let hoverTimer;
let leaveTimer;
let previewGroup = null;

function dismissDetail() {
  previewGroup = null;
  clearTimeout(hoverTimer);
  clearTimeout(leaveTimer);
  pinned?.setAttribute('aria-expanded', 'false');
  pinned = null;
  $('tooltip').classList.remove('pinned', 'visible', 'skill-detail');
  $('skill-filter').classList.add('hidden');
}

function hideTooltip() {
  previewGroup = null;
  if (!pinned) $('tooltip').classList.remove('visible');
}

function attachDetail(el, content, anchor = el) {
  el.classList.add('interactive');
  const canPin = content.skills || content.pin || el.id === 'drawer-more-badge';
  if (canPin) {
    el.setAttribute('aria-expanded', 'false');
    el.setAttribute('aria-controls', 'tooltip');
  } else {
    el.classList.add('preview-only');
  }
  const open = (pin = false) => {
    if (!pinned && el.isConnected && !state.openPopover) showTooltip(anchor, content, pin);
  };
  const preview = ev => {
    if (ev.pointerType === 'touch') return;
    clearTimeout(hoverTimer);
    clearTimeout(leaveTimer);
    const group = el.parentElement;
    const adjacent = previewGroup === group && $('tooltip').classList.contains('visible');
    if (!adjacent) hideTooltip();
    const delay = adjacent ? 85 : el.matches('.metric-row') ? 180 : 200;
    hoverTimer = setTimeout(() => {
      open();
      if (!pinned && $('tooltip').classList.contains('visible')) previewGroup = group;
    }, ev.type === 'pointerenter' ? delay : 0);
  };
  const leave = () => {
    clearTimeout(hoverTimer);
    leaveTimer = setTimeout(hideTooltip, 100);
  };
  el.onpointerenter = preview;
  el.onpointerleave = leave;
  el.onfocus = () => { if (el.matches(':focus-visible')) preview({}); };
  el.onblur = leave;
  el.onclick = ev => {
    ev.stopPropagation();
    if (!canPin) {
      closeAllPopovers();
      if (pinned) dismissDetail();
      if (ev.pointerType === 'touch') open();
      return;
    }
    const wasPinned = pinned === el;
    dismissDetail();
    closeAllPopovers();
    if (wasPinned) return;
    open(true);
    pinned = el;
    el.setAttribute('aria-expanded', 'true');
    $('tooltip').classList.add('pinned');
    if (content.months && ev.detail === 0) $('tooltip-list').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    if (content.skills && ev.detail === 0) $('skill-filter').focus({ preventScroll: true });
  };
}

function selectDate(date, toggle = false, focusStat = null, { switchToDaily = false } = {}) {
  state.focusStat = focusStat;
  state.selectedWeek = null;
  if (!date) {
    state.selectedDate = null;
  } else {
    const day = state.data?.days.find(d => d.d === date);
    const value = state.activePool ? day?.p?.[state.activePool] : day?.t;
    state.selectedDate = value && !(toggle && date === state.selectedDate) ? date : null;
  }
  if (switchToDaily && state.prefs.viewMode !== 'daily') persistPrefs({ viewMode: 'daily' });
  closeAllPopovers();
  renderAll();
  if (state.selectedDate && state.prefs.viewMode === 'daily') {
    const rect = document.querySelector('.hm-cell.selected');
    rect?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

function selectWeek(weekStart) {
  dismissDetail();
  state.focusStat = null;
  state.selectedDate = null;
  state.selectedWeek = weekStart && state.selectedWeek !== weekStart ? weekStart : null;
  closeAllPopovers();
  renderActiveChart();
  renderDayDrawer();
}

function renderDayDrawer() {
  const drawer = $('day-drawer');
  const msg = getMsg();
  const localeKey = getLocaleKey();
  const actionBtn = $('drawer-action');
  actionBtn.classList.add('hidden');
  actionBtn.onclick = null;
  const modelDot = $('drawer-model-dot');
  const modelEl = $('drawer-model');
  const moreBadge = $('drawer-more-badge');
  const sessWrap = $('drawer-sessions');
  const sepEl = drawer.querySelector('.drawer-sep');

  if (!state.data) {
    drawer.classList.remove('open');
    return;
  }

  const effectivePool = state.activePool;
  const showSourceTag = (state.prefs.source || 'all') === 'all' && (state.data.availableSources?.length || 0) > 1;

  const renderSessions = (sessions) => {
    sessWrap.innerHTML = '';
    const topTwo = (sessions || []).slice(0, 2);
    if (topTwo.length === 0) {
      const empty = document.createElement('span');
      empty.textContent = msg.drawer.noSessions;
      sessWrap.appendChild(empty);
      return;
    }
    for (const s of topTwo) {
      const pill = document.createElement('span');
      pill.className = 'session-pill';
      pill.title = s.title || msg.drawer.untitledSession;

      const sDot = document.createElement('span');
      sDot.className = 'pool-dot';
      sDot.style.background = POOL_COLORS[s.pool] || POOL_COLORS.other;
      pill.appendChild(sDot);

      if (showSourceTag && s.sourceShort) {
        const srcEl = document.createElement('span');
        srcEl.className = 'session-src';
        srcEl.textContent = s.sourceShort;
        pill.appendChild(srcEl);
      }

      const name = document.createElement('span');
      name.className = 'session-name';
      name.textContent = s.title || msg.drawer.untitledSession;
      pill.appendChild(name);

      const count = document.createElement('span');
      count.className = 'session-tok';
      count.textContent = formatCompactTokens(s.tokens);
      pill.appendChild(count);

      sessWrap.appendChild(pill);
    }
  };

  const renderModels = (modelsList) => {
    const topModelObj = modelsList[0];
    if (topModelObj) {
      const color = POOL_COLORS[topModelObj.pool] || POOL_COLORS.other;
      modelDot.style.background = color;
      modelDot.classList.remove('hidden');
      modelEl.textContent = shortModelName(topModelObj.name);
      modelEl.style.color = color;
      modelEl.hidden = false;
      attachDetail(modelEl, { title: topModelObj.name,
        value: formatExactTokens(topModelObj.tokens, getLocaleKey()) + ' tokens', pin: true });
      if (sepEl) sepEl.classList.remove('hidden');
    } else {
      modelDot.classList.add('hidden');
      modelEl.hidden = true;
      modelEl.textContent = '';
      if (sepEl) sepEl.classList.add('hidden');
    }

    if (modelsList.length > 1) {
      moreBadge.textContent = formatTemplate(msg.drawer.moreModels, { count: modelsList.length - 1 });
      moreBadge.classList.remove('hidden');
      attachDetail(moreBadge, {
        title: msg.drawer.modelsUsed,
        value: String(modelsList.length),
        items: modelsList.map(m => ({
          color: POOL_COLORS[m.pool] || POOL_COLORS.other,
          label: m.name, val: formatExactTokens(m.tokens, getLocaleKey()),
        })),
      });
    } else {
      moreBadge.classList.add('hidden');
    }
  };

  // Case 1: Weekly selection — aggregate the selected week without leaving Weekly view
  if (state.prefs.viewMode === 'weekly' && state.selectedWeek) {
    const wk = (state.data.weeks || []).find(w => w.startDate === state.selectedWeek);
    const wkTok = wk ? (effectivePool ? wk.pools?.[effectivePool] || 0 : wk.total || 0) : 0;
    if (!wk || wkTok <= 0) {
      drawer.classList.remove('open');
      return;
    }
    const weekDays = state.data.days.filter(d => !d.inactive && !d.future && d.d >= wk.startDate && d.d <= wk.endDate);
    const modelMap = new Map();
    const sessionMap = new Map();
    let peakDay = null;
    let peakVal = 0;
    for (const d of weekDays) {
      const dv = effectivePool ? d.p?.[effectivePool] || 0 : d.t || 0;
      if (dv > peakVal) {
        peakVal = dv;
        peakDay = d;
      }
      const det = state.data.dayDetails?.[d.d];
      if (!det) continue;
      for (const m of det.models || []) {
        if (effectivePool && !matchesFilter(m.pool, effectivePool)) continue;
        const prev = modelMap.get(m.name);
        if (prev) prev.tokens += m.tokens;
        else modelMap.set(m.name, { name: m.name, pool: m.pool, tokens: m.tokens });
      }
      const daySessions = effectivePool ? det.poolSessions?.[effectivePool] : det.sessions;
      for (const s of daySessions || []) {
        const key = s.id || `${s.source}:${s.title}`;
        const prev = sessionMap.get(key);
        if (prev) prev.tokens += s.tokens;
        else sessionMap.set(key, { ...s });
      }
    }
    const modelsForWeek = [...modelMap.values()].sort((a, b) => b.tokens - a.tokens);
    const weekSessions = [...sessionMap.values()].sort((a, b) => b.tokens - a.tokens);
    $('drawer-date').textContent =
      formatShortDate(wk.startDate, msg) + ' – ' + formatShortDate(wk.endDate, msg) + ' · ' + formatExactTokens(wkTok, localeKey);
    renderModels(modelsForWeek);
    renderSessions(weekSessions);
    if (peakDay) {
      actionBtn.textContent = 'Peak day ›';
      actionBtn.onclick = ev => {
        ev.stopPropagation();
        selectDate(peakDay.d, false, null, { switchToDaily: true });
      };
      actionBtn.classList.remove('hidden');
    }
    $('drawer-close').setAttribute('aria-label', msg.share.close);
    drawer.classList.add('open');
    return;
  }

  if (!state.selectedDate) {
    drawer.classList.remove('open');
    return;
  }

  const day = state.data.days.find((d) => d.d === state.selectedDate);
  const detail = state.data.dayDetails?.[state.selectedDate];
  const tok = day ? (effectivePool ? day.p?.[effectivePool] || 0 : day.t || 0) : 0;

  // Case 2: Daily mode, Weekly-switch, or Total pinned date
  if (!day || tok === 0 || !detail) {
    drawer.classList.remove('open');
    return;
  }

  $('drawer-date').textContent = formatShortDate(state.selectedDate, msg) + ' · ' + formatExactTokens(tok, localeKey);
  const modelsForDay = effectivePool
    ? (detail.models || []).filter((m) => matchesFilter(m.pool,effectivePool))
    : detail.models || [];
  renderModels(modelsForDay);
  const sessions = effectivePool ? detail.poolSessions?.[effectivePool] : detail.sessions;
  renderSessions(sessions);

  $('drawer-close').setAttribute('aria-label', msg.share.close);
  drawer.classList.add('open');
}

function renderQuotaStats() {
  const quotaWrap = $('quota-stats');
  const data = state.data;
  const msg = getMsg();
  quotaWrap.innerHTML = '';
  if (!data?.quota) return;

  const effectivePool = state.activePool;
  const pickVal = (win) => (effectivePool ? win?.pools?.[effectivePool] || 0 : win?.total || 0);
  const items = [
    { label: msg.footer.today, val: formatCompactTokens(pickVal(data.quota.today)) },
    { label: msg.footer.windowWeek, val: formatCompactTokens(pickVal(data.quota.thisWeek)) },
    { label: msg.footer.windowMonth, val: formatCompactTokens(pickVal(data.quota.thisMonth)) },
  ];

  items.forEach((item, idx) => {
    if (idx > 0) {
      const sep = document.createElement('span');
      sep.textContent = '·';
      sep.style.opacity = '0.35';
      quotaWrap.appendChild(sep);
    }
    const span = document.createElement('button');
    span.className = 'quota-item';
    span.dataset.valueKey = 'quota-' + idx;
    const win = [data.quota.today, data.quota.thisWeek, data.quota.thisMonth][idx];
    const lengths = [win.total, ...Object.values(win.pools || {})].map(n => formatCompactTokens(n).length);
    span.style.setProperty('--quota-width', Math.max(...lengths) + 'ch');
    const vendorTotals = new Map();
    for (const [k, n] of Object.entries(win.pools)) {
      if (!n || (effectivePool && !matchesFilter(k, effectivePool))) continue;
      const vid = data.vendorScopes?.[groupFor[k]] ? groupFor[k] : k;
      vendorTotals.set(vid, (vendorTotals.get(vid) || 0) + n);
    }
    attachDetail(span, { title: item.label, value: formatExactTokens(pickVal(win), getLocaleKey()),
      sub: msg.insights.todayNote, items: [...vendorTotals.entries()]
        .sort((a,b) => b[1] - a[1]).map(([vid,n]) => ({ color: POOL_COLORS[vid], label: vendorLabel(vid), val: formatCompactTokens(n) })) });
    span.innerHTML = `${item.label} <strong>${item.val}</strong>`;
    quotaWrap.appendChild(span);
  });
}

function renderThemePopover() {
  const msg = getMsg();
  const localeKey = getLocaleKey();
  const scheme = getColorScheme();
  const eff = getEffectiveColors(state.prefs, scheme);
  const pop = $('theme-popover');
  pop.innerHTML = '';

  // Unified modal header matching Customize metrics & Data sources
  const head = document.createElement('div');
  head.className = 'modal-header theme-modal-header';
  const titleEl = document.createElement('h2');
  titleEl.id = 'theme-modal-title';
  titleEl.textContent = msg.controls.theme;
  const headActions = document.createElement('div');
  headActions.className = 'editor-heading-actions';
  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'btn theme-reset-btn';
  resetBtn.textContent = msg.theme.reset;
  resetBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    state.activeColorEditor = null;
    switchTheme({ colorScheme: 'auto', themePreset: 'celadon', customBg: '', customAccent: '' });
  });
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn modal-close';
  closeBtn.setAttribute('aria-label', msg.share.close);
  closeBtn.innerHTML = '<svg viewBox="0 0 16 16"><path d="M3 3l10 10M13 3L3 13"/></svg>';
  closeBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    closeAllPopovers();
  });
  headActions.append(resetBtn, closeBtn);
  head.append(titleEl, headActions);
  pop.appendChild(head);

  const body = document.createElement('div');
  body.className = 'theme-modal-body';

  // Mode row
  const modeSec = document.createElement('div');
  const modeLbl = document.createElement('div');
  modeLbl.className = 'theme-sec-label';
  modeLbl.textContent = msg.theme.mode;
  modeSec.appendChild(modeLbl);

  const modeRow = document.createElement('div');
  modeRow.className = 'theme-mode-row';
  for (const m of ['auto', 'dark', 'light']) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `theme-mode-btn${state.prefs.colorScheme === m ? ' active' : ''}`;
    b.textContent = msg.theme[m];
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      switchTheme({ colorScheme: m, customBg: m === 'auto' ? state.prefs.customBg : '' });
    });
    modeRow.appendChild(b);
  }
  modeSec.appendChild(modeRow);
  body.appendChild(modeSec);

  // Presets
  const presetSec = document.createElement('div');
  const presetLbl = document.createElement('div');
  presetLbl.className = 'theme-sec-label';
  presetLbl.textContent = msg.theme.presets;
  presetSec.appendChild(presetLbl);

  const grid = document.createElement('div');
  grid.className = 'theme-presets-grid';
  for (const p of THEME_PRESETS) {
    const sw = scheme === 'light' ? p.light : p.dark;
    const isActive = state.prefs.themePreset === p.id && !state.prefs.customBg && !state.prefs.customAccent;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `preset-btn${isActive ? ' active' : ''}`;

    const swatch = document.createElement('span');
    swatch.className = 'preset-swatch';

    const dot = document.createElement('span');
    dot.className = 'preset-swatch-dot';
    dot.style.background = sw.accent;
    swatch.appendChild(dot);

    const lbl = document.createElement('span');
    lbl.textContent = p.label;

    btn.append(swatch, lbl);
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      state.activeColorEditor = null;
      switchTheme({ themePreset: p.id, customBg: '', customAccent: '' });
    });
    grid.appendChild(btn);
  }
  const custom = document.createElement('button');
  custom.type = 'button';
  const updateCustom = () => {
    const { savedBg, savedAccent, customBg, customAccent } = state.prefs;
    const active = Boolean(customBg || customAccent);
    custom.className = 'preset-btn user-preset' + (active ? ' active' : '');
    custom.replaceChildren();
    const mark = document.createElement('span');
    mark.className = 'preset-swatch';
    if (savedBg || savedAccent) {

      const dot = document.createElement('span');
      dot.className = 'preset-swatch-dot';
      dot.style.background = savedAccent || eff.accent;
      mark.append(dot);
    } else {
      mark.classList.add('plus-mark');
    }
    custom.append(mark, 'Custom');
  };
  updateCustom();
  custom.onclick = ev => {
    ev.stopPropagation();
    const { savedBg, savedAccent, customBg, customAccent } = state.prefs;
    if ((!savedBg && !savedAccent) || customBg || customAccent) {
      state.activeColorEditor = state.activeColorEditor ? null : 'customAccent';
      renderThemePopover();
    } else {
      state.activeColorEditor = null;
      persistPrefs({ customBg: savedBg, customAccent: savedAccent });
      renderAll();
    }
  };
  grid.append(custom);
  presetSec.appendChild(grid);
  function saveColors(key, hex) {
    const colors = { ...getEffectiveColors(state.prefs, scheme), [key === 'customBg' ? 'bg' : 'accent']: hex };
    persistPrefs({ [key]: hex, savedBg: colors.bg, savedAccent: colors.accent });
  }
  body.appendChild(presetSec);

  // Background and accent swatches
  const swatchGroup = document.createElement('div');
  swatchGroup.className = 'theme-swatch-group';

  const makeSwatchRow = (labelText, swatches, activeHex, prefKey) => {
    const row = document.createElement('div');
    row.className = 'swatch-row';

    const lbl = document.createElement('span');
    lbl.className = 'swatch-row-label';
    lbl.textContent = labelText;
    row.appendChild(lbl);

    const dots = document.createElement('div');
    dots.className = 'swatch-dots';

    for (const hex of swatches) {
      const d = document.createElement('button');
      d.type = 'button';
      d.className = `swatch-dot${activeHex.toLowerCase() === hex.toLowerCase() ? ' active' : ''}`;
      d.style.background = hex;
      d.title = hex;
      d.setAttribute('aria-label', labelText + ' ' + hex);
      d.addEventListener('click', (ev) => {
        ev.stopPropagation();
        state.activeColorEditor = null;
        saveColors(prefKey, hex);
        renderAll();
      });
      dots.appendChild(d);
    }

    const customBtn = document.createElement('button');
    customBtn.type = 'button';
    customBtn.className = `swatch-custom-btn${state.activeColorEditor === prefKey ? ' active' : ''}`;

    customBtn.title = msg.theme.customPicker;
    customBtn.setAttribute('aria-label', msg.theme.customPicker + ' ' + labelText);
    customBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      state.activeColorEditor = state.activeColorEditor === prefKey ? null : prefKey;
      renderThemePopover();
    });
    dots.appendChild(customBtn);

    row.appendChild(dots);
    return row;
  };

  swatchGroup.appendChild(
    makeSwatchRow(msg.theme.background, BG_SWATCHES[scheme] || BG_SWATCHES.dark, eff.bg, 'customBg')
  );
  swatchGroup.appendChild(
    makeSwatchRow(msg.theme.accent, ACCENT_SWATCHES[scheme], eff.accent, 'customAccent')
  );

  if (state.activeColorEditor) {
    const key = state.activeColorEditor;
    const initialHex = key === 'customBg' ? eff.bg : eff.accent;
    swatchGroup.appendChild(
      createColorPicker({
        initialHex,
        onInput: (hex) => {
          state.prefs[key] = hex;
          applyTheme();
        },
        onChange: (hex) => {
          saveColors(key, hex);
          applyTheme();
          for (const el of pop.querySelectorAll('.preset-btn, .swatch-dot')) el.classList.remove('active');
          updateCustom();
        },
      })
    );
  }

  body.appendChild(swatchGroup);
  if (state.prefs.customAccent || state.prefs.customBg) {
    const row = document.createElement('label');
    row.className = 'pattern-row';
    row.textContent = 'Pattern';
    const menu = document.createElement('select');
    menu.className = 'pattern-choice';
    for (const [id, label] of Object.entries({ plain: 'Plain', celadon: 'Glaze', glacier: 'Ice', moss: 'Pixels', sakura: 'Petals', violet: 'Stars' })) {
      menu.add(new Option(label, id));
    }
    menu.value = state.prefs.customPattern || 'plain';
    menu.onchange = () => { persistPrefs({ customPattern: menu.value }); applyTheme(); };
    row.append(menu);
    body.appendChild(row);
    enhanceSelect(menu);
  }
  pop.appendChild(body);

  const footer = document.createElement('div');
  footer.className = 'editor-footer';
  if (state.activeColorEditor) {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'picker-back';
    back.textContent = '‹  Presets';
    back.onclick = () => {
      state.activeColorEditor = null;
      renderThemePopover();
      pop.focus({preventScroll:true});
    };
    footer.append(back);
  }
  const doneBtn = document.createElement('button');
  doneBtn.type = 'button';
  doneBtn.className = 'btn primary theme-done-btn';
  doneBtn.textContent = localeKey === 'zh-CN' ? '完成' : 'Done';
  doneBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    closeAllPopovers();
  });
  footer.appendChild(doneBtn);
  pop.appendChild(footer);
  if (state.openPopover === 'theme') positionOpenPopover();
}

function openSources() {
  closeAllPopovers();
  dismissDetail();
  const data = state.data;
  const dialog = $('source-details');
  $('coverage-time').textContent = 'All dates · Tokens · Checked ' + new Date(data.generatedAt).toLocaleTimeString('en-GB');
  const list = $('coverage-list');
  list.replaceChildren();
  const add = (parent, tag, text) => {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  };
  const unused = [];
  const total = c => c.recorded + c.turns + c.updated + c.shutdown;
  for (const c of [...data.coverage].sort((a,b) => total(b) - total(a))) {
    if (!c.detected && !c.issues.length) { unused.push(c.label); continue; }
    const row = add(list, 'section', '');
    const head = add(row, 'div', '');
    add(head, 'strong', c.label);
    add(head, 'b', total(c) ? total(c).toLocaleString('en-US') : c.issues.length ? 'Unavailable' : 'No usage');
    if (c.first) add(row, 'small', c.first === c.last ? c.first : c.first + ' – ' + c.last);
    const estimated = total(c) - c.recorded;
    if (estimated) {
      const bar = add(row, 'div', '');
      bar.className = 'coverage-meter';
      bar.style.setProperty('--portion', (100 * c.recorded / total(c)) + '%');
      add(row,'p', [formatCompactTokens(c.recorded) + ' recorded',
        c.turns && formatCompactTokens(c.turns) + ' by turn count',
        c.updated && formatCompactTokens(c.updated) + ' by last update',
        c.shutdown && formatCompactTokens(c.shutdown) + ' by shutdown date'].filter(Boolean).join(' · '));
    }
    if (c.sharedSessions) add(row, 'p', c.sharedSessions + ' sessions share turn IDs. Totals may overlap.');
    if (c.inheritedTurns) add(row, 'p', c.inheritedTurns.toLocaleString('en-US') + ' inherited turns excluded from date estimates. Session totals are unchanged.');
    if (c.id === 'vscode') add(row, 'p', 'Only replies with saved token counts are included. Intermediate tool calls may be missing.');
    if (['cursor','csv'].includes(c.id)) add(row, 'p', 'CSV imports do not include session counts.');
    if (c.issues.length) add(row, 'p', 'Read issue · ' + c.issues.join(', ')).className = 'coverage-warning';
  }
  for (const w of data.warnings || []) {
    if (w.startsWith('sources:')) add(list,'p','sources.json · ' + w.slice(8)).className = 'coverage-warning';
  }
  if (unused.length) {
    const more = add(list, 'details', '');
    add(more, 'summary', 'No records found · ' + unused.length);
    add(more, 'p', unused.join(', '));
  }
  $('recorded-only').checked = Boolean(data.recordedOnly);
  dialog.showModal();
}

function renderPopovers() {
  const msg = getMsg();
  const data = state.data;

  // Source popover
  const sources = data?.availableSources || [];
  const currentSource = state.prefs.source || 'all';
  const showSource = data?.coverage || sources.length > 1 || currentSource !== 'all';
  $('source-wrap').classList.toggle('hidden', !showSource);
  $('source-label').textContent =
    (currentSource === 'all' ? msg.sources.all : msg.sources[currentSource] || currentSource) + (data?.recordedOnly ? ' · Recorded' : '');

  const sourceMenu = $('source-menu');
  sourceMenu.innerHTML = '';
  const allTotal = sources.reduce((acc, s) => acc + (s.totalTokens || 0), 0);
  const makeMenuBtn = (val, label, meta, active, onClick) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `popover-item${active ? ' active' : ''}`;
    const spanL = document.createElement('span');
    spanL.textContent = label;
    btn.appendChild(spanL);
    if (meta) {
      const spanM = document.createElement('span');
      spanM.className = 'popover-item-meta';
      spanM.textContent = meta;
      btn.appendChild(spanM);
    }
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      onClick(val);
    });
    return btn;
  };

  sourceMenu.appendChild(
    makeMenuBtn('all', msg.sources.all, allTotal > 0 ? formatCompactTokens(allTotal) : '', currentSource === 'all', async () => {
      closeAllPopovers();
      await reloadData({ source: 'all', selection: true });
    })
  );

  for (const s of sources) {
    sourceMenu.appendChild(
      makeMenuBtn(
        s.id,
        msg.sources[s.id] || s.label,
        formatCompactTokens(s.totalTokens),
        currentSource === s.id,
        async (val) => {
          closeAllPopovers();
          await reloadData({ source: val, selection: true });
        }
      )
    );
  }

  if (data?.coverage) {
    const detail = document.createElement('button');
    detail.className = 'coverage-link';
    detail.textContent = 'Data sources';
    detail.onclick = ev => { ev.stopPropagation(); openSources(); };
    sourceMenu.append(detail);
  }
  // Range popover — always visible with Last 52 Weeks, calendar years, and unified All Time.
  const years = data?.availableYears || [String(new Date().getFullYear())];
  const currentRange = state.prefs.range || 'rolling52w';
  const showRange = Boolean(data);
  $('range-wrap').classList.toggle('hidden', !showRange);
  $('range-label').textContent =
    currentRange === 'rolling52w' ? msg.ranges.rolling52w : currentRange === 'all' ? msg.ranges.all : currentRange;

  const rangeMenu = $('range-menu');
  rangeMenu.innerHTML = '';
  rangeMenu.appendChild(
    makeMenuBtn('rolling52w', msg.ranges.rolling52w, '', currentRange === 'rolling52w', async () => {
      closeAllPopovers();
      await reloadData({ range: 'rolling52w', selection: true });
    })
  );
  for (const yr of years) {
    rangeMenu.appendChild(
      makeMenuBtn(yr, yr, '', currentRange === yr, async (val) => {
        closeAllPopovers();
        await reloadData({ range: val, selection: true });
      })
    );
  }
  rangeMenu.appendChild(
    makeMenuBtn('all', msg.ranges.all, '', currentRange === 'all', async () => {
      closeAllPopovers();
      await reloadData({ range: 'all', viewMode: 'total', selection: true });
    })
  );

  $('btn-theme').title = msg.controls.theme;
  $('btn-theme').setAttribute('aria-label', msg.controls.theme);
  $('btn-export').setAttribute('aria-label', msg.controls.exportPng);
  renderThemePopover();
  syncPopoverVisibility();
}

function renderHeaderAndFooter() {
  const msg = getMsg();
  const data = state.data;

  $('card-title').textContent = msg.title;
  $('tab-daily').textContent = msg.views.daily;
  $('tab-weekly').textContent = msg.views.weekly;
  $('tab-total').textContent = msg.views.total;

  for (const btn of document.querySelectorAll('.view-tab')) {
    const isActive = btn.dataset.view === state.prefs.viewMode;
    btn.classList.toggle('active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  }

  $('btn-export').title = msg.controls.exportPng;
  renderPopovers();

  const poolWrap = $('pool-list');
  const barWrap = $('hairline-bar');
  poolWrap.innerHTML = '';
  if (!data?.quota) barWrap.getContext('2d').clearRect(0, 0, barWrap.width, barWrap.height);
  renderQuotaStats();

  if (!data?.quota) return;

  const effectivePool = state.activePool;
  const pools = rankedPools(data);
  const visible = rankedVendors(data).slice(0,5);
  const extra = pools.slice(visible.length);
  let syncMore = () => {};
  function choose(pool) {
    closeAllPopovers();
    state.activePool = state.activePool === pool ? null : pool;
    state.focusStat = null;
    state.selectedDate = null;
    state.selectedWeek = null;
    dismissDetail();
    // Keep the live controls in place so opacity and keyboard focus survive the change.
    for (const node of poolWrap.querySelectorAll('.pool-chip')) {
      const selected = state.activePool === node.dataset.pool;
      node.classList.toggle('dimmed', Boolean(state.activePool && !selected));
      node.classList.toggle('selected', selected);
      node.setAttribute('aria-pressed', String(selected));
      node.setAttribute('aria-label', selected ? msg.footer.clearPoolFilter :
        formatTemplate(msg.footer.filterPoolHint, { pool: vendorLabel(node.dataset.pool) }));
    }
    syncMore(state.activePool);
    drawPoolBar();
    renderActiveChart();
    renderDayDrawer();
    transitionValues(() => {
      renderQuotaStats();
      renderMilestonesAndInsights();
    });
  }
  for (const pool of visible) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.pool = pool;
    btn.className = 'pool-chip';
    if (effectivePool === pool) btn.classList.add('selected');
    else if (effectivePool && effectivePool !== pool) btn.classList.add('dimmed');

    btn.setAttribute('aria-label',
      state.activePool === pool
        ? msg.footer.clearPoolFilter
        : formatTemplate(msg.footer.filterPoolHint, { pool: vendorLabel(pool) }));

    const pDot = document.createElement('span');
    pDot.className = 'pool-dot';
    pDot.style.background = POOL_COLORS[pool] || POOL_COLORS.other;

    const pName = document.createElement('span');
    pName.textContent = vendorLabel(pool);

    btn.appendChild(pDot);
    btn.appendChild(pName);
    btn.setAttribute('aria-pressed', String(state.activePool === pool));
    const models = data.poolStats?.[pool]?.topModels || [];
    if (models.length) {
      attachDetail(btn, {
        title: vendorLabel(pool),
        value: formatCompactTokens(data.stats.pools[pool]),
        items: models.slice(0, 6).map(model => ({
          label: model.name, val: formatCompactTokens(model.tokens),
          share: model.share, color: POOL_COLORS[model.pool],
        })),
        sub: models.length > 6 ? 'Top 6 of ' + models.length + ' models' : '',
      });
      btn.classList.remove('preview-only');
    }
    btn.onclick = (ev) => {
      ev.stopPropagation();
      choose(pool);
    };
    poolWrap.appendChild(btn);
  }
  if (extra.length) {
    syncMore = createPoolPicker(poolWrap, extra, {
      labels: Object.fromEntries(pools.map(id => [id, vendorLabel(id)])), colors: POOL_COLORS, totals: data.stats.pools, total: data.stats.totalTokens,
      select: choose, toggle: () => setOpenPopover('pools'), close: closeAllPopovers,
    });
    syncMore(effectivePool);
    syncPopoverVisibility();
  }
  drawPoolBar();
}

// Fill adjacent, whole device pixels on one surface. No separate rounded clips or gradient seams.
function drawPoolBar() {
  const canvas = $('hairline-bar');
  const { width, height } = canvas.getBoundingClientRect();
  const w = Math.round(width * devicePixelRatio);
  const h = Math.max(1, Math.round(height * devicePixelRatio));
  if (!w) return;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  const pools = rankedVendors(state.data);
  const footer = canvas.parentElement;
  footer.classList.remove('tiny-share');
  const totals = state.data?.stats?.pools || {};
  const sum = pools.reduce((n,p) => n + (totals[p] || 0), 0);
  if (!sum) return;
  const css = getComputedStyle(document.documentElement);
  let start = 0, accumulated = 0;
  for (const pool of pools) {
    accumulated += totals[pool] || 0;
    const end = Math.round(w * accumulated / sum);
    const colorKey=vendorGroups[pool]?.[0] || pool;
    ctx.fillStyle=css.getPropertyValue('--pool-'+colorKey).trim() || '#8794ab';
    ctx.globalAlpha=state.activePool && pool!==state.activePool ? .23 : 1;
    ctx.fillRect(start,0,end-start,h);
    let focusEnd=end;
    const familySelected=groupFor[state.activePool]===pool;
    if(familySelected) {
      focusEnd=Math.round(w*(accumulated-totals[pool]+totals[state.activePool])/sum);
      ctx.globalAlpha=1;
      ctx.fillStyle=css.getPropertyValue('--pool-'+state.activePool).trim();
      ctx.fillRect(start,0,focusEnd-start,h);
    }
    // Preserve the exact cumulative widths, including shares smaller than a device pixel.
    if ((pool === state.activePool || familySelected) && focusEnd - start < 6 * devicePixelRatio) {
      footer.style.setProperty('--share-x', (accumulated - totals[pool] + totals[state.activePool]/2) / sum * 100 + '%');
      footer.style.setProperty('--share-color', ctx.fillStyle);
      footer.classList.add('tiny-share');
    }
    start = end;
  }
  ctx.globalAlpha = 1;
}

const valueSelector = '#source-label, #range-label, .dashboard .metric-val, .dashboard .milestone-sub, .dashboard .milestone-value, .dashboard .quota-item strong';
// A new filter changes the sample. Only roll digits for growth in the same sample.
function rollGrowth(el, previous) {
  const value = el.textContent;
  if (!/^\d+(\.\d+)?[KMBT]?$/.test(value) ||
      previous.replace(/\d/g, '#') !== value.replace(/\d/g, '#') ||
      parseFloat(value) <= parseFloat(previous)) return false;
  const frames = [];
  el.replaceChildren();
  for (const [i, digit] of [...value].entries()) {
    if (digit === previous[i]) { el.append(digit); continue; }
    const slot = document.createElement('span');
    slot.className = 'digit-slot';
    const slide = document.createElement('span');
    slide.className = 'digit-slide';
    slide.dataset.old = previous[i];
    slide.textContent = digit;
    slot.append(slide);
    el.append(slot);
    frames.push(slide.animate([{ transform: 'translateY(100%)' }, { transform: 'none' }],
      { duration: 220, easing: 'cubic-bezier(.22,.64,.28,1)' }).finished);
  }
  Promise.allSettled(frames).then(() => { if (el.isConnected) el.textContent = value; });
  return true;
}

function transitionValues(render, refresh = false) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return render();
  const key = el => el.id || el.parentElement.dataset.valueKey ||
    (el.classList.contains('metric-val') && 'insight-' + el.parentElement.dataset.stat) ||
    el.closest('[data-stat]').dataset.stat + (el.classList.contains('milestone-sub') ? '-date' : '');
  const charts = () => document.querySelectorAll('#metric-rows .patterns:not([inert]) .column i');
  const heights = Array.from(charts(), bar => parseFloat(bar.style.height));
  const before = new Map(Array.from(document.querySelectorAll(valueSelector), el => [key(el), el.textContent]));
  render();
  // Match only like-for-like sets of weekday and hour columns. Scale from
  // the baseline so that intermediate frames never move axes or labels.
  const bars = charts();
  if (heights.length === bars.length) bars.forEach((bar, i) => {
    const next = parseFloat(bar.style.height);
    if (next === heights[i]) return;
    const extent = Math.max(next, heights[i]);
    bar.animate([heights[i],next].map(n=>({
      height: extent+'%', transform: 'scaleY('+(n/extent)+')', transformOrigin:'bottom'
    })),{id:'usage-bar',duration:260,easing:'ease'});
  });
  for (const el of document.querySelectorAll(valueSelector)) {
    const prev = before.get(key(el));
    if (!prev || prev === el.textContent) continue;
    el.getAnimations().filter(a => a.id === 'value-in').forEach(a => a.cancel());
    if (refresh && key(el) === 'totalTokens' && rollGrowth(el, prev)) continue;
    const numeric = el.matches('.milestone-cell .milestone-value, .quota-item strong');
    const tint = POOL_COLORS[state.activePool] || 'var(--trace-accent)';
    const frames = numeric
      ? [{opacity: .68, color: 'color-mix(in srgb, ' + tint + ' 38%, var(--trace-fg))'},
          {opacity: 1, offset: .68}, {opacity: 1, color: 'var(--trace-fg)'}]
      : [{opacity: .66}, {opacity: 1}];
    el.animate(frames, {id: 'value-in', duration: numeric ? 260 : 160, easing: 'ease'});
  }
}

function renderMilestonesAndInsights() {
  const strip = $('milestone-strip');
  const section = $('insights-section');
  const data = state.data;
  const msg = getMsg();
  const t = msg.insights;
  const status = $('read-status');
  status.classList.toggle('hidden', !data?.warnings?.length);
  status.textContent = data?.warnings?.length ? t.partial + ' · ' + data.warnings.join(', ') : '';
  const m = data?.poolStats?.[state.activePool] || data?.stats;
  strip.classList.toggle('hidden', !m?.totalTokens);
  section.classList.toggle('hidden', !m?.totalTokens);
  if (!m?.totalTokens) return dashboard.reset();

  const f = formatCompactTokens;
  const exact = n => formatExactTokens(n, getLocaleKey());
  const pct = n => n > 0 && n < .001 ? '<0.1%' : (n * 100).toFixed(1) + '%';
  const date = d => formatShortDate(d, msg);
  const period = days => days ? days.map(date).join(' – ') : t.noData;
  const pair = (label, val) => ({ label, val });
  const ranking = (list, precise = false) => list.map(r => ({
    label: r.label || r.name || t.unknown, val: precise ? exact(r.tokens) : f(r.tokens) + ' · ' + pct(r.share),
    color: POOL_COLORS[r.pool], share: r.share,
  }));
  const split = [pair(t.input, exact(m.totalIn)), pair(t.cache, exact(m.totalCr)), pair(t.output, exact(m.totalOut))];
  if (m.estimatedTokens) split.push(pair(t.estimated, exact(m.estimatedTokens)));

  strip.replaceChildren();
  const milestone = (key, value, detail, sub = '') => {
    const btn = document.createElement('button');
    btn.className = 'milestone-cell';
    btn.dataset.stat = key;
    const val = document.createElement('span');
    val.className = 'milestone-value';
    val.textContent = value;
    const label = document.createElement('span');
    label.className = 'milestone-label';
    const title = msg.milestones[key];
    label.textContent = title;
    if (sub) {
      const note = document.createElement('span');
      note.className = 'milestone-sub';
      note.textContent = ' · ' + sub;
      label.append(note);
    }
    btn.append(val, label);
    strip.append(btn);
    attachDetail(btn, { title, value, ...detail }, val);
    return btn;
  };
  milestone('totalTokens', f(m.totalTokens), { value: exact(m.totalTokens), items: split });
  const peak = milestone('peakDay', f(m.peakDay.tokens), {
    value: m.peakDay.date, sub: t.jump, items: [pair(msg.units.token, exact(m.peakDay.tokens)),
      ...(m.peakEstimatedTokens ? [pair(t.estimated, exact(m.peakEstimatedTokens))] : [])],
  }, date(m.peakDay.date));
  function highlight(btn, key, dates) {
    if (!dates) return;
    btn.classList.remove('preview-only');
    btn.setAttribute('aria-pressed', String(state.focusStat === key));
    if (state.focusStat === key && key !== 'peakDay') {
      const label = btn.querySelector('.milestone-label');
      btn.setAttribute('aria-label', label.textContent + ' ' + period(dates));
      label.textContent = period(dates);
    }
    btn.onclick = ev => {
      ev.stopPropagation();
      const next = state.focusStat === key ? null : key;
      selectDate(next === 'peakDay' ? dates[0] : null, false, next, { switchToDaily: next === 'peakDay' });
      if (ev.detail === 0) strip.querySelector('[data-stat="' + key + '"]')?.focus({ preventScroll: true });
    };
  }
  highlight(peak, 'peakDay', [m.peakDay.date]);
  milestone('dailyAvg', f(m.dailyAvg), { value: exact(m.dailyAvg), sub: t.avgNote,
    items: [pair(msg.milestones.totalTokens, f(m.totalTokens)), pair(t.activeDays, m.activeDays)] });
  highlight(milestone('longestStreak', m.longestStreak + msg.units.days, { sub: period(m.longestPeriod) }), 'longestStreak', m.longestPeriod);
  highlight(milestone('currentStreak', m.currentStreak + msg.units.days, {
    sub: t.daysNote, items: [pair(t.period, period(m.currentPeriod))],
  }), 'currentStreak', m.currentPeriod);

  // Keep the outgoing panel intact until its collapse animation finishes.
  const metrics = {};
  const metric = (key, value, items, sub, hours, months, titleOverride) => {
    const btn = document.createElement('button');
    btn.className = 'metric-row';
    btn.dataset.stat = key;
    const label = document.createElement('span');
    label.className = 'metric-label';
    label.textContent = titleOverride || t[key];
    const val = document.createElement('span');
    val.className = 'metric-val';
    val.textContent = value || t.noData;
    btn.append(label, val);
    metrics[key] = btn;
    attachDetail(btn, { title: titleOverride || t[key], items, sub, hours, months, pin: key === 'topModel' || Boolean(months), skills: key === 'installedSkills' }, val);
    return btn;
  };
  const share = (obj, name) => obj ? name + ' · ' + pct(obj.share) : t.noData;
  const model = m.topModels[0];
  const vendor = m.topVendor;
  metric('topVendor', share(vendor, vendor?.name), ranking(m.topVendors), t.vendorNote);
  metric('topModel', share(model, shortModelName(model?.name)), ranking(m.topModels, true), t.toolNote);
  metric('topTool', share(m.topSource, m.topSource?.label), ranking(m.topSources), t.toolNote);
  metric('cacheHitRate', m.cacheHitRate == null ? t.noData : pct(m.cacheHitRate), split.slice(0, 2), t.cacheNote);
  const effort = m.reasoningEffort;
  metric('reasoningEffort', share(effort, t.effortLabels[effort?.top] || effort?.top),
    effort?.ranking.map(r => pair(t.effortLabels[r.name] || r.name, r.tokens + ' · ' + pct(r.share))), t.effortNote);
  const rhythm = m.codingRhythm;
  const time = hour => String(hour).padStart(2, '0') + ':00';
  metric('codingRhythm', rhythm && t.rhythmLabels[rhythm.label] + ' · ' + time(rhythm.peakHour),
    rhythm?.hours.map((tokens, h) => ({ tokens, h })).filter(r => r.tokens)
      .sort((a,b) => b.tokens - a.tokens).slice(0,5).map(r => pair(time(r.h), f(r.tokens))), t.hourNote, rhythm?.hours);
  metric('peakWeekday', t.weekdays[m.peakWeekday.dow] + ' · ' + f(m.peakWeekday.avgTokens),
    m.weekdayRanking.map(r => ({...pair(t.weekdays[r.dow], f(r.avgTokens)), share: r.avgTokens / m.peakWeekday.avgTokens})), t.weekdayRankingTitle + ' · ' + t.avgNote);
  const sessionItems = m.totalSessions && !m.topSources.some(s => ['cursor','csv'].includes(s.id))
    ? [pair(t.perSession, f(m.totalTokens / m.totalSessions))] : [];
  if (m.estimatedSessions) sessionItems.push(pair(t.estimated, m.estimatedSessions));
  if (m.importedSessions) sessionItems.push(pair(t.imported, m.importedSessions));
  metric('installedSkills', exact(data.stats.installedSkills),
    (data.stats.skills || []).map(skill => pair(skill.name, skill.sources.join(' · '))));
  const monthly = new Map();
  for (const day of data.days) {
    if (day.inactive || day.future || !day.d) continue;
    const month = day.d.slice(0, 7);
    const tokens = state.activePool ? day.p?.[state.activePool] : day.t;
    const info=monthly.get(month) || {days:0,tokens:0};
    info.days+=Number(tokens>0);
    info.tokens+=tokens||0;
    monthly.set(month,info);
  }
  metric('sessions', (m.totalSessions ? exact(m.totalSessions) : '–') + ' · ' + m.activeDays + msg.units.days, sessionItems,
    'Active days by month', null, [...monthly]);
  const peakRow = metric('peakDay', m.peakDay ? f(m.peakDay.tokens) + ' · ' + date(m.peakDay.date) : t.noData,
    m.peakDay ? [pair(msg.units.token, exact(m.peakDay.tokens)), ...(m.peakEstimatedTokens ? [pair(t.estimated, exact(m.peakEstimatedTokens))] : [])] : null,
    m.peakDay ? t.jump : '', null, null, msg.milestones.peakDay);
  if (m.peakDay?.date) {
    peakRow.classList.remove('preview-only');
    peakRow.onclick = ev => {
      ev.stopPropagation();
      const next = state.focusStat === 'peakDay' ? null : 'peakDay';
      selectDate(next === 'peakDay' ? m.peakDay.date : null, false, next, { switchToDaily: next === 'peakDay' });
    };
  }
  metric('dailyAvg', f(m.dailyAvg), [pair(msg.milestones.totalTokens, f(m.totalTokens)), pair(t.activeDays, m.activeDays)],
    t.avgNote, null, null, msg.milestones.dailyAvg);
  const longestRow = metric('longestStreak', m.longestStreak + msg.units.days, null, period(m.longestPeriod), null, null, msg.milestones.longestStreak);
  if (m.longestPeriod) {
    longestRow.classList.remove('preview-only');
    longestRow.onclick = ev => {
      ev.stopPropagation();
      selectDate(null, false, state.focusStat === 'longestStreak' ? null : 'longestStreak');
    };
  }
  const currentRow = metric('currentStreak', m.currentStreak + msg.units.days, [pair(t.period, period(m.currentPeriod))],
    t.daysNote, null, null, msg.milestones.currentStreak);
  if (m.currentPeriod) {
    currentRow.classList.remove('preview-only');
    currentRow.onclick = ev => {
      ev.stopPropagation();
      selectDate(null, false, state.focusStat === 'currentStreak' ? null : 'currentStreak');
    };
  }
  dashboard.render(m,t,monthly,metrics);
}

function renderActiveChart() {
  const msg = getMsg();
  const localeKey = getLocaleKey();
  const chartContainer = $('chart-inner');

  if (state.data && !state.data.stats.totalTokens) {
    chartContainer.__dailyKey = chartContainer.__weeklyKey = null;
    chartContainer.innerHTML = `<div class="empty-state">${msg.empty.noData}</div>`;
    return;
  }
  if (!state.data) {
    chartContainer.innerHTML = `<div class="reading" role="status"><span aria-hidden="true"><i></i><i></i><i></i></span>${msg.empty.loading}</div>`;
    return;
  }

  const effectivePool = state.activePool;
  const stats = state.data.poolStats?.[effectivePool] || state.data.stats;
  const focusRange = {
    peakDay: stats.peakDay && [stats.peakDay.date, stats.peakDay.date],
    longestStreak: stats.longestPeriod,
    currentStreak: stats.currentPeriod,
  }[state.focusStat];
  const mode = state.prefs.viewMode;
  const chartData = state.data;
  const previous = chartContainer.__ctx;
  const animate = chartContainer.dataset.mode !== mode || (mode === 'total' &&
    (previous?.activePool !== effectivePool || previous?.data?.source !== chartData.source ||
      previous?.data?.range !== chartData.range || previous?.data?.recordedOnly !== chartData.recordedOnly));
  chartContainer.dataset.mode = mode;
  renderChart({
    container: chartContainer,
    data: chartData,
    compact: false,
    viewMode: mode || 'daily',
    activePool: effectivePool,
    selectedDate: state.selectedDate,
    selectedWeek: state.selectedWeek,
    focusRange,
    localeKey,
    msg,
    onSelectDate: dateKey => selectDate(dateKey, true, null, { switchToDaily: false }),
    onSelectWeek: selectWeek,
    onSelectTotalDate: dateKey => selectDate(dateKey, true, null, { switchToDaily: false }),
    onHover: (anchor, detail, date) => {
      const models = state.data.dayDetails?.[date]?.models;
      if (models) detail.items = models.filter(m => !effectivePool || matchesFilter(m.pool,effectivePool))
        .slice(0, 3).map(m => ({label: shortModelName(m.name), val: formatCompactTokens(m.tokens), color: POOL_COLORS[m.pool]}));
      showTooltip(anchor, detail);
    },
    onLeave: () => {
      clearTimeout(leaveTimer);
      leaveTimer = setTimeout(hideTooltip, 65);
    },
  });
  if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    chartContainer.getAnimations().filter(a=>a.id==='chart-in').forEach(a=>a.cancel());
    chartContainer.animate([{opacity: .65}, {opacity: 1}], {id:'chart-in', duration: 210, easing: 'ease-out'});
  }
}

function renderAll() {
  const card=$('card');
  const arriving=card.classList.contains('reading-data') && state.data;
  card.classList.toggle('reading-data',!state.data);
  if(arriving && !matchMedia('(prefers-reduced-motion: reduce)').matches){
    card.animate([{opacity:.4},{opacity:1}],{duration:220,easing:'ease-out'});
  }
  dismissDetail();
  document.documentElement.lang = getLocaleKey();
  applyTheme();
  renderHeaderAndFooter();
  renderActiveChart();
  renderDayDrawer();
  renderMilestonesAndInsights();
}

const shareSlots = [];
let shareLayout = 'classic';
let annualSnapshot;
function shareSnapshot() {
  const data = state.data;
  const range = shareLayout === 'classic'
    ? (data.range === 'all' ? 'rolling52w' : data.range)
    : $('share-year').value;
  if (data.range === range) return data;
  if (annualSnapshot?.range !== range || annualSnapshot.base !== data) {
    const request = transport.fetchData({range,source:data.source,recordedOnly:data.recordedOnly,filter:true});
    const snapshot = annualSnapshot = {base:data,range,request};
    request.catch(()=>{if(annualSnapshot===snapshot) annualSnapshot=null;});
  }
  return annualSnapshot.request;
}
let inkEditor;
function setSharePanel(panel) {
  inkEditor?.close();
  for(const button of $('share-tools').children) {
    const id=button.getAttribute('aria-controls');
    button.setAttribute('aria-expanded',String(id===panel));
    $(id).hidden=id!==panel;
  }
  $('share-editor').hidden=!panel;
}
let customImage, signatureDraft, wasPersonal;
const hasOriginal=()=>['true','vector'].includes(document.documentElement.dataset.signature);
const hasOverride=()=>document.documentElement.dataset.customSignature==='true';
function finishSignatureReview() {
  signatureDraft=null;
  clearSignatureCache();
  $('signature-review').hidden=true;
  $('share-text').hidden=false;
  $('share-tools').inert=false;
  $('share-layout').inert=false;
  $('share-year').disabled=false;
}
async function selectedSignature() {
  if(signatureDraft) return signatureDraft.image;
  if(!hasOverride()) return null;
  if(!customImage) {
    const res=await fetch('/api/signature-user',{cache:'no-store'});
    if(!res.ok) throw Error('Signature unavailable');
    customImage=(await res.json()).image;
  }
  return customImage;
}
function setupSignatureFiles(personal) {
  const file=$('signature-file');
  $('signature-choose').hidden=document.documentElement.dataset.signature===undefined;
  $('signature-choose').onclick=()=>file.click();
  function review(image,name) {
    wasPersonal=personal.checked;
    signatureDraft={image};
    clearSignatureCache();
    personal.checked=!!image || hasOriginal();
    $('share-text').hidden=true;
    $('signature-review').hidden=false;
    $('share-tools').inert=$('share-layout').inert=true;
    $('share-year').disabled=true;
    $('signature-name').textContent=name;
    $('signature-apply').textContent=image?'Use signature':hasOriginal()?'Restore':'Remove';
    $('signature-cancel').focus();
    openShareModal();
  }
  $('signature-restore').onclick=()=>review(null,hasOriginal()?'Restore the original signature?':'Remove the saved signature?');
  file.onchange=async()=>{
    const picked=file.files[0];
    file.value='';
    if(!picked) return;
    const seq=shareGeneration;
    try {
      if(picked.size>2*1024*1024) throw Error('Choose a file under 2 MB');
      const type=/\.svg$/i.test(picked.name)?'image/svg+xml':/\.png$/i.test(picked.name)?'image/png':'';
      if(!type) throw Error('Choose SVG or PNG');
      const image=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);
        reader.onerror=reject;
        reader.readAsDataURL(picked.slice(0,picked.size,type));
      });
      const mark=new Image();
      mark.src=image;
      await mark.decode();
      if(!mark.naturalHeight || !mark.naturalWidth || mark.naturalWidth/mark.naturalHeight>40 ||
        (type==='image/png' && mark.naturalHeight*mark.naturalWidth>16000000)) throw Error('Invalid image size');
      const probe=document.createElement('canvas');
      probe.width=256;probe.height=96;
      const ctx=probe.getContext('2d');
      ctx.drawImage(mark,0,0,256,96);
      const alpha=ctx.getImageData(0,0,256,96).data.filter((_,i)=>i%4===3);
      if(!alpha.some(a=>a<32) || !alpha.some(a=>a>32)) throw Error('Use a transparent SVG or PNG');
      if(seq===shareGeneration) review(image,picked.name);
    } catch(err) {
      if(seq===shareGeneration) $('share-status').textContent=err instanceof DOMException?'Could not read image':err.message;
    }
  };
  $('signature-cancel').onclick=()=>{
    personal.checked=wasPersonal;
    finishSignatureReview();
    openShareModal();
    $('signature-choose').focus();
  };
  $('signature-apply').onclick=async()=>{
    const draft=signatureDraft;
    if(!draft) return;
    $('signature-apply').disabled=$('signature-cancel').disabled=true;
    try {
      const res=await fetch('/api/signature-user',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(draft.image?draft:{reset:true})});
      if(!res.ok) throw Error();
      customImage=draft.image;
      document.documentElement.dataset.customSignature=String(!!customImage);
      if(draft!==signatureDraft) return;
      finishSignatureReview();
      await openShareModal();
      $('signature-choose').focus();
    } catch { $('share-status').textContent='Could not save signature'; }
    finally { $('signature-apply').disabled=$('signature-cancel').disabled=false; }
  };
}
function setupShareDesign() {
  const personal=$('share-personal');
  personal.checked=hasOriginal() || hasOverride();
  setupSignatureFiles(personal);
  inkEditor = createInkEditor(ink => {
    persistPrefs({signatureInk:ink});
    openShareModal();
  }, ink => openShareModal({previewInk:ink}));
  personal.parentElement.hidden=!personal.checked;
  for (const [i,key] of DEFAULT_FIELDS.entries()) {
    const slot = document.createElement('select');
    slot.setAttribute('aria-label','Highlight ' + (i+1));
    slot.add(new Option('None',''));
    for (const [id,label] of Object.entries(SHARE_FIELDS)) slot.add(new Option(label,id));
    slot.value = key;
    slot.onchange = () => {
      const duplicate = shareSlots.find(other=>other!==slot && slot.value && other.value===slot.value);
      if (duplicate) duplicate.value = slot.dataset.last;
      $('share-stats').checked = shareSlots.some(other=>other.value);
      openShareModal();
    };
    shareSlots.push(slot);
    $('share-design').append(slot);
    enhanceSelect(slot);
  }
  enhanceSelect($('share-year'));
  enhanceSelect($('share-pattern'));
  enhanceSelect($('ink-mode'));
  $('share-layout').onclick = ev=>{
    const format=ev.target.closest('[data-format]')?.dataset.format;
    if(!format || format===shareLayout) return;
    shareLayout=format;
    for(const btn of $('share-layout').children) btn.setAttribute('aria-pressed',String(btn.dataset.format===format));
    openShareModal();
  };
  $('share-year').onchange = openShareModal;
  $('share-tools').onclick = ev=>{
    const button=ev.target.closest('button');
    if(!button) return;
    const panel=button.getAttribute('aria-controls');
    setSharePanel($(panel).hidden ? panel : null);
    if(!$(panel).hidden && !ev.detail) $(panel).querySelector('input,select')?.focus({preventScroll:true});
  };
}
let shareGeneration = 0;
function closeShareModal() {
  shareGeneration++;
  if ($('share-modal').classList.contains('hidden')) return;
  $('share-modal').classList.add('hidden');
  if(signatureDraft) { $('share-personal').checked=wasPersonal; finishSignatureReview(); }
  annualSnapshot=null;
  clearSignatureCache();
  state.shareCanvas=null;
  setSharePanel(null);
  $('dashboard').inert = false;
  $('btn-export').focus({preventScroll:true});
}

async function openShareModal({previewInk} = {}) {
  if (!state.data) return;
  const generation = ++shareGeneration;
  const personal=$('share-personal').checked;
  $('share-signature').hidden=personal;
  $('share-script').parentElement.hidden=personal;
  $('share-ink').hidden=!personal;
  $('share-personal').parentElement.hidden=!hasOriginal() && !hasOverride();
  $('signature-choose').textContent=personal?'Change file':'Signature file';
  $('signature-restore').hidden=!hasOverride() || !personal;
  $('signature-restore').textContent=hasOriginal()?'Restore':'Remove';
  const msg = getMsg();
  if ($('share-stats').checked && !shareSlots.some(slot=>slot.value))
    shareSlots.forEach((slot,i)=>slot.value=DEFAULT_FIELDS[i]);
  shareSlots.forEach(slot=>slot.dataset.last=slot.value);
  const opening = $('share-modal').classList.contains('hidden');
  const year=$('share-year');
  if(opening) {
    inkEditor.reset(state.prefs.signatureInk);
    const previous = year.value;
    const years=state.data.availableYears?.length ? state.data.availableYears : [state.data.rangeEnd.slice(0,4)];
    year.replaceChildren(...years.map(y=>new Option(y,y)));
    year.value=years.includes(state.data.range)?state.data.range:years.includes(previous)?previous:years[0];
  }
  year.hidden=shareLayout==='classic' || year.options.length<2;
  $('share-modal').dataset.format=shareLayout;
  $('share-status').removeAttribute('title');
  $('share-status').textContent='';
  $('btn-share-save').disabled = $('btn-share-copy').disabled = true;
  state.shareCanvas = null;
  let image;
  try {
    const data=prepareVendors(await shareSnapshot());
    if(generation!==shareGeneration) return;
    if(!data || (shareLayout!=='classic' && data.range!==year.value)) throw Error('Year unavailable');
    if(shareLayout!=='classic' && !data.stats.totalTokens || state.activePool && !data.poolStats?.[state.activePool]?.totalTokens) throw Error('Empty filter');
    const hideVendors = Boolean(state.activePool || !data.stats.totalTokens);
    $('share-vendors').parentElement.hidden = hideVendors;
    $('share-percent').parentElement.hidden = hideVendors || !$('share-vendors').checked ||
      Object.values(data.stats.pools).filter(n=>n>0).length<2;
    image = await renderShareCard({
      data, layout:shareLayout,
      personal, signatureImage:personal?await selectedSignature():null, ink:previewInk || state.prefs.signatureInk, handwritten:$('share-script').checked,
      percentages:$('share-percent').checked,
      signature:$('share-signature').value.trim(),
      prefs: state.prefs,
      colorScheme: getColorScheme(),
      activePool: state.activePool,
      activeSource: state.prefs.source,
      pattern: $('share-pattern').value,
      fields: shareSlots.map(slot=>slot.value),
      title: $('share-title').value.trim(),
      showStats: $('share-stats').checked,
      showVendors: $('share-vendors').checked,
      msg,
    });
  } catch (err) {
    if (generation !== shareGeneration) return;
    $('share-status').textContent = err.message==='Empty filter' ? 'No activity for this selection' : 'Could not create preview';
    $('share-preview-img').removeAttribute('src');
  }
  if (generation !== shareGeneration) return;
  state.shareCanvas = image?.canvas;

  $('share-modal-title').textContent = 'Share activity';
  if (image) {
    $('share-preview-img').src = image.preview;
    $('share-status').textContent = '';
    $('btn-share-save').disabled = $('btn-share-copy').disabled = !!signatureDraft;
  }
  if (opening) {
    $('dashboard').inert = true;
    $('share-modal').classList.remove('hidden');
    $('share-layout').firstElementChild.focus({preventScroll:true});
  }
}

async function handleSaveSharePng() {
  if (!state.shareCanvas) return;
  const png = state.shareCanvas.toDataURL('image/png');
  const msg = getMsg();
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  const filename = `toki-tiles-${shareLayout}-${stamp}.png`;

  try {
    const res = await transport.exportPng({ pngBase64: png, filename });
    const savedPath = res?.savedPath;
    if (savedPath) {
      $('share-status').title = formatTemplate(msg.share.savedTo, { path: savedPath });
      $('share-status').textContent = 'PNG saved';
      return;
    }
  } catch {
    // Fall back to browser download
  }

  try {
    const a = document.createElement('a');
    a.href = png;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    $('share-status').textContent = msg.share.downloaded;
  } catch {
    $('share-status').textContent = msg.share.saveFailed;
  }
}

async function handleCopySharePng() {
  if (!state.shareCanvas) return;
  const msg = getMsg();
  try {
    const blob = await new Promise(resolve=>state.shareCanvas.toBlob(resolve,'image/png'));
    if (navigator.clipboard && window.ClipboardItem) {
      await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]);
      $('share-status').textContent = msg.share.copied;
      return;
    }
  } catch {
    // A failed copy must not create a file without a save action.
  }
  $('share-status').textContent = 'Copy unavailable. Try Save PNG.';
}

function wireEvents() {
  const details = $('source-details');
  details.onclick = ev => {
    ev.stopPropagation();
    if (ev.target === details && !details.matches(':hover')) details.close();
  };
  const picker = $('csv-file'), button = $('csv-import'), status = $('csv-status');
  const preview = $('csv-preview'), save = $('csv-save'), cancel = $('csv-cancel');
  let selectedFile, generation = 0;
  const resetImport = () => {
    generation++;
    selectedFile = null;
    preview.hidden = true;
    save.hidden = true;
    button.disabled = save.disabled = cancel.disabled = false;
  };
  details.onclose = () => { resetImport(); $('source-btn').focus({preventScroll:true}); };
  button.hidden = window.top !== window || !['localhost','127.0.0.1'].includes(location.hostname);
  button.onclick = () => picker.click();
  cancel.onclick = resetImport;
  const submit = async (file, check) => {
    if (!file) return;
    const token = ++generation;
    preview.hidden = false;
    save.hidden = true;
    cancel.disabled = !check;
    button.disabled = true;
    status.textContent = check ? 'Checking file…' : 'Saving usage…';
    try {
      if (file.size > 10 * 1024 * 1024) {
        status.textContent = 'Choose a smaller date range (10 MB maximum).';
        return;
      }
      const csv = await file.text();
      if (token !== generation) return;
      const response = await fetch('/api/import-csv', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({csv,preview:check})
      });
      if (token !== generation) return;
      if (response.status === 400) {
        status.textContent = 'Check dates, models and input/output counts. See the CSV template.';
        return;
      }
      if (!response.ok) throw Error();
      const result = await response.json();
      if (token !== generation) return;
      if (result.duplicate) {
        status.textContent = 'Already imported.';
      } else if (check) {
        selectedFile = file;
        save.hidden = false;
        status.textContent = (result.source === 'cursor' ? 'Cursor' : 'Usage') + ' · ' +
          result.rows.toLocaleString('en-US') + (result.rows === 1 ? ' row' : ' rows') + ' · ' +
          result.total.toLocaleString('en-US') + ' tokens in file. Exclude usage already tracked automatically.';
      } else {
        selectedFile = null;
        await reloadData();
        if (details.open && token === generation) {
          openSources();
          status.textContent = 'Usage saved locally.';
        }
      }
    } catch {
      if (token === generation) status.textContent = 'Could not import this file. Check local storage and try again.';
    } finally {
      if (token === generation) button.disabled = cancel.disabled = false;
    }
  };
  picker.onchange = () => {
    const file = picker.files[0];
    picker.value = '';
    resetImport();
    submit(file,true);
  };
  save.onclick = () => submit(selectedFile,false);
  $('recorded-only').onchange = ev => {
    details.close();
    reloadData({ recordedOnly: ev.target.checked, selection: true });
  };
  new ResizeObserver(drawPoolBar).observe($('hairline-bar'));
  window.addEventListener('resize', drawPoolBar);
  if (window.tokiDesktop && window.chrome?.webview) {
    const host = window.chrome.webview;
    document.documentElement.classList.add('desktop');
    $('titlebar').classList.remove('hidden');
    $('titlebar').addEventListener('click', ev => {
      ev.stopPropagation();
      const action = ev.target.closest('[data-window]')?.dataset.window;
      if (action) host.postMessage(action);
    });
    host.addEventListener('message', ev => {
      if (ev.data === 'maximized:1' || ev.data === 'maximized:0') {
        const maximized = ev.data === 'maximized:1';
        document.documentElement.classList.toggle('maximized', maximized);
        dashboard.setMaximized(maximized);
        const toggle = $('titlebar').querySelector('[data-window=maximize]');
        toggle.setAttribute('aria-label', maximized ? 'Restore' : 'Maximize');
      }
    });
  }
  for (const tab of document.querySelectorAll('.view-tab')) {
    tab.addEventListener('click', async ev => {
      ev.stopPropagation();
      const viewMode = tab.dataset.view;
      closeAllPopovers();
      dismissDetail();
      if (viewMode !== 'total' && state.prefs.range === 'all') {
        await reloadData({ range: state.lastGridRange, viewMode, selection: true });
        return;
      }
      state.focusStat = state.selectedDate = state.selectedWeek = null;
      persistPrefs({ viewMode });
      renderAll();
    });
  }

  $('source-btn').addEventListener('click', (ev) => {
    ev.stopPropagation();
    setOpenPopover('source');
  });

  $('range-btn').addEventListener('click', (ev) => {
    ev.stopPropagation();
    setOpenPopover('range');
  });

  $('btn-theme').addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (state.openPopover !== 'theme') renderThemePopover();
    setOpenPopover('theme');
    if (state.openPopover === 'theme') $('theme-popover').focus({preventScroll:true});
  });

  $('theme-modal').addEventListener('click', (ev) => {
    if (ev.target === $('theme-modal')) closeAllPopovers();
  });

  $('theme-popover').addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (!ev.target.closest('.cselect')) closeCustomSelects();
  });

  $('btn-export').addEventListener('click', (ev) => {
    ev.stopPropagation();
    closeAllPopovers();
    dismissDetail();
    openShareModal();
  });

  setupShareDesign();
  $('share-editor').addEventListener('input', ev=>{
    if(ev.target===$('signature-file')) return;
    if($('ink-controls').contains(ev.target)) return;
    if (!$('share-design').contains(ev.target)) openShareModal();
  });
  $('share-modal').addEventListener('click', ev => ev.stopPropagation());
  $('btn-share-save').addEventListener('click', handleSaveSharePng);
  $('btn-share-copy').addEventListener('click', handleCopySharePng);
  $('btn-share-close').addEventListener('click', closeShareModal);
  $('share-modal').addEventListener('click', (ev) => {
    if (ev.target === $('share-modal')) closeShareModal();
  });

  $('drawer-close').onclick = ev => {
    ev.stopPropagation();
    dismissDetail();
    state.selectedDate = null;
    state.selectedWeek = null;
    state.focusStat = null;
    renderActiveChart();
    renderDayDrawer();
  };
  $('day-drawer').addEventListener('click', ev => ev.stopPropagation());
  $('skill-filter').addEventListener('input', ev => {
    const query = ev.target.value.trim().toLowerCase();
    let visible = 0;
    for (const row of $('tooltip-list').children) {
      const matches = row.textContent.toLowerCase().includes(query);
      row.classList.toggle('hidden', !matches);
      if (matches) visible++;
    }
    $('tooltip-count').textContent = String(visible);
    $('tooltip-sub').textContent = visible ? '' : 'No matches';
    $('tooltip-sub').style.display = visible ? 'none' : 'block';
    $('tooltip-list').scrollTop = 0;
  });
  $('tooltip').addEventListener('click', ev => ev.stopPropagation());
  window.addEventListener('resize', () => {
    dismissDetail();
    positionOpenPopover();
  });
  document.addEventListener('scroll', ev => { if (!$('tooltip').contains(ev.target)) dismissDetail(); }, true);
  document.addEventListener('click', () => {
    dismissDetail();
    closeAllPopovers();
    if (state.selectedDate || state.selectedWeek || state.focusStat) {
      state.focusStat = null;
      state.selectedDate = null;
      state.selectedWeek = null;
      renderAll();
    }
  });

  document.addEventListener('keydown', (ev) => {
    if (details.open) return;
    if (ev.key === 'Escape') {
      if (isCustomSelectOpen()) { closeCustomSelects(); return; }
      if (state.openPopover === 'theme') {
        closeAllPopovers();
        $('btn-theme').focus({preventScroll:true});
        return;
      }
      if (!$('share-modal').classList.contains('hidden')) {
        if(inkEditor.escape()) return;
        if(signatureDraft) { $('signature-cancel').click(); return; }
        if ($('share-editor').hidden) closeShareModal();
        else {
          const anchor=$('share-tools').querySelector('[aria-expanded=true]');
          setSharePanel(null);
          anchor?.focus();
        }
        return;
      }
      if (state.openPopover) {
        const trigger = $(state.openPopover === 'pools' ? 'pool-more' : state.openPopover + '-btn');
        closeAllPopovers();
        trigger?.focus({preventScroll:true});
        return;
      }
      if (pinned) { const trigger = pinned; dismissDetail(); trigger.focus({ preventScroll: true }); clearTimeout(hoverTimer); return; }
      dismissDetail();
      closeAllPopovers();
      closeShareModal();
      if (state.selectedDate || state.selectedWeek || state.focusStat) {
        state.focusStat = null;
        state.selectedDate = null;
        state.selectedWeek = null;
        renderAll();
      }
      return;
    }

    if (state.openPopover === 'theme' || !$('share-modal').classList.contains('hidden')) {
      if (ev.key === 'Tab') {
        const panel = state.openPopover === 'theme' ? $('theme-popover') : $('share-modal');
        const controls = [...panel.querySelectorAll('button:enabled,input:enabled,select:enabled')].filter(el=>el.tabIndex >= 0 && el.getClientRects().length && !el.closest('[inert]'));
        const first = controls[0], last = controls.at(-1);
        if (!panel.contains(ev.target) || ev.shiftKey && (ev.target === first || ev.target === panel) || !ev.shiftKey && ev.target === last) {
          ev.preventDefault();
          (ev.shiftKey ? last : first).focus();
        }
      }
      return;
    }
    if (ev.target instanceof HTMLInputElement || state.openPopover || pinned) return;
    if (state.selectedWeek && state.data && state.prefs.viewMode === 'weekly') {
      const dir = { ArrowLeft: -1, ArrowRight: 1 }[ev.key];
      if (dir) {
        const weeks = state.data.weeks || [];
        const valOf = w => state.activePool ? w.pools?.[state.activePool] || 0 : w.total || 0;
        let idx = weeks.findIndex(w => w.startDate === state.selectedWeek) + dir;
        while (idx >= 0 && idx < weeks.length && valOf(weeks[idx]) <= 0) idx += dir;
        if (idx >= 0 && idx < weeks.length) {
          ev.preventDefault();
          state.selectedWeek = weeks[idx].startDate;
          renderActiveChart();
          renderDayDrawer();
        }
        return;
      }
    }
    const delta = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[ev.key];
    if (delta && state.selectedDate && state.data && state.prefs.viewMode === 'daily') {
      const days = state.data.days;
      const idx = days.findIndex((d) => d.d === state.selectedDate);
      const next = days[idx + delta];
      if (idx >= 0 && next && !next.future && !next.inactive) {
        ev.preventDefault();
        state.focusStat = null;
        state.selectedDate = next.d;
        renderAll();
      }
    }
  });

  const maybeRefresh = () => {
    if (document.visibilityState === 'hidden' || loading || busy() || transport.mode === 'mcp') return;
    if (Date.now() - lastRefresh < 15000) return;
    lastRefresh = Date.now();
    reloadData({ background: true });
  };
  // Reuse the file cache, and leave open menus and previews untouched.
  setInterval(() => { if (Date.now() - lastRefresh >= 60000) maybeRefresh(); }, 15000);
  document.addEventListener('visibilitychange', maybeRefresh);
  window.addEventListener('focus', maybeRefresh);
}

const dashboard=createDashboard({state,getLocaleKey,persistPrefs,dismissDetail,closeAllPopovers,renderAll,renderMilestonesAndInsights,attachDetail});
wireEvents();

(async () => {
  await transport.init();
  if (!state.data) {
    await reloadData();
  } else {
    renderAll();
  }
})();
