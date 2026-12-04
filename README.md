<div align="center">

<img src="docs/hero.jpg" alt="AI Wrapped: Spotify Wrapped for your coding agents" width="100%">

# AI Wrapped

### Spotify Wrapped for your AI coding agents.

Every agent, every model, every computer, wrapped into one story you can tap through and share.

[![Node 22.15+](https://img.shields.io/badge/node-22.15%2B-3c873a?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-C8F43A?style=flat-square)](#)
[![Runs locally](https://img.shields.io/badge/runs-100%25%20local-6C4BFF?style=flat-square)](#-private-by-design)
[![macOS · Windows · Linux](https://img.shields.io/badge/macOS%20·%20Windows%20·%20Linux-161412?style=flat-square)](#)
[![MIT](https://img.shields.io/badge/license-MIT-E2653A?style=flat-square)](LICENSE)

[**Quick start**](#-quick-start) · [**What you get**](#-what-you-get) · [**Multiple computers**](#-all-your-computers-one-wrapped) · [**Web chats**](#-web-chats-too) · [**Privacy**](#-private-by-design)

</div>

<br>

<table>
<tr>
<td width="38%" align="center"><img src="docs/story.gif" width="300" alt="Tapping through an AI Wrapped story"></td>
<td>

### Your year, by the numbers

AI Wrapped reads the history your coding agents already keep on disk and turns it into a full-screen story, with a soundtrack that builds as the reveals get bigger:

- ⏱️ **Hours** you spent with AI, after you guess them in a quiz
- 🤖 **Your AI lineup:** every agent you used, ranked
- 🏆 **Your top model**, across every lab
- 📅 **Your biggest day**, longest streak and peak hour
- 🧾 **The receipts:** "You're absolutely right", please and thank you, Esc presses
- 💸 **What it was worth** at API prices
- 🧬 **Your AI personality**, one of 13 types
- 🖼️ **A share card**, 1080×1920 in four colors

</td>
</tr>
</table>

## ⚡ Quick start

```bash
git clone https://github.com/ThePeeps191/ai-wrapped ~/.claude/skills/ai-wrapped
node ~/.claude/skills/ai-wrapped/scripts/wrapped.mjs
```

That's it. It finds your agents, builds the page, and opens it. **Turn your sound on.**

> [!TIP]
> **In Claude Code, just type `/ai-wrapped`.** The agent checks what's on your computer, offers to add your other computers and web chats, walks you through each step, and hands you the finished page.

## 🤖 Works with

<table>
<tr>
<td><b>Claude Code</b></td><td><b>Codex</b></td><td><b>OpenCode</b></td><td><b>Grok Build</b></td>
</tr>
<tr>
<td><b>Gemini CLI</b></td><td><b>Antigravity</b></td><td><b>Copilot CLI</b></td><td><b>Qwen Code</b></td>
</tr>
<tr>
<td><b>DeepSeek dsh</b></td><td><b>Reasonix</b></td><td><b>Pi / oh-my-pi</b></td><td><b>Kilo · Command Code</b></td>
</tr>
<tr>
<td>💬 <b>claude.ai</b></td><td>💬 <b>ChatGPT</b></td><td>💬 <b>Grok</b></td><td>💬 <b>DeepSeek</b></td>
</tr>
</table>

Agents are found automatically on macOS, Windows and Linux. The 💬 chat apps come from exports you download.

## 🎬 What you get

<div align="center">
<img src="docs/hours.jpg" width="19%" alt="Hours with AI">
<img src="docs/lineup.jpg" width="19%" alt="Your AI lineup">
<img src="docs/model.jpg" width="19%" alt="Top model">
<img src="docs/receipts.jpg" width="19%" alt="The receipts">
<img src="docs/clock.jpg" width="19%" alt="Your AI clock">
<br>
<img src="docs/machines.jpg" width="19%" alt="Every computer">
<img src="docs/chat.jpg" width="19%" alt="Web chats">
<img src="docs/value.jpg" width="19%" alt="What it was worth">
<img src="docs/persona.jpg" width="19%" alt="AI personality">
<img src="docs/summary.jpg" width="19%" alt="Share card">
<br><sub>Sample data from a made-up user. Yours will show your own numbers.</sub>
</div>

## 🔢 It counts every token

Most usage dashboards leave out cache reads, which are usually **90%+ of an agent's tokens**, or miss logs entirely (newer Codex compresses its sessions). That's why they can read 10× low.

AI Wrapped counts cache reads, reads compressed and SQLite logs, and counts copies of history in forked and subagent sessions only once. Totals were checked against each agent's own records: OpenCode's database, Codex's thread table and Grok Build's `usage.json`.

## 💻 All your computers, one Wrapped

Use agents on a laptop *and* a desktop? Add the other one in about a minute:

```bash
node scripts/wrapped.mjs --add-computer
```

This creates a private GitHub repo as a mailbox and prints one sentence to paste into an agent on your other computer. That agent installs AI Wrapped, scans, and sends back a small stats file (counts, never logs). Every build after that includes both computers. Duplicate logs are detected and counted once.

<details>
<summary>No GitHub? Other ways to connect computers</summary>

| Method | How |
|---|---|
| Synced folder | `--sync "<iCloud / OneDrive / Dropbox folder>/AI Wrapped"` on each computer |
| SSH | `--remote you@host` (macOS or Linux, key-based SSH, Node installed) |
| By hand | `--bundle-only` on one computer, `--bundle <file>` on the other |

</details>

## 💬 Web chats too

Add your chats from the web apps. Request an export, download the zip, and pass it in:

```bash
node scripts/wrapped.mjs --chat ~/Downloads/chatgpt-export.zip
```

| | Export from |
|---|---|
| **claude.ai** | Settings → Privacy → Export data |
| **ChatGPT** | Settings → Data controls → Export data |
| **Grok** | [accounts.x.ai/data](https://accounts.x.ai/data) |
| **DeepSeek** | Settings → Data → Export all history |

The service is detected automatically, and exports are remembered for next time.

## 🔒 Private by design

- **Your logs never leave your computer.** They're read in place. No account, no API key, no telemetry.
- **The share card is safe to post.** It leaves out your prompts and project names.
- **Other computers share counts only.** Stats go only where you send them: your private repo, your own synced folder, or SSH.

## 🛠️ Options

<details>
<summary>All command-line options</summary>

| Option | Description |
|---|---|
| `--year 2025` | Build a different year |
| `--name Alex` | Name on the cover and card |
| `--chat <file>` | Add a web chat export (repeatable) |
| `--add-computer` | Set up the GitHub mailbox for another computer |
| `--send <you/repo>` | Send this computer's stats to the mailbox |
| `--sync <folder>` | Share stats through a synced folder |
| `--remote <host>` | Pull another computer's stats over SSH |
| `--bundle <file>` | Merge a stats file from another computer |
| `--only codex,grok` / `--skip pi` | Choose which agents to read |
| `--sources` | Show what's found on this computer |
| `--out <folder>` | Output folder (default `~/ai-wrapped`) |
| `--no-open` | Don't open the browser |

Saved settings live in `~/.ai-wrapped/config.json`. Clear them with `--no-sync`, `--forget-remotes` or `--forget-chats`.

</details>

<details>
<summary>Where each agent's history lives</summary>

Relative to your home folder (`C:\Users\<you>` on Windows).

| Agent | Path | Override |
|---|---|---|
| Claude Code | `~/.claude/projects` | `CLAUDE_CONFIG_DIR` |
| Codex | `~/.codex/sessions` | `CODEX_HOME` |
| OpenCode | `~/.local/share/opencode` | `OPENCODE_DATA_DIR` |
| Grok Build | `~/.grok/sessions` | `GROK_HOME` |
| Gemini CLI | `~/.gemini/tmp` | `GEMINI_CLI_HOME` |
| Antigravity | `~/.gemini/antigravity`, `antigravity-cli` | `ANTIGRAVITY_DIR` |
| Copilot CLI | `~/.copilot/session-state` | `COPILOT_HOME` |
| Qwen Code | `~/.qwen/projects` | `QWEN_HOME` |
| DeepSeek dsh | `~/.dsh/sessions` | `DSH_HOME` |
| Reasonix | `~/.reasonix` (Windows: `%APPDATA%\reasonix`) | `REASONIX_HOME` |
| Pi, oh-my-pi | `~/.pi/agent`, `~/.omp/agent` | `PI_CODING_AGENT_DIR` |
| Kilo Code | `~/.local/share/kilo` | `KILO_DATA_DIR` |
| Command Code | `~/.commandcode/projects` | |

</details>

<details>
<summary>How hours, value and percentile are calculated</summary>

- **Hours** are wall-clock time with an agent working or being prompted, cutting gaps over 10 minutes. Parallel sessions count once.
- **Value** is your tokens times each model's public list price, from a [models.dev](https://models.dev) snapshot. If you're on a subscription, it isn't what you paid.
- **Top percent** compares your daily value with Anthropic's published Claude Code figure (about $13 per active day), the only per-user benchmark out there. Treat it as a rough estimate.

</details>

## ❓ FAQ

<details>
<summary><b>Why does my year start in November?</b></summary>

Claude Code deletes transcripts after 30 days by default. AI Wrapped fills older days in from its stats cache, but for a full year next time, add `"cleanupPeriodDays": 400` to `~/.claude/settings.json`.
</details>

<details>
<summary><b>Do I need Claude Code?</b></summary>

No. It's a plain Node script with zero dependencies. Run it yourself, or ask any agent that can run commands (Codex, OpenCode, Grok Build…) to run it.
</details>

<details>
<summary><b>Older Node?</b></summary>

Node 18 works but skips agents that store history in SQLite or zstd (OpenCode, Kilo, Antigravity, newer Codex, dsh), and tells you which.
</details>

## 🤝 Contributing

Want your favorite agent supported? Add a reader in [`scripts/sources/`](scripts/sources) and a sample to the self-test:

```bash
node scripts/tools/selftest.mjs   # checks every format, runs on macOS, Windows and Linux
```

<div align="center">

<br>

**Made something fun with it? Post your card.** ✨

<sub>Forked from <a href="https://github.com/nateherkai/claude-wrapped">Claude Wrapped</a> by AIS. An unofficial fan project, not affiliated with Anthropic, OpenAI, Google, xAI, DeepSeek or Spotify. MIT License.</sub>

</div>
