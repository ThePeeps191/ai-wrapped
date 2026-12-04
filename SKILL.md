---
name: ai-wrapped
description: Use when someone says "ai wrapped", "/ai-wrapped", "claude wrapped", "my year with AI", "my year in Claude Code / Codex / OpenCode / Grok", or asks for a Spotify Wrapped style recap of how they used AI. Reads the local history of AI coding agents on this computer (Claude Code, Codex, OpenCode, Grok Build, Pi, oh-my-pi, DeepSeek dsh, Reasonix, Gemini CLI, Qwen Code, Copilot CLI, Antigravity app and CLI, Kilo, Command Code), merges stats from the person's other computers (a private GitHub repo, synced folder or SSH), plus any web chat exports they give (claude.ai, ChatGPT, Grok, DeepSeek), then builds a Wrapped-style story page with music, an agent lineup, a quiz, an AI personality, and a shareable 1080x1920 card. Raw logs never leave a computer.
argument-hint: [--chat <export zip>]... [--sync <folder>] [--remote you@host] [--year 2026] [--name Alex]
---

# AI Wrapped

One command turns a person's AI history into a Spotify Wrapped style story: full-screen slides with a soundtrack, then a share card. Everything runs on their computers. No API key, no install, no upload.

It reads three kinds of source:

- **AI coding agents on this computer.** Always read and found automatically.
- **Their other computers.** Each one writes a small stats file (counts, not logs). It merges through a synced folder, a file they copy, or SSH.
- **Web chat exports** they download from claude.ai, ChatGPT, Grok or DeepSeek. Only included when they hand them over.

## Which role are you?

The skill has two jobs. Work out which one from what the person said.

- **Sender.** The message asks you to *send this computer's stats* to a repo such as `<someone>/ai-wrapped-sync`. Usually it was pasted from the other computer and says "install the AI Wrapped skill ... then use it to send this computer's stats to ...". Do only this:
  1. If the skill isn't installed yet, clone it (`git clone <url> ~/.claude/skills/ai-wrapped`). If it is, update it (`git -C ~/.claude/skills/ai-wrapped pull`).
  2. Check `node --version` (18+) and `gh auth status`. If gh is missing, tell them to install it (Mac: `brew install gh`; Windows: `winget install GitHub.cli`; Linux: their package manager) and to run `gh auth login` themselves with the same GitHub account. Don't sign in for them.
  3. Run `node "<skill folder>/scripts/wrapped.mjs" --send <owner/repo>`.
  4. Pass on the "Sent ..." line: how many prompts and tokens, from which agents. Tell them to go back to the other computer and build. Don't build a Wrapped here unless they ask.
- **Builder** (everything else): this computer makes the Wrapped. Follow the steps below.

## Run it (builder)

1. Check Node (22.15+ is best; 18+ works but skips OpenCode, Kilo, newer Codex and dsh):

   ```bash
   node --version
   ```

   If it's missing, tell them to install Node LTS from nodejs.org and stop.

2. See what's on this computer, and the saved settings:

   ```bash
   node "<this skill folder>/scripts/wrapped.mjs" --sources
   ```

   This lists each agent with history here, plus the sync folder, remotes and saved chat exports.

3. Ask, in one short message, which extras they want. Skip anything they've already set up (step 2 shows it):
   - **Other computers.** "Do you use AI agents on another computer too (a laptop, a work Mac)?" If yes, walk them through it. The easiest way is a private GitHub repo that acts as a mailbox:
     1. Check `gh auth status`. If gh isn't installed or signed in, ask them to install it and run `gh auth login` (they type that themselves; suggest `! gh auth login`).
     2. Ask before creating anything: "I'll create a private repo, `<their login>/ai-wrapped-sync`, on your GitHub. Each computer drops a small stats file there (counts, your first prompt and project names, never your logs). OK?"
     3. On yes, run `node "<skill folder>/scripts/wrapped.mjs" --add-computer`. It creates the repo, or reuses it, and prints one sentence to paste into an AI agent on the other computer, plus a terminal fallback. Show them that text exactly, in a code block.
     4. Tell them to run it on the other computer, and to come back and say "done" when that agent reports "Sent". Wait for them.
     5. Then build (step 4). The build pulls every computer's stats from the repo. It also drops this computer's stats there, so any of their computers can build later. Repeat for each extra computer, using the same pasted sentence.

     Alternatives, if they'd rather not use GitHub:
     - A cloud folder both machines sync (iCloud Drive, OneDrive, Dropbox, Google Drive): `--sync "<folder>/AI Wrapped"` on both. `--sources` prints a suggestion.
     - SSH to a Mac or Linux box with key-based login and Node: `--remote user@host`.
     - By hand: `--bundle-only` there, copy the file it prints, `--bundle <file>` here.
   - **Web chats.** "Want to include web chats? I can read exports from claude.ai, ChatGPT, Grok and DeepSeek." For each service they pick, give the export steps from the table below. If they say they already downloaded one, look for the newest matching zip in Downloads (claude.ai: `data-*.zip`; ChatGPT: a zip with `conversations*.json`; Grok: one with `prod-grok-backend.json`; DeepSeek: one with `conversations.json`). Tell them which file you found and confirm before using it, since it holds their private chats.

   | Service | Export |
   |---|---|
   | claude.ai / Claude Desktop | Settings > Privacy > Export data. Emailed link, expires in 24 hours, not on the phone apps. Team/Enterprise owners may have to allow it. Big accounts get several zips; pass every one. |
   | ChatGPT | Settings > Data controls > Export data. Emailed link, can take up to a few days, expires in 24 hours. Not on Business/Enterprise. |
   | Grok | accounts.x.ai/data (or grok.com Settings > Data). Emailed link. |
   | DeepSeek | chat.deepseek.com Settings > Data > Export all history. |

   If they don't want extras, or would rather add them later, go straight on.

4. Build it, passing what they chose (and `--year` or `--name` if given). Settings (`--sync`, `--remote`, `--chat`) are remembered in `~/.ai-wrapped/config.json`, so later runs reuse them.

   ```bash
   node "<this skill folder>/scripts/wrapped.mjs" [--chat "<export>"]... [--sync "<folder>"] [--remote user@host]
   ```

   - Big histories take a minute or two. Run it in the background if you can, and tell them it's scanning.
   - Progress goes to stderr; the page path is the last line on stdout. The page opens in their browser (`--no-open` skips that).
   - Lines starting `Note:` explain anything skipped: an old Node, an export it couldn't read, a remote it couldn't reach, iCloud files not downloaded yet, a duplicate machine. Pass these on in plain words.
   - If it exits saying there's no history, they haven't used a supported agent on this computer this year. Offer `--year <last year>`, their other computers, or chat exports.

5. Read `ai-wrapped-<year>.json` next to the page and give a short teaser without spoiling the reveals: their hours, how many agents (and computers) it covered, the top model, and that a personality is waiting at the end. Then give the page path and tell them to turn the sound on and tap through.

6. If `coverage.partial` is true, tell them in one line: Claude Code deletes transcripts after 30 days by default, so detail before `coverage.claudeFirstDay` comes only from its daily stats cache. Adding `"cleanupPeriodDays": 400` to `~/.claude/settings.json` keeps a full year. Don't change their settings unless they ask.

## What's in the story

Cover, first prompt of the year, days active as twelve calendars, a guess-the-hours quiz, hours with AI, prompts and words, **your AI lineup** (every agent and chat app, ranked), **your computers** (with more than one), top model across every lab, top projects, web chats, most-played skills, the toolbox, genres, languages, the AI clock, the biggest day, the receipts, the value at API prices, a top-percent estimate, the AI personality (13 types plus a four-letter code), and the share card. Slides without data are skipped.

Controls: tap the right side to go forward, the left to go back, press and hold to pause. Arrow keys, space, `p` and `m` work on desktop. `?mute=1` starts muted, `?demo=1` shows sample data, and `?slide=<id>` opens one slide.

## Privacy

- Everything runs on their computers. The only network use is what they set up for their other computers: their own private GitHub repo (`--add-computer`, `--send`), or SSH to their own machine (`--remote`). Raw logs never leave a machine.
- The page shows the first prompt of the year, project folder names, and the longest chat's title. The share card never shows those, so it's safe to post. Say so if they ask.
- Stats files (`~/ai-wrapped/machines/`, and the sync folder if set) hold counts, the first prompt, and project names. Session ids are hashed.

## Files

- `scripts/wrapped.mjs`: the command. It scans, writes this machine's stats file, merges other machines and chat exports, and renders.
- `scripts/lib/scan.mjs` + `scripts/scan-worker.mjs`: run every agent reader on worker threads.
- `scripts/sources/*.mjs`: one reader per agent. `index.mjs` lists them.
- `scripts/chats/*.mjs`: web chat export readers, auto-detected from contents.
- `scripts/lib/common.mjs`: the shared recorder and scoring rules (genres, receipts, tool names).
- `scripts/lib/bundle.mjs`: per-machine stats files, the sync folder, SSH, and duplicate detection.
- `scripts/lib/github.mjs`: the private GitHub repo mailbox (`--add-computer`, `--send`), through the gh CLI.
- `scripts/lib/stats.mjs`, `pricing.mjs`, `prices.json`: the numbers on the slides, and list prices from models.dev.
- `scripts/tools/selftest.mjs`: fixture tests for every format.
- `assets/template.html`: the story player, music, and share card. The data is inlined, so the output is one file.

## Estimates

- Hours are wall-clock time with an agent active, with gaps over 10 minutes cut. Parallel sessions count once; "your agents logged X hours" is the summed total.
- Tokens include cache reads, which are most of every agent's tokens. Copies of a parent's history in forked and subagent logs (Codex, dsh, Grok Build) are counted once.
- Value is tokens times each model's list price, from the built-in models.dev snapshot (or OpenCode's newer local copy). It falls back to the agent's own logged cost when there's no list price. It isn't what a subscriber paid, and the slide says so.
- The top percent compares daily value with Anthropic's published Claude Code figure (about $13 per active day, under $30 for 90% of users), the only per-user benchmark published. The slide footnote says so.
