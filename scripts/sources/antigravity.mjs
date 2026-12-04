// Google Antigravity: the desktop app (~/.gemini/antigravity, or antigravity-ide after the 2.0 migration) and the
// CLI, agy (~/.gemini/antigravity-cli). Same layout on macOS, Windows (%USERPROFILE%\.gemini) and Linux.
//   conversations/<uuid>.db   one plaintext SQLite database per conversation (WAL), protobuf blobs inside:
//     steps(idx, step_type, metadata, step_payload)   step_type 14 = person's input, 15 = model response
//       step_payload #5.#1 created_at Timestamp; #19.#3[].#1 prompt text (#19.#2 fallback);
//       #20.#7[] tool calls { #2 name, #3 arguments JSON }; #20.#1 response text
//     gen_metadata(idx, data)   one row per model call: data #1 { #4 usage { #2 input (uncached), #3 output incl. thinking,
//       #4 cache write, #5 cache read, #9 thinking, #11 response id }, #19 model slug, #21 display name }, #2 step indices
//     trajectory_metadata_blob(data)   #1.#1 workspace file:// URI, #2 created Timestamp
//   conversation_summaries.db  parent_conversation_id marks subagent conversations
//   brain/<uuid>/.system_generated/logs/transcript.jsonl   plaintext steps, used when a conversation has no .db
// Legacy conversations/*.pb and implicit/*.pb are encrypted with a key inside Google's binary; they are not read.
// The -backup folder is a copy made by the 2.0 migration and is skipped.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { homeDirs, walkFiles, readJsonl, cleanPrompt, safeJson } from './util.mjs';
import { openDb, tables, sqlite } from '../lib/sqlite.mjs';
import { pb, ints, tsMs } from '../lib/protobuf.mjs';
import { toMs, projectName } from '../lib/common.mjs';

const uriPath = u => { if (!u) return null; try { return u.startsWith('file:') ? fileURLToPath(u) : u; } catch { return decodeURIComponent(String(u).replace(/^file:\/+/, '/')); } };

// The CLI wraps prompts as <USER_REQUEST>…</USER_REQUEST><ADDITIONAL_METADATA>…; keep what the person typed.
function unwrap(t) {
  const m = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(t || '');
  return cleanPrompt((m ? m[1] : String(t || '')).replace(/<(ADDITIONAL_METADATA|USER_SETTINGS_CHANGE)>[\s\S]*?<\/\1>/g, ''));
}

function toolInput(name, args) {
  const a = safeJson(args);
  return { file: uriPath(a.TargetFile || a.AbsolutePath || a.AbsolutePathURI || a.path || a.file_path), command: a.CommandLine || a.command, content: a.CodeContent || a.content };
}
// Antigravity's own tool names, mapped onto the shared vocabulary.
const TOOLS = { run_command: 'Bash', view_file: 'Read', read_file: 'Read', write_to_file: 'Write', replace_file_content: 'Edit', multi_replace_file_content: 'Edit', grep_search: 'Grep', find_by_name: 'Glob', list_dir: 'Glob', search_web: 'WebSearch', read_url_content: 'WebFetch', browser_subagent: 'Task' };

function parentsOf(root) {
  const out = new Set();
  const db = openDb(path.join(root, 'conversation_summaries.db'));
  if (!db) return out;
  try {
    if (tables(db).has('conversation_summaries')) for (const r of db.prepare("select conversation_id from conversation_summaries where parent_conversation_id != '' or nesting_depth > 0").all()) out.add(r.conversation_id);
  } catch {} finally { try { db.close(); } catch {} }
  return out;
}

function scanDb(task, R, source) {
  const db = openDb(task.file);
  if (!db) return;
  try {
    const T = tables(db);
    if (!T.has('steps')) return;
    const id = path.basename(task.file, '.db');
    const meta = T.has('trajectory_metadata_blob') ? pb(db.prepare('select data from trajectory_metadata_blob limit 1').get()?.data) : pb(null);
    const created = tsMs(meta.msg('2'));
    const cwd = uriPath(meta.str('1.1'));
    R.fileSeen(source, task.size, task.sub);
    const S = R.session({ source, id, cwd, project: projectName(cwd), sub: task.sub });
    const stepTs = new Map();
    let last = created || task.mtime;
    for (const row of db.prepare('select idx, step_type, metadata, step_payload from steps order by idx').all()) {
      const p = pb(row.step_payload);
      const ts = tsMs(p.msg('5.1')) || tsMs(pb(row.metadata).msg('1')) || last;
      stepTs.set(row.idx, ts); last = ts;
      const type = Number(row.step_type) || p.int('1');
      if (type === 14) {
        const text = unwrap(p.strs('19.3.1').find(s => s.trim()) || p.str('19.2'));
        const slash = p.str('19.3.2.27.1.1');
        if (text) S.prompt(ts, text, { dedupeKey: `${id}:${row.idx}` });
        else if (slash) S.prompt(ts, '', { dedupeKey: `${id}:${row.idx}`, slash: { name: slash.startsWith('/') ? slash : '/' + slash, custom: true } });
        else S.touch(ts, null);
      } else if (type === 15) {
        S.say(p.str('20.1'));
        for (const c of p.msgs('20.7')) { const name = c.str('2') || 'tool'; S.tool(TOOLS[name] || name, toolInput(name, c.str('3'))); }
        S.touch(ts);
      } else S.touch(ts, null);
    }
    if (T.has('gen_metadata')) {
      let n = 0;
      for (const row of db.prepare('select idx, data from gen_metadata order by idx').all()) {
        const g = pb(row.data);
        const u = g.msg('1.4');
        const input = u.int('2'), output = u.int('3'), cacheWrite = u.int('4'), cacheRead = u.int('5'), thinking = u.int('9');
        if (!(input || output || cacheRead || cacheWrite)) continue; // failed generation
        const steps = ints(g.all('2'));
        const ts = Math.max(0, ...steps.map(i => stepTs.get(i) || 0)) || tsMs(g.msg('1.9.4')) || created || last;
        S.reply(ts, { id: u.str('11') || `${id}:g${row.idx ?? n++}`, model: g.str('1.19') || g.str('1.21') || 'gemini', usage: { input, output, cacheRead, cacheWrite, reasoning: thinking } });
      }
    }
    S.finish();
  } finally { try { db.close(); } catch {} }
}

// Plaintext transcript for conversations without a .db: prompts, times and tools, no tokens.
function scanBrain(task, R, source) {
  R.fileSeen(source, task.size, task.sub);
  const id = path.basename(path.dirname(path.dirname(path.dirname(task.file))));
  const S = R.session({ source, id, sub: task.sub });
  readJsonl(task.file, o => {
    const ts = toMs(o.created_at); if (!ts) return;
    if (o.type === 'USER_INPUT' || o.source === 'USER_EXPLICIT') { const t = unwrap(typeof o.content === 'string' ? o.content : ''); if (t) S.prompt(ts, t, { dedupeKey: `${id}:${o.step_index}` }); else S.touch(ts, null); }
    else if (o.source === 'MODEL') { S.say(typeof o.content === 'string' ? o.content : ''); for (const c of o.tool_calls || []) S.tool(TOOLS[c.name] || c.name || 'tool', toolInput(c.name, c.args)); S.touch(ts); }
    else S.touch(ts, null);
  });
  S.finish();
}

function makeSource(id, label, dirNames, envVar) {
  return {
    id, label, maker: 'Google',
    find(ctx) {
      const tasks = [];
      const roots = ctx.env[envVar] ? homeDirs(ctx, envVar, []) : homeDirs(ctx, null, dirNames.map(d => path.join('.gemini', d)));
      for (const root of roots) {
        const parents = sqlite() ? parentsOf(root) : new Set();
        const conv = path.join(root, 'conversations');
        const dbs = walkFiles(conv, n => n.endsWith('.db'), ctx.year, [], 0);
        if (dbs.length && !sqlite()) { ctx.note(id, `${label} keeps conversations in SQLite; Node 22.13 or newer is needed to read them.`); continue; }
        const have = new Set(dbs.map(f => path.basename(f.file, '.db')));
        for (const f of dbs) tasks.push({ ...f, kind: 'db', group: id, sub: parents.has(path.basename(f.file, '.db')) });
        for (const f of walkFiles(path.join(root, 'brain'), (n, p) => n === 'transcript.jsonl' && /[\\/]\.system_generated[\\/]logs[\\/]/.test(p), ctx.year)) {
          const uuid = path.basename(path.dirname(path.dirname(path.dirname(f.file))));
          if (!have.has(uuid)) tasks.push({ ...f, kind: 'brain', group: id, sub: parents.has(uuid) });
        }
      }
      return tasks;
    },
    parse(task, R) { if (task.kind === 'db') scanDb(task, R, id); else scanBrain(task, R, id); },
  };
}

export const antigravity = makeSource('antigravity', 'Antigravity', ['antigravity', 'antigravity-ide'], 'ANTIGRAVITY_DIR');
export const antigravityCli = makeSource('antigravity-cli', 'Antigravity CLI', ['antigravity-cli'], 'ANTIGRAVITY_CLI_DIR');
