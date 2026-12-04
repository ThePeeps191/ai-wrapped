#!/usr/bin/env node
// AI Wrapped: reads the AI coding agents' history on this computer (Claude Code, Codex, OpenCode, Grok
// Build, Pi, dsh, and more), plus other computers' stats and any web chat exports you add, and builds a
// Wrapped-style story page. Everything stays on your machines.
//
//   node wrapped.mjs [--year 2026] [--name Alex] [--chat <export>]... [--sync <folder>] [--remote you@mac]...
//                    [--bundle <file>]... [--only a,b] [--skip a,b] [--out <dir>] [--no-open]
//   node wrapped.mjs --bundle-only        just write this machine's stats bundle (for another machine to merge)
//   node wrapped.mjs --sources            list which agents have history here, then stop
//   node wrapped.mjs --add-computer       set up a private GitHub repo as the mailbox for your other computers
//   node wrapped.mjs --send <you/repo>    (on another computer) upload this machine's stats there, then stop
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync, spawn } from 'node:child_process';
import { scanLocal } from './lib/scan.mjs';
import { mergeAgg, newAgg } from './lib/common.mjs';
import { computeData, isChat, sourceLabel } from './lib/stats.mjs';
import { loadConfig, saveConfig, machineInfo, makeBundle, writeBundle, readBundles, parseBundle, fetchRemote, dedupeBundles, unpackMinutes, suggestSyncDirs, bundleName } from './lib/bundle.mjs';
import { ensureSyncRepo, sendBundle, fetchBundles, DEFAULT_REPO_NAME } from './lib/github.mjs';
import { scanChats } from './chats/index.mjs';
import { SOURCES } from './sources/index.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.resolve(HERE, '..');

// ---------- args ----------
const argv = process.argv.slice(2);
const has = f => argv.includes('--' + f);
const arg = (name, def) => { const i = argv.indexOf('--' + name); return i === -1 ? def : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
// A leading ~ is expanded here too: shells leave it alone inside quotes, and Windows never expands it.
const home = p => (typeof p === 'string' ? p.replace(/^~(?=$|[\\/])/, os.homedir()) : p);
const args = name => argv.flatMap((a, i) => (a === '--' + name && argv[i + 1] && !argv[i + 1].startsWith('--') ? [argv[i + 1]] : []));
const list = v => (v && v !== true ? String(v).split(',').map(s => s.trim()).filter(Boolean) : null);
const YEAR = Number(arg('year', new Date().getFullYear()));
const OPEN = !has('no-open');
const OUT_DIR = path.resolve(home(String(arg('out', path.join(os.homedir(), 'ai-wrapped')))));
const STDOUT_BUNDLE = has('bundle-stdout');
const log = (...a) => process.stderr.write(a.join(' ') + '\n');
const SAVE = !has('no-save') && !STDOUT_BUNDLE;

// ---------- config: machine id, sync folder, remotes, saved chat exports ----------
const config = loadConfig();
let changed = false;
if (arg('machine-name') && arg('machine-name') !== true) { config.machineName = String(arg('machine-name')); changed = true; }
if (arg('sync') && arg('sync') !== true) { config.syncDir = path.resolve(home(String(arg('sync')))); changed = true; }
if (has('no-sync') && config.syncDir) { delete config.syncDir; changed = true; }
for (const r of args('remote')) if (!config.remotes.includes(r)) { config.remotes.push(r); changed = true; }
if (has('forget-remotes')) { config.remotes = []; changed = true; }
const chatArgs = args('chat').map(p => path.resolve(home(p)));
for (const c of chatArgs) if (!config.chats.includes(c)) { config.chats.push(c); changed = true; }
if (has('forget-chats')) { config.chats = []; changed = true; }
const repoArg = v => (v && v !== true ? String(v).replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/+$/, '') : null);
if (repoArg(arg('sync-repo'))) { config.syncRepo = repoArg(arg('sync-repo')); changed = true; }
if (has('no-sync-repo') && config.syncRepo) { delete config.syncRepo; changed = true; }
if (repoArg(arg('send'))) { config.sendRepo = repoArg(arg('send')); changed = true; }
if (changed && SAVE) saveConfig(config);
const machine = machineInfo(config);

// The skill's own GitHub URL, for the line you paste on your other computer.
const skillRepo = (() => {
  try { const u = execSync(`git -C "${SKILL}" remote get-url origin`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); if (/github\.com/.test(u)) return u.replace(/\.git$/, '').replace(/^git@github\.com:/, 'https://github.com/'); } catch {}
  return 'https://github.com/ThePeeps191/ai-wrapped';
})();

// ---------- add another computer: make the private mailbox repo, print what to paste over there ----------
if (has('add-computer')) {
  let r;
  try { r = ensureSyncRepo(repoArg(arg('add-computer')) || DEFAULT_REPO_NAME); }
  catch (e) { log(`Couldn't set up the sync repo: ${e.message}`); process.exit(2); }
  config.syncRepo = r.repo; saveConfig(config);
  log(r.created ? `Created the private repo ${r.repo}. It's the mailbox your other computers drop their stats into.` : `Using your private repo ${r.repo}.`);
  log(`
On your other computer, open Claude Code (or Codex, OpenCode, Grok Build, any agent that can run commands) and paste:

  Install the AI Wrapped skill from ${skillRepo} into ~/.claude/skills/ai-wrapped (or update it if it's already there), then use it to send this computer's stats to ${r.repo}

No agent on that computer? Run this in its terminal instead:

  git clone ${skillRepo} ~/.claude/skills/ai-wrapped
  node ~/.claude/skills/ai-wrapped/scripts/wrapped.mjs --send ${r.repo}

That computer needs Node 18+ and the GitHub CLI signed in to the same account (gh auth login).
When it says "Sent", come back here and build: every build now pulls in your other computers.`);
  console.log(r.repo);
  process.exit(0);
}

if (has('sources')) {
  const notes = [];
  const ctx = { year: YEAR, home: os.homedir(), env: process.env, note: (s, m) => notes.push([s, m]) };
  for (const s of SOURCES) { let n = 0; try { n = s.find(ctx).length; } catch {} log(`${n ? '✓' : '·'} ${s.label.padEnd(14)} ${n ? n.toLocaleString() + ' files' : 'no history here'}`); }
  for (const [s, m] of notes) log(`  ${sourceLabel(s)}: ${m}`);
  log(`\nThis machine: ${machine.name} (${machine.platform}). Other computers via GitHub: ${config.syncRepo || 'not set up'}${config.sendRepo ? ` (this one sends to ${config.sendRepo})` : ''}. Sync folder: ${config.syncDir || 'none'}. SSH remotes: ${config.remotes.join(', ') || 'none'}. Saved chat exports: ${config.chats.length}.`);
  if (!config.syncDir) { const s = suggestSyncDirs(); if (s.length) log(`Suggested sync folder: ${s[0]}`); }
  process.exit(0);
}

// ---------- 1. this computer ----------
const local = await scanLocal({ year: YEAR, only: list(arg('only')), skip: list(arg('skip')) || [], log });
for (const [s, m] of local.notes) log(`  ${sourceLabel(s)}: ${m}`);
const own = makeBundle({ year: YEAR, machine, scan: local });

if (STDOUT_BUNDLE) { process.stdout.write(JSON.stringify(own)); process.exit(0); }

const hasLocal = local.files > 0 && (own.agg.prompts > 0 || Object.keys(own.agg.models).length > 0);
if (hasLocal) {
  const saved = [writeBundle(path.join(OUT_DIR, 'machines'), own)];
  if (config.syncDir) { try { saved.push(writeBundle(config.syncDir, own)); } catch (e) { log(`  Couldn't write to the sync folder ${config.syncDir}: ${e.message}`); } }
  if (has('bundle-only')) { log(`\nWrote this machine's stats (${own.agg.prompts.toLocaleString()} prompts) to:`); for (const f of saved) log('  ' + f); console.log(saved.at(-1)); process.exit(0); }
} else if (has('bundle-only') || has('send')) { log('No AI agent history from ' + YEAR + ' on this computer, so there is nothing to send.'); process.exit(2); }

// ---------- send this computer's stats to the builder's private repo, then stop ----------
if (has('send')) {
  const repo = config.sendRepo;
  if (!repo) { log('Which repo? Pass it: --send <you>/ai-wrapped-sync (the computer that builds your Wrapped prints it).'); process.exit(2); }
  try {
    const r = sendBundle(repo, own, bundleName(YEAR, machine));
    const agents = Object.entries(own.agg.sources).filter(([, s]) => s.prompts || s.tokens).map(([k]) => sourceLabel(k));
    const tokens = Object.values(own.agg.sources).reduce((a, s) => a + (s.tokens || 0), 0);
    log(`\nSent. ${machine.name} (${machine.platform}): ${own.agg.prompts.toLocaleString()} prompts and ${(tokens / 1e9).toFixed(2)}B tokens from ${agents.join(', ')}, to ${repo} (${Math.round(r.bytes / 1024)} KB, counts only).`);
    log(`Go back to the computer that builds your Wrapped and build it. To refresh these numbers later, run --send again.`);
    console.log(`${repo}/${r.file}`);
    process.exit(0);
  } catch (e) { log(`Couldn't send: ${e.message}`); process.exit(2); }
}

// ---------- 2. other computers ----------
const others = [], notes = [];
if (config.syncRepo) {
  try {
    // Drop this computer's stats in too, so any of your computers can build the Wrapped.
    if (hasLocal) sendBundle(config.syncRepo, own, bundleName(YEAR, machine));
    const r = fetchBundles(config.syncRepo, YEAR);
    if (r.note) notes.push(r.note);
    for (const f of r.files) {
      try { const b = parseBundle(f.text, f.name); if (b.year === YEAR && b.machine.id !== machine.id) { b.machine.via = 'github'; others.push(b); } } catch (e) { notes.push(e.message); }
    }
    const got = others.filter(b => b.machine.via === 'github');
    log(got.length ? `  ${config.syncRepo}: stats from ${got.map(b => b.machine.name).join(', ')}` : `  ${config.syncRepo}: no other computers have sent stats yet`);
  } catch (e) { notes.push(`GitHub sync (${config.syncRepo}): ${e.message}`); }
}
if (config.syncDir) {
  const r = readBundles(config.syncDir, YEAR, machine.id);
  others.push(...r.bundles); notes.push(...r.notes);
  if (r.bundles.length) log(`  sync folder: stats from ${r.bundles.map(b => b.machine.name).join(', ')}`);
}
for (const f of args('bundle').map(home)) {
  try { const b = parseBundle(fs.readFileSync(f, 'utf8'), path.basename(f)); if (b.year !== YEAR) notes.push(`${path.basename(f)} is for ${b.year}, not ${YEAR}.`); else if (b.machine.id !== machine.id) others.push(b); }
  catch (e) { notes.push(e.message); }
}
for (const host of config.remotes) {
  try { const b = await fetchRemote(host, { year: YEAR, skillDir: SKILL, nodePath: arg('remote-node') !== true ? arg('remote-node') : null, log }); b.machine.via = 'ssh'; others.push(b); log(`  ${host}: ${b.agg.prompts.toLocaleString()} prompts from ${b.machine.name}`); }
  catch (e) { notes.push(`Remote ${host}: ${e.message}`); }
}
const { keep, notes: dupNotes } = dedupeBundles([...(hasLocal ? [own] : []), ...others.sort((a, b) => (a.generatedAt < b.generatedAt ? 1 : -1))]);
notes.push(...dupNotes);

// ---------- 3. merge machines ----------
const A = newAgg();
const minuteMap = new Uint8Array(367 * 1440);
const machines = [];
for (const b of keep) {
  mergeAgg(A, b.agg);
  const m = b === own ? local.minuteMap : unpackMinutes(b.minutes);
  for (let i = 0; i < minuteMap.length; i++) minuteMap[i] |= m[i];
  machines.push({
    name: b.machine.name, platform: b.machine.platform, tz: b.machine.tz, here: b === own, via: b.machine.via || (b === own ? 'local' : 'bundle'), updated: b.generatedAt,
    prompts: b.agg.prompts || 0, tokens: Object.values(b.agg.sources || {}).reduce((a, s) => a + (s.tokens || 0), 0),
    agents: Object.keys(b.agg.sources || {}).filter(k => (b.agg.sources[k].prompts || b.agg.sources[k].tokens)).map(sourceLabel),
  });
}
// Compare UTC offsets, not names: one machine may report "America/Edmonton" and another "UTC-7".
const tzOffset = tz => {
  const m = /^UTC([+-])(\d+(?:\.\d+)?)$/.exec(tz || '');
  if (m) return (m[1] === '-' ? -1 : 1) * Number(m[2]);
  try { const s = new Date().toLocaleString('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }); const o = /GMT([+-]\d+)?(?::(\d+))?/.exec(s); return o ? Number(o[1] || 0) + Math.sign(Number(o[1] || 0)) * Number(o[2] || 0) / 60 : tz; } catch { return tz; }
};
const tzs = [...new Set(machines.map(m => m.tz).filter(Boolean))];
if (new Set(tzs.map(tzOffset)).size > 1) notes.push(`Your machines are set to different time zones (${tzs.join(', ')}). Each one's hours are counted in its own local time.`);
const agentDayKeys = Object.entries(A.srcDays || {}).filter(([s]) => !isChat(s)).flatMap(([, d]) => Object.keys(d)).sort();
const codeFirstDay = agentDayKeys[0] || null;
const extraDays = Object.values(A.days).filter(d => d.history).length;
// Claude Code deletes transcripts after cleanupPeriodDays (30 by default). Flag a cut-short year only when
// this machine's earliest transcript sits near that cutoff and the setting hasn't been raised.
const retention = (() => {
  const first = A.sessions.filter(s => s.source === 'claude-code' && s.prompts).map(s => s.start).sort((a, b) => a - b)[0];
  if (!first) return null;
  let days = 30;
  try { const c = JSON.parse(fs.readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json'), 'utf8')).cleanupPeriodDays; if (c > 0) days = c; } catch {}
  const firstDay = new Date(first).toISOString().slice(0, 10);
  const cutoff = Date.now() - days * 864e5;
  const deletedDays = Object.entries(A.days).filter(([k, d]) => d.history && k < firstDay).length; // only in history.jsonl / stats cache now
  return { firstDay, days, deletedDays, partial: days < 365 && first > new Date(YEAR, 0, 20).getTime() && (deletedDays > 0 || first - cutoff < 5 * 864e5) };
})();

// ---------- 4. web chat exports ----------
const chatInputs = [...new Set([...config.chats, ...chatArgs])].filter(p => { if (fs.existsSync(p)) return true; if (!chatArgs.includes(p)) notes.push(`Saved chat export ${p} is gone; skipping it (--forget-chats clears the list).`); else notes.push(`Can't find ${p}.`); return false; });
const chats = [];
if (chatInputs.length) {
  const t1 = Date.now();
  const { results, errors } = scanChats(chatInputs, YEAR, log);
  for (const r of results) {
    mergeAgg(A, r.agg);
    for (let i = 0; i < minuteMap.length; i++) minuteMap[i] |= r.minuteMap[i];
    chats.push(r.summary);
  }
  for (const e of errors) notes.push(`Chat export: ${e}`);
  if (results.length) log(`  chat exports read in ${((Date.now() - t1) / 1000).toFixed(1)}s`);
}

if (!A.prompts && !Object.keys(A.models).length) {
  log(`\nNo AI history from ${YEAR} was found, so there's nothing to wrap yet.`);
  log(`AI Wrapped reads ${SOURCES.map(s => s.label).join(', ')} on this computer, other computers' stats (--sync, --remote), and web chat exports (--chat).`);
  log(`Older years: add --year ${YEAR - 1}. Run with --sources to see what it can find here.`);
  for (const n of notes) log('  ' + n);
  process.exit(2);
}

// ---------- 5. name ----------
let name = arg('name', null);
if (!name || name === true) {
  try { name = execSync('git config --global user.name', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().split(/\s+/)[0]; } catch {}
  if (!name) { try { name = os.userInfo().username; } catch { name = 'You'; } }
}

// ---------- 6. stats ----------
const data = computeData({ A, minuteMap, year: YEAR, name, machines, chats, codeFirstDay, extraDays, retention, files: keep.reduce((a, b) => a + (b.agg.files || 0), 0) });
data.notes = notes;

// ---------- 7. render ----------
fs.mkdirSync(OUT_DIR, { recursive: true });
const jsonPath = path.join(OUT_DIR, `ai-wrapped-${YEAR}.json`);
fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2));
const tpl = fs.readFileSync(path.join(SKILL, 'assets', 'template.html'), 'utf8');
const html = tpl.replace('/*__WRAPPED_DATA__*/null', JSON.stringify(data).replace(/</g, '\\u003c'));
const htmlPath = path.join(OUT_DIR, `ai-wrapped-${YEAR}.html`);
fs.writeFileSync(htmlPath, html);

const t = data.totals;
log('');
for (const n of notes) log('Note: ' + n);
log(`Done. ${t.prompts.toLocaleString()} prompts, ${t.activeHours.toLocaleString()} hours, ${t.activeDays} active days, ${(t.tokens / 1e9).toFixed(2)}B tokens across ${data.agents.length} tool${data.agents.length === 1 ? '' : 's'}${machines.length > 1 ? ` and ${machines.length} computers` : ''}. Top model ${data.models[0]?.name || 'n/a'}, personality ${data.personality.name}.`);
for (const a of data.agents) log(`  ${a.label.padEnd(14)} ${String(a.prompts).padStart(7)} prompts  ${String(a.hours).padStart(7)} h  ${(a.tokens / 1e6).toFixed(1).padStart(9)}M tokens  $${a.usd.toLocaleString()}`);
if (data.coverage.partial) log(`Note: Claude Code's transcripts on this computer start ${retention.firstDay}; it deletes them after ${retention.days} days. Add "cleanupPeriodDays": 400 to ~/.claude/settings.json to keep a full year. (Daily totals from its stats cache still fill in older days.)`);
console.log(htmlPath);

if (OPEN) {
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', htmlPath], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [htmlPath], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [htmlPath], { detached: true, stdio: 'ignore' }).unref();
  } catch {}
}
