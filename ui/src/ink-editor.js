import { normalizeInk } from '../../src/core/signature-ink.mjs';
import { createColorPicker } from './color-picker.js';

export function createInkEditor(commit, preview) {
  const $ = id => document.getElementById(id);
  const toggle = $('share-ink'), controls = $('ink-controls'), picker = $('ink-picker');
  const mode = $('ink-mode');
  let ink, active, timer;

  function sync() {
    const solid = ink.mode === 'solid';
    mode.value = ink.mode;
    $('ink-end').hidden = $('ink-swap').hidden = solid;
    toggle.querySelector('i').style.background = solid ? ink.start :
      'linear-gradient(90deg,' + ink.start + ',' + ink.end + (ink.mode === 'fade' ? 'd9' : '') + ')';
    for (const key of ['start','end']) {
      const btn = $('ink-' + key);
      btn.querySelector('i').style.background = ink[key];
      btn.querySelector('span').textContent = ink[key].toUpperCase();
      btn.setAttribute('aria-expanded',String(active === key));
    }
  }

  function change(patch, dragging = false) {
    ink = {...ink, ...patch};
    sync();
    clearTimeout(timer);
    if (dragging) timer = setTimeout(() => preview(ink), 80);
    else commit(ink);
  }

  function hidePicker() {
    active = null;
    picker.hidden = true;
    picker.replaceChildren();
    if (ink) sync();
  }
  function close() {
    clearTimeout(timer);
    hidePicker();
    controls.hidden = true;
    toggle.setAttribute('aria-expanded','false');
  }
  function pick(key) {
    if (key === active) return hidePicker();
    active = key;
    sync();
    picker.hidden = false;
    picker.replaceChildren(createColorPicker({
      initialHex: ink[key],
      onInput: hex => change({[key]:hex},true),
      onChange: hex => change({[key]:hex}),
    }));
    const quick = document.createElement('div');
    quick.className = 'ink-quick';
    for (const color of ['#ffffff', '#000000', '#56c8bc', '#58b4f0', '#e0a958', '#d94e4e']) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.style.background = color;
      btn.setAttribute('aria-label',color);
      btn.onclick = () => { change({[key]:color}); hidePicker(); $('ink-'+key).focus(); };
      quick.append(btn);
    }
    picker.append(quick);
  }
  toggle.onclick = () => {
    controls.hidden = false;
    toggle.setAttribute('aria-expanded','true');
    mode.focus({preventScroll:true});
  };
  $('ink-done').onclick = () => { close(); toggle.focus({preventScroll:true}); };
  mode.onchange = () => {
    const nextMode = mode.value;
    const patch = { mode: nextMode };
    if (nextMode !== 'solid' && ink.end === '#ed287f') {
      const themeAccent = getComputedStyle(document.documentElement).getPropertyValue('--trace-accent').trim().toLowerCase();
      patch.end = /^#[0-9a-f]{6}$/i.test(themeAccent) ? themeAccent : '#56c8bc';
    }
    if (nextMode === 'fade' && ink.start === '#000000' && document.documentElement.dataset.colorScheme !== 'light') {
      patch.start = '#f2f5f7';
    }
    change(patch);
    hidePicker();
  };
  $('ink-swap').onclick = () => { hidePicker(); change({start:ink.end,end:ink.start}); };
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
