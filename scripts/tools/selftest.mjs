// AI Wrapped self-test: builds a fake home folder with small, made-up logs in each supported format,
// runs the real scanners over it, and checks the counts. Touches nothing outside a temp folder.
//   node scripts/tools/selftest.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { scanLocal } from '../lib/scan.mjs';
import { scanChats } from '../chats/index.mjs';
import { makeBundle, packMinutes, unpackMinutes, dedupeBundles } from '../lib/bundle.mjs';
import { computeData } from '../lib/stats.mjs';
import { mergeAgg, newAgg } from '../lib/common.mjs';
import { sqlite } from '../lib/sqlite.mjs';
import { hasZstd } from '../lib/zstd.mjs';

const YEAR = new Date().getFullYear();
const T0 = new Date(YEAR, 2, 3, 14, 0, 0).getTime(); // March 3, 2 PM local
const iso = m => new Date(T0 + m * 60000).toISOString();
const sec = m => (T0 + m * 60000) / 1000;
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aiw-selftest-'));
const put = (rel, data) => { const f = path.join(HOME, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); return f; };
const jsonl = rows => rows.map(r => JSON.stringify(r)).join('\n') + '\n';
let failures = 0;
const check = (name, got, want) => { const ok = got === want; if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${got}${ok ? '' : ` (expected ${want})`}`); };

// ---------- Claude Code ----------
put('.claude/projects/-Users-me-app/s1.jsonl', jsonl([
  { type: 'user', timestamp: iso(0), cwd: '/Users/me/app', uuid: 'u1', message: { role: 'user', content: 'please build a login page' } },
  { type: 'assistant', timestamp: iso(1), message: { id: 'm1', model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 1000, cache_creation_input_tokens: 50 }, content: [{ type: 'tool_use', name: 'Write', input: { file_path: '/Users/me/app/login.tsx', content: 'a\nb' } }] } },
  { type: 'assistant', timestamp: iso(1), message: { id: 'm1', model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 1000, cache_creation_input_tokens: 50 }, content: [{ type: 'text', text: "You're absolutely right" }] } },
]));
// ---------- Codex (one plain rollout, one forked subagent that copies its parent) ----------
const codexMain = jsonl([
  { timestamp: iso(0), type: 'session_meta', payload: { id: 'c1', cwd: '/Users/me/api', source: 'cli' } },
  { timestamp: iso(0), type: 'turn_context', payload: { model: 'gpt-5.6-sol' } },
  { timestamp: iso(1), ordinal: 1, type: 'event_msg', payload: { type: 'item_completed', turn_id: 't1', item: { type: 'UserMessage', content: [{ type: 'text', text: 'fix the failing test' }] } } },
  { timestamp: iso(2), ordinal: 2, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 500, cached_input_tokens: 400, output_tokens: 50, total_tokens: 550 }, last_token_usage: { input_tokens: 500, cached_input_tokens: 400, output_tokens: 50, total_tokens: 550 } } } },
  { timestamp: iso(2), ordinal: 3, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 500, cached_input_tokens: 400, output_tokens: 50, total_tokens: 550 }, last_token_usage: { input_tokens: 500, cached_input_tokens: 400, output_tokens: 50, total_tokens: 550 } } } },
  { timestamp: iso(3), ordinal: 4, type: 'event_msg', payload: { type: 'item_completed', item: { type: 'CommandExecution', command: ['git', 'commit', '-m', 'x'] } } },
]);
put(`.codex/sessions/${YEAR}/03/03/rollout-a.jsonl`, codexMain);
const codexSub = jsonl([
  { timestamp: iso(4), type: 'session_meta', payload: { id: 'c2', forked_from_id: 'c1', source: { subagent: {} }, subagent_history_start_ordinal: 5 } },
  ...codexMain.trim().split('\n').slice(1).map(JSON.parse),
  { timestamp: iso(5), ordinal: 5, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 700, cached_input_tokens: 400, output_tokens: 80, total_tokens: 780 }, last_token_usage: { input_tokens: 200, cached_input_tokens: 0, output_tokens: 30, total_tokens: 230 } } } },
]);
if (hasZstd) put(`.codex/sessions/${YEAR}/03/03/rollout-b.jsonl.zst`, zlib.zstdCompressSync(Buffer.from(codexSub)));
else put(`.codex/sessions/${YEAR}/03/03/rollout-b.jsonl`, codexSub);
// ---------- Grok Build ----------
const grokDir = `.grok/sessions/${encodeURIComponent('/Users/me/web')}/g1`;
put(`${grokDir}/summary.json`, JSON.stringify({ info: { id: 'g1', cwd: '/Users/me/web' }, current_model_id: 'grok-build' }));
put(`${grokDir}/updates.jsonl`, jsonl([
  { timestamp: sec(0), method: 'session/update', params: { sessionId: 'g1', _meta: { promptId: 'p1' }, update: { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'add dark ' } } } },
  { timestamp: sec(0), method: 'session/update', params: { sessionId: 'g1', _meta: { promptId: 'p1' }, update: { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'mode, thanks' } } } },
  { timestamp: sec(1), method: 'session/update', params: { sessionId: 'g1', update: { sessionUpdate: 'tool_call', title: 'edit_file', rawInput: { target_file: '/Users/me/web/app.css' }, _meta: { 'x.ai/tool': { name: 'edit', input: { path: '/Users/me/web/app.css' } } } } } },
  { timestamp: sec(2), method: 'session/update', params: { sessionId: 'g1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done.' } } } },
  { timestamp: sec(2), method: '_x.ai/session/update', params: { sessionId: 'g1', update: { sessionUpdate: 'turn_completed', prompt_id: 'p1', usage: { inputTokens: 3000, cachedReadTokens: 2000, cacheCreationTokens: 500, outputTokens: 200, reasoningTokens: 50, modelCalls: 2, modelUsage: { 'grok-build-0.1': { inputTokens: 3000, cachedReadTokens: 2000, cacheCreationTokens: 500, outputTokens: 200 } } } } } },
]));
// ---------- Pi ----------
put('.pi/agent/sessions/--Users-me-cli--/2026-03-03T14-00-00-000Z_p1.jsonl', jsonl([
  { type: 'session', version: 3, id: 'p1', timestamp: iso(0), cwd: '/Users/me/cli' },
  { type: 'message', id: 'e1', timestamp: iso(0), message: { role: 'user', content: [{ type: 'text', text: 'write a readme' }] } },
  { type: 'message', id: 'e2', timestamp: iso(1), message: { role: 'assistant', provider: 'anthropic', model: 'claude-sonnet-5-5', usage: { input: 20, output: 300, cacheRead: 100, cacheWrite: 0, cost: { total: 0.01 } }, content: [{ type: 'toolCall', name: 'write', arguments: { path: 'README.md', content: 'x' } }] } },
  { type: 'usage', id: 'e3', timestamp: iso(2), provider: 'anthropic', model: 'claude-haiku-5-5', usage: { input: 5, output: 5, cacheRead: 0, cacheWrite: 0 } },
]));
// ---------- Gemini CLI ----------
put('.gemini/tmp/web/.project_root', '/Users/me/web');
put('.gemini/tmp/web/chats/session-2026-03-03T14-00-abcd1234.jsonl', jsonl([
  { sessionId: 'gm1', projectHash: 'x', startTime: iso(0), kind: 'main' },
  { id: 'q1', timestamp: iso(0), type: 'user', content: [{ text: 'explain this error' }] },
  { id: 'a1', timestamp: iso(1), type: 'gemini', content: 'partial', model: 'gemini-3.5-pro', tokens: { input: 100, output: 10, cached: 0 } },
  { id: 'a1', timestamp: iso(1), type: 'gemini', content: 'final answer', model: 'gemini-3.5-pro', tokens: { input: 1000, output: 100, cached: 600, thoughts: 20 }, toolCalls: [{ name: 'run_shell_command', args: { command: 'npm test' } }] },
]));
// ---------- Qwen Code ----------
put('.qwen/projects/-users-me-ml/chats/q1.jsonl', jsonl([
  { uuid: 'x1', timestamp: iso(0), type: 'user', cwd: '/Users/me/ml', message: { role: 'user', parts: [{ text: 'train the model' }] } },
  { uuid: 'x2', timestamp: iso(1), type: 'assistant', model: 'qwen3.8-max', message: { role: 'model', parts: [{ text: 'ok' }, { functionCall: { name: 'read_file', args: { absolute_path: '/Users/me/ml/train.py' } } }] }, usageMetadata: { promptTokenCount: 800, candidatesTokenCount: 60, cachedContentTokenCount: 500, totalTokenCount: 860 } },
]));
// ---------- Copilot CLI ----------
put('.copilot/session-state/cp1/events.jsonl', jsonl([
  { type: 'session.start', id: 'e0', timestamp: iso(0), data: { sessionId: 'cp1', context: { cwd: '/Users/me/ops', model: 'gpt-5.5' } } },
  { type: 'user.message', id: 'e1', timestamp: iso(0), data: { content: 'deploy to staging' } },
  { type: 'assistant.message.delta', id: 'e2', timestamp: iso(1), data: { content: 'dep' } },
  { type: 'assistant.message', id: 'e3', timestamp: iso(1), data: { content: 'Deploying', model: 'gpt-5.5', toolRequests: [{ name: 'bash', arguments: '{"command":"git push"}' }] } },
  { type: 'session.usage_record', id: 'e4', timestamp: iso(1), data: { usage: { model: 'gpt-5.5', inputTokens: 900, outputTokens: 40, cacheReadTokens: 600, cacheWriteTokens: 100 } } },
]));
// ---------- Reasonix ----------
put(`.reasonix/stats/${YEAR}-03-03.jsonl`, jsonl([
  { ts: iso(1), model: 'deepseek/deepseek-v4-pro', prompt: 1000, completion: 50, cache_hit: 800, cache_miss: 200, cache_write: 0, requests: 1 },
  { ts: iso(2), turn: true },
]));
put('.reasonix/sessions/20260303-140000.000000000-deepseek-v4-pro.jsonl', jsonl([
  { role: 'user', content: 'refactor the parser', createdAt: T0 },
  { role: 'assistant', content: 'done', tool_calls: [{ name: 'edit_file', arguments: '{"path":"p.go"}' }], createdAt: T0 + 60000 },
]));
// ---------- Kilo CLI (OpenCode schema) ----------
let sqliteOk = false;
if (sqlite()) {
  const f = put('.local/share/kilo/kilo.db', '');
  fs.rmSync(f);
  const db = new (sqlite().DatabaseSync)(f);
  db.exec(`create table session (id text, project_id text, parent_id text, directory text, title text);
    create table message (id text, session_id text, time_created integer, time_updated integer, data text);
    create table part (id text, message_id text, session_id text, time_created integer, time_updated integer, data text);`);
  db.prepare('insert into session values (?,?,?,?,?)').run('k1', 'p', null, '/Users/me/kilo', 't');
  db.prepare('insert into message values (?,?,?,?,?)').run('m1', 'k1', T0, T0, JSON.stringify({ role: 'user', time: { created: T0 } }));
  db.prepare('insert into message values (?,?,?,?,?)').run('m2', 'k1', T0 + 60000, T0, JSON.stringify({ role: 'assistant', modelID: 'kimi-k3', providerID: 'moonshotai', tokens: { input: 100, output: 20, reasoning: 5, cache: { read: 400, write: 0 } }, cost: 0.002, time: { created: T0 + 60000 } }));
  db.prepare('insert into part values (?,?,?,?,?,?)').run('pt1', 'm1', 'k1', T0, T0, JSON.stringify({ type: 'text', text: 'summarize the repo' }));
  db.prepare('insert into part values (?,?,?,?,?,?)').run('pt2', 'm2', 'k1', T0 + 60000, T0, JSON.stringify({ type: 'tool', tool: 'read', state: { input: { filePath: '/Users/me/kilo/a.rs' } } }));
  db.close(); sqliteOk = true;
}

// ---------- Antigravity (desktop app and CLI share the SQLite + protobuf layout) ----------
// A minimal protobuf encoder: fields as [number, value], value = number (varint) | string | Buffer | nested array.
const vint = n => { const b = []; do { let x = n % 128; n = Math.floor(n / 128); if (n) x |= 128; b.push(x); } while (n); return Buffer.from(b); };
const enc = fields => Buffer.concat(fields.map(([f, v]) => {
  if (typeof v === 'number') return Buffer.concat([vint(f * 8), vint(v)]);
  const b = Array.isArray(v) ? enc(v) : Buffer.from(v);
  return Buffer.concat([vint(f * 8 + 2), vint(b.length), b]);
}));
const stamp = m => [[1, Math.floor((T0 + m * 60000) / 1000)], [2, 0]];
function agyDb(rel, { prompt, model, usage, tool }) {
  const f = put(rel, ''); fs.rmSync(f);
  const db = new (sqlite().DatabaseSync)(f);
  db.exec(`create table steps (idx integer, step_type integer, status integer, has_subtrajectory integer, metadata blob, error_details blob, permissions blob, task_details blob, render_info blob, step_payload blob, step_format integer);
    create table gen_metadata (idx integer, data blob, size integer);
    create table trajectory_metadata_blob (id text, data blob);`);
  db.prepare('insert into trajectory_metadata_blob values (?,?)').run('t', enc([[1, [[1, 'file:///Users/me/agy-app']]], [2, stamp(0)]]));
  const step = db.prepare('insert into steps (idx, step_type, metadata, step_payload) values (?,?,?,?)');
  step.run(0, 14, enc([[1, stamp(0)]]), enc([[1, 14], [5, [[1, stamp(0)]]], [19, [[3, [[1, `<USER_REQUEST>${prompt}</USER_REQUEST><ADDITIONAL_METADATA>cwd</ADDITIONAL_METADATA>`]]]]]]));
  step.run(1, 15, enc([[1, stamp(1)]]), enc([[1, 15], [5, [[1, stamp(1)]]], [20, [[1, 'Done.'], [7, [[1, 'c1'], [2, tool[0]], [3, JSON.stringify(tool[1])]]]]]]));
  const gen = db.prepare('insert into gen_metadata values (?,?,?)');
  const usageMsg = [[2, usage[0]], [3, usage[1]], [5, usage[2]], [9, 5], [11, 'resp-' + prompt.length]];
  gen.run(0, enc([[1, [[4, usageMsg], [19, model]]], [2, 1]]), 0);
  gen.run(1, enc([[1, [[4, []], [19, model]]], [2, 1]]), 0); // failed generation: no tokens, skipped
  db.close();
}
if (sqlite()) {
  agyDb('.gemini/antigravity/conversations/aaaaaaaa-1111-2222-3333-444444444444.db', { prompt: 'make the landing page', model: 'gemini-3-flash-a', usage: [100, 40, 900], tool: ['write_to_file', { TargetFile: '/Users/me/agy-app/index.html', CodeContent: 'x' }] });
  agyDb('.gemini/antigravity-cli/conversations/bbbbbbbb-1111-2222-3333-444444444444.db', { prompt: 'run the tests', model: 'gemini-3.5-pro', usage: [50, 20, 300], tool: ['run_command', { CommandLine: 'git commit -m done', Cwd: '/Users/me/agy-app' }] });
  put('.gemini/antigravity-cli/implicit/cccccccc-0000-0000-0000-000000000000.pb', Buffer.from([1, 2, 3])); // encrypted noise, ignored
}

// ---------- run the agent scan ----------
const scan = await scanLocal({ year: YEAR, home: HOME, env: {}, log: () => {} });
const src = scan.agg.sources;
const tok = id => src[id]?.tokens || 0;
check('Claude Code prompts', src['claude-code']?.prompts, 1);
check('Claude Code tokens (streamed copy counted once)', tok('claude-code'), 1160);
check('Claude Code receipts: absolutely right', scan.agg.absolutelyRight, 1);
check('Codex prompts (subagent copy skipped)', src.codex?.prompts, 1);
check('Codex tokens (duplicate event and inherited history skipped)', tok('codex'), 550 + 230);
check('git commits (Codex + Antigravity CLI)', scan.agg.gitCommits, sqlite() ? 2 : 1);
check('Grok Build prompt (two chunks, one prompt)', src.grok?.prompts, 1);
check('Grok Build tokens', tok('grok'), 3200);
check('Pi tokens (message + off-transcript usage)', tok('pi'), 420 + 10);
check('Gemini CLI tokens (last copy of a rewritten message)', tok('gemini'), 400 + 120 + 600);
check('Gemini CLI prompts', src.gemini?.prompts, 1);
check('Qwen Code tokens', tok('qwen'), 300 + 60 + 500);
check('Copilot CLI tokens (deltas skipped)', tok('copilot'), 200 + 40 + 600 + 100);
check('Copilot CLI git push', scan.agg.gitPushes, 1);
check('Reasonix tokens from stats', tok('reasonix'), 200 + 50 + 800);
check('Reasonix prompts from transcript', src.reasonix?.prompts, 1);
if (sqliteOk) {
  check('Kilo prompts', src.kilo?.prompts, 1); check('Kilo tokens', tok('kilo'), 100 + 25 + 400);
  check('Antigravity app prompts (envelope stripped)', src.antigravity?.prompts, 1);
  check('Antigravity app tokens (failed generation skipped)', tok('antigravity'), 100 + 40 + 900);
  check('Antigravity CLI tokens', tok('antigravity-cli'), 50 + 20 + 300);
  check('Antigravity first prompt text', [scan.agg.firstPrompt?.text].find(t => /landing|tests/.test(t)) ? 'clean' : scan.agg.firstPrompt?.text, 'clean');
}
else console.log('skip Kilo (no node:sqlite in this Node)');

// ---------- chat exports ----------
put('exports/chatgpt/conversations-000.json', JSON.stringify([{ id: 'cg1', title: 'Trip plan', create_time: sec(0), current_node: 'n3', mapping: {
  n0: { id: 'n0', parent: null, children: ['n1'], message: null },
  n1: { id: 'n1', parent: 'n0', children: ['n2', 'n2b'], message: { id: 'n1', author: { role: 'user' }, create_time: sec(0), content: { content_type: 'text', parts: ['plan a trip please'] } } },
  n2b: { id: 'n2b', parent: 'n1', children: [], message: { id: 'n2b', author: { role: 'assistant' }, create_time: sec(1), content: { content_type: 'text', parts: ['old branch'] }, metadata: { model_slug: 'gpt-5.5' } } },
  n2: { id: 'n2', parent: 'n1', children: ['n3'], message: { id: 'n2', author: { role: 'assistant' }, create_time: sec(1), content: { content_type: 'text', parts: ['Here is a plan'] }, metadata: { model_slug: 'gpt-5.6-sol' } } },
  n3: { id: 'n3', parent: 'n2', children: [], message: { id: 'n3', author: { role: 'user' }, create_time: sec(2), content: { content_type: 'text', parts: ['thanks!'] } } },
} }]));
put('exports/grok/ttl/30d/export_data/u1/prod-grok-backend.json', JSON.stringify({ conversations: [{ conversation: { id: 'gk1', title: 'Physics', leaf_response_id: 'r2' }, responses: [
  { response: { _id: 'r1', sender: 'human', message: 'why is the sky blue?', create_time: { $date: { $numberLong: String(T0) } } } },
  { response: { _id: 'r2', parent_response_id: 'r1', sender: 'assistant', message: 'Rayleigh scattering.', model: 'grok-4.6', create_time: { $date: new Date(T0 + 30000).toISOString() } } },
] }] }));
put('exports/deepseek/conversations.json', JSON.stringify([{ id: 'ds1', title: 'Math', inserted_at: iso(0), mapping: {
  root: { id: 'root', parent: null, children: ['1'], message: null },
  1: { id: '1', parent: 'root', children: ['2'], message: { model: 'deepseek-chat', inserted_at: iso(0), fragments: [{ type: 'REQUEST', content: 'prove it' }] } },
  2: { id: '2', parent: '1', children: [], message: { model: 'deepseek-chat', inserted_at: iso(1), fragments: [{ type: 'THINK', content: '...' }, { type: 'RESPONSE', content: 'Proof: ...' }] } },
} }]));
put('exports/claude/conversations.json', JSON.stringify([{ uuid: 'cl1', name: 'Essay', created_at: iso(0), chat_messages: [
  { uuid: 'a', sender: 'human', text: 'edit my essay', created_at: iso(0) },
  { uuid: 'b', sender: 'assistant', text: 'Sure', created_at: iso(1), content: [{ type: 'text', text: 'Sure' }, { type: 'tool_use', name: 'artifacts', input: { command: 'create' } }] },
] }]));
const chats = scanChats(['chatgpt', 'grok', 'deepseek', 'claude'].map(d => path.join(HOME, 'exports', d)), YEAR);
const by = Object.fromEntries(chats.results.map(r => [r.service, r]));
check('chat export errors', chats.errors.length, 0);
check('ChatGPT prompts (active branch only)', by.chatgpt?.agg.prompts, 2);
check('ChatGPT top model is the active branch one', Object.keys(by.chatgpt?.agg.models || {}).join(), 'chatgpt|gpt-5.6-sol');
check('Grok chats', by['grok-web']?.summary.conversations, 1);
check('DeepSeek prompts', by['deepseek-web']?.agg.prompts, 1);
check('Claude app artifacts', by['claude-ai']?.summary.artifacts, 1);

// ---------- bundles: round trip and duplicate machines ----------
const map = new Uint8Array(367 * 1440); map[5] = 1; map[1440 * 100] = 1;
const back = unpackMinutes(packMinutes(map));
check('minute map round trip', back[5] + back[1440 * 100] + back[6], 2);
const b1 = makeBundle({ year: YEAR, machine: { id: 'm1', name: 'mac', platform: 'macOS' }, scan });
const b2 = JSON.parse(JSON.stringify({ ...b1, machine: { id: 'm2', name: 'copy', platform: 'Linux' } }));
const d = dedupeBundles([b1, b2]);
check('same logs on two machines: the copy is skipped', d.keep.length, 1);

// ---------- the stats layer runs on all of it ----------
const A = mergeAgg(newAgg(), scan.agg);
for (const r of chats.results) mergeAgg(A, r.agg);
const data = computeData({ A, minuteMap: scan.minuteMap, year: YEAR, name: 'Test', chats: chats.results.map(r => r.summary) });
check('agents + chat apps in the lineup', data.agents.length, Object.keys(A.sources).length);
check('value is a number', Number.isFinite(data.value.usd), true);

fs.rmSync(HOME, { recursive: true, force: true });
console.log(failures ? `\n${failures} check(s) failed.` : '\nAll checks passed.');
process.exit(failures ? 1 : 0);
