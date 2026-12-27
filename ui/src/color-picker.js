import { hexToHsv, hsvToHex } from './themes.js';

export function createColorPicker({ initialHex, onInput, onChange }) {
  let { h, s, v } = hexToHsv(initialHex || '#58b4f0');


  const wrap = document.createElement('div');
  wrap.className = 'cp-wrap';

  // 2D Saturation-Value square
  const svBox = document.createElement('div');
  svBox.className = 'cp-sv';
  const svThumb = document.createElement('span');
  svThumb.className = 'cp-sv-thumb';
  svBox.appendChild(svThumb);

  // Hue ring with a separate saturation/value square.
  const ring = document.createElement('div');
  ring.className = 'cp-hue';
  const hueThumb = document.createElement('span');
  hueThumb.className = 'cp-hue-thumb';
  ring.appendChild(hueThumb);

  // Live preview + hex label
  const foot = document.createElement('div');
  foot.className = 'cp-foot';
  const preview = document.createElement('span');
  preview.className = 'cp-preview';
  const hexEl = document.createElement('input');
  hexEl.maxLength = 7;
  hexEl.setAttribute('aria-label', 'HEX');
  hexEl.spellcheck = false;
  hexEl.addEventListener('change', () => {
    if (/^#?[a-f0-9]{6}$/i.test(hexEl.value)) {
      ({ h, s, v } = hexToHsv(hexEl.value));
      onChange(syncVisuals());
    } else syncVisuals();
  });
  hexEl.addEventListener('keydown', e => { if (e.key === 'Enter') hexEl.blur(); });
  hexEl.className = 'cp-hex';
  foot.appendChild(preview);
  foot.appendChild(hexEl);

  const wheel = document.createElement('div');
  wheel.className = 'cp-wheel';
  wheel.append(ring, svBox);
  wrap.appendChild(wheel);
  wrap.appendChild(foot);

  const syncVisuals = () => {
    const pureHue = hsvToHex(h, 1, 1);
    const hex = hsvToHex(h, s, v);
    svBox.style.background = `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${pureHue})`;
    svThumb.style.left = `${(s * 100).toFixed(1)}%`;
    svThumb.style.top = `${((1 - v) * 100).toFixed(1)}%`;
    const angle = h * Math.PI / 180;
    hueThumb.style.left = (50 + Math.sin(angle) * 44.5) + '%';
    hueThumb.style.top = (50 - Math.cos(angle) * 44.5) + '%';
    hueThumb.style.background = pureHue;
    preview.style.background = hex;
    hexEl.value = hex;
    return hex;
  };

  const attachDrag = (el, onMove, onDone) => {
    const updateFromEv = (ev) => {
      const rect = el.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
      const ny = Math.max(0, Math.min(1, (ev.clientY - rect.top) / Math.max(1, rect.height)));
      onMove(nx, ny);
      const hex = syncVisuals();
      onInput?.(hex);
      return hex;
    };

    el.addEventListener('pointerdown', (ev) => {
      if (el === ring) {
        const r = el.getBoundingClientRect();
        if (Math.hypot(ev.clientX - r.left - r.width / 2, ev.clientY - r.top - r.height / 2) < r.width * .38) return;
      }
      ev.preventDefault();
      ev.stopPropagation();
      el.setPointerCapture(ev.pointerId);
      let latest = updateFromEv(ev);
      const move = (e) => {
        latest = updateFromEv(e);
      };
      const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        onDone?.(latest);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });
  };

  attachDrag(
    svBox,
    (nx, ny) => {
      s = nx;
      v = 1 - ny;
    },
    (hex) => onChange?.(hex)
  );

  attachDrag(
    ring,
    (nx, ny) => {
      h = (Math.atan2(nx - .5, .5 - ny) * 180 / Math.PI + 360) % 360;
    },
    (hex) => onChange?.(hex)
  );

  syncVisuals();
  return wrap;
}
