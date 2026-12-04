# AI Wrapped

**Your year with AI, told like Spotify Wrapped.**

AI Wrapped reads the history your coding agents already keep on your computer, merges in your other computers and any web chats you export, and turns it into a short story with music: your hours, your agent lineup, top model, biggest day, and an AI personality. It ends on a card you can share.

It runs locally. Your logs never leave your machines.

<p align="center">
  <img src="docs/cover.png" width="160" alt="Cover">
  <img src="docs/lineup.png" width="160" alt="Your AI lineup">
  <img src="docs/model.png" width="160" alt="Top model">
  <img src="docs/persona.png" width="160" alt="AI personality">
  <img src="docs/summary.png" width="160" alt="Share card">
</p>
<p align="center"><sub>Sample data from a made-up user.</sub></p>

## Quick start

You need [Node](https://nodejs.org) 22.15 or newer.

```bash
git clone https://github.com/ThePeeps191/ai-wrapped ~/.claude/skills/ai-wrapped
node ~/.claude/skills/ai-wrapped/scripts/wrapped.mjs
```

The page opens in your browser. Turn the sound on and tap through.

**Using Claude Code?** After cloning, type `/ai-wrapped`. The agent checks what's on your computer, asks whether you want to add another computer or your web chats, walks you through either, and builds the Wrapped.

## What it reads

**Coding agents**, found automatically:

| | | |
|---|---|---|
| Claude Code | Codex | OpenCode |
| Grok Build | Gemini CLI | Antigravity (app and CLI) |
| Copilot CLI | Qwen Code | DeepSeek dsh |
| Reasonix | Pi and oh-my-pi | Kilo Code, Command Code |

**Web chats**, from exports you download: claude.ai, ChatGPT, Grok and DeepSeek.

**Your other computers**, through a private GitHub repo, a synced folder, or SSH.

Run `node scripts/wrapped.mjs --sources` to see what it finds on a computer.

<details>
<summary>Where each agent's history lives</summary>

Paths are the same on macOS, Linux and Windows, relative to your home folder (`C:\Users\<you>` on Windows).

| Agent | Path | Override |
|---|---|---|
| Claude Code | `~/.claude/projects`, plus `history.jsonl` and `stats-cache.json` | `CLAUDE_CONFIG_DIR` |
| Codex | `~/.codex/sessions`, `~/.codex/archived_sessions` | `CODEX_HOME` |
| OpenCode | `~/.local/share/opencode/opencode.db` | `OPENCODE_DATA_DIR` |
| Grok Build | `~/.grok/sessions` | `GROK_HOME` |
| Gemini CLI | `~/.gemini/tmp` | `GEMINI_CLI_HOME` |
| Antigravity | `~/.gemini/antigravity`, `antigravity-ide`, `antigravity-cli` | `ANTIGRAVITY_DIR`, `ANTIGRAVITY_CLI_DIR` |
| Copilot CLI | `~/.copilot/session-state` | `COPILOT_HOME` |
| Qwen Code | `~/.qwen/projects` | `QWEN_HOME` |
| DeepSeek dsh | `~/.dsh/sessions` | `DSH_HOME` |
| Reasonix | `~/.reasonix` (Windows: `%APPDATA%\reasonix`) | `REASONIX_HOME` |
| Pi, oh-my-pi | `~/.pi/agent/sessions`, `~/.omp/agent/sessions` | `PI_CODING_AGENT_DIR` |
| Kilo Code | `~/.local/share/kilo/kilo.db` | `KILO_DATA_DIR` |
| Command Code | `~/.commandcode/projects` | |

</details>

## Add another computer

Each computer scans its own logs and produces a small stats file (counts, not logs). The computer you build on merges them all.

The simplest setup uses a private GitHub repo as a mailbox. You need the [GitHub CLI](https://cli.github.com) signed in (`gh auth login`) on both computers.

1. On the computer that builds your Wrapped:

   ```bash
   node scripts/wrapped.mjs --add-computer
   ```

   This creates a private repo, `<you>/ai-wrapped-sync`, and prints a sentence to paste on the other computer.

2. On the other computer, paste that sentence into Claude Code (or any agent that can run commands). It installs AI Wrapped and sends that computer's stats. Without an agent, run:

   ```bash
   node scripts/wrapped.mjs --send <you>/ai-wrapped-sync
   ```

3. Build as usual. Every build pulls in your other computers.

If the same logs end up on two computers, the duplicate is detected and counted once.

<details>
<summary>Other ways to connect computers</summary>

| Method | Setup | Notes |
|---|---|---|
| Synced folder | `--sync "<folder>/AI Wrapped"` on each computer | iCloud Drive, OneDrive, Dropbox, Google Drive or Syncthing |
| SSH | `--remote you@host` | The other computer must be macOS or Linux with Node and key-based SSH |
| By hand | `--bundle-only` there, then `--bundle <file>` here | Copy the file any way you like |

</details>

## Add your web chats

Request an export from each service, download the zip, and pass it with `--chat`. You don't need to unzip it.

| Service | Where to request it |
|---|---|
| claude.ai | Settings → Privacy → Export data |
| ChatGPT | Settings → Data controls → Export data |
| Grok | [accounts.x.ai/data](https://accounts.x.ai/data) |
| DeepSeek | Settings → Data → Export all history |

```bash
node scripts/wrapped.mjs --chat ~/Downloads/chatgpt-export.zip --chat ~/Downloads/claude-export.zip
```

Export links usually arrive by email and expire after a day, so download them promptly. Exports are remembered, so later runs include them. Chats add time, prompts and models but no token counts, since exports don't include them.

## Options

| Option | Description |
|---|---|
| `--year 2025` | Build a different year |
| `--name Alex` | Name shown on the cover and card |
| `--chat <file>` | Add a web chat export (repeatable) |
| `--add-computer` | Set up the GitHub mailbox for another computer |
| `--send <you/repo>` | Send this computer's stats to the mailbox |
| `--sync <folder>` | Share stats through a synced folder |
| `--remote <host>` | Pull another computer's stats over SSH |
| `--bundle <file>` | Merge a stats file from another computer |
| `--only codex,grok` | Read only these agents (`--skip` to exclude) |
| `--sources` | List what's found on this computer |
| `--out <folder>` | Where to save the page (default `~/ai-wrapped`) |
| `--no-open` | Don't open the browser |

Settings like `--sync`, `--remote` and `--chat` are saved in `~/.ai-wrapped/config.json`. Clear them with `--no-sync`, `--forget-remotes` or `--forget-chats`.

## Privacy

- Your logs are read in place and never uploaded. There's no account and no API key.
- A computer's stats file holds counts, your first prompt, and project names. It goes only where you send it: your private repo, your synced folder, or over SSH.
- The page shows your first prompt and project names. The share card leaves them out, so it's safe to post.

## How the numbers work

<details>
<summary>Hours, tokens, value and percentile</summary>

- **Hours** count wall-clock time while an agent is working or being prompted, cutting gaps longer than 10 minutes. Parallel sessions count once.
- **Tokens** include cache reads, which are most of an agent's tokens. Many dashboards leave them out, which is why they can show 10 to 20 times less. Forked and subagent sessions that copy their parent's history are only counted once.
- **Value** is your tokens multiplied by each model's public list price, from a built-in snapshot of [models.dev](https://models.dev). If you're on a subscription, this isn't what you paid.
- **Top percent** compares your daily value with Anthropic's published Claude Code figure (about $13 per active day). It's the only per-user benchmark published, so treat it as a rough estimate.

</details>

## FAQ

**Why is part of my year missing?**
Claude Code deletes transcripts after 30 days by default. AI Wrapped fills older days in from its stats cache, but to keep everything, add `"cleanupPeriodDays": 400` to `~/.claude/settings.json`. Gemini CLI also clears chats after 30 days.

**Does it work on older Node versions?**
Node 18 works but skips agents that store history in SQLite or zstd (OpenCode, Kilo, Antigravity, newer Codex, dsh). It tells you which ones.

**Can I run it without Claude Code?**
Yes. It's a plain Node script with no dependencies. Any agent that can run commands can run it for you, or you can run it yourself.

## Contributing

`node scripts/tools/selftest.mjs` checks every supported format against sample data, and runs on macOS, Linux and Windows. To add an agent, write a reader in `scripts/sources/` and add a sample to the self-test. `node scripts/tools/build-prices.mjs` refreshes model prices.

## Credits

Forked from [Claude Wrapped](https://github.com/nateherkai/claude-wrapped) by AIS. An unofficial fan project, not affiliated with Anthropic, OpenAI, Google, xAI, DeepSeek or Spotify.

MIT License.
