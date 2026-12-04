// Claude Code: ~/.claude/projects/<project>/<session>.jsonl (and subagents/*.jsonl).
// Also ~/.claude/history.jsonl and stats-cache.json, which outlive the 30-day transcript cleanup.
import fs from 'node:fs';
import path from 'node:path';
import { dayKey, projectName, parseLine } from '../lib/common.mjs';
import { walkFiles, homeDirs, readChunks } from './util.mjs';

const BUILTIN_SLASH = new Set(['/clear', '/compact', '/model', '/config', '/help', '/resume', '/login', '/logout', '/cost', '/status',
  '/exit', '/quit', '/memory', '/permissions', '/doctor', '/init', '/mcp', '/hooks', '/agents', '/context', '/usage', '/rewind',
  '/effort', '/fast', '/vim', '/theme', '/terminal-setup', '/ide', '/add-dir', '/export', '/bug', '/feedback', '/release-notes',
  '/statusline', '/upgrade', '/plugin', '/plugins', '/output-style', '/todos', '/tasks', '/bashes', '/privacy-settings', '/rename',
  '/stats', '/insights', '/goal', '/loop', '/sandbox', '/btw', '/copy', '/skills', '/remote-control', '/install-github-app']);

function roots(ctx) {
  return homeDirs(ctx, 'CLAUDE_CONFIG_DIR', ['.claude', '.config/claude']);
}

function humanText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return null;
  const parts = [];
  for (const b of content) {
    if (!b) continue;
    if (b.type === 'tool_result') return null;
    if (b.type === 'text' && typeof b.text === 'string') parts.push(b.text);
  }
  if (!parts.length) return null;
  const human = parts.filter(t => !t.trimStart().startsWith('<system-reminder>'));
  return human.length ? human.join('\n') : null;
}

const PREFIX = Buffer.from('{"type":"');

export default {
  id: 'claude-code', label: 'Claude Code', maker: 'Anthropic',
  find(ctx) {
    const tasks = [];
    for (const root of roots(ctx)) {
      const projects = path.join(root, 'projects');
      let dirs; try { dirs = fs.readdirSync(projects, { withFileTypes: true }); } catch { continue; }
      for (const d of dirs) {
        if (!d.isDirectory()) continue;
        for (const f of walkFiles(path.join(projects, d.name), n => n.endsWith('.jsonl'), ctx.year)) tasks.push({ ...f, group: 'claude:' + d.name });
      }
    }
    return tasks;
  },

  parse(task, R, ctx) {
    const file = task.file;
    const isSub = /[\\/]subagents[\\/]/.test(file);
    const folder = file.split(/[\\/]projects[\\/]/)[1]?.split(/[\\/]/)[0] || 'unknown';
    R.fileSeen('claude-code', task.size, isSub);
    const S = R.session({ source: 'claude-code', id: path.basename(file, '.jsonl'), project: null, sub: isSub });
    let cwd = null;

    const line = buf => {
      if (buf.length > 12 && buf.compare(PREFIX, 0, PREFIX.length, 0, PREFIX.length) === 0) {
        const head = buf.subarray(9, 24).toString('latin1');
        if (!head.startsWith('user"') && !head.startsWith('assistant"')) return;
      }
      const s = buf.toString('utf8');
      // User lines that carry tool results can be huge; only their timestamp matters.
      if (s.includes('"tool_result"') && !s.includes('"type":"assistant"')) {
        const i = s.lastIndexOf('"timestamp":"');
        if (i !== -1) S.touch(Date.parse(s.slice(i + 13, i + 37)), null);
        if (s.includes('[Request interrupted by user')) S.interrupt();
        return;
      }
      const o = parseLine(s);
      if (!o || (o.type !== 'user' && o.type !== 'assistant')) return;
      const ts = Date.parse(o.timestamp);
      if (!ts) return;
      if (!cwd && o.cwd) { cwd = o.cwd; S.cwd = cwd; S.project = projectName(cwd); }
      if (!S.entry && o.entrypoint) S.entry = o.entrypoint;
      if (o.version && !isSub && new Date(ts).getFullYear() === ctx.year) R.A.versions[o.version] = 1;

      if (o.type === 'assistant') {
        const m = o.message || {};
        if (!m.model || m.model === '<synthetic>') return;
        const u = m.usage || {};
        const usage = { input: u.input_tokens || 0, output: u.output_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0 };
        const mid = m.id || o.uuid;
        const first = S.reply(ts, { id: mid, model: m.model, usage });
        const tok = usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
        if (first) {
          R.A.webSearches += u.server_tool_use?.web_search_requests || 0;
          seenUsage.set(mid, usage);
          if (new Date(ts).getFullYear() === ctx.year) { const k = m.model + '|' + dayKey(new Date(ts)); (R.A.ccDay ||= {})[k] = (R.A.ccDay[k] || 0) + tok; }
        } else if (seenUsage.has(mid)) {
          // A response written over several lines while streaming: if a later line reports more, add the difference.
          const prev = seenUsage.get(mid), delta = {};
          let more = 0;
          for (const f of ['input', 'output', 'cacheRead', 'cacheWrite']) { delta[f] = Math.max(0, usage[f] - prev[f]); more += delta[f]; }
          if (more) {
            for (const f in delta) prev[f] += delta[f];
            S.reply(ts, { model: m.model, usage: delta, countTurn: false });
            if (new Date(ts).getFullYear() === ctx.year) { const k = m.model + '|' + dayKey(new Date(ts)); (R.A.ccDay ||= {})[k] = (R.A.ccDay[k] || 0) + more; }
          }
        }
        for (const b of Array.isArray(m.content) ? m.content : []) {
          if (b.type === 'text' && typeof b.text === 'string') { if (first || b.text.length >= 5) S.say(b.text); }
          else if (b.type === 'tool_use') {
            const inp = b.input || {};
            S.tool(b.name || 'unknown', {
              file: inp.file_path || inp.notebook_path || inp.path, command: inp.command, skill: inp.skill,
              agentType: inp.subagent_type, content: inp.content, newString: inp.new_string,
            });
          }
        }
        return;
      }

      if (isSub || o.isMeta || o.isCompactSummary || o.isVisibleInTranscriptOnly) { S.touch(ts, null); return; }
      const text = humanText(o.message?.content);
      if (text == null) { S.touch(ts, null); return; }
      const t = text.trim();
      if (!t) return;
      if (t.startsWith('[Request interrupted by user')) { S.interrupt(); return; }
      if (t.startsWith('<local-command') || t.startsWith('Caveat:') || t.startsWith('<task-notification') ||
          t.startsWith('<bash-') || t.startsWith('<user-memory') || t.startsWith('This session is being continued')) { S.touch(ts, null); return; }
      const pid = o.promptId || o.uuid;
      const cmd = t.match(/<command-name>\s*(\/?[^<\s]+)\s*<\/command-name>/);
      if (cmd) {
        const name = cmd[1].startsWith('/') ? cmd[1] : '/' + cmd[1];
        const args = t.match(/<command-args>([\s\S]*?)<\/command-args>/);
        S.prompt(ts, args ? args[1].trim() : '', { dedupeKey: pid && pid + ':' + t.length, slash: { name, custom: !BUILTIN_SLASH.has(name) } });
        return;
      }
      if (t.startsWith('<')) { S.touch(ts, null); return; } // other system wrappers
      S.prompt(ts, t, { dedupeKey: pid && pid + ':' + t.length });
    };

    const seenUsage = new Map();
    readChunks(file, line);
    if (!S.project) S.project = folder;
    S.finish();
  },

  // history.jsonl (typed prompts) and stats-cache.json (/stats daily totals) often reach further back
  // than the transcripts, which Claude Code deletes after 30 days by default.
  finalize(A, ctx) {
    const year = ctx.year;
    const ccDays = new Set(Object.keys(A.srcDays['claude-code'] || {}));
    const add = { days: 0, prompts: 0, tokens: 0 };
    const src = (A.sources['claude-code'] ||= { sessions: 0, prompts: 0, msgs: 0, minutes: 0, tokens: 0, files: 0, subagents: 0 });
    for (const root of roots(ctx)) {
      try {
        for (const l of fs.readFileSync(path.join(root, 'history.jsonl'), 'utf8').split('\n')) {
          const o = l && parseLine(l); if (!o) continue;
          const d = new Date(o.timestamp);
          if (d.getFullYear() !== year) continue;
          const k = dayKey(d);
          if (ccDays.has(k)) continue;
          const t = String(o.display || '').trim();
          if (!t) continue;
          const dd = (A.days[k] ||= { prompts: 0, msgs: 0, minutes: 0, tokens: 0, sessions: 0 });
          dd.history = true; dd.prompts++; A.prompts++; src.prompts++; add.prompts++;
          A.srcDays['claude-code'] ||= {}; A.srcDays['claude-code'][k] = (A.srcDays['claude-code'][k] || 0) + 1;
          A.hours[d.getHours()]++; A.weekdays[d.getDay()]++;
          if (!A.firstPrompt || d.getTime() < A.firstPrompt.ts) A.firstPrompt = { ts: d.getTime(), text: t.replace(/\s+/g, ' ').slice(0, 160), project: projectName(o.project), source: 'claude-code' };
        }
      } catch {}
      try {
        const sc = JSON.parse(fs.readFileSync(path.join(root, 'stats-cache.json'), 'utf8'));
        for (const a of sc.dailyActivity || []) {
          if (!a.date?.startsWith(String(year)) || ccDays.has(a.date)) continue;
          const dd = (A.days[a.date] ||= { prompts: 0, msgs: 0, minutes: 0, tokens: 0, sessions: 0 });
          dd.history = true;
          if (!dd.sessions && a.sessionCount) { dd.sessions = a.sessionCount; A.extraSessions = (A.extraSessions || 0) + a.sessionCount; }
          if (!dd.msgs && a.messageCount) dd.msgs = Math.round(a.messageCount / 2);
          A.srcDays['claude-code'] ||= {}; A.srcDays['claude-code'][a.date] ||= 1;
        }
        // Claude Code's stats cache (what /stats shows) keeps per-day, per-model token totals after the
        // transcripts are deleted, and on some days holds more than the transcripts that remain. The two
        // overlap only in part (the cache counts some subagent work, not all), so neither is added on top
        // of the other: per model, the total becomes the larger of the two. The shortfall is spread over
        // the days where the cache has more. Comparing per model over the whole span avoids double
        // counting when the two disagree on which day a session belongs to. The additions have no
        // input/output split, so they are priced at the blended rate seen for that model.
        const last = sc.lastComputedDate || '9999-12-31';
        const main = A.ccDay || {};
        const per = {};
        for (const d of sc.dailyModelTokens || []) {
          if (!d.date?.startsWith(String(year)) || d.date > last) continue;
          for (const [model, n] of Object.entries(d.tokensByModel || {})) {
            if (!(n > 0)) continue;
            const p = (per[model] ||= { stats: 0, main: 0, days: [] });
            const have = main[model + '|' + d.date] || 0;
            p.stats += n;
            if (n > have) p.days.push([d.date, n - have]);
          }
        }
        for (const [k, n] of Object.entries(main)) {
          const [model, date] = [k.slice(0, k.lastIndexOf('|')), k.slice(k.lastIndexOf('|') + 1)];
          if (per[model] && date <= last) per[model].main += n;
        }
        for (const [model, p] of Object.entries(per)) {
          const gap = p.stats - p.main;
          const short = p.days.reduce((a, [, s]) => a + s, 0);
          if (gap <= 0 || !short) continue;
          const mm = (A.models['claude-code|' + model] ||= { msgs: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, cost: 0, costMsgs: 0, untyped: 0 });
          for (const [date, s] of p.days) {
            const n = Math.round(gap * s / short);
            mm.untyped += n; src.tokens += n; add.tokens += n;
            (A.days[date] ||= { prompts: 0, msgs: 0, minutes: 0, tokens: 0, sessions: 0 }).tokens += n;
          }
        }
      } catch {}
    }
    for (const k of Object.keys(A.srcDays['claude-code'] || {})) if (!ccDays.has(k)) add.days++;
    return add;
  },
};
