// The heading describes recorded activity. The date line still shows the full filter.
export function shareYears({range, rangeStart, rangeEnd, days}, pool) {
  if (/^\d{4}$/.test(range)) return range;
  let first, last;
  for (const day of days) {
    if (day.inactive || day.future || !day.d || !((pool ? day.p?.[pool] : day.t) > 0)) continue;
    const year = day.d.slice(0, 4);
    if (!first || year < first) first = year;
    if (!last || year > last) last = year;
  }
  first ??= rangeStart.slice(0, 4);
  last ??= rangeEnd.slice(0, 4);
  return first === last ? first : first + '\u2013' + last;
}
