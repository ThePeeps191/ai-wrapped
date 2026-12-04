// Grok export (accounts.x.ai/data, or grok.com settings): prod-grok-backend.json holds
// { conversations: [{ conversation: { id, title, create_time, leaf_response_id }, responses: [{ response: {
//   _id, parent_response_id, sender: human|assistant, message, create_time, model, web_search_results, file_attachments } }] }] }.
// Times are Mongo extended JSON ({$date: {$numberLong}}), ISO strings, or epoch numbers.
import { toMs } from '../lib/common.mjs';
import { emitConversation } from './emit.mjs';

const time = v => toMs(v?.$date?.$numberLong ?? v?.$date ?? v);

export default {
  id: 'grok-web', label: 'Grok',
  detect(arc) {
    if (arc.find(/prod-grok-backend\.json$/).length) return true;
    const f = arc.find(/\.json$/)[0];
    return !!f && /"responses"\s*:/.test(arc.read(f).subarray(0, 20000).toString('utf8')) && /"conversation"\s*:/.test(arc.read(f).subarray(0, 20000).toString('utf8'));
  },
  read(arc, R, summary, seen, seenConv) {
    const files = arc.find(/prod-grok-backend\.json$/);
    for (const f of files.length ? files : arc.find(/\.json$/)) {
      const data = arc.json(f);
      const list = Array.isArray(data?.conversations) ? data.conversations : Array.isArray(data) ? data : [];
      for (const item of list) {
        const conv = item?.conversation || item;
        const responses = (item?.responses || []).map(r => r?.response || r).filter(Boolean);
        if (!conv || !responses.length) { if (conv) seen.conversations++; continue; }
        seen.convKeys ||= Object.keys(conv).slice(0, 12);
        seen.msgKeys ||= Object.keys(responses[0]).slice(0, 12);
        // Active branch from leaf_response_id up through parent_response_id, else everything.
        const byId = new Map(responses.map(r => [r._id || r.id, r]));
        let chain = [];
        let id = conv.leaf_response_id;
        const guard = new Set();
        while (id && byId.has(id) && !guard.has(id)) { guard.add(id); chain.push(byId.get(id)); id = byId.get(id).parent_response_id; }
        chain = chain.length ? chain.reverse() : responses;
        const messages = chain.map((r, i) => {
          const sender = String(r.sender || '').toLowerCase();
          return {
            id: r._id || r.id || i, ts: time(r.create_time) || time(conv.create_time),
            role: sender === 'human' || sender === 'user' ? 'user' : sender ? 'assistant' : 'other',
            text: String(r.message || '').trim(), model: r.model || null,
            searches: Array.isArray(r.web_search_results) && r.web_search_results.length ? 1 : 0,
            attachments: (r.file_attachments || []).length,
            images: (r.generated_image_urls || r.image_attachments || []).length || 0,
          };
        });
        emitConversation('grok-web', 'Grok', { id: conv.id, title: conv.title, messages }, R, summary, seen, seenConv, R.year);
      }
      if (Array.isArray(data?.projects)) summary.projects += data.projects.length;
    }
  },
};
