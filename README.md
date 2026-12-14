# TermiClaw

A terminal AI assistant for your codebase — use it from the CLI or from Telegram, with **your own API keys**.

TermiClaw can answer questions about a project, let an agent make code changes, or generate and execute a step-by-step plan. Every file change is **staged first** and only applied after you approve it.

> **Bring your own key (BYOK).** TermiClaw is self-hosted. Nothing is proxied through a shared server, there is no telemetry, and your keys stay on your machine.

## Features

- **Agent mode** — Describe a task. The agent reads your codebase, creates/edits files, creates folders, and runs shell commands. All mutations are staged for approval.
- **Ask mode** — Ask a question about your codebase. Read-only tools, optional web search, and an optional save-to-Markdown step.
- **Plan mode** — Describe a goal, get a plan, choose which steps to run, then execute them.
- **Telegram mode** — Use `/ask`, `/agent`, and `/plan` from your phone through your own private bot.
- **Web tools** — `fetch_url` works out of the box. Add an optional [Firecrawl](https://firecrawl.dev) key to enable `web_search` and `web_crawl`.
- **One key, many models** — OpenRouter gives you access to OpenAI, Anthropic, Google, Meta, and free models with a single API key.

## Quickstart

**Requirements:** [Bun](https://bun.com) 1.4+ and an [OpenRouter](https://openrouter.ai) API key.

```bash
git clone https://github.com/Arhaan-dev/Termiclaw.git termiclaw
cd termiclaw
bun install
bun run setup
bun run start
```

`bun run setup` is a one-time wizard. It asks for your OpenRouter key, verifies it with a real request, and saves the config to `~/.termiclaw/config.json` with `0600` permissions. It can also pair your Telegram bot for you.

On later runs:

```bash
bun run start      # banner → choose CLI or Telegram
bun run wakeup     # same thing, explicit command name
bun run telegram   # start the bot directly (useful on a VPS)
bun run setup      # change your key, model, or Telegram settings
```

If no config exists, `bun run start` launches the wizard automatically.

### Prefer `termiclaw wakeup`?

Link the package once:

```bash
cd /path/to/termiclaw
bun link
```

Then the installed command works from anywhere:

```bash
termiclaw              # same as wakeup
termiclaw wakeup       # explicit
termiclaw setup
termiclaw telegram
```

`bun run start` is just the no-link-required shortcut for a fresh clone.

### Use it on another project

The config is global; the **current working directory** is the codebase TermiClaw sees. Either run the entry point from your project:

```bash
cd ~/projects/my-app
bun /path/to/termiclaw/index.ts
```

Or link it once and use the `termiclaw` command anywhere:

```bash
cd /path/to/termiclaw
bun link

cd ~/projects/my-app
termiclaw
```

## Provider

TermiClaw uses **OpenRouter** only. One key covers OpenAI, Anthropic, Google, Meta, and many free models, so setup stays small.

1. Create a key at [openrouter.ai/keys](https://openrouter.ai/keys).
2. Run `bun run setup` and paste it.
3. Pick a free model from the list, or keep `openrouter/auto`.

The wizard fetches the current free, tool-capable models, so you can pick one instead of guessing an ID.

## Telegram setup

1. In Telegram, message [@BotFather](https://t.me/BotFather) and send `/newbot`.
2. Pick a name and username, then copy the bot token.
3. Run `bun run setup` and paste the token when asked.
4. The wizard validates the token, prints your bot link, and waits for you to open it and send `/start`.
5. It detects your Telegram user ID and asks you to confirm it.

Only that Telegram account can use the bot. Commands:

```
/ask    Ask a question about the codebase
/agent  Let the agent modify your codebase
/plan   Generate a step-by-step plan
/help   Show the welcome message
```

Approve or reject file changes with the inline buttons. Agent changes are never applied without approval.

## Configuration

The wizard writes `~/.termiclaw/config.json`:

```json
{
  "version": 1,
  "llm": {
    "apiKey": "sk-or-...",
    "model": "openrouter/auto"
  },
  "web": {
    "firecrawlApiKey": "fc-..."
  },
  "telegram": {
    "botToken": "123456:ABC...",
    "ownerId": "123456789"
  }
}
```

Environment variables are an optional fallback for CI or headless setups. They fill in missing values; the config file wins when both are present.

| Setting | Environment variable |
| --- | --- |
| OpenRouter key / model | `OPENROUTER_API_KEY`, `OPENROUTER_DEFAULT_MODEL` |
| Firecrawl | `FIRECRAWL_API_KEY` |
| Telegram | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_OWNER_ID` |
| Config path override | `TERMICLAW_CONFIG` |
| Skill directories | `SKILLS_DIRS` |

See [`.env.example`](.env.example) for a copy-paste template.

## Usage

On startup you get the TermiClaw banner and a mode picker:

```
Which mode do you want to use?
  CLI        → Agent / Ask / Plan sub-modes
  Telegram   → Start the bot
  EXIT
```

| Mode | What it does |
| --- | --- |
| Agent | Executes a task with read/write tools, then asks for approval before applying changes. |
| Ask | Answers questions with read-only tools and optional web access. Can save the answer to a `.md` file. |
| Plan | Generates a plan, lets you select steps, then executes them. |

## Safety

- Nothing is written to disk without your approval in Agent and Plan modes. Every create, edit, delete, and shell action is staged and shown for review.
- Ask mode is read-only, except for optionally saving its own answer file.
- Secrets are stored locally with `0600` permissions. Keys are redacted from errors and Telegram messages.
- Web search and scraping are optional. Without a Firecrawl key, only `fetch_url` is available.

## Project structure

```
index.ts              CLI entry point (setup / telegram / wakeup)
config.ts             Config loading, validation, permissions, redaction
setup.ts              Interactive setup wizard
ai/
  ai.config.ts        OpenRouter model factory
modes/
  cli.ts              CLI mode menu (Agent / Ask / Plan)
  agent/              Agent mode: tools, staging, approval, diff view
  ask/                Ask mode: Q&A and save-to-Markdown
  plan/               Plan mode: planner, step selection, web tools
  telegram/           Telegram bot: handlers, auth, sessions
tui/
  Wakeup.ts           Banner and mode picker
  terminal-md.ts      Terminal Markdown rendering
```

## Troubleshooting

**"OpenRouter rejected that API key"** — Re-run `bun run setup` and paste a fresh key.

**"That model ID isn't available for this key"** — Pick another model in the wizard, or check the OpenRouter model catalog.

**Rate limits (429)** — Free tiers have request limits. Wait, or switch to another model.

**Telegram bot won't start / `409` conflict** — Another process is polling the same bot token. Stop the other TermiClaw instance (or any other bot using that token), then retry.

**Telegram setup never detects `/start`** — Make sure you opened the exact bot link printed by the wizard. As a fallback, send `/start` to [@userinfobot](https://t.me/userinfobot) and enter the numeric ID manually.

**Web search is missing** — Add an optional Firecrawl key via `bun run setup`. `fetch_url` still works without it.

## Tech stack

- **Bun** + **TypeScript**
- **Vercel AI SDK** (`ai`) with the OpenRouter provider
- **Telegraf** for Telegram
- **Commander** and **@clack/prompts** for the CLI and wizard
- **Chalk**, **Figlet**, **marked-terminal** for terminal output
- **Firecrawl** (optional) for web search and scraping

## Development

```bash
bun check    # typecheck
bun test     # unit tests
bun fmt      # format
```

## Roadmap

- A standalone documentation site (HTML/CSS/JS) built from this README.
- Better free-model discovery and presets.
- Optional Docker and systemd examples for always-on Telegram deployments.
