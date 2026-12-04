// AI Wrapped: the shared recorder every source feeds, plus the scoring rules (genres, receipts, words).
// Each agent parser or chat-export reader turns its own log format into calls on a session object,
// so every source is counted the same way.
import path from 'node:path';
import crypto from 'node:crypto';

// A short, stable key for a session, so the same log on two machines can be spotted without sharing its id.
export const sessionKey = (source, id) => crypto.createHash('sha1').update(source + ':' + id).digest('base64url').slice(0, 12);

export const GAP_CAP_MS = 10 * 60 * 1000; // idle gaps longer than this do not count as active time

// Use-case "genres", scored from the first prompts of each session or chat.
export const CATEGORIES = [
  ['Building apps & sites', /\b(build|app|website|site|landing page|component|frontend|front-end|react|next\.?js|ui|page|feature|implement|dashboard|game|prototype|mvp|extension)\b/g],
  ['Fixing bugs', /\b(bug|bugs|error|errors|fix|fixing|broken|crash|crashing|failing|fails|doesn'?t work|not working|issue|traceback|exception|stack trace|debug)\b/g],
  ['Automation & agents', /\b(automate|automation|workflow|n8n|zapier|make\.com|agent|agents|cron|schedule|scheduled|webhook|integration|mcp|pipeline|bot|scrape|scraper)\b/g],
  ['Writing & content', /\b(write|writing|rewrite|script|post|linkedin|email|copy|blog|article|caption|newsletter|youtube|outline|tweet|thread|hook|title|description|proposal|essay)\b/g],
  ['Data & analysis', /\b(data|analy[sz]e|analysis|csv|spreadsheet|sheet|excel|chart|report|metrics|sql|database|numbers|stats|dashboard|forecast)\b/g],
  ['Research & learning', /\b(research|explain|what is|how does|how do|learn|compare|summari[sz]e|understand|teach|why does|find out|paper|proof|theorem)\b/g],
  ['Design & media', /\b(design|logo|thumbnail|image|images|video|animation|animate|color|font|style|brand|branding|figma|render|edit|photo|music)\b/g],
  ['DevOps & setup', /\b(deploy|deployment|install|setup|set up|config|configure|server|docker|git|github|vercel|netlify|env|ssh|vps|aws|domain|dns|ci)\b/g],
  ['Refactoring & cleanup', /\b(refactor|clean ?up|organi[sz]e|rename|simplify|restructure|reorgani[sz]e|migrate|migration|tidy)\b/g],
  ['Testing & review', /\b(test|tests|testing|review|audit|verify|check|qa|lint|coverage)\b/g],
];

export function categorize(text) {
  if (!text) return 'Everything else';
  const t = text.toLowerCase();
  let cat = null, best = 0;
  for (const [name, re] of CATEGORIES) { const m = t.match(re); if (m && m.length > best) { best = m.length; cat = name; } }
  return cat || 'Everything else';
}

export const pad = n => (n < 10 ? '0' + n : '' + n);
export const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };

export function wordCount(s) {
  let n = 0, inWord = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const ws = c === 32 || c === 10 || c === 9 || c === 13;
    if (!ws && !inWord) { n++; inWord = true; } else if (ws) inWord = false;
  }
  return n;
}

// Timestamps arrive as ISO strings, epoch seconds, or epoch milliseconds depending on the tool.
export function toMs(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return v < 1e11 ? Math.round(v * 1000) : Math.round(v);
  if (typeof v === 'string' && /^\d+(\.\d+)?$/.test(v)) return toMs(Number(v));
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : 0;
}

export const LANGS = {
  ts: 'TypeScript', tsx: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript', js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  py: 'Python', ipynb: 'Python', rb: 'Ruby', go: 'Go', rs: 'Rust', java: 'Java', kt: 'Kotlin', swift: 'Swift',
  c: 'C', h: 'C', cpp: 'C++', cc: 'C++', hpp: 'C++', cs: 'C#', php: 'PHP', scala: 'Scala', dart: 'Dart',
  lua: 'Lua', r: 'R', jl: 'Julia', ex: 'Elixir', exs: 'Elixir', sol: 'Solidity', zig: 'Zig', vue: 'Vue', svelte: 'Svelte',
  html: 'HTML', htm: 'HTML', css: 'CSS', scss: 'CSS', sass: 'CSS', less: 'CSS', tex: 'LaTeX', lean: 'Lean',
  md: 'Markdown', mdx: 'Markdown', txt: 'Plain text', rst: 'Plain text',
  json: 'JSON', jsonl: 'JSON', yaml: 'YAML', yml: 'YAML', toml: 'TOML', xml: 'XML', csv: 'CSV', tsv: 'CSV',
  sql: 'SQL', sh: 'Shell', bash: 'Shell', zsh: 'Shell', ps1: 'PowerShell', bat: 'Shell', dockerfile: 'Docker',
  svg: 'SVG', tf: 'Terraform', prisma: 'Prisma', graphql: 'GraphQL', gql: 'GraphQL', gd: 'GDScript',
};
export function langOf(file) {
  const base = String(file).split(/[\\/]/).pop().toLowerCase();
  const ext = base === 'dockerfile' ? 'dockerfile' : base.includes('.') ? base.split('.').pop() : '';
  return LANGS[ext] || null;
}

// Every agent names its tools differently. Map them onto one vocabulary so the toolbox and
// personality slides compare like with like. Unknown tools keep their own name.
const TOOL_RULES = [
  ['Read', /^(read|read_?file|readfile|view|view_?file|cat|open_?file|read_many_files|read_text_file|inspect_image|image_?view|notebookread)$/],
  ['Edit', /^(edit|edit_?file|multi_?edit|str_replace(_editor|_based_edit_tool)?|replace|search_replace|apply_?patch|patch|file_?change|update_file|modify_file)$/],
  ['Write', /^(write|write_?file|create|create_?file|new_file|write_to_file)$/],
  ['NotebookEdit', /^notebook_?edit$/],
  ['Bash', /^(bash|shell|sh|exec|exec_command|local_shell|unified_exec|run_shell_command|run_command|execute(_command)?|terminal|command(_?execution)?|powershell|run_terminal_cmd|process)$/],
  ['Grep', /^(grep|rg|ripgrep|search_file_content|search_files|code_?search|grep_search|find_in_files)$/],
  ['Glob', /^(glob|find|find_files|ls|list|list_?dir(ectory)?|list_files|file_search)$/],
  ['WebFetch', /^(web_?fetch|fetch|fetch_url|open_page|browse|browser|url_?fetch|read_url)$/],
  ['WebSearch', /^(web_?search|google_web_search|search_web|internet_search|web\.search)$/],
  ['Task', /^(task|agent|sub_?agent|subagent_fork|spawn_agent|delegate(_to_agent)?|dispatch_agent|launch_agent|new_task)$/],
  ['Skill', /^(skill|skill_load|load_skill|use_skill)$/],
  ['TodoWrite', /^(todo_?write|todo|todos|update_plan|write_todos|update_todos|todo_update)$/],
];
export function canonTool(raw) {
  const name = String(raw || 'unknown');
  if (/^mcp__/.test(name)) return 'MCP';
  const low = name.toLowerCase();
  for (const [canon, re] of TOOL_RULES) if (re.test(low)) return canon;
  return name;
}
const EDITS = new Set(['Edit', 'Write', 'NotebookEdit']);

export function newAgg() {
  return {
    files: 0, bytes: 0, subagentFiles: 0,
    models: {},               // "source|model" -> { msgs, input, output, cacheRead, cacheWrite, reasoning, cost, costMsgs, untyped }
    sources: {},              // source -> { sessions, prompts, msgs, minutes, tokens, files, subagents }
    srcDays: {},              // source -> { YYYY-MM-DD: prompts + replies }
    tools: {}, rawTools: {}, skills: {}, slash: {}, mcp: {}, agentTypes: {}, langs: {},
    hours: new Array(24).fill(0), weekdays: new Array(7).fill(0),
    days: {},                 // YYYY-MM-DD -> { prompts, msgs, minutes, tokens, sessions }
    sessions: [],
    prompts: 0, promptWords: 0, slashPrompts: 0,
    please: 0, thanks: 0, sorry: 0, swears: 0, pushback: 0, allCaps: 0, questions: 0, wow: 0,
    interrupts: 0, absolutelyRight: 0, greatQuestion: 0, claudeWords: 0, assistantTurns: 0,
    gitCommits: 0, gitPushes: 0, webSearches: 0, webFetches: 0, subagentsSpawned: 0, todoUpdates: 0,
    linesWritten: 0, filesTouched: 0,
    entrypoints: {}, versions: {},
    firstPrompt: null, longestPrompt: null,
  };
}

// Merges one aggregate into another: numbers add, fixed arrays add element-wise, session lists
// concatenate, nested objects merge recursively. Used for workers, machines, and chat exports alike.
export function mergeAgg(acc, p) {
  for (const [k, v] of Object.entries(p || {})) {
    if (k === 'firstPrompt') { if (v && (!acc[k] || v.ts < acc[k].ts)) acc[k] = v; continue; }
    if (k === 'longestPrompt') { if (v && (!acc[k] || v.words > acc[k].words)) acc[k] = v; continue; }
    if (typeof v === 'number') acc[k] = (acc[k] || 0) + v;
    else if (Array.isArray(v)) {
      if (k === 'sessions') acc[k] = (acc[k] || []).concat(v);
      else acc[k] = (acc[k] || new Array(v.length).fill(0)).map((x, i) => x + (v[i] || 0));
    } else if (v && typeof v === 'object') acc[k] = mergeAgg(acc[k] && typeof acc[k] === 'object' ? acc[k] : {}, v);
    else if (v != null && acc[k] == null) acc[k] = v;
  }
  return acc;
}

// Counts one human prompt into the aggregate: words, the receipts, questions, and ALL CAPS.
export function scorePrompt(A, prompt) {
  const words = wordCount(prompt);
  A.promptWords += words;
  const low = prompt.toLowerCase();
  if (/\b(please|pls|plz)\b/.test(low)) A.please++;
  if (/\b(thank you|thanks|thx|ty|appreciate it)\b/.test(low)) A.thanks++;
  if (/\b(sorry|my bad|apologies)\b/.test(low)) A.sorry++;
  if (/\b(wtf|wth|ffs|fuck\w*|shit\w*|damn\w*|goddamn|ugh+|bruh)\b/.test(low)) A.swears++;
  if (/\b(that'?s wrong|still (not|broken|doesn'?t|isn'?t)|not what i (asked|wanted)|doesn'?t work|try again|you broke|nope)\b/.test(low)) A.pushback++;
  if (/\b(wow|amazing|incredible|perfect|beautiful|love it|nailed it|awesome|insane)\b/.test(low)) A.wow++;
  if (prompt.includes('?')) A.questions++;
  const letters = prompt.replace(/[^A-Za-z]/g, '');
  if (letters.length >= 12 && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.75) A.allCaps++;
  return words;
}

// Counts one AI reply's text: words and the catchphrases.
export function scoreReply(A, text) {
  A.claudeWords += wordCount(text);
  if (/absolutely right/i.test(text)) A.absolutelyRight++;
  if (/great question/i.test(text)) A.greatQuestion++;
}

// Worktrees live under <repo>/.claude/worktrees/<name> (and similar for other agents); credit the repo.
export function projectName(cwd) {
  if (!cwd) return null;
  const root = String(cwd).split(/[\\/]\.(claude|codex|grok|opencode|pi)[\\/]worktrees[\\/]/)[0];
  // Split on both separators: path.basename on macOS/Linux would not split a Windows path.
  return root.replace(/[\\/]+$/, '').split(/[\\/]/).pop().replace(/[-_][0-9a-f]{6,}$/i, '') || null;
}

// The recorder. One per worker (or per chat export). Sources open a session per conversation and
// report prompts, replies, and tool calls; the recorder does the bookkeeping.
export function createRecorder(year) {
  const A = newAgg();
  const YEAR_START = new Date(year, 0, 1).getTime();
  const minuteMap = new Uint8Array(367 * 1440); // wall-clock minutes with any session active
  const markMinutes = (from, to) => {
    const a = Math.max(0, Math.floor((from - YEAR_START) / 60000)), b = Math.min(minuteMap.length - 1, Math.floor((to - YEAR_START) / 60000));
    for (let i = a; i <= b; i++) minuteMap[i] = 1;
  };
  const seenReplies = new Set();
  const seenPrompts = new Set();
  const fileSet = new Set();
  const day = k => (A.days[k] ||= { prompts: 0, msgs: 0, minutes: 0, tokens: 0, sessions: 0 });
  const src = s => (A.sources[s] ||= { sessions: 0, prompts: 0, msgs: 0, minutes: 0, tokens: 0, files: 0, subagents: 0 });

  function session({ source, id = null, project = null, cwd = null, sub = false, entry = null, label = null }) {
    const SR = src(source);
    const S = { source, id, project, cwd, sub, entry, start: 0, end: 0, last: 0, activeMs: 0, prompts: 0, msgs: 0, tokens: 0, text: '', textPrompts: 0, days: new Set(), title: null };
    const inYear = ts => ts && new Date(ts).getFullYear() === year;

    // Marks activity at ts. Gaps up to 10 minutes count as active time. Returns false outside the year.
    S.touch = (ts, kind = 'msg') => {
      if (!inYear(ts)) return false;
      if (!S.start || ts < S.start) S.start = ts;
      if (ts > S.end) S.end = ts;
      if (S.last && ts > S.last) {
        const add = Math.min(ts - S.last, GAP_CAP_MS);
        S.activeMs += add;
        if (!sub) { day(dayKey(new Date(ts))).minutes += add / 60000; markMinutes(ts - add, ts); }
      } else if (!sub && !S.last) markMinutes(ts, ts);
      if (ts > S.last) S.last = ts;
      if (!sub && kind) S.days.add(dayKey(new Date(ts)));
      return true;
    };

    // A prompt a person typed. Callers filter out tool results and system wrappers first.
    // dedupeKey stops the same prompt being counted twice when a log repeats it.
    S.prompt = (ts, text, { dedupeKey = null, slash = null } = {}) => {
      if (sub) { S.touch(ts, null); return false; }
      const t = String(text || '').trim();
      if (!t && !slash) return false;
      if (dedupeKey) { const k = source + ':' + dedupeKey; if (seenPrompts.has(k)) return false; seenPrompts.add(k); }
      if (!S.touch(ts, 'prompt')) return false;
      const d = new Date(ts), dk = dayKey(d);
      let prompt = t;
      if (slash) { A.slashPrompts++; if (slash.custom) inc(A.slash, slash.name.replace(/^\//, '')); if (!prompt) prompt = slash.name; }
      A.prompts++; S.prompts++; SR.prompts++;
      day(dk).prompts++; inc((A.srcDays[source] ||= {}), dk);
      A.hours[d.getHours()]++; A.weekdays[d.getDay()]++;
      inc(A.entrypoints, entry || source);
      const words = scorePrompt(A, prompt);
      if (S.textPrompts < 3) { S.text += ' ' + prompt.slice(0, 1500); S.textPrompts++; }
      const snippet = prompt.replace(/\s+/g, ' ').slice(0, 160);
      if (!A.firstPrompt || ts < A.firstPrompt.ts) A.firstPrompt = { ts, text: snippet, project: label || S.project || projectName(S.cwd), source };
      if (!A.longestPrompt || words > A.longestPrompt.words) A.longestPrompt = { ts, words };
      return true;
    };

    // One model response. usage is { input (not cached), output (including reasoning), cacheRead, cacheWrite, reasoning }.
    // cost is what the tool itself logged in USD, if anything. id dedupes responses a log writes more than once.
    S.reply = (ts, { id = null, model = null, usage = null, cost = 0, text = null, countTurn = true } = {}) => {
      if (!S.touch(ts, 'msg')) return false;
      if (id != null) { const k = source + ':' + id; if (seenReplies.has(k)) { return false; } seenReplies.add(k); }
      const dk = dayKey(new Date(ts));
      const m = model ? String(model) : 'unknown';
      const u = usage || {};
      const input = Math.max(0, u.input || 0), output = Math.max(0, u.output || 0), cacheRead = Math.max(0, u.cacheRead || 0), cacheWrite = Math.max(0, u.cacheWrite || 0);
      const tok = input + output + cacheRead + cacheWrite;
      const mm = (A.models[source + '|' + m] ||= { msgs: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, cost: 0, costMsgs: 0, untyped: 0 });
      if (countTurn) mm.msgs++;
      mm.input += input; mm.output += output; mm.cacheRead += cacheRead; mm.cacheWrite += cacheWrite; mm.reasoning += Math.max(0, u.reasoning || 0);
      if (cost > 0) { mm.cost += cost; mm.costMsgs++; }
      S.tokens += tok; SR.tokens += tok; day(dk).tokens += tok;
      if (countTurn && !sub) { A.assistantTurns++; S.msgs++; SR.msgs++; day(dk).msgs++; inc((A.srcDays[source] ||= {}), dk); }
      if (text) scoreReply(A, text);
      return true;
    };

    // Assistant text that arrives separately from the usage record.
    S.say = text => { if (text) scoreReply(A, text); };

    // One tool call. input fields that matter: file, command, skill, agentType, content, newString.
    S.tool = (rawName, input = {}) => {
      const name = canonTool(rawName);
      inc(A.tools, name);
      if (name !== rawName) inc(A.rawTools, String(rawName).slice(0, 60));
      if (name === 'MCP') inc(A.mcp, String(rawName).split('__')[1] || 'mcp');
      if (input.mcpServer) inc(A.mcp, input.mcpServer);
      if (name === 'Skill' && input.skill) inc(A.skills, String(input.skill).replace(/^\//, ''));
      if (name === 'Task') { A.subagentsSpawned++; SR.subagents++; inc(A.agentTypes, input.agentType || 'general-purpose'); }
      if (name === 'WebFetch') A.webFetches++;
      if (name === 'WebSearch') A.webSearches++;
      if (name === 'TodoWrite') A.todoUpdates++;
      const cmd = input.command;
      if (name === 'Bash' && typeof cmd === 'string') {
        if (/\bgit\b[^\n]*\bcommit\b/.test(cmd)) A.gitCommits++;
        if (/\bgit\b[^\n]*\bpush\b/.test(cmd)) A.gitPushes++;
      }
      const files = Array.isArray(input.files) ? input.files : input.file ? [input.file] : [];
      for (const fp of files) {
        if (typeof fp !== 'string') continue;
        const lang = langOf(fp);
        if (lang && (name === 'Read' || EDITS.has(name))) inc(A.langs, lang, name === 'Read' ? 1 : 3);
        if (EDITS.has(name) && fileSet.size < 200000) fileSet.add(fp);
      }
      if (typeof input.content === 'string' && name === 'Write') A.linesWritten += input.content.split('\n').length;
      if (typeof input.newString === 'string' && name === 'Edit') A.linesWritten += input.newString.split('\n').length;
      if (typeof input.lines === 'number') A.linesWritten += input.lines;
    };

    S.interrupt = () => { A.interrupts++; };

    S.finish = () => {
      if (sub || !S.start) return null;
      for (const k of S.days) day(k).sessions++;
      SR.sessions++; SR.minutes += S.activeMs / 60000;
      const row = {
        key: id != null ? sessionKey(source, id) : null, source, project: S.project || projectName(S.cwd) || label || 'unknown', start: S.start, end: S.end,
        activeMin: Math.round(S.activeMs / 60000), prompts: S.prompts, msgs: S.msgs, tokens: S.tokens,
        entry: entry || source, cat: categorize(S.text), weekday: new Date(S.start).getDay(),
      };
      A.sessions.push(row);
      return row;
    };
    return S;
  }

  function fileSeen(source, bytes, isSub = false) { A.files++; A.bytes += bytes; src(source).files++; if (isSub) A.subagentFiles++; }

  function result() { A.filesTouched = fileSet.size; return { agg: A, minuteMap }; }
  return { A, session, fileSeen, result, minuteMap, year };
}

// Reads a JSONL buffer line by line without building one giant string.
export function eachLine(buf, fn) {
  let start = 0;
  for (;;) {
    const nl = buf.indexOf(10, start);
    const end = nl === -1 ? buf.length : nl;
    if (end > start) fn(buf.subarray(start, end));
    if (nl === -1) break;
    start = nl + 1;
  }
}
export function parseLine(line) {
  try { return JSON.parse(typeof line === 'string' ? line : line.toString('utf8')); } catch { return null; }
}
