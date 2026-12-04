// DeepSeek chat export (chat.deepseek.com Settings > Data > Export). Two layouts seen:
//   conversations.json: [{ id, title, inserted_at, mapping: { <id>: { parent, children, message: { model, inserted_at,
//     fragments: [{ type: REQUEST|RESPONSE|THINK|SEARCH|TOOL_SEARCH|FILE, content }] } } } }]
//   v3: chat_sessions/<id>.json: { id, title, current_message_id, messages: [{ id, parent_id, role: USER|ASSISTANT, inserted_at, fragments }] }
// There is no author field in the first layout: REQUEST fragments are the person, RESPONSE is DeepSeek.
import { toMs } from '../lib/common.mjs';
import { emitConversation } from './emit.mjs';

function fromFragments(id, ts, frags, model, roleHint) {
  const out = [];
  const req = frags.filter(f => /^REQUEST$/i.test(f.type)).map(f => f.content).join('\n');
  const res = frags.filter(f => /^RESPONSE$/i.test(f.type)).map(f => f.content).join('\n');
  const searches = frags.filter(f => /SEARCH/i.test(f.type)).length;
  const files = frags.filter(f => /^FILE$/i.test(f.type)).reduce((a, f) => a + (f.files?.length || 1), 0);
  const role = roleHint || (req ? 'user' : res ? 'assistant' : null);
  if (role === 'user') out.push({ id, ts, role: 'user', text: (req || res).trim(), attachments: files });
  else if (role === 'assistant') out.push({ id, ts, role: 'assistant', text: (res || req).trim(), model, searches });
  return out;
}

// Picks one branch: from the newest leaf up to the root.
function branch(nodes, idOf, parentOf, tsOf, leaf) {
  const byId = new Map(nodes.map(n => [idOf(n), n]));
  let start = leaf && byId.get(leaf);
  if (!start) {
    const parents = new Set(nodes.map(parentOf).filter(Boolean));
    start = nodes.filter(n => !parents.has(idOf(n))).sort((a, b) => tsOf(b) - tsOf(a))[0];
  }
  const chain = []; const guard = new Set();
  for (let n = start; n && !guard.has(idOf(n)); n = byId.get(parentOf(n))) { guard.add(idOf(n)); chain.push(n); }
  return chain.reverse();
}

export default {
  id: 'deepseek-web', label: 'DeepSeek',
  detect(arc) {
    if (arc.find(/(^|\/)chat_sessions\/[^/]+\.json$/).length) return true;
    const f = arc.find(/(^|\/)conversations\.json$/)[0];
    return !!f && /"fragments"/.test(arc.read(f).subarray(0, 50000).toString('utf8'));
  },
  read(arc, R, summary, seen, seenConv) {
    for (const f of arc.find(/(^|\/)conversations\.json$/)) {
      const list = arc.json(f);
      for (const conv of Array.isArray(list) ? list : []) {
        if (!conv?.mapping) continue;
        seen.convKeys ||= Object.keys(conv).slice(0, 12);
        const nodes = Object.values(conv.mapping).filter(n => n?.message);
        if (nodes[0]) seen.msgKeys ||= Object.keys(nodes[0].message).slice(0, 12);
        const chain = branch(nodes, n => n.id, n => n.parent, n => toMs(n.message.inserted_at));
        const messages = chain.flatMap(n => fromFragments(n.id, toMs(n.message.inserted_at) || toMs(conv.inserted_at), n.message.fragments || [], n.message.model));
        emitConversation('deepseek-web', 'DeepSeek', { id: conv.id, title: conv.title, messages }, R, summary, seen, seenConv, R.year);
      }
    }
    for (const f of arc.find(/(^|\/)chat_sessions\/[^/]+\.json$/)) {
      const s = arc.json(f);
      if (!s || !Array.isArray(s.messages)) continue;
      seen.convKeys ||= Object.keys(s).slice(0, 12);
      if (s.messages[0]) seen.msgKeys ||= Object.keys(s.messages[0]).slice(0, 12);
      const chain = branch(s.messages, m => m.id, m => m.parent_id, m => toMs(m.inserted_at), s.current_message_id);
      const messages = chain.flatMap(m => fromFragments(m.id, toMs(m.inserted_at), m.fragments || [], m.model, /user/i.test(m.role) ? 'user' : /assistant/i.test(m.role) ? 'assistant' : null));
      emitConversation('deepseek-web', 'DeepSeek', { id: s.id, title: s.title, messages }, R, summary, seen, seenConv, R.year);
    }
  },
};
