// AI Wrapped: scans every agent's history on this computer, in parallel, into one aggregate.
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { mergeAgg, newAgg } from './common.mjs';
import { SOURCES, byId } from '../sources/index.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export async function scanLocal({ year, only = null, skip = [], log = () => {}, home = os.homedir(), env = process.env }) {
  const notes = [];
  const ctx = { year, home, env, note: (src, msg) => { if (!notes.some(n => n[0] === src && n[1] === msg)) notes.push([src, msg]); } };
  const groups = new Map();
  const found = {};
  for (const s of SOURCES) {
    if ((only && !only.includes(s.id)) || skip.includes(s.id)) continue;
    let tasks = [];
    try { tasks = s.find(ctx); } catch (e) { ctx.note(s.id, `couldn't look for history (${e.message})`); }
    if (!tasks.length) continue;
    found[s.id] = { files: tasks.length, bytes: tasks.reduce((a, t) => a + (t.size || 0), 0) };
    for (const t of tasks) {
      const g = groups.get(t.group) || groups.set(t.group, { tasks: [], size: 0 }).get(t.group);
      g.tasks.push({ ...t, source: s.id }); g.size += t.size || 1;
    }
  }
  const total = [...groups.values()].reduce((a, g) => a + g.tasks.length, 0);
  const bytes = [...groups.values()].reduce((a, g) => a + g.size, 0);
  const minuteMap = new Uint8Array(367 * 1440);
  if (!total) return { agg: newAgg(), minuteMap, found, notes, files: 0 };
  log(`Scanning ${total.toLocaleString()} files (${(bytes / 1e9).toFixed(2)} GB) from ${Object.keys(found).map(k => byId[k].label).join(', ')}`);

  // Biggest groups first, each to the least-loaded worker. A group never splits, so dedupe holds.
  const nWorkers = Math.max(1, Math.min(8, (os.cpus()?.length || 2) - 1, groups.size));
  const buckets = Array.from({ length: nWorkers }, () => ({ tasks: [], size: 0 }));
  for (const g of [...groups.values()].sort((a, b) => b.size - a.size)) {
    const b = buckets.reduce((m, x) => (x.size < m.size ? x : m)); b.tasks.push(...g.tasks); b.size += g.size;
  }
  const t0 = Date.now();
  let done = 0, lastPct = 0;
  const envCopy = Object.fromEntries(Object.entries(env).filter(([k]) => /^(HOME|USERPROFILE|XDG_|CLAUDE_|CODEX_|OPENCODE_|PI_|OMP_|GROK_|DSH_|GEMINI_|QWEN_|COPILOT_|COMMANDCODE_|REASONIX_|AMP_|KIMI_|FACTORY_|CRUSH_|GOOSE_)/.test(k)));
  const parts = await Promise.all(buckets.filter(b => b.tasks.length).map(b => new Promise((resolve, reject) => {
    const w = new Worker(path.join(HERE, '..', 'scan-worker.mjs'), { workerData: { tasks: b.tasks, year, home, env: envCopy } });
    w.on('message', m => {
      if (m.progress) {
        done++;
        const pct = Math.floor((done / total) * 10) * 10;
        if (pct > lastPct) { lastPct = pct; log(`  ${pct}%`); }
      } else if (m.done) {
        for (let i = 0; i < minuteMap.length; i++) minuteMap[i] |= m.minuteMap[i];
        for (const n of m.notes) ctx.note(...n);
        resolve(m.done);
      }
    });
    w.on('error', reject);
  })));
  log(`  scanned in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  const agg = parts.reduce(mergeAgg, newAgg());
  for (const s of SOURCES) if (found[s.id] && s.finalize) { try { s.finalize(agg, ctx); } catch {} }
  return { agg, minuteMap, found, notes, files: total };
}
