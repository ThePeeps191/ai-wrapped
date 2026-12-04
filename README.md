# AI Wrapped

Your year with AI, told like Spotify Wrapped. One command reads the history your AI coding agents already keep on your computer (Claude Code, Codex, OpenCode, Grok Build, Pi, DeepSeek dsh, Reasonix, and more). It adds stats from your other computers and any web chat exports you hand it (claude.ai, ChatGPT, Grok, DeepSeek), then builds one story: your hours, your agent lineup, top model, biggest day, the receipts, and your AI personality. It comes with its own music and ends on a share card.

Everything runs locally. Your logs never leave your computers.

An unofficial fan project, not affiliated with Anthropic, OpenAI, xAI, DeepSeek, or Spotify. Forked from [Claude Wrapped](https://github.com/nateherkai/claude-wrapped) by AIS.

| | | | |
|:---:|:---:|:---:|:---:|
| <img src="docs/cover.png" width="180" alt="Cover slide"> | <img src="docs/lineup.png" width="180" alt="Your AI lineup"> | <img src="docs/machines.png" width="180" alt="Stats across two computers"> | <img src="docs/model.png" width="180" alt="Top model"> |
| Cover | Your AI lineup | Every computer | Top model |
| <img src="docs/chat.png" width="180" alt="Web chats"> | <img src="docs/receipts.png" width="180" alt="The receipts"> | <img src="docs/persona.png" width="180" alt="AI personality"> | <img src="docs/summary.png" width="180" alt="Share card"> |
| Web chats | The receipts | Your personality | The share card |

The screenshots use sample data from a made-up user. Yours will show your own numbers.

## What it reads

**AI coding agents on this computer.** It finds them on its own, with no setup:

| Agent | Where it looks (macOS / Linux; Windows uses the same paths under `C:\Users\<you>`) |
|---|---|
| Claude Code | `~/.claude/projects` (plus `history.jsonl` and `stats-cache.json` for days whose transcripts were deleted) |
| Codex (CLI, IDE, app) | `~/.codex/sessions`, `archived_sessions` (including zstd-compressed `.jsonl.zst`) |
| OpenCode | `~/.local/share/opencode/opencode.db` (and older `storage/` JSON) |
| Grok Build | `~/.grok/sessions/**/updates.jsonl` |
| Pi, oh-my-pi | `~/.pi/agent/sessions`, `~/.omp/agent/sessions` |
| DeepSeek dsh (CLI and desktop) | `~/.dsh/sessions` |
| Reasonix | `~/.reasonix` (Windows: `%APPDATA%\reasonix`) |
| Gemini CLI, Qwen Code | `~/.gemini/tmp`, `~/.qwen/projects` |
| Copilot CLI | `~/.copilot/session-state` |
| Antigravity (desktop app and CLI) | `~/.gemini/antigravity`, `~/.gemini/antigravity-ide`, `~/.gemini/antigravity-cli` |
| Kilo Code, Command Code | `~/.local/share/kilo/kilo.db`, `~/.commandcode/projects` |

Each agent's usual env var override works too (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `OPENCODE_DATA_DIR`, `GROK_HOME`, `PI_CODING_AGENT_DIR`, `DSH_HOME`, `REASONIX_HOME`, `GEMINI_CLI_HOME`, `QWEN_HOME`, `COPILOT_HOME`, `ANTIGRAVITY_DIR`, `ANTIGRAVITY_CLI_DIR`). Run `node scripts/wrapped.mjs --sources` to see what it finds.

**Your other computers.** See [Use more than one computer](#use-more-than-one-computer).

**Web chats, if you want them.** These are exports you download from each service. See [Add your web chats](#add-your-web-chats).

## Install

You need Node 22.15 or newer (`node --version`; get it at [nodejs.org](https://nodejs.org)). Node 18 still works, but it skips the agents that store history in SQLite or zstd (OpenCode, Kilo, newer Codex, dsh) and says so.

**As a Claude Code skill.** Open Claude Code and paste:

```
Install the skill from https://github.com/ThePeeps191/ai-wrapped into my ~/.claude/skills/ai-wrapped folder
```

**Or clone it yourself.** Mac or Linux:

```bash
git clone https://github.com/ThePeeps191/ai-wrapped ~/.claude/skills/ai-wrapped
```

Windows (PowerShell):

```powershell
git clone https://github.com/ThePeeps191/ai-wrapped "$env:USERPROFILE\.claude\skills\ai-wrapped"
```

It doesn't need Claude Code. The folder can live anywhere, and any agent that runs shell commands (Codex, OpenCode, Grok Build, and so on) can run it for you.

## Run

In Claude Code, type `/ai-wrapped`. Or run it yourself:

```bash
node ~/.claude/skills/ai-wrapped/scripts/wrapped.mjs
```

It scans, builds the page, and opens it in your browser. Turn the sound on and tap through. At the end, pick a color and save your card.

The page is saved to `~/ai-wrapped/ai-wrapped-<year>.html`. It's one self-contained file.

| Option | What it does |
|---|---|
| `--year 2025` | Build an earlier year |
| `--name Alex` | The name on the cover and card |
| `--chat <export>` | Add a web chat export (repeatable) |
| `--add-computer` | Set up a private GitHub repo for your other computers' stats and print what to paste there |
| `--send <you/repo>` | On another computer: upload its stats to that repo, then stop |
| `--sync <folder>` | Share stats with your other computers through this folder (remembered) |
| `--remote you@host` | Pull another computer's stats over SSH (remembered) |
| `--bundle <file>` | Merge one machine's stats file |
| `--bundle-only` | Write this machine's stats file and stop |
| `--only codex,grok` / `--skip pi` | Limit which agents are read |
| `--sources` | List what it can find here, then stop |
| `--out <folder>`, `--no-open` | Where files go; don't open the browser |

`--forget-remotes`, `--forget-chats` and `--no-sync` clear the remembered settings in `~/.ai-wrapped/config.json`.

## Use more than one computer

Each computer scans only its own logs and writes a small stats file: counts, not your logs. When you build on one machine, it merges every computer's file into one Wrapped.

**The easy way: let the agents do it.** In Claude Code, run `/ai-wrapped` and say yes when it asks about other computers. Or run `node scripts/wrapped.mjs --add-computer` yourself. It creates a private repo on your GitHub, `<you>/ai-wrapped-sync`, as a mailbox, and gives you one sentence to paste into an AI agent on your other computer:

```
Install the AI Wrapped skill from https://github.com/ThePeeps191/ai-wrapped into ~/.claude/skills/ai-wrapped (or update it if it's already there), then use it to send this computer's stats to <you>/ai-wrapped-sync
```

That agent installs AI Wrapped, scans the computer, and uploads its stats file. Go back and build: every build pulls in all your computers, and also drops its own stats in the repo, so any of them can build. Both computers need the [GitHub CLI](https://cli.github.com) signed in to the same account (`gh auth login`). With no agent on the other computer, run the terminal fallback the setup prints, `--send <you>/ai-wrapped-sync`.

Other ways to move the files:

**1. A folder you already sync.** Pick a folder in iCloud Drive, OneDrive, Dropbox, Google Drive or Syncthing, and run this once on each computer:

```bash
node scripts/wrapped.mjs --sync "$HOME/Library/Mobile Documents/com~apple~CloudDocs/AI Wrapped"   # Mac, iCloud Drive
node scripts/wrapped.mjs --sync "$env:USERPROFILE\OneDrive\AI Wrapped"                             # Windows PowerShell, OneDrive
```

Run `--sources` to see a suggested folder for this computer. From then on, every run writes this computer's file into that folder and merges the others. Build on whichever machine you like. If iCloud hasn't downloaded a file yet, the script tells you.

**2. SSH.** From one computer, pull another's stats live:

```bash
node scripts/wrapped.mjs --remote you@macbook.local
```

The other computer needs Node 18+ and key-based SSH (Remote Login on a Mac, `ssh-copy-id` from the building machine). It must be a Mac or Linux box, since the remote command uses a POSIX shell; to pull from a Windows PC, use option 1. AI Wrapped copies its scripts over, runs them there, and reads the stats back. Nothing stays installed.

**3. By hand.** Run `node scripts/wrapped.mjs --bundle-only` on the other computer. Copy the file it prints (in `~/ai-wrapped/machines/`) over any way you like, then build with `--bundle <that file>`.

If the same logs show up on two machines (a synced `~/.claude`, say), the duplicate machine is detected by its session ids and skipped, so nothing counts twice. Each machine's hours are counted in its own local time.

## Add your web chats

Your web chats live on each company's servers. To include them, ask each service for an export, download the zip, and pass it with `--chat` (repeat for each one). You don't need to unzip anything; the service is detected from the file contents.

| Service | How to export | Wait |
|---|---|---|
| claude.ai / Claude Desktop | Settings > Privacy > Export data | Email link, expires in 24 hours. Not from the phone apps. Team/Enterprise owners may need to allow it. Big accounts get several zips: pass them all. |
| ChatGPT | Settings > Data controls > Export data | Email link, up to a few days, expires in 24 hours. Not available on Business/Enterprise. |
| Grok | accounts.x.ai/data (or grok.com Settings > Data) | Email link, usually minutes. |
| DeepSeek | chat.deepseek.com Settings > Data > Export all history | Download link. |

```bash
node scripts/wrapped.mjs --chat ~/Downloads/data-2026-12-01.zip --chat ~/Downloads/chatgpt-export.zip
```

Export paths are remembered, so later runs include them automatically. Chats add time, prompts, words, models, and a chat slide, but no token counts, because the exports don't carry any. If an export reads as zero chats, the script prints which fields it saw. Please open an issue with that output (not your chats).

## Privacy

- Everything runs on your computers. Your logs are never uploaded, and there's no account or API key. The only thing that ever leaves a computer is its stats file, and only to a place you set up for your own computers: your private GitHub repo, your synced folder, or SSH.
- The page shows your first prompt of the year, project folder names, and your longest chat's title. The share card leaves all of those out, so it's safe to post.
- A machine stats file holds counts, your first prompt, and project names, so treat it like the page. Session ids in it are hashed.
- Prices come from a built-in snapshot of public list prices ([models.dev](https://models.dev)); nothing is fetched.

## Estimates

- **Hours** are wall-clock time with an agent working or being prompted. Gaps over 10 minutes are cut, and parallel sessions count once. "Your agents logged X hours" is the summed total.
- **Tokens** include cache reads, which are most of any agent's tokens. Many dashboards leave cache reads out, which is why they can look 10 to 20 times lower. Forked and subagent sessions that copy their parent's history are only counted once.
- **Value** is your tokens times each model's public list price. Where a model has no list price, the agent's own logged cost is used. If you're on a subscription, this is not what you paid.
- **Top percent** compares your daily value with the only published per-user figure, Anthropic's for Claude Code (about $13 per active day on average, under $30 for 90% of users). It's an estimate, and the slide says so.

## Want a full year next time?

Claude Code deletes transcripts older than 30 days by default. AI Wrapped fills in older days from its stats cache, but to keep everything, add this to `~/.claude/settings.json`:

```json
{ "cleanupPeriodDays": 400 }
```

Gemini CLI also deletes chats after 30 days by default (`general.sessionRetention`).

## Contributing

`node scripts/tools/selftest.mjs` builds a fake home folder with every supported format and checks the counts. It runs the same on macOS, Linux and Windows. To add an agent, add a reader in `scripts/sources/` (see `index.mjs` for the shape) and a fixture to the self-test. `node scripts/tools/build-prices.mjs` refreshes the price snapshot.

## License

MIT.
