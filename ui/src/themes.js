import { surfaceLayer } from './surfaces.js';

// A quiet tint on the canvas, a more neutral card, and saturated active tiles.
export const THEME_PRESETS = [
  ['celadon', 'Celadon', '#0e1b22', '#91bec9', '#dfebed', '#346e7e'],
  ['glacier', 'Glacier', '#090f18', '#5cb8f6', '#eff5fa', '#207ec4'],
  ['moss', 'Moss', '#0d1117', '#47c46a', '#f6f8fa', '#1d823b'],
  ['violet', 'Violet', '#0f0d1d', '#b46aff', '#f3effa', '#8338cf'],
  ['sakura', 'Sakura', '#100c15', '#ff5cad', '#fcf3f7', '#de297c'],
].map(([id, label, darkBg, dark, lightBg, light]) => ({
  id, label, dark: { bg: darkBg, accent: dark }, light: { bg: lightBg, accent: light },
}));

export const BG_SWATCHES = {
  dark: ['#0e2a2e', '#132438', '#123128', '#2c231e', '#241e36', '#312338'],
  light: ['#d8efec', '#dceaf6', '#d9efe4', '#f8ebd8', '#eae5fa', '#f7e4ed'],
};
export const ACCENT_SWATCHES = {
  dark: ['#91bec9', '#5cb8f6', '#47c46a', '#f0b849', '#b46aff', '#ff5cad'],
  light: ['#346e7e', '#207ec4', '#1d823b', '#af6b12', '#8338cf', '#de297c'],
};

// The first two colors light the canvas. The remaining five run from empty to peak.
const RAMPS = {
  celadon: {
    dark: '#284b59 #1a3c43 #1c2b33 #2f5260 #477783 #729faa #b1d8dd',
    light: '#abcbd4 #bdd5d4 #dee9eb #a9cdd6 #81b0bc #508797 #305e6c',
  },
  glacier: {
    dark: '#194471 #14445c #141d29 #19466d #2566a0 #409ee6 #99d7fc',
    light: '#b5d8f7 #b6e6e8 #e8eff5 #abd2f1 #7bb7e8 #368acb #185f9e',
  },
  moss: {
    dark: '#163628 #132535 #202831 #10432b #156638 #29a351 #65dc80',
    light: '#c4e6d1 #dae6f1 #e2e8ed #ace5b4 #62c77b #32a156 #187438',
  },
  violet: {
    dark: '#482476 #1b3d76 #201c35 #503775 #764bb0 #ac79ed #dcbcff',
    light: '#e5baf8 #bad0ff #e7e1f4 #d4bbf5 #b490ef #8c5bd0 #612e9e',
  },
  sakura: {
    dark: '#44213e #542037 #231c2c #65304c #98416a #df669c #ffa8ca',
    light: '#f0d7ee #facbdd #efe2ea #f3b4d0 #ed89b5 #cb4c82 #95295b',
  },
};

const PRESET_MAP = Object.fromEntries(THEME_PRESETS.map((p) => [p.id, p]));

export function parseHex(hex) {
  const clean = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(clean)) return [9, 12, 16];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function toHex([r, g, b]) {
  return (
    '#' +
    [r, g, b]
      .map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0'))
      .join('')
  );
}

export function hexToHsv(hex) {
  const [r, g, b] = parseHex(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  const s = max === 0 ? 0 : d / max;
  return { h: h * 360, s, v: max };
}

export function hsvToHex(h, s, v) {
  const hh = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return toHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
}

export function mixHex(hexA, hexB, weightA) {
  const a = parseHex(hexA);
  const b = parseHex(hexB);
  const w = Math.max(0, Math.min(1, weightA));
  return toHex([
    a[0] * w + b[0] * (1 - w),
    a[1] * w + b[1] * (1 - w),
    a[2] * w + b[2] * (1 - w),
  ]);
}


export function hexLuminance(hex) {
  const [r, g, b] = parseHex(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function resolveEffectiveScheme(prefs, hostContext) {
  if (prefs.customBg) return hexLuminance(prefs.customBg) > 0.2 ? 'light' : 'dark';
  if (prefs.colorScheme === 'dark' || prefs.colorScheme === 'light') return prefs.colorScheme;
  return hostContext?.theme === 'light' ? 'light' : 'dark';
}

export function getEffectiveColors(prefs, scheme) {
  const preset = PRESET_MAP[prefs.themePreset] || PRESET_MAP.celadon;
  const base = scheme === 'light' ? preset.light : preset.dark;
  return {
    preset,
    bg: prefs.customBg || base.bg,
    accent: prefs.customAccent || base.accent,
  };
}

let lastCaption;
// Keep a hint of the tile hue while maintaining contrast against its actual fill.
export function dayMarkInk(tile) {
  const luminance = hexLuminance(tile);
  const dark = luminance >= .18;
  const target = dark ? '#10161d' : '#f5faf9';
  for (const weight of [.38, .26, .14, 0]) {
    const ink = mixHex(tile, target, weight);
    const ratio = (hexLuminance(ink) + .05) / (luminance + .05);
    if ((dark ? 1 / ratio : ratio) >= 4) return ink;
  }
  return target;
}

export function applyThemeTokens(prefs, scheme) {
  const root = document.documentElement;
  root.dataset.colorScheme = scheme;
  const { bg, card, levels, glow, fg, muted, faint, sky, horizon } = resolveSharePalette(prefs, scheme);
  const layer = surfaceLayer(root.dataset.palette, scheme === 'light', { dashboard:true });
  root.style.setProperty('--scene', layer ? 'url("' + layer + '")' : 'none');

  const caption = (window.tokiDesktop ? mixHex(card, sky, .12) : bg) + ':' + scheme;
  if (caption !== lastCaption) {
    window.chrome?.webview?.postMessage(caption);
    lastCaption = caption;
  }
  const { accent } = getEffectiveColors(prefs, scheme);
  const picks = {
    glacier: ['#ffb981', '#ae4719'], celadon: ['#f3c08a', '#a65518'], moss: ['#c6a6ff', '#7940a9'],
    sakura: ['#65e6d1', '#006c62'], violet: ['#ffd68a', '#8a5510'],
  };
  const name = THEME_PRESETS.find(p => p[scheme].accent === accent)?.id;
  const pick = (picks[name] || (accent.slice(1,3) > accent.slice(5,7) ? ['#72cfff', '#175fa1'] : picks.glacier))[scheme === 'light' ? 1 : 0];
  const properties = { pick, 'button-ink': hexLuminance(accent) > .18 ? '#090a10' : '#ffffff', sky, horizon, canvas: bg, card, accent, 'select-bg': card, fg, 'fg-muted': muted, 'fg-faint': faint };
  for (const [key, value] of Object.entries(properties)) root.style.setProperty('--trace-' + key, value);
  levels.forEach((color, i) => {
    root.style.setProperty('--hm-' + i, color);
    root.style.setProperty('--hm-ink-' + i, dayMarkInk(color));
  });
  root.style.setProperty('--hm-4-glow', glow || 'transparent');
}

export function resolveSharePalette(prefs, scheme) {
  const { bg, accent } = getEffectiveColors(prefs, scheme);
  const light = scheme === 'light';
  const custom = Boolean(prefs.customBg || prefs.customAccent);
  const match = !custom && THEME_PRESETS.find(p => p[scheme].bg === bg && p[scheme].accent === accent);
  const [sky, horizon, ...ramp] = match ? RAMPS[match.id][scheme].split(' ')
    : [mixHex(accent, bg, .22), mixHex(accent, bg, .075)];
  const card = light ? mixHex('#ffffff', bg, .86) : mixHex(sky, bg, .20);
  const ink = light && hexLuminance(accent) > .47 ? mixHex(accent, '#000000', .58)
    : !light && hexLuminance(accent) < .12 ? mixHex(accent, '#ffffff', .55) : accent;
  const empty = mixHex(light ? '#000000' : '#ffffff', card, light ? .068 : .072);
  const levels = match ? ramp : [empty, ...[.23, .51, .8].map(w => mixHex(ink, empty, w)),
    mixHex(ink, light ? '#000000' : '#ffffff', .89)];
  return {
    bg, card, levels, sky, horizon,
    fg: light ? '#202022' : '#eeeeef',
    muted: light ? '#50565e' : '#b5bec5',
    faint: light ? '#616871' : '#9ca9b3',
    border: light ? 'rgba(0,0,0,.08)' : 'rgba(255,255,255,.075)',
    glow: levels[4] + (light ? '26' : '53'),
  };
}
