// AI Wrapped: turns the merged aggregate into the numbers the story shows.
import { dayKey } from './common.mjs';
import { priceFor, prettyModel, costOf } from './pricing.mjs';

export const SOURCE_INFO = {
  'claude-code': { label: 'Claude Code', maker: 'Anthropic', kind: 'agent', color: '#E2653A' },
  codex: { label: 'Codex', maker: 'OpenAI', kind: 'agent', color: '#10A37F' },
  opencode: { label: 'OpenCode', maker: 'OpenCode', kind: 'agent', color: '#FFC53D' },
  grok: { label: 'Grok Build', maker: 'xAI', kind: 'agent', color: '#9AA4B2' },
  pi: { label: 'Pi', maker: 'Pi', kind: 'agent', color: '#55C6F5' },
  omp: { label: 'oh-my-pi', maker: 'oh-my-pi', kind: 'agent', color: '#37BDF8' },
  dsh: { label: 'DeepSeek dsh', maker: 'DeepSeek', kind: 'agent', color: '#4D6BFE' },
  reasonix: { label: 'Reasonix', maker: 'Reasonix', kind: 'agent', color: '#6C4BFF' },
  gemini: { label: 'Gemini CLI', maker: 'Google', kind: 'agent', color: '#8AB4F8' },
  qwen: { label: 'Qwen Code', maker: 'Alibaba', kind: 'agent', color: '#615CED' },
  copilot: { label: 'Copilot CLI', maker: 'GitHub', kind: 'agent', color: '#A3F0C4' },
  kilo: { label: 'Kilo Code', maker: 'Kilo', kind: 'agent', color: '#F8F675' },
  antigravity: { label: 'Antigravity', maker: 'Google', kind: 'agent', color: '#4285F4' },
  'antigravity-cli': { label: 'Antigravity CLI', maker: 'Google', kind: 'agent', color: '#34A853' },
  commandcode: { label: 'Command Code', maker: 'Command Code', kind: 'agent', color: '#FF7AB8' },
  'claude-ai': { label: 'Claude app', maker: 'Anthropic', kind: 'chat', color: '#D97757' },
  chatgpt: { label: 'ChatGPT', maker: 'OpenAI', kind: 'chat', color: '#74AA9C' },
  'grok-web': { label: 'Grok', maker: 'xAI', kind: 'chat', color: '#C8C8C8' },
  'deepseek-web': { label: 'DeepSeek', maker: 'DeepSeek', kind: 'chat', color: '#4D6BFE' },
};
export const sourceLabel = id => SOURCE_INFO[id]?.label || id;
export const isChat = id => SOURCE_INFO[id]?.kind === 'chat';

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

export function computeData({ A, minuteMap, year, name, machines = [], chats = [], codeFirstDay = null, extraDays = 0, files = 0, retention = null }) {
  A.hours ||= new Array(24).fill(0); A.weekdays ||= new Array(7).fill(0);
  A.prompts ||= 0; A.sessions ||= []; A.days ||= {}; A.models ||= {}; A.sources ||= {};

  // ---------- models & value ----------
  // Value is what the tokens would cost at each model's list price. Where a model has no list price,
  // the agent's own logged cost is used. Token totals with no input/output split (Claude Code's
  // stats cache, for days whose transcripts are gone) are priced at the blended rate seen for that model.
  const modelRows = {};
  const bySource = {};
  let usd = 0, tokIn = 0, tokOut = 0, tokCR = 0, tokCW = 0, tokUntyped = 0, unpriced = 0, reported = 0;
  const blended = {};
  for (const [key, m] of Object.entries(A.models)) {
    const model = key.slice(key.indexOf('|') + 1);
    const price = priceFor(model);
    const typed = m.input + m.output + m.cacheRead + m.cacheWrite;
    if (price && typed) { const pm = prettyModel(model).name; const b = (blended[pm] ||= { usd: 0, tok: 0 }); b.usd += costOf(m, price); b.tok += typed; }
  }
  const allBlend = Object.values(blended).reduce((a, b) => ({ usd: a.usd + b.usd, tok: a.tok + b.tok }), { usd: 0, tok: 0 });
  for (const [key, m] of Object.entries(A.models)) {
    const source = key.slice(0, key.indexOf('|'));
    const model = key.slice(key.indexOf('|') + 1);
    const pm = prettyModel(model);
    const price = priceFor(model);
    let cost = price ? costOf(m, price) : m.cost || 0;
    if (!price && m.cost) reported += m.cost;
    const typed = m.input + m.output + m.cacheRead + m.cacheWrite;
    if (!price && !m.cost && typed) unpriced += typed;
    if (m.untyped) { const b = blended[pm.name]?.tok ? blended[pm.name] : allBlend; cost += b.tok ? (m.untyped * b.usd) / b.tok : 0; }
    usd += cost; tokIn += m.input; tokOut += m.output; tokCR += m.cacheRead; tokCW += m.cacheWrite; tokUntyped += m.untyped || 0;
    const r = (modelRows[pm.name] ||= { name: pm.name, family: pm.family, vendor: pm.vendor, msgs: 0, tokens: 0, output: 0, usd: 0, sources: {} });
    r.msgs += m.msgs; r.tokens += typed + (m.untyped || 0); r.output += m.output; r.usd += cost; r.sources[source] = (r.sources[source] || 0) + m.msgs;
    (bySource[source] ||= { usd: 0 }).usd += cost;
  }
  const totalMsgs = Object.values(modelRows).reduce((a, r) => a + r.msgs, 0) || 1;
  const models = Object.values(modelRows).filter(r => r.name !== 'unknown' && r.name !== 'Unknown').sort((a, b) => b.msgs - a.msgs || b.tokens - a.tokens)
    .map(r => ({ ...r, share: r.msgs / totalMsgs, usd: Math.round(r.usd), sources: Object.keys(r.sources).sort((a, b) => r.sources[b] - r.sources[a]).map(sourceLabel) }));
  const vendorMap = {};
  for (const r of models) { const v = (vendorMap[r.vendor] ||= { vendor: r.vendor, msgs: 0, tokens: 0 }); v.msgs += r.msgs; v.tokens += r.tokens; }
  const vendors = Object.values(vendorMap).sort((a, b) => b.msgs - a.msgs).map(v => ({ ...v, share: v.msgs / totalMsgs }));

  // ---------- days, streaks, time ----------
  const activeDayKeys = Object.keys(A.days).filter(k => A.days[k].prompts || A.days[k].msgs).sort();
  let longest = 0, run = 0, prev = null, longestEnd = null;
  for (const k of activeDayKeys) {
    const d = new Date(k + 'T12:00:00');
    run = prev && Math.round((d - prev) / 864e5) === 1 ? run + 1 : 1;
    if (run > longest) { longest = run; longestEnd = k; }
    prev = d;
  }
  const activeMinutes = A.sessions.reduce((a, s) => a + s.activeMin, 0); // agent time; parallel sessions add up
  let wallMinutes = 0; const wallByDay = {};
  const Y0 = new Date(year, 0, 1).getTime();
  for (let i = 0; i < minuteMap.length; i++) if (minuteMap[i]) { wallMinutes++; const k = dayKey(new Date(Y0 + i * 60000)); wallByDay[k] = (wallByDay[k] || 0) + 1; }
  const tokenDays = activeDayKeys.filter(k => A.days[k].tokens > 0).length || 1;
  const biggest = activeDayKeys.reduce((b, k) => (!b || A.days[k].prompts > A.days[b].prompts ? k : b), null);
  const sessionsMain = A.sessions.filter(s => s.prompts > 0);
  const agentSessions = sessionsMain.filter(s => !isChat(s.source));
  const longestSession = agentSessions.reduce((b, s) => (!b || s.activeMin > b.activeMin ? s : b), null) || sessionsMain.reduce((b, s) => (!b || s.activeMin > b.activeMin ? s : b), null);
  const sortedLens = sessionsMain.map(s => s.activeMin).sort((a, b) => a - b);
  const medianSession = sortedLens.length ? sortedLens[Math.floor(sortedLens.length / 2)] : 0;

  // ---------- agents (and chat apps) ----------
  const agents = Object.entries(A.sources).filter(([, s]) => s.prompts || s.msgs || s.tokens).map(([id, s]) => ({
    id, label: sourceLabel(id), maker: SOURCE_INFO[id]?.maker || '', kind: SOURCE_INFO[id]?.kind || 'agent', color: SOURCE_INFO[id]?.color || '#888',
    sessions: s.sessions, prompts: s.prompts, replies: s.msgs, hours: Math.round(s.minutes / 6) / 10, tokens: s.tokens, usd: Math.round(bySource[id]?.usd || 0),
    days: Object.keys(A.srcDays?.[id] || {}).filter(k => k.startsWith(String(year))).length, subagents: s.subagents || 0,
  }));
  const promptTotal = agents.reduce((a, x) => a + x.prompts, 0) || 1;
  const hourTotal = agents.reduce((a, x) => a + x.hours, 0) || 1;
  for (const a of agents) { a.share = a.prompts / promptTotal; a.hourShare = a.hours / hourTotal; }
  agents.sort((a, b) => b.hours - a.hours || b.prompts - a.prompts);

  // ---------- projects, use cases, tools ----------
  const projMap = {};
  for (const s of agentSessions) {
    const name = s.project || 'unknown';
    const p = (projMap[name] ||= { name, minutes: 0, sessions: 0, prompts: 0, sources: {} });
    p.minutes += s.activeMin; p.sessions++; p.prompts += s.prompts; p.sources[s.source] = (p.sources[s.source] || 0) + s.activeMin;
  }
  const projects = Object.values(projMap).sort((a, b) => b.minutes - a.minutes || b.prompts - a.prompts);
  const caseMap = {};
  for (const s of sessionsMain) { const c = (caseMap[s.cat] ||= { name: s.cat, sessions: 0, prompts: 0 }); c.sessions++; c.prompts += s.prompts; }
  const caseTotal = sessionsMain.reduce((a, s) => a + s.prompts, 0) || 1;
  const useCases = Object.values(caseMap).sort((a, b) => b.prompts - a.prompts).map(c => ({ ...c, share: c.prompts / caseTotal }));
  const top = (o, n = 10) => Object.entries(o || {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));
  const toolTotal = Object.values(A.tools || {}).reduce((a, b) => a + b, 0);
  const langTotal = Object.values(A.langs || {}).reduce((a, b) => a + b, 0) || 1;
  const langs = top(A.langs, 8).map(l => ({ ...l, share: l.count / langTotal }));

  // ---------- percentile (estimate) ----------
  // Benchmark: Anthropic's Claude Code cost docs say the average is about $13 per developer per
  // active day, under $30 for 90% of users. Modeled as a log-normal with median $8.33, sigma 1.0.
  // It is the only published per-user spend figure for a coding agent, so it stands in for all of them.
  function phi(z) { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const d = 0.3989423 * Math.exp(-z * z / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; }
  const perDay = usd / tokenDays;
  const topRaw = perDay > 0 ? (1 - phi((Math.log(perDay) - Math.log(8.33)) / 1.0)) * 100 : 100;
  const BUCKETS = [0.01, 0.1, 0.5, 1, 2, 3, 5, 10, 15, 20, 25, 30, 40, 50];
  const topPct = BUCKETS.find(b => topRaw <= b) ?? null;

  // ---------- personality ----------
  const T = A.tools || {};
  const builds = (T.Edit || 0) + (T.Write || 0) + (T.NotebookEdit || 0);
  const reads = (T.Read || 0) + (T.Grep || 0) + (T.Glob || 0) + (T.WebFetch || 0) + (T.WebSearch || 0);
  const hoursTotal = A.hours.reduce((a, b) => a + b, 0) || 1;
  const share = (from, to) => { let n = 0; for (let h = from; h !== to; h = (h + 1) % 24) n += A.hours[h]; return n / hoursTotal; };
  const sessionsN = Math.max(1, sessionsMain.length);
  const activeDaysN = Math.max(1, activeDayKeys.length);
  const clamp = x => Math.max(0, Math.min(1, x));
  const caseShare = nm => (caseMap[nm]?.prompts || 0) / caseTotal;
  const agentCount = agents.filter(a => a.kind === 'agent' && a.prompts >= 5).length;
  const traits = {
    build: builds / Math.max(1, builds + reads),
    night: share(21, 4),
    early: share(5, 10),
    delegate: clamp((A.subagentsSpawned || 0) / sessionsN / 3),
    marathon: clamp(medianSession / 90),
    polite: clamp(((A.please || 0) + (A.thanks || 0)) / Math.max(1, A.prompts) / 0.25),
    toolsmith: clamp((((T.Skill || 0) + (T.MCP || 0)) / Math.max(1, toolTotal)) / 0.08 + (A.slashPrompts || 0) / Math.max(1, A.prompts) * 2),
    shipper: clamp((A.gitCommits || 0) / activeDaysN / 3),
    research: reads / Math.max(1, builds + reads),
    variety: clamp(projects.length / 25),
    speed: clamp(sessionsN / activeDaysN / 8),
    polyglot: clamp((agentCount - 1) / 4),
  };
  const ARCHETYPES = [
    { key: 'architect', name: 'The Architect', score: traits.build * 0.6 + traits.marathon * 0.4, colors: ['#FF6B35', '#FFD23F'],
      tagline: 'You came to build, and you built a lot.', desc: 'Most of your AI time went into making things: new files, big edits, whole systems. You think in blueprints and let the agents lay the bricks.' },
    { key: 'owl', name: 'The Night Owl', score: traits.night * 1.6, colors: ['#5B2EFF', '#00E5FF'],
      tagline: 'Your best ideas show up after dark.', desc: 'A big share of your prompts landed after 9 PM. While everyone else slept, you and your AI were shipping.' },
    { key: 'lark', name: 'The Early Bird', score: traits.early * 1.4, colors: ['#FFB703', '#FF5D8F'],
      tagline: 'Coffee, then prompts.', desc: 'You get your best work done before most people open their laptops. Your mornings are where the magic happens.' },
    { key: 'delegator', name: 'The Delegator', score: traits.delegate * 1.1, colors: ['#00C2A8', '#B4FF39'],
      tagline: 'Why do it alone when you can run a team?', desc: 'You spun up subagents like a manager with an unlimited hiring budget. You run AI like a team, not a chat.' },
    { key: 'shipper', name: 'The Shipper', score: traits.shipper, colors: ['#FF3D71', '#FFC93C'],
      tagline: 'If it is not committed, it did not happen.', desc: 'Your sessions end in commits. You treat your agents as teammates who have to get things out the door.' },
    { key: 'toolsmith', name: 'The Toolsmith', score: traits.toolsmith * 0.9, colors: ['#7B2FF7', '#F72585'],
      tagline: 'You built the tools that build the things.', desc: 'Skills, slash commands, and connectors run your workflow. You have turned your AI into your own custom machine.' },
    { key: 'marathoner', name: 'The Marathoner', score: traits.marathon * 0.85, colors: ['#0EAD69', '#3BCEAC'],
      tagline: 'You do not start a session. You move in.', desc: 'Your sessions run long and deep. Once you pick up a problem, you stay with it until it is done.' },
    { key: 'speedrunner', name: 'The Speedrunner', score: (1 - traits.marathon) * 0.45 + traits.speed * 0.45, colors: ['#FF006E', '#3A86FF'],
      tagline: 'In, done, next.', desc: 'Lots of short, sharp sessions. You know exactly what you want, you ask for it, and you move on.' },
    { key: 'wordsmith', name: 'The Wordsmith', score: caseShare('Writing & content') * 1.8, colors: ['#E63946', '#F1FAEE'],
      tagline: 'Your keyboard has a voice.', desc: 'Scripts, posts, emails, and outlines. AI was your writing partner more than your coding partner.' },
    { key: 'detective', name: 'The Detective', score: caseShare('Fixing bugs') * 1.8 + traits.research * 0.15, colors: ['#2EC4B6', '#CBF3F0'],
      tagline: 'No bug survives you.', desc: 'You spent the year hunting down what was broken and why. Error messages do not scare you. They tell you where to look.' },
    { key: 'explorer', name: 'The Explorer', score: traits.variety * 0.6 + traits.research * 0.3, colors: ['#FB8500', '#8ECAE6'],
      tagline: 'A new project every time you blink.', desc: 'You bounced across more projects than most people touch in a career. Curiosity is your operating system.' },
    { key: 'diplomat', name: 'The Diplomat', score: traits.polite * 0.8, colors: ['#FF8FAB', '#FFE5EC'],
      tagline: 'Manners, even with machines.', desc: 'You said please and thank you more than almost anyone. When the AI takes over, you are on the safe list.' },
    { key: 'polyglot', name: 'The Model Hopper', score: traits.polyglot * 0.95, colors: ['#00B4D8', '#F15BB5'],
      tagline: 'Loyal to the work, not the logo.', desc: 'You ran a whole lineup of agents and models and picked the right one for each job. Every lab knows your name.' },
  ];
  const persona = ARCHETYPES.reduce((b, a) => (a.score > b.score ? a : b));
  const runnerUp = ARCHETYPES.filter(a => a !== persona).reduce((b, a) => (a.score > b.score ? a : b));
  const meanHour = A.hours.reduce((a, n, h) => a + n * h, 0) / hoursTotal;
  const code = [
    traits.build >= 0.3 ? 'B' : 'R',
    (A.subagentsSpawned || 0) / sessionsN >= 0.5 ? 'D' : 'S',
    traits.night > traits.early || meanHour >= 15 ? 'O' : 'L',
    medianSession >= 20 ? 'M' : 'Q',
  ].join('');
  const codeLegend = {
    B: ['Builder', 'You write more than you read.'], R: ['Reader', 'You explore before you touch anything.'],
    D: ['Delegator', 'You hand work to subagents.'], S: ['Solo', 'You and your AI, one on one.'],
    O: ['Owl', 'You peak late.'], L: ['Lark', 'You peak early.'],
    M: ['Marathon', 'Long, deep sessions.'], Q: ['Quick', 'Short, sharp sessions.'],
  };

  // ---------- assemble ----------
  const heat = {};
  for (const k of activeDayKeys) heat[k] = A.days[k].prompts || Math.max(1, Math.round((A.days[k].msgs || 0) / 4));
  const peakHour = A.hours.indexOf(Math.max(...A.hours));
  const fmtHour = h => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
  const clockLabel = peakHour >= 21 || peakHour < 4 ? 'Night Owl' : peakHour < 10 ? 'Early Bird' : peakHour < 13 ? 'Morning Builder' : peakHour < 18 ? 'Afternoon Grinder' : 'Evening Shipper';
  const firstDay = activeDayKeys[0] || null;
  const chatTotals = chats.reduce((a, c) => ({ conversations: a.conversations + c.conversations, messages: a.messages + c.messages, artifacts: a.artifacts + c.artifacts, attachments: a.attachments + c.attachments, images: a.images + c.images, projects: a.projects + c.projects }), { conversations: 0, messages: 0, artifacts: 0, attachments: 0, images: 0, projects: 0 });
  const longestChat = chats.map(c => c.longest && { ...c.longest, service: c.label }).filter(Boolean).sort((a, b) => b.messages - a.messages)[0] || null;

  return {
    version: 2, year, name: cap(String(name || 'You')), generatedAt: new Date().toISOString(),
    coverage: { firstDay, lastDay: activeDayKeys.at(-1) || null, codeFirstDay, claudeFirstDay: retention?.firstDay || null, partial: !!retention?.partial, fromHistoryDays: extraDays, files, chat: chats.length > 0, machines: machines.length },
    totals: {
      sessions: sessionsMain.length + (A.extraSessions || 0), prompts: A.prompts || 0, replies: A.assistantTurns || 0,
      activeHours: Math.round(wallMinutes / 60), minutes: Math.round(wallMinutes), agentHours: Math.round(activeMinutes / 60), activeDays: activeDayKeys.length, longestStreak: longest, streakEnd: longestEnd,
      tokens: tokIn + tokOut + tokCR + tokCW + tokUntyped, input: tokIn, output: tokOut, cacheRead: tokCR, cacheWrite: tokCW,
      aiWords: A.claudeWords || 0, promptWords: A.promptWords || 0, linesWritten: A.linesWritten || 0,
      filesTouched: A.filesTouched || 0, subagents: A.subagentsSpawned || 0, commits: A.gitCommits || 0, pushes: A.gitPushes || 0,
      webSearches: A.webSearches || 0, webFetches: A.webFetches || 0, toolCalls: toolTotal, projects: projects.length,
      versions: Object.keys(A.versions || {}).length, medianSessionMin: medianSession,
      chats: chatTotals.conversations, codeSessions: agentSessions.length,
      agents: agents.filter(a => a.kind === 'agent').length, chatApps: agents.filter(a => a.kind === 'chat').length, models: models.length,
    },
    agents, machines, vendors,
    chats, chatTotals, longestChat,
    value: { usd: Math.round(usd), perActiveDay: Math.round(perDay * 100) / 100, topPct, unpricedTokens: unpriced, reportedUsd: Math.round(reported), benchmark: 'Anthropic: about $13 per developer per active day in Claude Code, under $30 for 90% of users' },
    models: models.slice(0, 8),
    projects: projects.slice(0, 5).map(p => ({ name: p.name, hours: Math.round(p.minutes / 6) / 10, sessions: p.sessions, prompts: p.prompts, agent: sourceLabel(Object.keys(p.sources).sort((a, b) => p.sources[b] - p.sources[a])[0]) })),
    skills: top(A.skills, 5), slash: top(A.slash, 5), tools: top(A.tools, 8),
    mcp: top(Object.fromEntries(Object.entries(A.mcp || {}).filter(([k]) => !/^[0-9a-f]{8}-[0-9a-f]{4}/i.test(k))), 5), agentTypes: top(A.agentTypes, 5),
    langs, useCases: useCases.slice(0, 8),
    clock: { hours: A.hours, peakHour, peakLabel: fmtHour(peakHour), label: clockLabel }, weekdays: A.weekdays,
    heat,
    biggestDay: biggest ? { date: biggest, prompts: A.days[biggest].prompts, hours: Math.round((wallByDay[biggest] || 0) / 6) / 10, agentHours: Math.round(A.days[biggest].minutes / 6) / 10, sessions: A.days[biggest].sessions } : null,
    longestSession: longestSession ? { project: longestSession.project, minutes: longestSession.activeMin, date: dayKey(new Date(longestSession.start)), prompts: longestSession.prompts, agent: sourceLabel(longestSession.source) } : null,
    receipts: {
      absolutelyRight: A.absolutelyRight || 0, greatQuestion: A.greatQuestion || 0, please: A.please || 0, thanks: A.thanks || 0,
      sorry: A.sorry || 0, swears: A.swears || 0, pushback: A.pushback || 0, interrupts: A.interrupts || 0, allCaps: A.allCaps || 0,
      questions: A.questions || 0, wow: A.wow || 0,
    },
    firstPrompt: A.firstPrompt ? { date: dayKey(new Date(A.firstPrompt.ts)), text: A.firstPrompt.text, project: A.firstPrompt.project, agent: sourceLabel(A.firstPrompt.source) } : null,
    entrypoints: A.entrypoints || {},
    personality: {
      key: persona.key, name: persona.name, tagline: persona.tagline, desc: persona.desc, colors: persona.colors, runnerUp: runnerUp.name,
      code, legend: code.split('').map(c => ({ letter: c, word: codeLegend[c][0], line: codeLegend[c][1] })),
      traits: [
        { label: 'Builder', value: traits.build }, { label: 'Night owl', value: traits.night },
        { label: 'Delegator', value: traits.delegate }, { label: 'Marathoner', value: traits.marathon },
      ],
    },
  };
}
