// Gemini CLI and Qwen Code (a Gemini CLI fork). Both keep chats per project:
//   Gemini: ~/.gemini/tmp/<project>/chats/session-*.jsonl (older: session-*.json). $GEMINI_CLI_HOME replaces the home folder.
//     lines: metadata { sessionId, kind }, messages { id, timestamp, type: user|gemini|info|error, content, model,
//     tokens: { input (includes cached), output, cached, thoughts, tool, total }, toolCalls: [{ name, args }] },
//     and control lines ($set, $patch, $rewindTo). A message id is rewritten as it streams; the last copy wins.
//   Qwen:   ~/.qwen/projects/<cwd>/chats/<session>.jsonl ($QWEN_HOME). Claude-Code-like records:
//     { uuid, timestamp, type: user|assistant|tool_result|system, subtype, cwd, model, message: { parts: [{ text } | { functionCall }] },
//       usageMetadata: { promptTokenCount (includes cached), candidatesTokenCount, cachedContentTokenCount, thoughtsTokenCount, totalTokenCount } }
import fs from 'node:fs';
import path from 'node:path';
import { homeDirs, walkFiles, readJsonl, readJson, cleanPrompt, textOf } from './util.mjs';
import { toMs, projectName } from '../lib/common.mjs';

const partsText = parts => (Array.isArray(parts) ? parts.map(p => (typeof p === 'string' ? p : p?.text || '')).join('\n') : textOf(parts));

export const gemini = {
  id: 'gemini', label: 'Gemini CLI', maker: 'Google',
  find(ctx) {
    const tasks = [];
    const homes = ctx.env.GEMINI_CLI_HOME ? [path.join(ctx.env.GEMINI_CLI_HOME, '.gemini')] : [path.join(ctx.home, '.gemini')];
    for (const g of homes) for (const f of walkFiles(path.join(g, 'tmp'), (n, p) => /^session-.*\.jsonl?$/.test(n) || (/[\\/]chats[\\/][^\\/]+[\\/]/.test(p) && n.endsWith('.jsonl')), ctx.year)) {
      if (f.file.endsWith('.json') && fs.existsSync(f.file + 'l')) continue; // converted copy exists
      tasks.push({ ...f, group: 'gemini:' + f.file, sub: /[\\/]chats[\\/][^\\/]+[\\/][^\\/]+$/.test(f.file) && !/[\\/]chats[\\/]session-/.test(f.file) });
    }
    return tasks;
  },
  parse(task, R) {
    R.fileSeen('gemini', task.size, task.sub);
    const projDir = task.file.split(/[\\/]chats[\\/]/)[0];
    let root = null; try { root = fs.readFileSync(path.join(projDir, '.project_root'), 'utf8').trim(); } catch {}
    const msgs = new Map(); let sessionId = null;
    const take = m => { if (m && m.id && m.type) msgs.set(m.id, m); };
    if (task.file.endsWith('.json')) { const j = readJson(task.file); sessionId = j?.sessionId; for (const m of j?.messages || []) take(m); }
    else readJsonl(task.file, o => { if (o.sessionId && !o.type) sessionId ||= o.sessionId; else if (o.$set || o.$patch || o.$rewindTo) return; else take(o); });
    const S = R.session({ source: 'gemini', id: sessionId || path.basename(task.file), cwd: root, project: root ? projectName(root) : path.basename(projDir), sub: task.sub });
    for (const m of [...msgs.values()].sort((a, b) => toMs(a.timestamp) - toMs(b.timestamp))) {
      const ts = toMs(m.timestamp); if (!ts) continue;
      if (m.type === 'user') { const t = cleanPrompt(partsText(m.content)); if (t && !t.startsWith('/')) S.prompt(ts, t, { dedupeKey: m.id }); else if (t) S.prompt(ts, '', { dedupeKey: m.id, slash: { name: t.split(/\s/)[0], custom: false } }); }
      else if (m.type === 'gemini') {
        const k = m.tokens || {};
        const cached = Math.min(k.cached || 0, k.input || 0);
        S.reply(ts, { id: m.id, model: m.model || 'gemini', text: partsText(m.content), usage: k.input || k.output ? { input: (k.input || 0) - cached, output: (k.output || 0) + (k.thoughts || 0), cacheRead: cached, reasoning: k.thoughts || 0 } : null });
        for (const c of m.toolCalls || []) { const a = c.args || {}; S.tool(c.name || 'tool', { file: a.file_path || a.absolute_path || a.path, command: a.command, content: a.content, newString: a.new_string }); }
      } else S.touch(ts, null);
    }
    S.finish();
  },
};

export const qwen = {
  id: 'qwen', label: 'Qwen Code', maker: 'Alibaba',
  find(ctx) {
    const tasks = [];
    for (const home of homeDirs(ctx, 'QWEN_HOME', ['.qwen'])) for (const f of walkFiles(path.join(home, 'projects'), (n, p) => n.endsWith('.jsonl') && /[\\/]chats[\\/]/.test(p), ctx.year)) tasks.push({ ...f, group: 'qwen:' + f.file });
    return tasks;
  },
  parse(task, R) {
    R.fileSeen('qwen', task.size);
    const S = R.session({ source: 'qwen', id: path.basename(task.file, '.jsonl') });
    readJsonl(task.file, o => {
      const ts = toMs(o.timestamp); if (!ts) return;
      if (o.cwd && !S.cwd) { S.cwd = o.cwd; S.project = projectName(o.cwd); }
      const parts = o.message?.parts || o.message?.content;
      if (o.type === 'user' && !o.subtype) { const t = cleanPrompt(partsText(parts)); if (t) S.prompt(ts, t, { dedupeKey: o.uuid }); else S.touch(ts, null); }
      else if (o.type === 'assistant') {
        const u = o.usageMetadata || {};
        const cached = Math.min(u.cachedContentTokenCount || 0, u.promptTokenCount || 0);
        const cand = u.candidatesTokenCount || 0, th = u.thoughtsTokenCount || 0;
        const thoughtsIncluded = u.totalTokenCount && u.totalTokenCount === (u.promptTokenCount || 0) + cand;
        S.reply(ts, { id: o.uuid, model: o.model || 'qwen', usage: u.promptTokenCount || cand ? { input: (u.promptTokenCount || 0) - cached, output: cand + (thoughtsIncluded ? 0 : th), cacheRead: cached, reasoning: th } : null });
        for (const p of Array.isArray(parts) ? parts : []) {
          if (p?.text) S.say(p.text);
          if (p?.functionCall) { const a = p.functionCall.args || {}; S.tool(p.functionCall.name || 'tool', { file: a.file_path || a.absolute_path || a.path, command: a.command, content: a.content, newString: a.new_string }); }
        }
      } else S.touch(ts, null);
    });
    S.finish();
  },
};
