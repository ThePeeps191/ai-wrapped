// OpenAI Codex (CLI, IDE extension, desktop app): $CODEX_HOME/sessions/YYYY/MM/DD/rollout-*.jsonl
// plus archived_sessions/. Newer versions write .jsonl.zst. Token usage comes from token_count events:
// last_token_usage is one request, total_token_usage is the running total for the thread. A forked
// subagent's file starts with a copy of its parent's history (and its running total), so records
// before subagent_history_start_ordinal are skipped and only per-request usage is summed.
import path from 'node:path';
import { parseLine } from '../lib/common.mjs';
import { homeDirs, walkFiles, readBuf, readChunks, isZstd, cleanPrompt, safeJson, textOf } from './util.mjs';
import { hasZstd } from '../lib/zstd.mjs';
import { eachLine } from '../lib/common.mjs';

function patchFiles(patch) {
  const out = [];
  for (const m of String(patch || '').matchAll(/^\*\*\* (Add|Update|Delete) File: (.+)$/gm)) out.push({ op: m[1], file: m[2].trim() });
  return out;
}

export default {
  id: 'codex', label: 'Codex', maker: 'OpenAI',
  find(ctx) {
    const tasks = [];
    for (const home of homeDirs(ctx, 'CODEX_HOME', ['.codex'])) {
      for (const sub of ['sessions', 'archived_sessions']) {
        const files = walkFiles(path.join(home, sub), n => /\.jsonl(\.zst)?$/.test(n), ctx.year);
        const plain = new Set(files.filter(f => !isZstd(f.file)).map(f => f.file));
        for (const f of files) {
          if (isZstd(f.file) && plain.has(f.file.replace(/\.zst$/, ''))) continue;
          if (isZstd(f.file) && !hasZstd) { ctx.note('codex', 'Codex sessions are zstd-compressed; Node 22.15 or newer is needed to read them.'); continue; }
          tasks.push({ ...f, group: 'codex:' + path.basename(f.file) });
        }
      }
    }
    return tasks;
  },

  parse(task, R) {
    const recs = [];
    const push = b => { const o = parseLine(b); if (o) recs.push(o); };
    if (isZstd(task.file)) { const b = readBuf(task.file); if (!b) return; eachLine(b, push); } else readChunks(task.file, push);
    if (!recs.length) return;
    const meta = recs.find(r => r.type === 'session_meta')?.payload || {};
    const isSub = !!(meta.forked_from_id || meta.parent_thread_id || meta.source?.subagent || meta.thread_source === 'subagent');
    const startOrd = Number(meta.subagent_history_start_ordinal) || 0;
    R.fileSeen('codex', task.size, isSub);
    const id = meta.id || meta.session_id || path.basename(task.file).replace(/\.jsonl(\.zst)?$/, '');
    const S = R.session({ source: 'codex', id, cwd: meta.cwd || null, sub: isSub, entry: typeof meta.source === 'string' ? 'codex-' + meta.source : 'codex' });
    if (meta.cli_version) R.A.versions['codex ' + meta.cli_version] = 1;

    const own = recs.filter(r => !(isSub && startOrd && typeof r.ordinal === 'number' && r.ordinal < startOrd));
    const hasItems = own.some(r => r.payload?.type === 'item_completed' && r.payload?.item);
    const hasUserItems = own.some(r => r.payload?.item?.type === 'UserMessage');
    const hasUserEvents = own.some(r => r.type === 'event_msg' && r.payload?.type === 'user_message');
    let model = meta.model || null, lastTotal = null, n = 0;

    for (const r of own) {
      const ts = Date.parse(r.timestamp);
      if (!ts) continue;
      const p = r.payload || {};
      if (r.type === 'turn_context' && p.model) { model = p.model; continue; }
      if (r.type === 'world_state' && p.state?.model) { model = p.state.model; continue; }

      if (p.type === 'token_count' && p.info) {
        const tot = p.info.total_token_usage, last = p.info.last_token_usage;
        const key = tot ? `${tot.total_tokens}|${tot.input_tokens}|${tot.output_tokens}` : null;
        if (key && key === lastTotal) { S.touch(ts, null); continue; } // repeated event, same totals
        lastTotal = key;
        const u = last || tot;
        if (!u) continue;
        const cached = Math.min(u.cached_input_tokens || 0, u.input_tokens || 0);
        S.reply(ts, {
          id: `${id}:${n++}`, model: model || 'gpt',
          usage: { input: (u.input_tokens || 0) - cached, output: u.output_tokens || 0, cacheRead: cached, cacheWrite: u.cache_write_input_tokens || 0, reasoning: u.reasoning_output_tokens || 0 },
        });
        continue;
      }

      // What the person typed.
      if (p.type === 'item_completed' && p.item?.type === 'UserMessage') {
        const t = cleanPrompt(textOf(p.item.content, ['text', 'Text']));
        if (t) S.prompt(ts, t, { dedupeKey: `${id}:${p.turn_id || ts}` }); else S.touch(ts, null);
        continue;
      }
      if (!hasUserItems && r.type === 'event_msg' && p.type === 'user_message') {
        const t = cleanPrompt(p.message);
        if (t) S.prompt(ts, t, { dedupeKey: `${id}:${p.turn_id || ts}` }); else S.touch(ts, null);
        continue;
      }
      if (!hasUserItems && !hasUserEvents && r.type === 'response_item' && p.type === 'message' && p.role === 'user') {
        const t = cleanPrompt(textOf(p.content));
        if (t && !t.startsWith('<')) S.prompt(ts, t, { dedupeKey: `${id}:${p.id || ts}` }); else S.touch(ts, null);
        continue;
      }

      // What Codex said.
      if (p.type === 'item_completed' && p.item?.type === 'AgentMessage') { S.say(textOf(p.item.content, ['text', 'Text'])); S.touch(ts); continue; }
      if (!hasItems && r.type === 'event_msg' && p.type === 'agent_message') { S.say(p.message); S.touch(ts); continue; }
      if (p.type === 'turn_aborted' || (p.type === 'task_complete' && p.reason === 'interrupted')) { S.interrupt(); continue; }

      // Tools. Newer logs describe each action as a completed item; older ones only as model calls.
      if (hasItems && p.type === 'item_completed' && p.item) {
        const it = p.item;
        switch (it.type) {
          case 'CommandExecution': S.tool('Bash', { command: Array.isArray(it.command) ? it.command.join(' ') : String(it.command || '') }); break;
          case 'FileChange': for (const [file, ch] of Object.entries(it.changes || {})) S.tool(ch?.type === 'add' ? 'Write' : 'Edit', { file, content: ch?.content, lines: ch?.type !== 'add' && ch?.unified_diff ? (String(ch.unified_diff).match(/^\+(?!\+)/gm) || []).length : undefined }); break;
          case 'WebSearch': S.tool(it.action?.type === 'open_page' || it.action?.type === 'openPage' ? 'WebFetch' : 'WebSearch'); break;
          case 'McpToolCall': S.tool('mcp__' + (it.server || 'mcp') + '__' + (it.tool || '')); break;
          case 'SubAgentActivity': if (it.kind === 'started') S.tool('Task', { agentType: it.agent_path ? String(it.agent_path).split('/').pop() : 'subagent' }); break;
          case 'ImageView': S.tool('Read', { file: it.path }); break;
          case 'Extension': S.tool(it.name || 'extension'); break;
        }
        S.touch(ts, null);
        continue;
      }
      if (!hasItems && r.type === 'response_item') {
        if (p.type === 'function_call' || p.type === 'custom_tool_call' || p.type === 'local_shell_call') {
          const args = p.type === 'custom_tool_call' ? { input: p.input } : safeJson(p.arguments);
          const name = p.name || (p.type === 'local_shell_call' ? 'shell' : 'tool');
          if (name === 'apply_patch' || /\*\*\* (Add|Update) File:/.test(args.input || '')) {
            for (const f of patchFiles(args.input || args.patch)) S.tool(f.op === 'Add' ? 'Write' : 'Edit', { file: f.file });
          } else {
            const cmd = Array.isArray(args.command) ? args.command.join(' ') : args.command || args.cmd || args.input || p.action?.command?.join?.(' ');
            S.tool(name, { command: typeof cmd === 'string' ? cmd : undefined, file: args.path || args.file_path });
          }
        } else if (p.type === 'web_search_call') S.tool('WebSearch');
        S.touch(ts, null);
        continue;
      }
      S.touch(ts, null);
    }
    S.finish();
  },
};
