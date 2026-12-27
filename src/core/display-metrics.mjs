export const defaults=['totalTokens','dailyAvg','peakDay','activeDays','currentStreak','longestStreak','sessions','tool'];
export const labels={
  totalTokens:'Total Tokens', rhythm:'Peak Weekday · Peak Hour', peakDay:'Peak Day', dailyAvg:'Daily Average',activeDays:'Active Days',
  currentStreak:'Current Streak',longestStreak:'Longest Streak',sessions:'Sessions',cached:'Cached Input Share',
  topModel:'Top Model',vendor:'Top Vendor',tool:'Primary Tool',hour:'Peak Hour',weekday:'Peak Weekday',
  skills:'Installed Skills',input:'Uncached Input',output:'Output Tokens'
};

export function validMetrics(keys) {
  return Array.isArray(keys) && keys.length === defaults.length &&
    new Set(keys).size === keys.length && keys.every(key => typeof key === 'string' && Object.hasOwn(labels,key));
}
