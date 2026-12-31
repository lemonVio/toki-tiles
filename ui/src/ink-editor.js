import { DEFAULT_INK_BALANCE, normalizeInk, resolveInk, usesThemeInk, inkStops } from '../../src/core/signature-ink.mjs';
import { createColorPicker } from './color-picker.js';

function cssHex(name, fallback) {
  const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim().toLowerCase();
  return /^#[0-9a-f]{6}$/i.test(val) ? val : fallback;
}

export function createInkEditor(commit, preview, getPalette) {
  const $ = id => document.getElementById(id);
  const toggle = $('share-ink'), controls = $('ink-controls'), picker = $('ink-picker');
  const mode = $('ink-mode'), balance = $('ink-balance');
  let ink, active, timer;

  function displayInk() {
    const { scheme, palette } = getPalette();
    return resolveInk(ink, scheme, palette);
  }

  function sync() {
    const shown = displayInk();
    const solid = ink.mode === 'solid';
    mode.value = ink.mode;
    $('ink-end').hidden = $('ink-swap').hidden = solid;
    balance.hidden = solid;
    balance.value = shown.balance;
    balance.setAttribute('aria-valuetext', 'Midpoint ' + shown.balance + '%');
    const fill = solid ? shown.start : 'linear-gradient(90deg,' +
      inkStops(shown).map(([at,c])=>c+' '+at*100+'%').join(',') + ')';
    toggle.querySelector('i').style.background = fill;
    balance.style.setProperty('--ink-ramp',fill);
    for (const key of ['start','end']) {
      const btn = $('ink-' + key);
      btn.querySelector('i').style.background = shown[key];
      btn.title = shown[key].toUpperCase();
      btn.setAttribute('aria-expanded',String(active === key));
    }
  }

  function change(patch, dragging = false) {
    ink = { ...ink, ...patch };
    sync();
    clearTimeout(timer);
    timer = null;
    if (dragging) timer = setTimeout(() => preview(ink), 80);
    else commit(ink);
  }

  balance.oninput = () => {
    if (active) hidePicker();
    ink.balance = balance.valueAsNumber;
    sync();
    if (!timer) timer = setTimeout(() => { timer = null; preview(ink); }, 70);
  };
  balance.onchange = () => change({balance:balance.valueAsNumber});

  function hidePicker() {
    active = null;
    picker.hidden = true;
    picker.replaceChildren();
    if (ink) sync();
  }
  function close() {
    clearTimeout(timer);
    timer = null;
    hidePicker();
    controls.hidden = true;
    toggle.setAttribute('aria-expanded','false');
  }
  function applyEndpoint(key, hex, dragging = false) {
    const {start, end} = displayInk();
    // Editing a solid color must not leak the legacy pink placeholder
    // into the second stop when the user switches to a gradient.
    const base = { start, end: ink.mode === 'solid' && !ink.custom && ink.end === '#ed287f'
      ? getPalette().palette.levels[3] : end };
    change({ ...base, [key]: hex, custom:true }, dragging);
  }
  function pick(key) {
    if (key === active) return hidePicker();
    active = key;
    sync();
    picker.hidden = false;
    const shown = displayInk();
    picker.replaceChildren(createColorPicker({
      initialHex: shown[key],
      onInput: hex => applyEndpoint(key, hex, true),
      onChange: hex => applyEndpoint(key, hex),
    }));
    const quick = document.createElement('div');
    quick.className = 'ink-quick';
    const swatches = [
      '#ffffff',
      '#000000',
      cssHex('--hm-4', '#56c8bc'),
      cssHex('--hm-3', '#58b4f0'),
      cssHex('--trace-accent', '#e0a958'),
      cssHex('--hm-2', '#d94e4e'),
    ];
    for (const color of swatches) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.style.background = color;
      btn.setAttribute('aria-label', color);
      btn.onclick = () => { applyEndpoint(key, color); hidePicker(); $('ink-' + key).focus(); };
      quick.append(btn);
    }
    picker.append(quick);
  }
  $('ink-reset').onclick = () => {
    hidePicker();
    change({ ...normalizeInk(ink.mode), balance:DEFAULT_INK_BALANCE, custom:false });
  };
  toggle.onclick = () => {
    controls.hidden = false;
    toggle.setAttribute('aria-expanded','true');
    mode.focus({preventScroll:true});
  };
  $('ink-done').onclick = () => { close(); toggle.focus({preventScroll:true}); };
  // Leave factory default endpoints untouched when switching mode so gradient/fade
  // automatically follow the active theme until the user customizes a color.
  mode.onchange = () => {
    change(usesThemeInk(ink) ? normalizeInk(mode.value) : { mode: mode.value });
    hidePicker();
  };
  $('ink-swap').onclick = () => {
    hidePicker();
    const shown = displayInk();
    change({ start: shown.end, end: shown.start, custom:true });
  };
  for (const key of ['start','end']) $('ink-'+key).onclick = () => pick(key);
  $('share-modal').addEventListener('click', e => {
    if (active && !controls.contains(e.target)) hidePicker();
  });
  return {
    close,
    reset(value) { ink = normalizeInk(value); sync(); },
    escape() {
      if (controls.hidden) return false;
      if (active) {
        $('ink-'+active).focus();
        hidePicker();
      } else $('ink-done').click();
      return true;
    }
  };
}
