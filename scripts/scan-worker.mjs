// AI Wrapped: parses a batch of agent log files on a worker thread and returns one mergeable aggregate.
import { parentPort, workerData } from 'node:worker_threads';
import { createRecorder } from './lib/common.mjs';
import { byId } from './sources/index.mjs';

const { tasks, year, home, env } = workerData;
const R = createRecorder(year);
const notes = [];
const ctx = { year, home, env, note: (src, msg) => notes.push([src, msg]) };
for (const t of tasks) {
  try { byId[t.source].parse(t, R, ctx); }
  catch (e) { notes.push([t.source, `skipped a file it couldn't read (${String(e.message || e).slice(0, 120)})`]); }
  parentPort.postMessage({ progress: 1 });
}
const { agg, minuteMap } = R.result();
parentPort.postMessage({ done: agg, minuteMap, notes });
