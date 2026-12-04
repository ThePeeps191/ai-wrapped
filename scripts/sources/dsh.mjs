// DeepSeek's dsh harness (CLI and DeepSeek desktop app): ~/.dsh/sessions/<encoded cwd>/<session>/session.jsonl.zstd,
// an event log made of many appended zstd frames. Records: {type, seq, time(ms), data}.
//   session                 {id, cwd, delegationDepth, parentSession}
//   user/message            data.content[], data.source.kind ("user" is a person; others are plugins and subagents)
//   assistant/message       data.message.source.model, data.usage {inputTokens (uncached), outputTokens, cacheReadTokens, reasoningTokens}
//   tool/call               data.name, data.arguments (JSON string)
import path from 'node:path';
import { homeDirs, walkFiles, readBuf, isZstd, cleanPrompt, textOf, safeJson } from './util.mjs';
import { eachLine, parseLine, projectName } from '../lib/common.mjs';
import { hasZstd } from '../lib/zstd.mjs';

export default {
  id: 'dsh', label: 'DeepSeek dsh', maker: 'DeepSeek',
  find(ctx) {
    const tasks = [];
    for (const home of homeDirs(ctx, 'DSH_HOME', ['.dsh'])) {
      for (const f of walkFiles(path.join(home, 'sessions'), n => /^session\.jsonl(\.zstd?)?$/.test(n), ctx.year)) {
        if (isZstd(f.file) && !hasZstd) { ctx.note('dsh', 'dsh sessions are zstd-compressed; Node 22.15 or newer is needed to read them.'); continue; }
        tasks.push({ ...f, group: 'dsh:' + f.file });
      }
    }
    return tasks;
  },
  parse(task, R) {
    const buf = readBuf(task.file);
    if (!buf) return;
    const recs = [];
    eachLine(buf, b => { const o = parseLine(b); if (o) recs.push(o); });
    const meta = recs.find(r => r.type === 'session') || {};
    const sub = (meta.delegationDepth || 0) > 0 || !!meta.parentSession;
    R.fileSeen('dsh', task.size, sub);
    const S = R.session({ source: 'dsh', id: meta.id || path.basename(path.dirname(task.file)), cwd: meta.cwd || null, sub });
    if (meta.cwd) S.project = projectName(meta.cwd);
    let n = 0;
    for (const r of recs) {
      const ts = Number(r.time) || Number(r.createdAt) || 0;
      if (!ts) continue;
      const d = r.data || {};
      if (r.type === 'user/message') {
        const text = cleanPrompt(textOf(d.content));
        if (d.source?.kind === 'user' && text) S.prompt(ts, text, { dedupeKey: d.id || r.seq }); else S.touch(ts, null);
      } else if (r.type === 'assistant/message') {
        const u = d.usage || {};
        S.reply(ts, {
          id: d.message?.id || `${meta.id}:${r.seq ?? n++}`, model: d.message?.source?.model || 'deepseek',
          usage: { input: u.inputTokens || 0, output: u.outputTokens || 0, cacheRead: u.cacheReadTokens || 0, cacheWrite: u.cacheWriteTokens || 0, reasoning: u.reasoningTokens || 0 },
        });
        for (const b of d.message?.content || []) if (b?.type === 'text' && b.text) S.say(b.text);
      } else if (r.type === 'tool/call') {
        const a = safeJson(d.arguments);
        const name = String(d.name || 'tool');
        S.tool(name === 'str_replace_editor' && a.command === 'view' ? 'Read' : name === 'str_replace_editor' && a.command === 'create' ? 'Write' : name,
          { file: a.path || a.file_path || a.filePath, command: a.command && name === 'bash' ? a.command : undefined, skill: a.name || a.skill, content: a.file_text || a.content, newString: a.new_str || a.new_string });
        S.touch(ts, null);
      } else S.touch(ts, null);
    }
    S.finish();
  },
};
