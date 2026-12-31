import { isYearPair } from '../core/share-years.mjs';
import { Worker } from 'node:worker_threads';
import { aggregateTilesData } from '../core/aggregator.mjs';
import { formatLocalDate, VALID_SOURCES } from '../core/utils.mjs';
import { getLocalTzSignature } from '../core/cache.mjs';

function scanInWorker(options) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./scan-worker.mjs', import.meta.url), {
      workerData: options, execArgv: [],
    });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', code => reject(new Error('Scan ended without a result (' + code + ')')));
  });
}

// One service per data directory and server lifetime. Refreshes share a scan,
// while filters can still read the previous complete snapshot.
export function createTilesService(options, { scan = scanInWorker, clock = Date.now } = {}) {
  let current, pending, revision = 0;
  function invalidate() {
    revision++;
    current = undefined;
  }
  async function refresh() {
    for (;;) {
      const version = revision;
      const zone = getLocalTzSignature();
      const snapshot = await scan(options);
      // A file import can finish while a worker is reading the old directory.
      if (version !== revision || zone !== getLocalTzSignature()) continue;
      current = { snapshot, zone, views: new Map() };
      return current;
    }
  }
  async function query({ range, source, recordedOnly = false, filter = false } = {}) {
    range = typeof range === 'string' && (range === 'all' || isYearPair(range) || /^\d{4}$/.test(range)) ? range : 'rolling52w';
    source = VALID_SOURCES.has(source) ? source : 'all';
    recordedOnly = recordedOnly === true;
    const now = clock();
    const age = current ? now - current.snapshot.nowMs : Infinity;
    const reuse = filter && current && age >= 0 && (age < 60000 || pending) &&
      current.zone === getLocalTzSignature() &&
      formatLocalDate(new Date(now)) === formatLocalDate(new Date(current.snapshot.nowMs));
    if (!reuse) pending ??= refresh().finally(() => { pending = undefined; });
    const state = reuse ? current : await pending;
    const key = JSON.stringify([range,source,recordedOnly]);
    const { views, snapshot } = state;
    if (views.has(key)) {
      const hit = views.get(key);
      views.delete(key);
      views.set(key,hit);
      return hit;
    }
    const result = aggregateTilesData({ snapshot, range, source, recordedOnly });
    // Bound the number of retained detail lists on machines with many years of logs.
    if (views.size >= 6) views.delete(views.keys().next().value);
    views.set(key,result);
    try { return await result; }
    catch (err) {
      if (views.get(key) === result) views.delete(key);
      throw err;
    }
  }
  return { query, invalidate };
}
