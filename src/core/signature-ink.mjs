export function normalizeInk(value) {
  const mode = typeof value === 'string' ? value : value?.mode;
  const color = (hex, fallback) => typeof hex === 'string' && /^#[a-f0-9]{6}$/i.test(hex)
    ? hex.toLowerCase() : fallback;
  return {
    mode: ['gradient', 'fade'].includes(mode) ? mode : 'solid',
    start: color(value?.start, mode === 'fade' ? '#000000' : '#ffffff'),
    end: color(value?.end, '#ed287f'),
  };
}
