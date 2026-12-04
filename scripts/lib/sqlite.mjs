// AI Wrapped: opens an agent's SQLite database read-only with Node's built-in driver (Node 22.13+).
// Returns null when this Node has no node:sqlite, so callers can skip the source with a note.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

let mod;
export function sqlite() {
  if (mod !== undefined) return mod;
  try {
    const origEmit = process.emitWarning;
    process.emitWarning = (w, ...a) => (String(w).includes('SQLite') ? undefined : origEmit.call(process, w, ...a));
    mod = require('node:sqlite');
    process.emitWarning = origEmit;
  } catch { mod = null; }
  return mod;
}

export function openDb(file) {
  const m = sqlite();
  if (!m) return null;
  // Missing, locked or unreadable files count as "nothing here" rather than an error.
  try { return new m.DatabaseSync(file, { readOnly: true }); } catch { return null; }
}

export function tables(db) {
  return new Set(db.prepare("select name from sqlite_master where type='table'").all().map(r => r.name));
}
export function columns(db, table) {
  return new Set(db.prepare(`pragma table_info("${table}")`).all().map(r => r.name));
}
