// Helpers the source parsers share: finding files, reading big or compressed JSONL.
import fs from 'node:fs';
import path from 'node:path';
import { eachLine, parseLine } from '../lib/common.mjs';
import { zstdAll, hasZstd } from '../lib/zstd.mjs';

// Directories to search: an env var (comma or path-delimiter separated) overrides the defaults,
// which are relative to the home folder unless absolute.
export function homeDirs(ctx, envVar, defaults) {
  const env = envVar && ctx.env[envVar];
  const list = env ? env.split(new RegExp(`[,${path.delimiter === ';' ? ';' : ':'}]`)).map(s => s.trim()).filter(Boolean)
    : defaults.map(d => (path.isAbsolute(d) ? d : path.join(ctx.home, d)));
  return [...new Set(list.map(d => path.resolve(d)))].filter(d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } });
}

// Files under dir matching pred(name), skipping ones last written before the Wrapped year.
export function walkFiles(dir, pred, year, out = [], depth = 12) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth > 0 && e.name !== 'node_modules' && e.name !== '.git') walkFiles(p, pred, year, out, depth - 1); }
    else if (pred(e.name, p)) {
      try { const st = fs.statSync(p); if (!year || new Date(st.mtimeMs).getFullYear() >= year) out.push({ file: p, size: st.size, mtime: st.mtimeMs }); } catch {}
    }
  }
  return out;
}

export const isZstd = f => /\.(zst|zstd)$/i.test(f);

// The whole file as a Buffer, decompressing zstd if needed. Returns null if it can't be read.
export function readBuf(file) {
  try {
    const b = fs.readFileSync(file);
    if (isZstd(file)) return hasZstd ? zstdAll(b) : null;
    return b;
  } catch { return null; }
}

// Streams a (possibly huge) plain JSONL file in 4 MB chunks, calling fn(lineBuffer).
export function readChunks(file, fn) {
  if (isZstd(file)) { const b = readBuf(file); if (b) eachLine(b, fn); return; }
  const fd = fs.openSync(file, 'r');
  const CHUNK = 1 << 22;
  const buf = Buffer.allocUnsafe(CHUNK);
  let carry = null, pos = 0;
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, CHUNK, pos);
      if (n <= 0) break;
      pos += n;
      let data = buf.subarray(0, n);
      if (carry) { data = Buffer.concat([carry, data]); carry = null; }
      let start = 0;
      for (;;) {
        const nl = data.indexOf(10, start);
        if (nl === -1) { carry = Buffer.from(data.subarray(start)); break; }
        if (nl > start) fn(data.subarray(start, nl));
        start = nl + 1;
      }
    }
    if (carry && carry.length) fn(carry);
  } finally { fs.closeSync(fd); }
}

// Calls fn(object) for each parseable JSON line.
export function readJsonl(file, fn) {
  readChunks(file, b => { const o = parseLine(b); if (o) fn(o); });
}

export function readJson(file) {
  const b = readBuf(file);
  if (!b) return null;
  try { return JSON.parse(b.toString('utf8')); } catch { return null; }
}

// Text of a content array in the common shapes: string, [{type:'text', text}], [{text}].
export function textOf(content, types = ['text', 'input_text', 'output_text']) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const out = [];
  for (const b of content) {
    if (typeof b === 'string') out.push(b);
    else if (b && typeof b.text === 'string' && (!b.type || types.includes(b.type))) out.push(b.text);
  }
  return out.join('\n');
}

// Strips wrappers agents inject into user turns, so only what the person typed is scored.
export function cleanPrompt(t) {
  if (!t) return '';
  let s = String(t);
  s = s.replace(/<(system-reminder|environment_context|user_instructions|ide_selection|ide_opened_file|context|environment_details|INSTRUCTIONS)[^>]*>[\s\S]*?<\/\1>/gi, '');
  return s.trim();
}

export function safeJson(s) {
  if (s && typeof s === 'object') return s;
  if (typeof s !== 'string') return {};
  try { const o = JSON.parse(s); return o && typeof o === 'object' ? o : {}; } catch { return {}; }
}
