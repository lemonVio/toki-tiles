export const DEFAULT_INK_BALANCE = 65;

export function normalizeInk(value) {
  const mode = typeof value === 'string' ? value : value?.mode;
  const color = (hex, fallback) => typeof hex === 'string' && /^#[a-f0-9]{6}$/i.test(hex)
    ? hex.toLowerCase() : fallback;
  return {
    mode: ['gradient', 'fade'].includes(mode) ? mode : 'solid',
    start: color(value?.start, mode === 'fade' ? '#000000' : '#ffffff'),
    end: color(value?.end, '#ed287f'),
    ...(Number.isFinite(value?.balance) ? {balance:Math.max(5,Math.min(95,Math.round(value.balance)))} : {}),
    ...(value?.custom === true ? {custom:true} : {}),
  };
}

export function inkKey(prefs, scheme) {
  const theme = prefs.customBg || prefs.customAccent ? 'custom' : prefs.themePreset;
  return theme + '-' + scheme;
}

// Older preferences used white/black and pink as the factory pair.
// An explicit edit can intentionally choose the same pair.
export function usesThemeInk({custom, start, end}) {
  return !custom && (start === '#ffffff' || start === '#000000') && end === '#ed287f';
}

export function resolveInk(value, scheme, palette) {
  const ink = normalizeInk(value);
  const {mode, start} = ink;
  const light = scheme === 'light';
  if (mode === 'solid') {
    if (usesThemeInk(ink)) ink.start = light ? '#000000' : '#ffffff';
    else if (start === (light ? '#ffffff' : '#000000')) ink.start = palette.fg;
  } else if (usesThemeInk(ink)) {
    ink.start = light ? palette.levels[4] : palette.fg;
    ink.end = palette.levels[3];
  }
  return {...ink, balance:ink.balance ?? DEFAULT_INK_BALANCE, stop: ink.end + (mode === 'fade' ? 'a6' : '')};
}

// Centre the longest symmetric transition that fits at the selected midpoint.
// Outside it the endpoint stays solid. Sample smoothstep for both CSS and PNG.
export function inkStops({start, stop, balance = DEFAULT_INK_BALANCE}) {
  const rgba = hex => (hex.length === 7 ? hex + 'ff' : hex).slice(1).match(/../g).map(v=>parseInt(v,16));
  const a = rgba(start), b = rgba(stop);
  const radius = Math.min(balance, 100 - balance);
  const left = balance - radius, right = balance + radius;
  const stops = [[0,start]];
  if (left > 0) stops.push([left/100,start]);
  for (let i = 1; i < 24; i++) {
    const t = i / 24;
    const weight = t*t*(3 - 2*t);
    const color = a.map((v,j) => Math.round(v + (b[j]-v)*weight).toString(16).padStart(2,'0')).join('');
    stops.push([(left + (right-left)*t)/100, '#' + color]);
  }
  if (right < 100) stops.push([right/100,stop]);
  stops.push([1,stop]);
  return stops;
}
