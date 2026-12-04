// Every local agent AI Wrapped knows how to read. Each source has:
//   id, label, maker
//   find(ctx)            -> [{ file, size, group, ... }] tasks; one group always runs in one worker
//   parse(task, R, ctx)  feeds a recorder (see lib/common.mjs)
//   finalize(A, ctx)     optional, runs once after the merge (e.g. Claude Code's history backfill)
import claudeCode from './claude-code.mjs';
import codex from './codex.mjs';
import opencode from './opencode.mjs';
import { pi, omp } from './pi.mjs';
import dsh from './dsh.mjs';
import commandcode from './commandcode.mjs';

export const SOURCES = [claudeCode, codex, opencode, pi, omp, dsh, commandcode];
export const byId = Object.fromEntries(SOURCES.map(s => [s.id, s]));
