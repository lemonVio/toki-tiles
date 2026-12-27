let menuEl = null;
let activeState = null;

function ensureMenu() {
  if (menuEl) return menuEl;
  menuEl = document.createElement('div');
  menuEl.id = 'cselect-menu';
  menuEl.className = 'popover-menu cselect-menu hidden';
  menuEl.setAttribute('role', 'listbox');
  menuEl.addEventListener('click', (ev) => ev.stopPropagation());
  document.body.append(menuEl);
  document.addEventListener('click', (ev) => {
    if (!activeState) return;
    if (menuEl.contains(ev.target) || activeState.trigger.contains(ev.target)) return;
    closeCustomSelects();
  });
  window.addEventListener('resize', () => {
    if (activeState) positionMenu(activeState.trigger);
  });
  return menuEl;
}

function positionMenu(trigger) {
  const menu = ensureMenu();
  const r = trigger.getBoundingClientRect();
  const caption = Math.max(8, document.getElementById('titlebar').getBoundingClientRect().bottom);
  menu.style.minWidth = Math.max(112, Math.round(r.width)) + 'px';
  menu.style.maxHeight = '260px';
  const menuW = Math.min(menu.offsetWidth || 160, innerWidth - 16);
  const menuH = Math.min(menu.offsetHeight || 160, 260);
  let left = r.left;
  if (left + menuW > innerWidth - 8) left = r.right - menuW;
  left = Math.max(8, Math.min(innerWidth - menuW - 8, left));
  const belowRoom = innerHeight - 8 - (r.bottom + 6);
  const aboveRoom = r.top - 6 - caption;
  let top;
  if (belowRoom >= Math.min(menuH, 160) || belowRoom >= aboveRoom) {
    top = r.bottom + 6;
    menu.style.maxHeight = Math.max(100, Math.min(260, belowRoom)) + 'px';
  } else {
    const usedH = Math.min(menuH, aboveRoom);
    top = Math.max(caption, r.top - 6 - usedH);
    menu.style.maxHeight = Math.max(100, Math.min(260, aboveRoom)) + 'px';
  }
  menu.style.left = Math.round(left) + 'px';
  menu.style.top = Math.round(top) + 'px';
}

export function closeCustomSelects() {
  if (!activeState) return;
  activeState.trigger.setAttribute('aria-expanded', 'false');
  activeState.trigger.classList.remove('open');
  activeState = null;
  if (menuEl) {
    menuEl.classList.add('hidden');
    menuEl.replaceChildren();
  }
}

export function isCustomSelectOpen() {
  return Boolean(activeState);
}

function openFor(state) {
  const { select, trigger } = state;
  if (select.disabled || select.hidden) return;
  if (activeState?.select === select) {
    closeCustomSelects();
    return;
  }
  closeCustomSelects();
  const menu = ensureMenu();
  menu.replaceChildren();
  const options = [...select.options];
  for (const opt of options) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'popover-item cselect-option' + (opt.value === select.value ? ' active' : '');
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(opt.value === select.value));
    btn.dataset.value = opt.value;
    btn.disabled = opt.disabled;
    const span = document.createElement('span');
    span.textContent = opt.textContent;
    btn.append(span);
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const changed = select.value !== opt.value;
      select.value = opt.value;
      state.sync();
      closeCustomSelects();
      trigger.focus({ preventScroll: true });
      if (changed) {
        select.dispatchEvent(new Event('input', { bubbles: true }));
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    menu.append(btn);
  }
  activeState = state;
  trigger.setAttribute('aria-expanded', 'true');
  trigger.classList.add('open');
  menu.classList.remove('hidden');
  positionMenu(trigger);
  const current = menu.querySelector('.cselect-option.active');
  current?.scrollIntoView({ block: 'nearest' });
}

function patchProp(select, prop, onChange) {
  const protoDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, prop)
    || Object.getOwnPropertyDescriptor(HTMLElement.prototype, prop);
  if (!protoDesc?.get || !protoDesc?.set) return;
  Object.defineProperty(select, prop, {
    configurable: true,
    get() { return protoDesc.get.call(this); },
    set(val) {
      protoDesc.set.call(this, val);
      onChange();
    },
  });
}

export function enhanceSelect(selectEl) {
  if (!selectEl || selectEl.dataset.enhanced === 'true') return selectEl;
  selectEl.dataset.enhanced = 'true';

  const wrap = document.createElement('span');
  wrap.className = 'cselect' + (selectEl.className ? ' ' + selectEl.className + '-wrap' : '');
  if (selectEl.id) wrap.dataset.for = selectEl.id;
  selectEl.before(wrap);
  wrap.append(selectEl);

  const origClasses = selectEl.className;
  selectEl.classList.add('cselect-native');
  selectEl.tabIndex = -1;

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'cselect-trigger' + (origClasses ? ' ' + origClasses : '');
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  const ariaLabel = selectEl.getAttribute('aria-label');
  if (ariaLabel) trigger.setAttribute('aria-label', ariaLabel);
  const label = document.createElement('span');
  label.className = 'cselect-label';
  trigger.append(label);
  trigger.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>');
  wrap.append(trigger);

  const sync = () => {
    const selected = selectEl.selectedOptions?.[0] || selectEl.options?.[0];
    label.textContent = selected ? selected.textContent : '';
    wrap.hidden = Boolean(selectEl.hidden);
    trigger.disabled = Boolean(selectEl.disabled);
    if (ariaLabel || selectEl.getAttribute('aria-label')) {
      trigger.setAttribute('aria-label', selectEl.getAttribute('aria-label') || ariaLabel);
    }
  };

  const state = { select: selectEl, trigger, wrap, sync };
  trigger.addEventListener('click', (ev) => {
    ev.stopPropagation();
    openFor(state);
  });
  trigger.addEventListener('keydown', (ev) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(ev.key) && activeState?.select !== selectEl) {
      ev.preventDefault();
      openFor(state);
      return;
    }
    if (activeState?.select !== selectEl) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      closeCustomSelects();
      return;
    }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      const items = [...ensureMenu().querySelectorAll('.cselect-option:enabled')];
      if (!items.length) return;
      const curIdx = items.findIndex((b) => b.classList.contains('active'));
      const nextIdx = ev.key === 'ArrowDown'
        ? (curIdx + 1) % items.length
        : (curIdx - 1 + items.length) % items.length;
      const target = items[nextIdx];
      selectEl.value = target.dataset.value;
      sync();
      items.forEach((b) => {
        const isAct = b === target;
        b.classList.toggle('active', isAct);
        b.setAttribute('aria-selected', String(isAct));
      });
      target.scrollIntoView({ block: 'nearest' });
      selectEl.dispatchEvent(new Event('input', { bubbles: true }));
      selectEl.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });

  selectEl.addEventListener('change', sync);
  patchProp(selectEl, 'value', sync);
  patchProp(selectEl, 'hidden', () => {
    if (selectEl.hidden && activeState?.select === selectEl) closeCustomSelects();
    sync();
  });
  patchProp(selectEl, 'disabled', () => {
    if (selectEl.disabled && activeState?.select === selectEl) closeCustomSelects();
    sync();
  });

  const observer = new MutationObserver(sync);
  observer.observe(selectEl, { childList: true, attributes: true, attributeFilter: ['hidden', 'disabled', 'aria-label'] });
  sync();
  return selectEl;
}
