// AI Wrapped: web chat exports. Works out which service an export came from, then reads it
// into the same aggregate shape the agent scanners produce, plus a per-service summary.
//
//   claude.ai   Settings > Privacy > Export data            conversations.json with chat_messages[]
//   ChatGPT     Settings > Data controls > Export data      conversations.json or conversations-000.json... with a mapping tree
//   Grok        accounts.x.ai/data or grok.com settings     prod-grok-backend.json with conversations[].responses[]
//   DeepSeek    Settings > Data > Export all history        conversations.json with mapping + fragments, or chat_sessions/*.json
import path from 'node:path';
import { createRecorder } from '../lib/common.mjs';
import { openArchive } from './archive.mjs';
import claude from './claude-ai.mjs';
import chatgpt from './chatgpt.mjs';
import grok from './grok.mjs';
import deepseek from './deepseek.mjs';

export const SERVICES = [claude, chatgpt, grok, deepseek];
const byId = Object.fromEntries(SERVICES.map(s => [s.id, s]));

export function detect(arc) {
  for (const s of SERVICES) { try { if (s.detect(arc)) return s.id; } catch {} }
  return null;
}

// inputs: paths (zip, folder, or json). Exports from the same service are read together, so a
// conversation that appears in two of them (split zips, or a newer export of the same account) counts once.
export function scanChats(inputs, year, log = () => {}) {
  const byService = new Map();
  const errors = [];
  for (const input of inputs) {
    let arc;
    try { arc = openArchive(input); } catch (e) { errors.push(`${input}: ${e.message}`); continue; }
    const id = detect(arc);
    if (!id) { errors.push(`${path.basename(input)}: not an export AI Wrapped recognises (it reads claude.ai, ChatGPT, Grok and DeepSeek exports). Files in it: ${arc.names.slice(0, 8).join(', ')}`); continue; }
    (byService.get(id) || byService.set(id, []).get(id)).push(arc);
  }
  const results = [];
  for (const [id, arcs] of byService) {
    const svc = byId[id];
    const R = createRecorder(year);
    const summary = { service: id, label: svc.label, conversations: 0, messages: 0, artifacts: 0, attachments: 0, images: 0, webSearches: 0, projects: 0, longest: null, firstDay: null, lastDay: null };
    const seen = { conversations: 0, messages: 0, inYear: 0, years: {}, convKeys: null, msgKeys: null };
    const seenConv = new Set();
    for (const arc of arcs) {
      try { svc.read(arc, R, summary, seen, seenConv); }
      catch (e) { errors.push(`${path.basename(arc.path)}: ${e.message}`); }
    }
    const { agg, minuteMap } = R.result();
    const dayKeys = Object.keys(agg.days).sort();
    summary.firstDay = dayKeys[0] || null; summary.lastDay = dayKeys.at(-1) || null;
    if (!summary.conversations) {
      const yrs = Object.keys(seen.years).sort().reverse();
      if (!seen.conversations) errors.push(`${svc.label} export: no conversations in it.`);
      else if (!seen.inYear && yrs.length) errors.push(`${svc.label} export: ${seen.conversations.toLocaleString()} chats, but none from ${year}. It has chats from ${yrs.join(', ')}.`);
      else errors.push(`${svc.label} export: ${seen.conversations.toLocaleString()} chats and ${seen.messages.toLocaleString()} messages, but none read as your prompts. The format may have changed. Chat fields: ${(seen.convKeys || []).join(', ')}. Message fields: ${(seen.msgKeys || []).join(', ')}.`);
      continue;
    }
    log(`  ${svc.label}: ${summary.conversations.toLocaleString()} chats from ${year}`);
    results.push({ service: id, agg, minuteMap, summary });
  }
  return { results, errors };
}
