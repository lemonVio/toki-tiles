// The heading describes recorded activity. Only Year expands the date line to calendar boundaries.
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

// A rolling selection touches at most two consecutive calendar years.
export function isYearPair(range) {
  return typeof range === 'string' && /^\d{4}-\d{4}$/.test(range)
    && Number(range.slice(5)) === Number(range.slice(0,4)) + 1;
}

export function yearCardRange(data, pool) {
  if (data.range !== 'rolling52w') return data.range;
  return shareYears(data, pool).replace('\u2013', '-');
}

// Keep the first Monday and last Sunday of each grid outside the year blank.
// Use UTC only for weekday arithmetic on local YYYY-MM-DD keys.
export function yearGrids(data, pool) {
  const period = shareYears(data, pool);
  const days = new Map(data.days.filter(day => !day.inactive).map(day => [day.d, day]));
  const grids = [];
  for (let year = +period.slice(0,4); year <= +period.slice(-4); year++) {
    const jan = Date.UTC(year,0,1);
    const offset = (new Date(jan).getUTCDay()+6)%7;
    const length = (Date.UTC(year+1,0,1)-jan)/86400000;
    const weekCount = Math.ceil((offset+length)/7);
    const cells = Array.from({length:weekCount*7}, (_,i) => {
      if (i < offset || i >= offset+length) return {inactive:true};
      const d = new Date(jan+(i-offset)*86400000).toISOString().slice(0,10);
      return days.get(d) || {d, future:d > data.rangeEnd};
    });
    grids.push({year, days:cells, weekCount});
  }
  return grids;
}
