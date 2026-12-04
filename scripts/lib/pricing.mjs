// AI Wrapped: model names and list prices. Prices are USD per million tokens:
// [input, output, cache read, cache write]. The table is a snapshot of first-party provider prices
// from models.dev (prices.json, rebuilt by scripts/tools/build-prices.mjs). If OpenCode's local
// copy of models.dev is newer (~/.cache/opencode/models.json), it fills in models the snapshot lacks.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// First-party providers win; resellers only fill gaps.
export const PROVIDER_ORDER = ['anthropic', 'openai', 'xai', 'google', 'deepseek', 'moonshotai', 'minimax', 'alibaba', 'zhipuai', 'zai',
  'xiaomi', 'mistral', 'meta', 'cohere', 'google-vertex', 'openrouter', 'opencode-go', 'opencode'];

// Turns a models.dev api.json object into { modelId: [in, out, cacheRead, cacheWrite] }.
export function pricesFromModelsDev(db) {
  const out = {};
  const providers = [...PROVIDER_ORDER.filter(p => db[p]), ...Object.keys(db).filter(p => !PROVIDER_ORDER.includes(p))];
  for (const p of providers) {
    const first = PROVIDER_ORDER.includes(p);
    for (const [rawId, m] of Object.entries(db[p]?.models || {})) {
      const c = m?.cost;
      if (!c || !(c.input > 0 || c.output > 0)) continue;
      const id = normId(rawId);
      if (out[id]) continue;
      if (!first && !/^(openrouter|opencode)/.test(p)) continue; // skip long tail of resellers
      out[id] = [c.input || 0, c.output || 0, c.cache_read ?? (c.input || 0) * 0.1, c.cache_write ?? c.input ?? 0].map(x => Math.round(x * 1e4) / 1e4);
    }
  }
  return out;
}

export function normId(id) {
  return String(id || '').toLowerCase().trim()
    .replace(/^\[[^\]]+\]\s*/, '')          // "[pi] model"
    .replace(/^.*\//, '')                   // "provider/model"
    .replace(/@.*$/, '')                    // "model@default"
    .replace(/\[.*\]$/, '')                 // "model[1m]"
    .replace(/:(free|beta|thinking|exacto)$/, '');
}

let TABLE = null;
function table() {
  if (TABLE) return TABLE;
  TABLE = {};
  try { Object.assign(TABLE, JSON.parse(fs.readFileSync(path.join(HERE, 'prices.json'), 'utf8')).models); } catch {}
  try {
    const f = path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'opencode', 'models.json');
    const live = pricesFromModelsDev(JSON.parse(fs.readFileSync(f, 'utf8')));
    for (const [k, v] of Object.entries(live)) if (!TABLE[k]) TABLE[k] = v;
  } catch {}
  return TABLE;
}

// Older Claude prices for ids the snapshot no longer lists.
function claudeFallback(family, v) {
  switch (family) {
    case 'fable': case 'mythos': return v >= 5.2 ? [8, 40, 0.2, 10] : [10, 50, 1, 12.5];
    case 'opus': return v >= 5.5 ? [4, 20, 0.2, 5] : v >= 4.5 ? [5, 25, 0.5, 6.25] : [15, 75, 1.5, 18.75];
    case 'sonnet': return v >= 5 ? [2, 10, 0.2, 2.5] : [3, 15, 0.3, 3.75];
    case 'haiku': return v >= 5.5 ? [0.1, 0.5, 0.01, 0.125] : v >= 4.5 ? [1, 5, 0.1, 1.25] : v >= 3.5 ? [0.8, 4, 0.08, 1] : [0.25, 1.25, 0.03, 0.3];
    default: return null;
  }
}

// Returns [in, out, cacheRead, cacheWrite] or null when the model is unknown.
export function priceFor(modelId) {
  const T = table();
  let id = normId(modelId);
  if (!id || id === 'unknown' || id === '<synthetic>') return null;
  const tries = [id, id.replace(/-(free|preview|latest|exp)$/, ''), id.replace(/-\d{8}$/, ''), id.replace(/-\d{4}-\d{2}-\d{2}$/, ''), id.replace(/-(build|fast|highspeed|thinking|reasoning|non-reasoning)$/, '')];
  // Progressively drop trailing parts: "gpt-5.6-sol-high" -> "gpt-5.6-sol" -> "gpt-5.6".
  let cut = id; while (cut.includes('-')) { cut = cut.slice(0, cut.lastIndexOf('-')); tries.push(cut); }
  for (const t of tries) if (T[t]) return T[t];
  // "grok-build" -> "grok-build-0.1": the shortest listed id that extends this one.
  const ext = Object.keys(T).filter(k => k.startsWith(id + '-')).sort((a, b) => a.length - b.length)[0];
  if (ext) return T[ext];
  const pm = prettyModel(modelId);
  return claudeFallback(pm.family, pm.ver);
}

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const BRANDS = { gpt: 'GPT', glm: 'GLM', o: 'o', deepseek: 'DeepSeek', minimax: 'MiniMax', qwen: 'Qwen', kimi: 'Kimi', grok: 'Grok', gemini: 'Gemini', mimo: 'MiMo', llama: 'Llama', mistral: 'Mistral', codestral: 'Codestral', devstral: 'Devstral', gemma: 'Gemma', claude: 'Claude' };

// "claude-opus-5-5-20261001" -> Opus 5.5; "gpt-5.6-sol" -> GPT-5.6 Sol; "deepseek-v4-flash" -> DeepSeek V4 Flash.
export function prettyModel(rawId) {
  const raw = String(rawId || 'unknown');
  const s = normId(raw).replace(/^claude-/, '').replace(/-\d{8}$/, '');
  let m = s.match(/^(opus|sonnet|haiku|fable|mythos)-(\d+)(?:[-.](\d{1,2}))?(?:-|$)/);
  if (m) return { family: m[1], vendor: 'anthropic', ver: Number(m[2] + '.' + (m[3] || 0)), name: `${cap(m[1])} ${m[2]}${m[3] ? '.' + m[3] : ''}` };
  m = s.match(/^(\d+)(?:-(\d))?-(opus|sonnet|haiku)/);
  if (m) return { family: m[3], vendor: 'anthropic', ver: Number(m[1] + '.' + (m[2] || 0)), name: `${cap(m[3])} ${m[1]}${m[2] ? '.' + m[2] : ''}` };
  const parts = s.split(/[-_ ]+/).filter(Boolean).filter(p => !/^(free|latest|preview|exp|\d{8}|\d{4})$/.test(p));
  if (!parts.length) return { family: 'other', vendor: 'other', ver: 0, name: raw };
  const head = parts[0];
  const vendor = /^gpt|^o\d|^codex/.test(head) ? 'openai' : /^grok/.test(head) ? 'xai' : /^gemini|^gemma/.test(head) ? 'google' : /^deepseek/.test(head) ? 'deepseek'
    : /^qwen/.test(head) ? 'alibaba' : /^kimi|^k\d/.test(head) ? 'moonshot' : /^minimax/.test(head) ? 'minimax' : /^glm/.test(head) ? 'zhipu' : /^mimo/.test(head) ? 'xiaomi'
    : /^(mistral|codestral|devstral|magistral)/.test(head) ? 'mistral' : 'other';
  let name;
  if (head === 'gpt' && parts[1]) name = `GPT-${parts[1]}${parts.slice(2).map(p => ' ' + cap(p)).join('')}`;
  else name = parts.map((p, i) => {
    if (i === 0) { const b = Object.keys(BRANDS).find(k => p.startsWith(k)); return b ? BRANDS[b] + p.slice(b.length).toUpperCase() : cap(p); }
    return /^v\d/.test(p) ? p.toUpperCase() : /^\d/.test(p) ? p : cap(p);
  }).join(' ');
  return { family: head.replace(/[\d.]+$/, '') || head, vendor, ver: 0, name };
}

export function costOf(usage, price) {
  if (!price) return 0;
  const [pi, po, pr, pw] = price;
  return ((usage.input || 0) * pi + (usage.output || 0) * po + (usage.cacheRead || 0) * pr + (usage.cacheWrite || 0) * (pw || pi * 1.25)) / 1e6;
}
