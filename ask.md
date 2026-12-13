# TermiClaw

> **Note:** This file is kept as legacy feature notes. See [README.md](README.md) for current setup, providers, and usage.

A terminal AI assistant that helps you work with your codebase — right from the CLI or Telegram.

TermiClaw lets you ask questions about your project, let an AI agent make code changes, or generate a step-by-step plan for a goal. Every file change is **staged first** and only applied after you approve it, so you're always in control.

## Features

- **Agent mode** — Give a task; the agent reads your codebase, creates/edits files, creates folders, and runs shell commands (up to 40 steps). All mutations are staged and applied only after approval.
- **Ask mode** — Ask a question about your codebase or the web. Read-only tools plus web search/scrape; optionally save the answer to a `.md` file.
- **Plan mode** — Describe a goal, get a step-by-step plan, pick which steps to run, and execute them.
- **Telegram mode** — Same capabilities (`/ask`, `/agent`, `/plan`) from your phone via a Telegram bot.
- **Web tools** — Search the web, scrape a URL to markdown, or fetch raw URL content (via Firecrawl).

## Requirements

- [Bun](https://bun.com) (v1.4+) — runtime & package manager
- An [OpenRouter](https://openrouter.ai) account + API key
- A [Firecrawl](https://firecrawl.dev) API key (for web tools)
- *(Optional)* A Telegram bot token (for Telegram mode)

## Setup

```bash
bun install
```

Create a `.env` file in the project root:

```env
# Required — AI model (via OpenRouter)
OPENROUTER_API_KEY=sk-or-...
OPENROUTER_DEFAULT_MODEL=openai/gpt-4o-mini

# Required for web tools (search / crawl / fetch)
FIRECRAWL_API_KEY=fc-...

# Optional — only for Telegram mode
TELEGRAM_BOT_TOKEN=...
TELEGRAM_OWNER_ID=123456789
```

> The OpenRouter model id is whatever model you have access to on OpenRouter (e.g. `google/gemini-2.5-flash`, `anthropic/claude-sonnet-4`).

## Usage

```bash
bun run index.ts wakeup
# or, once linked as a binary:
termiclaw wakeup
```

On startup you'll get the TermiClaw banner and a mode picker:

```
Which mode do you want to use?
  CLI        → Agent / Ask / Plan sub-modes
  Telegram   → Start the bot (sends a welcome DM to the owner)
  EXIT
```

### CLI sub-modes

| Mode   | What it does |
|--------|--------------|
| Agent  | Executes a task in your codebase with full tools, then asks for approval before applying changes. |
| Ask    | Answers questions using read-only workspace tools + web. Can save the answer to a `.md` file. |
| Plan   | Generates a plan for a goal, lets you select steps, then executes them. |

### Telegram commands

```
/ask    Ask a question about the codebase
/agent  Let the agent modify your codebase
/plan   Generate a step-by-step plan for a goal
```

## Project structure

```
index.ts            CLI entry point (commander)
tui/
  Wakeup.ts         Banner + mode picker
  terminal-md.ts    Markdown rendering in the terminal
ai/
  ai.config.ts      OpenRouter model provider setup
modes/
  cli.ts            CLI mode menu (Agent / Ask / Plan)
  agent/            Agent mode: orchestrator, tools, approval flow, diff view
  ask/              Ask mode: Q&A with read/web tools, save-to-md
  plan/             Plan mode: planner, step selection, web tools
  telegram/         Telegram bot (handlers, auth, sessions)
```

## Tech stack

- **Bun** + **TypeScript** — runtime and language
- **Vercel AI SDK** (`ai`) + **OpenRouter** — model calls & tool-loop agents
- **Firecrawl** — web search, scraping, and fetching
- **Telegraf** — Telegram bot
- **Commander** + **@clack/prompts** — CLI & interactive prompts
- **Chalk**, **Figlet**, **marked-terminal** — colorful terminal UI

## Scripts

```bash
bun run index.ts wakeup   # start the app
bun check                 # typecheck
bun fmt                   # format code
```

## Safety

Nothing is written to disk without your approval. In Agent and Plan modes every create / modify / delete / shell action is staged and shown for review first; reject the approval flow and everything is discarded. Ask mode is read-only (except optionally saving its own answer file).
