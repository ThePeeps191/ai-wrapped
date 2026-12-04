// Opens a data export however the person hands it over: the downloaded .zip, the unzipped folder,
// or a single JSON file. Returns { names, read(name) -> Buffer|null, json(name) }.
import fs from 'node:fs';
import path from 'node:path';
import { readZip } from '../lib/zip.mjs';

function listDir(root, dir = '', out = [], depth = 6) {
  let ents; try { ents = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const rel = dir ? dir + '/' + e.name : e.name;
    if (e.isDirectory()) { if (depth > 0) listDir(root, rel, out, depth - 1); }
    else out.push(rel);
  }
  return out;
}

export function openArchive(input) {
  const p = path.resolve(input);
  if (!fs.existsSync(p)) throw new Error(`can't find ${p}`);
  const st = fs.statSync(p);
  let names, read;
  if (st.isDirectory()) {
    names = listDir(p);
    read = n => { try { return fs.readFileSync(path.join(p, n)); } catch { return null; } };
  } else {
    const head = Buffer.alloc(2); { const fd = fs.openSync(p, 'r'); fs.readSync(fd, head, 0, 2, 0); fs.closeSync(fd); }
    if (/\.zip$/i.test(p) || head.toString('latin1') === 'PK') {
      const z = readZip(p);
      names = z.names.filter(n => !n.endsWith('/'));
      read = n => z.read(n);
    } else {
      // A lone JSON file: expose it, plus its siblings (projects.json next to conversations.json).
      const dir = path.dirname(p);
      names = [path.basename(p), ...fs.readdirSync(dir).filter(n => n !== path.basename(p) && /\.json$/i.test(n))];
      read = n => { try { return fs.readFileSync(path.join(dir, n)); } catch { return null; } };
    }
  }
  const json = n => {
    const b = read(n);
    if (!b) return null;
    try { return JSON.parse(b.toString('utf8').replace(/^﻿/, '')); } catch (e) { throw new Error(`${n} isn't valid JSON (${e.message})`); }
  };
  const find = re => names.filter(n => re.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return { path: p, names, read, json, find };
}
