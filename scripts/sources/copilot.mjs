// GitHub Copilot CLI: $COPILOT_HOME or ~/.copilot, session-state/<session>/events.jsonl (before 1.0: session-state/<uuid>.jsonl).
// Lines: { type, data, id, timestamp }.
//   session.start          data.context.{ cwd, model }
//   user.message           data.content
//   assistant.message      data.{ content, model, outputTokens, toolRequests: [{ name, arguments }] }
//   session.usage_record   data.usage.{ model, inputTokens (includes cache reads and writes), outputTokens, cacheReadTokens, cacheWriteTokens, reasoningTokens }
//   session.model_change   data.newModel
// Streaming *.delta events are skipped. When a log has no usage records, only output tokens are known.
import fs from 'node:fs';
import path from 'node:path';
import { homeDirs, walkFiles, readJsonl, cleanPrompt, textOf, safeJson } from './util.mjs';
import { toMs, projectName } from '../lib/common.mjs';

export default {
  id: 'copilot', label: 'Copilot CLI', maker: 'GitHub',
  find(ctx) {
    const tasks = [];
    for (const home of homeDirs(ctx, 'COPILOT_HOME', ['.copilot'])) {
      for (const f of walkFiles(path.join(home, 'session-state'), (n, p) => n === 'events.jsonl' || (n.endsWith('.jsonl') && path.basename(path.dirname(p)) === 'session-state'), ctx.year)) tasks.push({ ...f, group: 'copilot:' + f.file });
    }
    return tasks;
  },
  parse(task, R) {
    R.fileSeen('copilot', task.size);
    const recs = [];
    readJsonl(task.file, o => { if (o.type && !/\.delta$/.test(o.type)) recs.push(o); });
    const hasUsage = recs.some(r => r.type === 'session.usage_record');
    const start = recs.find(r => r.type === 'session.start')?.data || {};
    let cwd = start.context?.cwd || null;
    if (!cwd) { try { cwd = (/^cwd:\s*(.+)$/m.exec(fs.readFileSync(path.join(path.dirname(task.file), 'workspace.yaml'), 'utf8')) || [])[1]?.trim() || null; } catch {} }
    const S = R.session({ source: 'copilot', id: start.sessionId || path.basename(path.dirname(task.file)), cwd, project: projectName(cwd) });
    let model = start.context?.model || start.model || null, n = 0;
    for (const r of recs) {
      const ts = toMs(r.timestamp); if (!ts) continue;
      const d = r.data || {};
      if (r.type === 'session.model_change') model = d.newModel || model;
      else if (r.type === 'user.message') { const t = cleanPrompt(textOf(d.content)); if (t) S.prompt(ts, t, { dedupeKey: r.id }); else S.touch(ts, null); }
      else if (r.type === 'assistant.message') {
        S.reply(ts, { id: r.id || `a${n++}`, model: d.model || model || 'copilot', text: textOf(d.content), usage: hasUsage ? null : { output: d.outputTokens || 0 } });
        for (const t of d.toolRequests || []) { const a = safeJson(t.arguments); S.tool(t.name || 'tool', { file: a.path || a.file_path, command: a.command, content: a.file_text || a.content, newString: a.new_str || a.new_string }); }
      } else if (r.type === 'session.usage_record') {
        const u = d.usage || d;
        const cr = u.cacheReadTokens || 0, cw = u.cacheWriteTokens || 0;
        S.reply(ts, { id: r.id || `u${n++}`, model: u.model || model || 'copilot', countTurn: false,
          usage: { input: Math.max(0, (u.inputTokens || 0) - cr - cw), output: u.outputTokens || 0, cacheRead: cr, cacheWrite: cw, reasoning: u.reasoningTokens || 0 } });
      } else S.touch(ts, null);
    }
    S.finish();
  },
};
