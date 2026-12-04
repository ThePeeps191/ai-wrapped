// claude.ai / Claude Desktop export (Settings > Privacy > Export data): conversations.json is an array of
// { uuid, name, created_at, chat_messages: [{ uuid, sender: human|assistant, text, content[], created_at, attachments, files }] }.
// Message text has appeared both as a top-level "text" field and as content[] blocks. Big accounts get several zips.
import { toMs } from '../lib/common.mjs';
import { emitConversation } from './emit.mjs';

function messageText(m) {
  const parts = [];
  if (Array.isArray(m.content)) for (const b of m.content) if (b && b.type === 'text' && typeof b.text === 'string') parts.push(b.text);
  if (parts.length) return parts.join('\n');
  if (typeof m.text === 'string') return m.text;
  return typeof m.content === 'string' ? m.content : '';
}

export default {
  id: 'claude-ai', label: 'Claude app',
  detect(arc) {
    // Newer exports split into conversations-000.zip, ... holding conversations-000.json (or conversations.json).
    const f = arc.find(/(^|\/)conversations(-\d+)?\.json$/)[0];
    // projects-000.zip from the same export: one projects/<uuid>.json per project.
    if (!f) return arc.find(/(^|\/)projects\/[0-9a-f-]{20,}\.json$/).length > 0 && !arc.find(/mapping|prod-grok/).length;
    const head = arc.read(f).subarray(0, 4000).toString('utf8');
    return /"chat_messages"|"sender"\s*:\s*"human"/.test(head) || (/"uuid"/.test(head) && !/"mapping"/.test(head));
  },
  read(arc, R, summary, seen, seenConv) {
    for (const f of arc.find(/(^|\/)conversations(-\d+)?\.json$/)) {
      const data = arc.json(f);
      const list = Array.isArray(data) ? data : Array.isArray(data?.conversations) ? data.conversations : [data];
      for (const conv of list) {
        if (!conv || typeof conv !== 'object') continue;
        seen.convKeys ||= Object.keys(conv).slice(0, 12);
        const raw = (Array.isArray(conv.chat_messages) && conv.chat_messages) || (Array.isArray(conv.messages) && conv.messages) || [];
        if (raw[0] && typeof raw[0] === 'object') seen.msgKeys ||= Object.keys(raw[0]).slice(0, 12);
        const messages = raw.filter(m => m && typeof m === 'object').map((m, i) => {
          const sender = String(m.sender || m.role || m.author?.role || '').toLowerCase();
          let artifacts = 0, searches = 0;
          const tools = [];
          for (const b of Array.isArray(m.content) ? m.content : []) {
            if (b?.type !== 'tool_use') continue;
            if (/artifact/i.test(b.name || '') && (b.input?.command || 'create') === 'create') artifacts++;
            else if (/web_search/i.test(b.name || '')) searches++;
            else if (b.name) tools.push(b.name);
          }
          return {
            id: m.uuid || i, ts: toMs(m.created_at || m.updated_at || m.timestamp || conv.created_at),
            role: sender === 'human' || sender === 'user' ? 'user' : sender === 'assistant' ? 'assistant' : 'other',
            text: messageText(m).trim(), model: m.model || conv.model, artifacts, searches, tools,
            attachments: (m.attachments?.length || 0) + (m.files?.length || 0),
          };
        });
        emitConversation('claude-ai', 'the Claude app', { id: conv.uuid, title: conv.name, messages }, R, summary, seen, seenConv, R.year);
      }
    }
    const pj = arc.find(/(^|\/)projects\.json$/)[0];
    const inYear = p => p && !p.is_starter_project && (!p.created_at || new Date(p.created_at).getFullYear() === R.year);
    if (pj) { try { const projects = arc.json(pj); if (Array.isArray(projects)) summary.projects += projects.filter(inYear).length; } catch {} }
    for (const f of arc.find(/(^|\/)projects\/[0-9a-f-]{20,}\.json$/)) { try { if (inYear(arc.json(f))) summary.projects++; } catch {} }
  },
};
