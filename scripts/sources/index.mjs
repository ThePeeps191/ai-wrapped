// Every local agent AI Wrapped knows how to read. Each source has:
//   id, label, maker
//   find(ctx)            -> [{ file, size, group, ... }] tasks; one group always runs in one worker
//   parse(task, R, ctx)  feeds a recorder (see lib/common.mjs)
//   finalize(A, ctx)     optional, runs once after the merge (e.g. Claude Code's history backfill)
// Paths are built with path.join from ctx.home, so the same code finds ~/.codex on macOS and Linux and
// C:\Users\<you>\.codex on Windows.
import claudeCode from './claude-code.mjs';
import codex from './codex.mjs';
import { opencode, kilo } from './opencode.mjs';
import grok from './grok.mjs';
import { pi, omp } from './pi.mjs';
import dsh from './dsh.mjs';
import reasonix from './reasonix.mjs';
import { gemini, qwen } from './gemini.mjs';
import copilot from './copilot.mjs';
import commandcode from './commandcode.mjs';
import { antigravity, antigravityCli } from './antigravity.mjs';

export const SOURCES = [claudeCode, codex, opencode, grok, pi, omp, dsh, reasonix, gemini, qwen, copilot, antigravity, antigravityCli, kilo, commandcode];
export const byId = Object.fromEntries(SOURCES.map(s => [s.id, s]));
