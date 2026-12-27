import { parentPort, workerData } from 'node:worker_threads';
import { readTilesSnapshot } from '../core/aggregator.mjs';

// A short-lived worker releases parsing buffers and SQLite handles after a scan.
// Only usage summaries cross the thread boundary.
parentPort.postMessage(await readTilesSnapshot(workerData));
