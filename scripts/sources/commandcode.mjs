// Command Code: ~/.commandcode/projects/<encoded cwd>/<session>.jsonl, one message per line:
// {id, timestamp, sessionId, role: user|assistant|tool, content: string | [{type: text|tool-call|tool-result, toolName, input}]}.
// Newer versions add usage: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, costUsd } (disjoint buckets);
// older transcripts carry no token counts, so they add time, prompts and tools only.
import fs from 'node:fs';
import path from 'node:path';
import { homeDirs, walkFiles, readJsonl, cleanPrompt, textOf } from './util.mjs';

export default {
  id: 'commandcode', label: 'Command Code', maker: 'Command Code',
  find(ctx) {
    const tasks = [];
    for (const home of homeDirs(ctx, 'COMMANDCODE_HOME', ['.commandcode'])) {
      for (const f of walkFiles(path.join(home, 'projects'), n => /^[0-9a-f-]{20,}\.jsonl$/i.test(n), ctx.year)) tasks.push({ ...f, group: 'cmdc:' + f.file });
    }
    return tasks;
  },
  parse(task, R) {
    R.fileSeen('commandcode', task.size);
    let model = null;
    try { model = JSON.parse(fs.readFileSync(task.file.replace(/\.jsonl$/, '.meta.json'), 'utf8')).model; } catch {}
    const folder = path.basename(path.dirname(task.file));
    const S = R.session({ source: 'commandcode', id: path.basename(task.file, '.jsonl'), project: folder.replace(/^[a-z]-/, '').split('-').pop() || folder });
    readJsonl(task.file, o => {
      const ts = Date.parse(o.timestamp);
      if (!ts) return;
      if (o.role === 'user' && !o.metadata?.isMeta && !o.metadata?.isAutomated) {
        const t = cleanPrompt(textOf(o.content));
        if (t && !t.startsWith('<')) S.prompt(ts, t, { dedupeKey: o.id }); else S.touch(ts, null);
      } else if (o.role === 'assistant') {
        const u = o.usage || o.message?.usage || {};
        S.reply(ts, { id: o.id, model: o.model || o.message?.model || model || 'unknown', cost: Number(u.costUsd) || 0,
          usage: { input: u.inputTokens || 0, output: u.outputTokens || 0, cacheRead: u.cacheReadTokens || 0, cacheWrite: u.cacheWriteTokens || 0 } });
        for (const b of Array.isArray(o.content) ? o.content : []) {
          if (b?.type === 'text') S.say(b.text);
          else if (b?.type === 'tool-call') { const a = b.input || {}; S.tool(b.toolName || 'tool', { file: a.filePath || a.absolutePath || a.path, command: a.command, content: a.content, newString: a.newValue }); }
        }
      } else S.touch(ts, null);
    });
    S.finish();
  },
};
