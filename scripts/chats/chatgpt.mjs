// ChatGPT export (Settings > Data controls > Export data). conversations.json, or conversations-000.json,
// -001... for big accounts. Each conversation keeps a tree in `mapping`; the branch the person last saw
// is current_node followed up through parent. Regenerated or edited branches are left out.
//   node.message: { id, author: { role, name }, create_time (unix s), content: { content_type, parts[] }, recipient, metadata: { model_slug, ... } }
import { emitConversation } from './emit.mjs';

function partsText(c) {
  if (!c) return '';
  if (Array.isArray(c.parts)) return c.parts.filter(p => typeof p === 'string').join('\n');
  if (typeof c.text === 'string') return c.text;
  return '';
}

export default {
  id: 'chatgpt', label: 'ChatGPT',
  detect(arc) {
    const f = arc.find(/(^|\/)conversations(-\d+)?\.json$/)[0];
    if (!f) return false;
    const head = arc.read(f).subarray(0, 20000).toString('utf8');
    return /"mapping"/.test(head) && /"author"|"current_node"|"create_time"/.test(head) && !/"fragments"/.test(head);
  },
  read(arc, R, summary, seen, seenConv) {
    for (const f of arc.find(/(^|\/)conversations(-\d+)?\.json$/)) {
      const data = arc.json(f);
      const list = Array.isArray(data) ? data : Array.isArray(data?.conversations) ? data.conversations : [];
      for (const conv of list) {
        if (!conv?.mapping) continue;
        seen.convKeys ||= Object.keys(conv).slice(0, 12);
        const map = conv.mapping;
        // Walk the active branch from current_node to the root; fall back to every node.
        let chain = [];
        let id = conv.current_node;
        const guard = new Set();
        while (id && map[id] && !guard.has(id)) { guard.add(id); chain.push(map[id]); id = map[id].parent; }
        if (!chain.length) chain = Object.values(map);
        chain.reverse();
        const messages = [];
        for (const node of chain) {
          const m = node?.message;
          if (!m || !m.author) continue;
          seen.msgKeys ||= Object.keys(m).slice(0, 12);
          const md = m.metadata || {};
          if (md.is_visually_hidden_from_conversation || m.weight === 0) continue;
          const role = m.author.role;
          const ct = m.content?.content_type;
          const ts = Math.round((m.create_time || conv.create_time || 0) * 1000);
          if (role === 'user') {
            if (ct === 'user_editable_context') continue;
            const images = (m.content?.parts || []).filter(p => p && typeof p === 'object' && /image/.test(p.content_type || '')).length;
            messages.push({ id: m.id, ts, role: 'user', text: partsText(m.content).trim(), attachments: (md.attachments || []).length, images });
          } else if (role === 'assistant') {
            const toolCall = m.recipient && m.recipient !== 'all';
            if (toolCall) { messages.push({ id: m.id, ts, role: 'other', tools: [String(m.recipient).split('.')[0] === 'web' ? 'WebSearch' : String(m.recipient)], searches: /^(web|browser)/.test(m.recipient) ? 1 : 0 }); continue; }
            if (ct === 'thoughts' || ct === 'reasoning_recap' || ct === 'code') { messages.push({ id: m.id, ts, role: 'other' }); continue; }
            messages.push({ id: m.id, ts, role: 'assistant', text: partsText(m.content).trim(), model: md.model_slug || conv.default_model_slug || null });
          } else if (role === 'tool') {
            const n = String(m.author.name || '');
            const img = /dalle|image_gen|t2uay3k/i.test(n);
            messages.push({ id: m.id, ts, role: 'other', artifacts: img ? 1 : 0, images: img ? 1 : 0 });
          }
        }
        emitConversation('chatgpt', 'ChatGPT', { id: conv.conversation_id || conv.id, title: conv.title, messages }, R, summary, seen, seenConv, R.year);
      }
    }
    const gizmos = new Set();
    for (const f of arc.find(/(^|\/)conversations(-\d+)?\.json$/)) { try { for (const c of arc.json(f) || []) if (c?.gizmo_id && /^g-p-/.test(c.gizmo_id)) gizmos.add(c.gizmo_id); } catch {} }
    summary.projects += gizmos.size;
  },
};
