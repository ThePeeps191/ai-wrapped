// AI Wrapped: a private GitHub repo as the mailbox between your computers.
//
// The computer that builds the Wrapped creates <you>/ai-wrapped-sync (private) once. Every other
// computer runs `wrapped.mjs --send <you>/ai-wrapped-sync`, which uploads that machine's stats file to
// machines/<machine>.json.gz. Each build downloads them all. It uses the GitHub CLI (gh), which keeps
// your login, so there are no tokens to paste. Only stats files go there, never raw logs.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

export const DEFAULT_REPO_NAME = 'ai-wrapped-sync';

function gh(args, { input = null, binary = false } = {}) {
  const r = spawnSync('gh', args, { input, encoding: binary ? 'buffer' : 'utf8', maxBuffer: 1 << 30, windowsHide: true });
  if (r.error) {
    if (r.error.code === 'ENOENT') throw new Error('the GitHub CLI (gh) is not installed. Install it from https://cli.github.com (Mac: brew install gh; Windows: winget install GitHub.cli), then run gh auth login.');
    throw r.error;
  }
  return { ok: r.status === 0, out: r.stdout, err: String(r.stderr || '') };
}

export function ghLogin() {
  const r = gh(['api', 'user', '--jq', '.login']);
  if (!r.ok) {
    if (/auth login|not logged|401|authentication/i.test(r.err)) throw new Error('the GitHub CLI is not signed in. Run gh auth login, then try again.');
    throw new Error(`couldn't reach GitHub (${r.err.trim().slice(0, 200)})`);
  }
  return String(r.out).trim();
}

// Creates the private sync repo if it doesn't exist yet. Returns "owner/name".
export function ensureSyncRepo(name = DEFAULT_REPO_NAME) {
  const login = ghLogin();
  const full = name.includes('/') ? name : `${login}/${name}`;
  const view = gh(['api', `repos/${full}`, '--jq', '.private']);
  if (view.ok) {
    if (String(view.out).trim() !== 'true') throw new Error(`${full} already exists and is public. Make it private (or pick another name) so your stats aren't shared.`);
    return { repo: full, created: false };
  }
  const c = gh(['repo', 'create', full, '--private', '--description', 'AI Wrapped stats from my computers (counts only, made by AI Wrapped)']);
  if (!c.ok) throw new Error(`couldn't create ${full} (${c.err.trim().slice(0, 200)})`);
  // A README so the repo explains itself to anyone who opens it.
  putFile(full, 'README.md', Buffer.from('# AI Wrapped sync\n\nEach computer that runs `wrapped.mjs --send` drops its AI Wrapped stats here (counts, not logs). The computer that builds your Wrapped reads them. Keep this repo private.\n'), 'Set up AI Wrapped sync');
  return { repo: full, created: true };
}

function existingSha(repo, file) {
  const r = gh(['api', `repos/${repo}/contents/${file}`, '--jq', '.sha']);
  return r.ok ? String(r.out).trim() : null;
}

function putFile(repo, file, buf, message) {
  const body = { message, content: buf.toString('base64') };
  const sha = existingSha(repo, file);
  if (sha) body.sha = sha;
  // The body goes through a temp file: the content is too big for a Windows command line.
  const tmp = path.join(os.tmpdir(), `aiw-gh-${process.pid}-${Date.now()}.json`);
  fs.writeFileSync(tmp, JSON.stringify(body));
  try {
    const r = gh(['api', '-X', 'PUT', `repos/${repo}/contents/${file}`, '--input', tmp, '--jq', '.content.path']);
    if (!r.ok) {
      if (/404|Not Found/i.test(r.err)) throw new Error(`can't write to ${repo}. Check the name, and that this GitHub account (${ghLogin()}) can push to it.`);
      throw new Error(`upload to ${repo} failed (${r.err.trim().slice(0, 200)})`);
    }
  } finally { try { fs.unlinkSync(tmp); } catch {} }
}

export function sendBundle(repo, bundle, fileName) {
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify(bundle)));
  const file = `machines/${fileName}.gz`;
  putFile(repo, file, gz, `Stats from ${bundle.machine.name} (${bundle.year})`);
  return { file, bytes: gz.length };
}

// Downloads every stats file for this year. Returns raw JSON strings for bundle.parseBundle.
export function fetchBundles(repo, year) {
  const list = gh(['api', `repos/${repo}/contents/machines`]);
  if (!list.ok) {
    if (/404|Not Found/i.test(list.err)) return { files: [], note: null }; // nothing sent yet
    return { files: [], note: `Couldn't read ${repo} (${list.err.trim().slice(0, 160)}).` };
  }
  let items = [];
  try { items = JSON.parse(list.out); } catch {}
  const files = [];
  for (const it of Array.isArray(items) ? items : []) {
    if (!new RegExp(`^ai-wrapped-${year}-[a-z0-9-]+\\.json(\\.gz)?$`).test(it.name)) continue;
    const r = gh(['api', '-H', 'Accept: application/vnd.github.raw', `repos/${repo}/contents/${it.path}`], { binary: true });
    if (!r.ok) continue;
    const buf = Buffer.from(r.out);
    files.push({ name: it.name, text: (it.name.endsWith('.gz') ? zlib.gunzipSync(buf) : buf).toString('utf8') });
  }
  return { files, note: null };
}
