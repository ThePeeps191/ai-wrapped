// Grok Build (xAI's coding agent): $GROK_HOME or ~/.grok, sessions/<urlencoded cwd>/<session id>/updates.jsonl.
// Each line: { timestamp (unix seconds), method: "session/update" | "_x.ai/session/update", params: { sessionId, update: { sessionUpdate, ... } } }
//   user_message_chunk   content.text          what the person typed (consecutive chunks make one prompt)
//   agent_message_chunk  content.text          Grok's reply
//   tool_call            title, rawInput, _meta["x.ai/tool"].{ name, input: { path, command, pattern } }
//   turn_completed       usage: { inputTokens (includes cache), cachedReadTokens, cacheCreationTokens, outputTokens,
//                        reasoningTokens, modelCalls, costUsdTicks, modelUsage: { <model>: same } }
//   model_changed        model_id
// summary.json next to it gives cwd, parent_session_id, session_kind ("fork" | "subagent") and forked_at.
// A fork starts with a copy of its parent's updates, which are skipped. A parent's turn usage does not include
// its subagents' spend (checked against usage.json on a real history), so subagent turns are counted too.
import fs from 'node:fs';
import path from 'node:path';
import { homeDirs, walkFiles, readJsonl, cleanPrompt } from './util.mjs';
import { toMs, projectName } from '../lib/common.mjs';

function usageOf(u) {
  const cacheRead = u.cachedReadTokens || 0, cacheWrite = u.cacheCreationTokens || 0;
  return { input: Math.max(0, (u.inputTokens || 0) - cacheRead - cacheWrite), output: u.outputTokens || 0, cacheRead, cacheWrite, reasoning: u.reasoningTokens || 0 };
}

export default {
  id: 'grok', label: 'Grok Build', maker: 'xAI',
  find(ctx) {
    const tasks = [];
    for (const home of homeDirs(ctx, 'GROK_HOME', ['.grok'])) {
      for (const f of walkFiles(path.join(home, 'sessions'), n => n === 'updates.jsonl', ctx.year)) tasks.push({ ...f, group: 'grok:' + f.file });
    }
    return tasks;
  },
  parse(task, R) {
    const dir = path.dirname(task.file);
    let summary = {};
    try { summary = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8')); } catch {}
    let cwd = summary.info?.cwd || null;
    if (!cwd) { try { cwd = fs.readFileSync(path.join(path.dirname(dir), '.cwd'), 'utf8').trim(); } catch {} }
    if (!cwd) { try { cwd = decodeURIComponent(path.basename(path.dirname(dir))); } catch {} }
    const sub = summary.session_kind === 'subagent' || /[\\/]subagents[\\/]/.test(task.file);
    const forkAt = summary.session_kind === 'fork' ? toMs(summary.forked_at) : 0;
    R.fileSeen('grok', task.size, sub);
    const S = R.session({ source: 'grok', id: summary.info?.id || path.basename(dir), cwd, project: projectName(cwd), sub });
    let model = summary.current_model_id || null, pending = null, n = 0;
    const flush = () => { if (pending) { const t = cleanPrompt(pending.text); if (t) S.prompt(pending.ts, t, { dedupeKey: pending.key }); else S.touch(pending.ts, null); pending = null; } };
    readJsonl(task.file, o => {
      const ts = toMs(o.timestamp) || toMs(o.params?._meta?.agentTimestampMs);
      const up = o.params?.update;
      if (!ts || !up || (forkAt && ts <= forkAt)) return;
      const kind = up.sessionUpdate;
      if (kind === 'user_message_chunk') {
        const text = up.content?.text || '';
        const key = o.params?._meta?.promptId || up._meta?.promptIndex;
        if (pending && (key == null || pending.key === key)) pending.text += text;
        else { flush(); pending = { ts, text, key: key ?? `${ts}` }; }
        return;
      }
      flush();
      if (kind === 'agent_message_chunk') { S.say(up.content?.text); S.touch(ts, null); }
      else if (kind === 'tool_call') {
        const meta = up._meta?.['x.ai/tool'] || {};
        const inp = { ...(up.rawInput || {}), ...(meta.input || {}) };
        S.tool(meta.name || up.title || 'tool', { file: inp.path || inp.file_path || inp.target_file, command: inp.command, content: inp.content || inp.contents, newString: inp.new_string || inp.new_str, skill: inp.skill });
        S.touch(ts, null);
      } else if (kind === 'model_changed') { model = up.model_id || model; }
      else if (kind === 'turn_completed') {
        const u = up.usage;
        if (!u) { S.touch(ts); return; }
        const per = Object.entries(u.modelUsage || {}).filter(([, v]) => v && (v.inputTokens || v.outputTokens));
        if (per.length) per.forEach(([m, v], i) => S.reply(ts, { id: `${up.prompt_id || n}:${i}`, model: m, usage: usageOf(v), countTurn: i === 0 }));
        else S.reply(ts, { id: up.prompt_id || `t${n}`, model: model || 'grok', usage: usageOf(u) });
        n++;
      } else S.touch(ts, null);
    });
    flush();
    S.finish();
  },
};
