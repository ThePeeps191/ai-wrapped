// Feeds one normalised conversation into the recorder and the service summary.
// conv: { id, title, messages: [{ id, ts, role: 'user'|'assistant', text, model, attachments, images, artifacts, searches, tools: [names] }] }
import { dayKey, inc } from '../lib/common.mjs';

export function emitConversation(source, label, conv, R, summary, seen, seenConv, year) {
  seen.conversations++;
  const all = conv.messages.filter(m => m && m.ts);
  seen.messages += all.length;
  for (const m of all) inc(seen.years, new Date(m.ts).getFullYear());
  const key = conv.id || (conv.title + ':' + (all[0]?.ts || 0));
  if (seenConv.has(key)) return;
  seenConv.add(key);
  const msgs = all.filter(m => new Date(m.ts).getFullYear() === year).sort((a, b) => a.ts - b.ts);
  seen.inYear += msgs.length;
  if (!msgs.length) return;
  const S = R.session({ source, id: key, project: label, label });
  let prompts = 0;
  msgs.forEach((m, i) => {
    summary.attachments += m.attachments || 0;
    summary.images += m.images || 0;
    summary.artifacts += m.artifacts || 0;
    summary.webSearches += m.searches || 0;
    for (const t of m.tools || []) S.tool(t);
    if (m.searches) R.A.webSearches += m.searches;
    if (m.role === 'user') {
      summary.messages++;
      if (m.text && S.prompt(m.ts, m.text, { dedupeKey: m.id ? key + ':' + m.id : null })) prompts++;
      else S.touch(m.ts, null);
    } else if (m.role === 'assistant') {
      summary.messages++;
      S.reply(m.ts, { id: m.id ? key + ':' + m.id : key + ':' + i, model: m.model || null, text: m.text || null, usage: m.usage || null });
    } else S.touch(m.ts, null);
  });
  if (!prompts) return;
  const row = S.finish();
  summary.conversations++;
  if (!summary.longest || msgs.length > summary.longest.messages)
    summary.longest = { name: String(conv.title || '').trim().slice(0, 80) || 'Untitled chat', messages: msgs.length, date: dayKey(new Date(msgs[0].ts)) };
  return row;
}
