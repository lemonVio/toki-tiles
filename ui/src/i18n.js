import enLocale from '../../locales/en.json';
import zhCnLocale from '../../locales/zh-CN.json';
import { FAMILIES } from '../../src/core/families.mjs';

const LOCALES = {
  en: enLocale,
  'zh-CN': zhCnLocale,
};
for (const locale of Object.values(LOCALES)) {
  for (const [id, family] of Object.entries(FAMILIES)) locale.footer.pools[id] ??= family.label;
}

export function resolveLocale(prefLocale) {
  return LOCALES[prefLocale] ? prefLocale : 'en';
}

export function getMessages(localeKey) {
  return LOCALES[localeKey] || LOCALES.en;
}

export function formatTemplate(tpl, vars = {}) {
  return String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : ''));
}

export function formatCompactTokens(num) {
  const n = Math.round(Math.max(0, Number(num) || 0));
  if (n < 1000) return String(n);
  const tiers = [
    [1e12, 'T', 2],
    [1e9, 'B', 2],
    [1e6, 'M', null],
    [1e3, 'K', null],
  ];
  for (let i = tiers.length - 1; i >= 0; i--) {
    const [unit, suffix, fixed] = tiers[i];
    const scaled = n / unit;
    const digits = fixed ?? (scaled >= 99.95 ? 0 : 1);
    const val = Number(scaled.toFixed(digits));
    if (val >= 1000 && i > 0) continue;
    return `${val.toFixed(digits)}${suffix}`;
  }
  return `${(n / 1e12).toFixed(2)}T`;
}

export function formatExactTokens(num, localeKey) {
  const n = Math.round(Number(num) || 0);
  try {
    return n.toLocaleString(localeKey === 'zh-CN' ? 'zh-CN' : 'en-US');
  } catch {
    return String(n);
  }
}

export function formatShortDate(dateKey, msg) {
  if (!dateKey || typeof dateKey !== 'string') return '';
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const month = msg.months[monthIdx] || parts[1];
  return formatTemplate(msg.tooltip.dateFormat, { month, day });
}

export function shortModelName(id) {
  const s = String(id || '');
  if (!s) return '';
  return s.replace(/^gpt(?=-|$)/i, 'GPT').replace(/^deepseek(?=-|$)/i, 'DeepSeek')
    .split('-')
    .filter((p) => !/^(high|medium|low|tiered|build)$/i.test(p))
    .map((p) => (/^\d/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(' ');
}
