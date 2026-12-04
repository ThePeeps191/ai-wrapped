// Pi (pi-coding-agent) and its fork oh-my-pi (omp). Both write
// <agent dir>/sessions/<encoded cwd>/<timestamp>_<id>.jsonl, one JSON record per line:
// {type:"session", id, cwd}, {type:"model_change", model}, {type:"message", timestamp, message:{role, content[],
// model, provider, usage:{input, output, cacheRead, cacheWrite, reasoningTokens, cost:{total}}}}.
// Subagent runs (omp's task tool) live one folder deeper, inside the parent session's folder.
import path from 'node:path';
import { homeDirs, walkFiles, readJsonl, cleanPrompt, textOf } from './util.mjs';
import { projectName } from '../lib/common.mjs';

function makeSource(id, label, maker, envVars, defaults) {
  return {
    id, label, maker,
    find(ctx) {
      const tasks = [];
      const dirs = new Set();
      for (const env of envVars) for (const d of homeDirs(ctx, env, [])) dirs.add(/SESSION_DIR$/.test(env) || path.basename(d) === 'sessions' ? d : path.join(d, 'sessions'));
      for (const d of homeDirs(ctx, null, defaults)) dirs.add(d);
      for (const root of dirs) {
        for (const f of walkFiles(root, n => n.endsWith('.jsonl'), ctx.year)) {
          const depth = path.relative(root, f.file).split(/[\\/]/).length;
          tasks.push({ ...f, group: id + ':' + f.file, sub: depth > 2 });
        }
      }
      return tasks;
    },
    parse(task, R) {
      R.fileSeen(id, task.size, task.sub);
      const base = path.basename(task.file, '.jsonl');
      const S = R.session({ source: id, id: base.includes('_') ? base.slice(base.indexOf('_') + 1) : base, sub: task.sub });
      let model = null, n = 0;
      readJsonl(task.file, o => {
        const ts = Date.parse(o.timestamp) || 0;
        if (o.type === 'session') { if (o.cwd) { S.cwd = o.cwd; S.project = projectName(o.cwd); } return; }
        if (o.type === 'model_change') { model = o.model || (o.provider && o.modelId ? o.provider + '/' + o.modelId : o.modelId) || model; return; }
        // Spend that never shows up as a transcript message: Pi's "usage" entries, omp's "model_usage",
        // and the summaries written on compaction and branch switches.
        const side = o.type === 'usage' || o.type === 'model_usage' ? o : (o.type === 'compaction' || o.type === 'branch_summary') && o.usage ? { usage: o.usage, model } : null;
        if (side && side.usage && ts) {
          const u = side.usage;
          S.reply(ts, { id: o.id || `${base}:u${n++}`, model: side.model ? (side.provider ? side.provider + '/' + side.model : side.model) : model || 'unknown', cost: Number(u.cost?.total) || 0, countTurn: false,
            usage: { input: u.input || 0, output: u.output || 0, cacheRead: u.cacheRead || 0, cacheWrite: (u.cacheWrite || 0) + (u.cacheWrite1h || 0), reasoning: u.reasoning || u.reasoningTokens || 0 } });
          return;
        }
        if (o.type !== 'message' || !o.message) { if (ts) S.touch(ts, null); return; }
        const m = o.message;
        const t = ts || Number(m.timestamp) || 0;
        if (!t) return;
        if (m.role === 'user') {
          const text = cleanPrompt(textOf(m.content));
          if (text && !text.startsWith('<')) S.prompt(t, text, { dedupeKey: o.id }); else S.touch(t, null);
          return;
        }
        if (m.role !== 'assistant') { S.touch(t, null); return; }
        const u = m.usage || {};
        const mdl = m.model ? (m.provider ? m.provider + '/' + m.model : m.model) : model || 'unknown';
        S.reply(t, {
          id: o.id || m.responseId || `${base}:${n++}`, model: mdl, cost: Number(u.cost?.total) || 0,
          usage: { input: u.input || 0, output: u.output || 0, cacheRead: u.cacheRead || 0, cacheWrite: (u.cacheWrite || 0) + (u.cacheWrite1h || 0), reasoning: u.reasoning || u.reasoningTokens || 0 },
        });
        for (const b of Array.isArray(m.content) ? m.content : []) {
          if (b?.type === 'text' && b.text) S.say(b.text);
          else if (b?.type === 'toolCall') {
            const a = b.arguments && typeof b.arguments === 'object' ? b.arguments : {};
            S.tool(b.name || 'tool', { file: a.path || a.file_path || a.filePath, command: a.command, skill: a.skill || a.name, agentType: a.agent || a.subagent_type, content: a.content, newString: a.newText || a.new_string });
          }
        }
      });
      S.finish();
    },
  };
}

export const pi = makeSource('pi', 'Pi', 'Mario Zechner', ['PI_CODING_AGENT_SESSION_DIR', 'PI_CODING_AGENT_DIR', 'PI_AGENT_DIR'], ['.pi/agent/sessions']);
export const omp = makeSource('omp', 'oh-my-pi', 'oh-my-pi', ['OMP_AGENT_DIR'], ['.omp/agent/sessions', '.local/share/omp/sessions']);
