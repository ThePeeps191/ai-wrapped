// AI Wrapped: per-machine stats bundles, so one Wrapped can cover several computers.
//
// Each machine scans its own logs and writes ai-wrapped-<year>-<machine>.json: the merged aggregate
// (counts, not raw logs), a bitmap of active minutes, and hashed session keys. Bundles travel through
// a folder the person already syncs (iCloud Drive, OneDrive, Dropbox, Syncthing), by hand, or over SSH.
// The building machine merges every bundle with its own fresh scan.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

export const CONFIG_DIR = path.join(os.homedir(), '.ai-wrapped');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');
export const BUNDLE_VERSION = 1;

export function loadConfig() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch {}
  if (!c.machineId) { c.machineId = crypto.randomUUID(); saveConfig(c); }
  c.remotes ||= []; c.chats ||= [];
  return c;
}
export function saveConfig(c) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(c, null, 2));
}

export function machineInfo(config) {
  const host = (os.hostname() || 'computer').replace(/\.local$/i, '');
  return {
    id: config.machineId,
    name: config.machineName || host,
    platform: process.platform === 'darwin' ? 'macOS' : process.platform === 'win32' ? 'Windows' : process.platform === 'linux' ? 'Linux' : process.platform,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || (o => `UTC${o <= 0 ? '+' : '-'}${Math.abs(o / 60)}`)(new Date().getTimezoneOffset()),
  };
}

// The minute map is 527k bytes of 0/1; packed to bits and base64 it is about 88 KB.
export function packMinutes(map) {
  const bits = Buffer.alloc(Math.ceil(map.length / 8));
  for (let i = 0; i < map.length; i++) if (map[i]) bits[i >> 3] |= 1 << (i & 7);
  return bits.toString('base64');
}
export function unpackMinutes(b64, length = 367 * 1440) {
  const bits = Buffer.from(b64 || '', 'base64');
  const map = new Uint8Array(length);
  for (let i = 0; i < length; i++) if (bits[i >> 3] & (1 << (i & 7))) map[i] = 1;
  return map;
}

export function makeBundle({ year, machine, scan }) {
  return {
    kind: 'ai-wrapped-bundle', version: BUNDLE_VERSION, year, machine, generatedAt: new Date().toISOString(),
    found: scan.found, notes: scan.notes, agg: scan.agg, minutes: packMinutes(scan.minuteMap),
  };
}

const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'computer';
export const bundleName = (year, machine) => `ai-wrapped-${year}-${slug(machine.name)}-${machine.id.slice(0, 8)}.json`;

// Written to a temp file and renamed, so a sync client never uploads half a file.
export function writeBundle(dir, bundle) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, bundleName(bundle.year, bundle.machine));
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(bundle));
  fs.renameSync(tmp, file);
  return file;
}

export function parseBundle(text, from) {
  let b;
  try { b = JSON.parse(text); } catch (e) { throw new Error(`${from} isn't a readable bundle (${e.message})`); }
  if (b?.kind !== 'ai-wrapped-bundle' || !b.agg || !b.machine?.id) throw new Error(`${from} isn't an AI Wrapped bundle`);
  if (b.version > BUNDLE_VERSION) throw new Error(`${from} was made by a newer AI Wrapped; update this copy`);
  return b;
}

// Every bundle for this year in a folder, except this machine's own (it gets a fresh scan instead).
export function readBundles(dir, year, skipMachineId) {
  const out = [], notes = [];
  let names = [];
  try { names = fs.readdirSync(dir); } catch { notes.push(`Couldn't open the sync folder ${dir}.`); return { bundles: out, notes }; }
  for (const n of names) {
    if (/\.icloud$/i.test(n) && n.includes(`ai-wrapped-${year}-`)) { notes.push(`${n.replace(/^\.|\.icloud$/g, '')} is still in iCloud and not downloaded yet. Open the folder in Finder once, then run again.`); continue; }
    if (!new RegExp(`^ai-wrapped-${year}-[a-z0-9-]+\\.json$`).test(n)) continue; // also skips "conflicted copy" files
    const file = path.join(dir, n);
    try {
      if (!fs.statSync(file).size) { notes.push(`${n} is empty (maybe still syncing).`); continue; }
      const b = parseBundle(fs.readFileSync(file, 'utf8'), n);
      if (b.machine.id === skipMachineId || b.year !== year) continue;
      out.push(b);
    } catch (e) { notes.push(e.message); }
  }
  // If a machine left two files (renamed computer), keep its newest.
  const best = new Map();
  for (const b of out) { const o = best.get(b.machine.id); if (!o || b.generatedAt > o.generatedAt) best.set(b.machine.id, b); }
  return { bundles: [...best.values()], notes };
}

// Runs AI Wrapped on another computer over SSH and brings back its bundle. Nothing is installed there
// permanently: this folder's scripts are streamed over as a tar, run with the remote's Node, and the
// bundle comes back on stdout. Needs key-based SSH (the run is non-interactive) and Node 18+ on the remote.
export function fetchRemote(host, { year, skillDir, nodePath = null, log = () => {} }) {
  return new Promise((resolve, reject) => {
    // POSIX sh on the remote (macOS, Linux). A non-login SSH shell often lacks the user's PATH, so common
    // Node install spots (Homebrew, nvm, Volta, fnm) are tried too.
    const remoteDir = '"$HOME/.ai-wrapped/remote"';
    const node = nodePath ? `'${nodePath.replace(/'/g, `'\\''`)}'` :
      '"$(command -v node || ls -1d "$HOME"/.nvm/versions/node/*/bin/node /opt/homebrew/bin/node /usr/local/bin/node "$HOME"/.volta/bin/node "$HOME"/.local/share/fnm/aliases/default/bin/node 2>/dev/null | tail -n 1)"';
    const cmd = `mkdir -p ${remoteDir} && tar -C ${remoteDir} -xf - && N=${node}; if [ -z "$N" ]; then echo AIW_NO_NODE >&2; exit 3; fi; "$N" "$HOME/.ai-wrapped/remote/scripts/wrapped.mjs" --bundle-stdout --year ${Number(year)}`;
    log(`  asking ${host} for its stats over SSH...`);
    const tar = spawn('tar', ['-C', skillDir, '-cf', '-', 'scripts'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const ssh = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=12', host, cmd], { stdio: ['pipe', 'pipe', 'pipe'] });
    tar.stdout.pipe(ssh.stdin);
    let out = '', err = '';
    ssh.stdout.on('data', d => (out += d));
    ssh.stderr.on('data', d => (err += d));
    tar.on('error', e => reject(new Error(`couldn't run tar (${e.message})`)));
    ssh.on('error', e => reject(new Error(`couldn't run ssh (${e.message}). Is OpenSSH installed?`)));
    ssh.on('close', code => {
      if (code === 0) {
        const i = out.indexOf('{"kind":"ai-wrapped-bundle"');
        try { return resolve(parseBundle(i >= 0 ? out.slice(i) : out, host)); } catch (e) { return reject(e); }
      }
      if (/AIW_NO_NODE/.test(err)) return reject(new Error(`${host} has no Node.js on its PATH. Install Node 18+ there, or pass --remote-node /path/to/node.`));
      if (/Permission denied|publickey|password/i.test(err)) return reject(new Error(`${host} wants a password. AI Wrapped needs key-based SSH: run ssh-copy-id ${host} (or add your key to its ~/.ssh/authorized_keys) and try again.`));
      if (/Could not resolve|timed out|Connection refused|No route/i.test(err)) return reject(new Error(`couldn't reach ${host}. Is it on, on the same network, and is Remote Login (SSH) turned on?`));
      reject(new Error(`${host}: ${(err.trim().split('\n').filter(l => !/^\s*\d+%$/.test(l)).slice(-3).join(' ') || 'exit ' + code).slice(0, 300)}`));
    });
  });
}

// Picks which bundles to merge. If most of a bundle's sessions already appear in another one (the same
// ~/.claude synced to two computers, say), it is skipped so nothing counts twice. Small overlaps are reported.
export function dedupeBundles(list) {
  const seen = new Map(); // key -> machine name
  const keep = [], notes = [];
  for (const b of list) {
    const keys = (b.agg.sessions || []).map(s => s.key).filter(Boolean);
    const dup = keys.filter(k => seen.has(k));
    if (keys.length && dup.length / keys.length > 0.5) {
      notes.push(`Skipped ${b.machine.name}: ${Math.round(100 * dup.length / keys.length)}% of its sessions are the same logs as ${seen.get(dup[0])}, so it would count twice.`);
      continue;
    }
    if (dup.length) notes.push(`${b.machine.name} shares ${dup.length} session${dup.length === 1 ? '' : 's'} with ${seen.get(dup[0])} (the same log on both). Those count twice.`);
    for (const k of keys) if (!seen.has(k)) seen.set(k, b.machine.name);
    keep.push(b);
  }
  return { keep, notes };
}

// Default places to suggest for a sync folder, if they exist on this computer.
export function suggestSyncDirs() {
  const h = os.homedir();
  const c = [
    path.join(h, 'Library', 'Mobile Documents', 'com~apple~CloudDocs'),
    path.join(h, 'iCloudDrive'),
    process.env.OneDrive, path.join(h, 'OneDrive'),
    path.join(h, 'Dropbox'), path.join(h, 'Google Drive'), path.join(h, 'My Drive'), path.join(h, 'Sync'),
  ].filter(Boolean);
  return [...new Set(c)].filter(d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } }).map(d => path.join(d, 'AI Wrapped'));
}
