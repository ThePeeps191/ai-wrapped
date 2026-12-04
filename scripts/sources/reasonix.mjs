// Reasonix (DeepSeek-native coding agent). State root: $REASONIX_STATE_HOME, $REASONIX_HOME, else ~/.reasonix
// (macOS, Linux) or %APPDATA%\reasonix (Windows).
//   stats/YYYY-MM-DD.jsonl     one line per model request: { ts, model, prompt, completion, reasoning, cache_hit,
//                              cache_miss, cache_write, requests, turn?, cost_amount, valuation_usd } (no session id)
//   sessions/*.jsonl, projects/<slug>/sessions/*.jsonl   transcripts, one provider message per line:
//                              { role, content, raw_content?, tool_calls?: [{ name, arguments }], createdAt? (ms) }
// Tokens come only from stats (transcripts carry none). Sidecar files (.events, .wire, ...) are skipped.
import path from 'node:path';
import { homeDirs, walkFiles, readJsonl, cleanPrompt, textOf, safeJson } from './util.mjs';
import { toMs } from '../lib/common.mjs';

const SIDECAR = /\.(events|execution|wire|guardian|conflicts|adjudication|context|goal-state|meta)\.jsonl$/;

export default {
  id: 'reasonix', label: 'Reasonix', maker: 'Reasonix',
  find(ctx) {
    const tasks = [];
    const roots = homeDirs(ctx, ctx.env.REASONIX_STATE_HOME ? 'REASONIX_STATE_HOME' : 'REASONIX_HOME', ['.reasonix', 'AppData/Roaming/reasonix']);
    for (const root of roots) {
      for (const f of walkFiles(path.join(root, 'stats'), n => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(n), ctx.year)) tasks.push({ ...f, group: 'rx:stats:' + root, kind: 'stats' });
      for (const base of [path.join(root, 'sessions'), path.join(root, 'projects')]) {
        for (const f of walkFiles(base, (n, p) => n.endsWith('.jsonl') && !SIDECAR.test(n) && /[\\/]sessions[\\/]/.test(p), ctx.year)) tasks.push({ ...f, group: 'rx:' + f.file, kind: 'chat', sub: /[\\/]subagents[\\/]|subagent-/.test(f.file) });
      }
    }
    return tasks;
  },
  parse(task, R) {
    R.fileSeen('reasonix', task.size, task.sub);
    if (task.kind === 'stats') {
      const S = R.session({ source: 'reasonix', id: 'stats:' + path.basename(task.file), sub: true });
      let n = 0;
      readJsonl(task.file, o => {
        const ts = toMs(o.ts);
        if (!ts || o.turn) return;
        const hit = o.cache_hit || 0, miss = o.cache_miss ?? Math.max(0, (o.prompt || 0) - hit), write = o.cache_write || 0;
        S.reply(ts, { id: `${path.basename(task.file)}:${n++}`, model: o.model || 'deepseek', cost: Number(o.valuation_usd) || 0,
          usage: { input: Math.max(0, miss - write), output: o.completion || 0, cacheRead: hit, cacheWrite: write, reasoning: o.reasoning || 0 } });
      });
      return;
    }
    const S = R.session({ source: 'reasonix', id: path.basename(task.file, '.jsonl'), project: path.basename(path.dirname(path.dirname(task.file))), sub: task.sub });
    const fallback = task.mtime;
    readJsonl(task.file, o => {
      const ts = toMs(o.createdAt) || fallback;
      if (o.role === 'user' && !o.host_authored) {
        const t = cleanPrompt(typeof o.raw_content === 'string' ? o.raw_content : textOf(o.content));
        if (t && !t.startsWith('<')) S.prompt(ts, t, { dedupeKey: `${path.basename(task.file)}:${ts}:${t.length}` }); else S.touch(ts, null);
      } else if (o.role === 'assistant') {
        S.say(textOf(o.content));
        for (const c of o.tool_calls || []) { const a = safeJson(c.arguments); S.tool(c.resolved_name || c.name || 'tool', { file: a.path || a.file_path, command: a.command, content: a.content, newString: a.new_string || a.newText }); }
        S.touch(ts);
      } else S.touch(ts, null);
    });
    S.finish();
  },
};
