// OpenCode: ~/.local/share/opencode/opencode.db (SQLite: session, message, part; JSON in the data column).
// Older versions kept the same records as JSON files under storage/{session,message,part}/.
// Token fields: input (uncached), output, reasoning, cache.read, cache.write; cost is OpenCode's own USD figure.
import fs from 'node:fs';
import path from 'node:path';
import { homeDirs, walkFiles, readJson, cleanPrompt } from './util.mjs';
import { openDb, tables, sqlite } from '../lib/sqlite.mjs';

const lines = col => `(length(${col}) - length(replace(${col}, char(10), '')) + (length(${col}) > 0))`;

// The same XDG layout on every OS, Windows included (C:\Users\<you>\.local\share\opencode).
function dataDirs(ctx, app, envVar) {
  const xdg = ctx.env.XDG_DATA_HOME ? path.join(ctx.env.XDG_DATA_HOME, app) : path.join('.local', 'share', app);
  return homeDirs(ctx, envVar, [xdg]);
}

function emit(R, ctx, sessions, msgs, parts, source) {
  // sessions: Map id -> {parent, dir, title}; msgs/parts sorted by session then time.
  const bySession = new Map();
  for (const m of msgs) { const s = bySession.get(m.session_id) || bySession.set(m.session_id, { msgs: [], parts: new Map() }).get(m.session_id); s.msgs.push(m); }
  for (const p of parts) { const s = bySession.get(p.session_id); if (!s) continue; const l = s.parts.get(p.message_id) || s.parts.set(p.message_id, []).get(p.message_id); l.push(p); }
  for (const [sid, { msgs: ms, parts: pm }] of bySession) {
    const meta = sessions.get(sid) || {};
    const S = R.session({ source, id: sid, cwd: meta.dir || ms.find(m => m.cwd)?.cwd || null, sub: !!meta.parent });
    for (const m of ms) {
      const ts = Number(m.created) || Number(m.time_created);
      const ps = pm.get(m.id) || [];
      if (m.role === 'user') {
        const text = cleanPrompt(ps.filter(p => p.type === 'text' && !p.synthetic && p.text).map(p => p.text).join('\n'));
        if (text) S.prompt(ts, text, { dedupeKey: m.id }); else S.touch(ts, null);
        continue;
      }
      if (m.role !== 'assistant') continue;
      const reasoning = Number(m.reasoning) || 0;
      S.reply(ts, {
        id: m.id, model: m.model ? (m.provider ? m.provider + '/' + m.model : m.model) : 'unknown', cost: Number(m.cost) || 0,
        usage: { input: Number(m.input) || 0, output: (Number(m.output) || 0) + reasoning, cacheRead: Number(m.cache_read) || 0, cacheWrite: Number(m.cache_write) || 0, reasoning },
      });
      if (Number(m.completed) > ts) S.touch(Number(m.completed), null);
      for (const p of ps) {
        if (p.type === 'text' && p.text) S.say(p.text);
        else if (p.type === 'tool') {
          const tool = String(p.tool || 'tool');
          const mcp = /^([a-z0-9-]+)_mcp_/.exec(tool);
          if (mcp && !/^(read|write|edit|bash|grep|glob)$/.test(tool)) S.tool('mcp__' + mcp[1] + '__' + tool.slice(mcp[0].length));
          else S.tool(tool, { file: p.file, command: p.command, skill: p.skill, agentType: p.agent, lines: p.lines || undefined });
          if (Number(p.end) > ts) S.touch(Number(p.end), null);
        }
      }
    }
    S.finish();
  }
}

function scanDb(file, R, ctx, source) {
  const db = openDb(file);
  if (!db) return;
  try {
    const T = tables(db);
    if (!T.has('message') || !T.has('session')) return;
    const y0 = new Date(ctx.year, 0, 1).getTime(), y1 = new Date(ctx.year + 1, 0, 1).getTime() + 864e5;
    const sessions = new Map(db.prepare('select id, parent_id, directory, title from session').all().map(r => [r.id, { parent: r.parent_id, dir: r.directory, title: r.title }]));
    const msgs = db.prepare(`select id, session_id, time_created,
        json_extract(data,'$.role') role, json_extract(data,'$.modelID') model, json_extract(data,'$.providerID') provider,
        json_extract(data,'$.tokens.input') input, json_extract(data,'$.tokens.output') output, json_extract(data,'$.tokens.reasoning') reasoning,
        json_extract(data,'$.tokens.cache.read') cache_read, json_extract(data,'$.tokens.cache.write') cache_write, json_extract(data,'$.cost') cost,
        json_extract(data,'$.time.created') created, json_extract(data,'$.time.completed') completed, json_extract(data,'$.path.cwd') cwd
      from message where time_created >= ? and time_created < ? order by session_id, time_created`).all(y0, y1);
    const parts = db.prepare(`select session_id, message_id, time_created, json_extract(data,'$.type') type,
        case when json_extract(data,'$.type') = 'text' then json_extract(data,'$.text') end text,
        json_extract(data,'$.synthetic') synthetic, json_extract(data,'$.tool') tool,
        json_extract(data,'$.state.input.filePath') file, substr(json_extract(data,'$.state.input.command'), 1, 400) command,
        json_extract(data,'$.state.input.name') skill, json_extract(data,'$.state.input.subagent_type') agent,
        coalesce(${lines("json_extract(data,'$.state.input.content')")}, 0) + coalesce(${lines("json_extract(data,'$.state.input.newString')")}, 0) lines,
        json_extract(data,'$.state.time.end') end
      from part where time_created >= ? and time_created < ? and json_extract(data,'$.type') in ('text','tool') order by session_id, time_created`).all(y0, y1);
    R.fileSeen(source, fs.statSync(file).size);
    emit(R, ctx, sessions, msgs, parts, source);
  } finally { try { db.close(); } catch {} }
}

// Legacy JSON storage: storage/session/<project>/<id>.json, storage/message/<sid>/<id>.json, storage/part/<mid>/<id>.json.
function scanStorage(dir, R, ctx, source) {
  const sessions = new Map();
  for (const f of walkFiles(path.join(dir, 'session'), n => n.endsWith('.json'))) { const s = readJson(f.file); if (s?.id) sessions.set(s.id, { parent: s.parentID, dir: s.directory, title: s.title }); }
  const msgs = [], parts = [];
  for (const f of walkFiles(path.join(dir, 'message'), n => n.endsWith('.json'), ctx.year)) {
    const m = readJson(f.file); if (!m?.id) continue;
    msgs.push({ id: m.id, session_id: m.sessionID, time_created: m.time?.created, created: m.time?.created, completed: m.time?.completed, role: m.role, model: m.modelID, provider: m.providerID,
      input: m.tokens?.input, output: m.tokens?.output, reasoning: m.tokens?.reasoning, cache_read: m.tokens?.cache?.read, cache_write: m.tokens?.cache?.write, cost: m.cost, cwd: m.path?.cwd });
  }
  for (const f of walkFiles(path.join(dir, 'part'), n => n.endsWith('.json'), ctx.year)) {
    const p = readJson(f.file); if (!p?.id || (p.type !== 'text' && p.type !== 'tool')) continue;
    const inp = p.state?.input || {};
    const nl = s => (typeof s === 'string' && s ? s.split('\n').length : 0);
    parts.push({ session_id: p.sessionID, message_id: p.messageID, time_created: p.time?.start, type: p.type, text: p.text, synthetic: p.synthetic, tool: p.tool,
      file: inp.filePath, command: typeof inp.command === 'string' ? inp.command.slice(0, 400) : null, skill: inp.name, agent: inp.subagent_type, lines: nl(inp.content) + nl(inp.newString), end: p.state?.time?.end });
  }
  const key = x => (x.session_id || '') + String(x.time_created || 0).padStart(15, '0');
  msgs.sort((a, b) => (key(a) < key(b) ? -1 : 1)); parts.sort((a, b) => (key(a) < key(b) ? -1 : 1));
  if (msgs.length) R.fileSeen(source, 0);
  emit(R, ctx, sessions, msgs, parts, source);
}

function makeSource(id, label, maker, app, envVar, dbRe) {
  return {
    id, label, maker,
    find(ctx) {
      const tasks = [];
      for (const dir of dataDirs(ctx, app, envVar)) {
        let ents = []; try { ents = fs.readdirSync(dir); } catch {}
        for (const n of ents) if (dbRe.test(n)) {
          if (!sqlite()) { ctx.note(id, `${label} keeps its history in SQLite; Node 22.13 or newer is needed to read it.`); continue; }
          const st = fs.statSync(path.join(dir, n)); tasks.push({ file: path.join(dir, n), size: st.size, group: id + ':' + dir, kind: 'db' });
        }
        if (fs.existsSync(path.join(dir, 'storage', 'message'))) tasks.push({ file: path.join(dir, 'storage'), size: 0, group: id + ':' + dir, kind: 'storage' });
      }
      return tasks;
    },
    parse(task, R, ctx) {
      if (task.kind === 'db') scanDb(task.file, R, ctx, id);
      else scanStorage(task.file, R, ctx, id);
    },
  };
}

export const opencode = makeSource('opencode', 'OpenCode', 'Anomaly', 'opencode', 'OPENCODE_DATA_DIR', /^opencode(-[\w.-]+)?\.db$/);
// Kilo CLI and the new Kilo Code extension are OpenCode forks with the same database schema.
export const kilo = makeSource('kilo', 'Kilo Code', 'Kilo', 'kilo', 'KILO_DATA_DIR', /^kilo(-[\w.-]+)?\.db$/);
export default opencode;
