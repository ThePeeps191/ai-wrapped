// Rebuilds scripts/lib/prices.json from a models.dev api.json (a URL or a local file such as
// ~/.cache/opencode/models.json). Run by maintainers, not at Wrapped time:
//   node scripts/tools/build-prices.mjs [https://models.dev/api.json | path]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pricesFromModelsDev } from '../lib/pricing.mjs';
const src = process.argv[2] || path.join(os.homedir(), '.cache', 'opencode', 'models.json');
const db = /^https?:/.test(src) ? await (await fetch(src)).json() : JSON.parse(fs.readFileSync(src, 'utf8'));
const models = pricesFromModelsDev(db);
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'prices.json');
fs.writeFileSync(out, JSON.stringify({ source: 'models.dev', builtAt: new Date().toISOString().slice(0, 10), unit: 'USD per 1M tokens: [input, output, cacheRead, cacheWrite]', models }, null, 0).replace(/\],"/g, '],\n"'));
console.log(`wrote ${Object.keys(models).length} models to ${out}`);
