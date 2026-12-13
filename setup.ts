import {
    cancel,
    confirm,
    intro,
    isCancel,
    log,
    outro,
    password,
    select,
    spinner,
    text,
} from "@clack/prompts"
import { generateText } from "ai"
import {
    ConfigError,
    DEFAULT_MODEL,
    getConfigPath,
    getLlmConfig,
    getTelegramConfig,
    loadConfig,
    maskSecret,
    redact,
    saveConfig,
    type LlmConfig,
    type TelegramConfig,
    type TermiClawConfig,
} from "./config"
import { createModel } from "./ai"

interface ModelOption {
    value: string
    label: string
}

interface TelegramUser {
    id: number
    is_bot?: boolean
    first_name?: string
    last_name?: string
    username?: string
}

interface TelegramUpdate {
    update_id: number
    message?: {
        from?: TelegramUser
    }
}

interface BotInfo {
    id: number
    username: string
    first_name?: string
}

interface TelegramApiResponse<T> {
    ok: boolean
    result?: T
    description?: string
}

function ensure<T>(value: T | symbol): T {
    if (isCancel(value)) {
        cancel("Setup cancelled.")
        process.exit(0)
    }
    return value as T
}

function isInteractive(): boolean {
    return Boolean(process.stdin.isTTY && process.stdout.isTTY)
}

function errorMessage(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error)
    return redact(message).slice(0, 700)
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
    const response = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(15_000),
    })
    const body = (await response.json().catch(() => null)) as
        | (T & { error?: { message?: string } })
        | null

    if (!response.ok) {
        const detail = body?.error?.message
        throw new Error(
            `Request failed (${response.status}${detail ? `: ${detail}` : ""})`,
        )
    }

    return body as T
}

interface OpenRouterModel {
    id?: string
    name?: string
    pricing?: {
        prompt?: string
        completion?: string
    }
    supported_parameters?: string[]
}

async function listOpenRouterModels(): Promise<ModelOption[]> {
    const body = await fetchJson<{ data?: OpenRouterModel[] }>(
        "https://openrouter.ai/api/v1/models",
    )

    const models = (body.data ?? []).filter(
        (model): model is OpenRouterModel & { id: string } =>
            !!model.id && !model.id.startsWith("~"),
    )

    const free = models.filter(
        (model) =>
            model.id.endsWith(":free") ||
            (Number(model.pricing?.prompt) === 0 &&
                Number(model.pricing?.completion) === 0),
    )

    // TermiClaw relies on tool calling, so prefer models that support it.
    const toolCapable = free.filter(
        (model) =>
            !model.supported_parameters ||
            model.supported_parameters.includes("tools"),
    )
    const candidates = toolCapable.length > 0 ? toolCapable : free

    return candidates
        .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id))
        .slice(0, 30)
        .map((model) => ({
            value: model.id,
            label: model.name ? `${model.name} — ${model.id}` : model.id,
        }))
}

async function chooseModel(existing: LlmConfig | undefined): Promise<string> {
    const progress = spinner()
    progress.start("Fetching available models…")
    let fetched: ModelOption[] = []
    try {
        fetched = await listOpenRouterModels()
        progress.stop(
            fetched.length
                ? `Found ${fetched.length} free tool-capable model(s).`
                : "No model list available; enter the model ID manually.",
        )
    } catch (error) {
        progress.error("Could not fetch the OpenRouter model list.")
        log.warn(errorMessage(error))
    }

    const fallback = existing?.model ?? fetched[0]?.value ?? DEFAULT_MODEL

    if (fetched.length === 0) {
        const entered = ensure(
            await text({
                message: "Model ID",
                initialValue: fallback,
                placeholder: DEFAULT_MODEL,
                validate: (value) =>
                    value?.trim() ? undefined : "Model ID is required",
            }),
        )
        return String(entered).trim()
    }

    const options: ModelOption[] = [
        { value: fallback, label: `Use ${fallback}` },
        ...fetched.filter((model) => model.value !== fallback),
        { value: "__other__", label: "Enter another model ID" },
    ]

    const picked = ensure(
        await select({
            message: "Choose a model",
            options,
            initialValue: fallback,
        }),
    )

    if (picked === "__other__") {
        const entered = ensure(
            await text({
                message: "Model ID",
                placeholder: DEFAULT_MODEL,
                validate: (value) =>
                    value?.trim() ? undefined : "Model ID is required",
            }),
        )
        return String(entered).trim()
    }

    return String(picked)
}

function friendlyLlmError(error: unknown): string {
    const message = errorMessage(error)
    const lower = message.toLowerCase()
    const status =
        (error as { statusCode?: number; status?: number } | undefined)
            ?.statusCode ??
        (error as { status?: number } | undefined)?.status

    if (
        status === 401 ||
        lower.includes("401") ||
        lower.includes("unauthorized") ||
        lower.includes("invalid api key")
    ) {
        return `OpenRouter rejected that API key. Check it and try again.\n${message}`
    }

    if (
        status === 404 ||
        lower.includes("404") ||
        lower.includes("model not found") ||
        lower.includes("not a valid model")
    ) {
        return `That model ID isn't available for this key. Pick another model.\n${message}`
    }

    if (
        status === 429 ||
        lower.includes("429") ||
        lower.includes("rate limit")
    ) {
        return `OpenRouter rate-limited the request. Wait a moment and retry, or choose another model.\n${message}`
    }

    if (
        lower.includes("fetch failed") ||
        lower.includes("econnrefused") ||
        lower.includes("network")
    ) {
        return `Could not reach OpenRouter. Check your connection.\n${message}`
    }

    return message
}

async function verifyLlm(candidate: LlmConfig): Promise<"ok" | "retry"> {
    const progress = spinner()
    progress.start(`Verifying OpenRouter / ${candidate.model}…`)

    try {
        const result = await generateText({
            model: createModel(candidate),
            prompt: "Reply with exactly: OK",
            maxOutputTokens: 256,
        })
        const reply = result.text?.trim() || "(model replied)"
        progress.stop(`Model verified: ${reply.slice(0, 60)}`)
        return "ok"
    } catch (error) {
        progress.error("Verification failed")
        log.error(friendlyLlmError(error))

        const action = ensure(
            await select({
                message: "What would you like to do?",
                options: [
                    {
                        value: "retry",
                        label: "Change the key or model and retry",
                    },
                    {
                        value: "save",
                        label: "Save anyway",
                    },
                    { value: "cancel", label: "Cancel setup" },
                ],
            }),
        )

        if (action === "save") {
            log.warn(
                "Saving without a successful test. Re-run `bun run setup` later if needed.",
            )
            return "ok"
        }

        if (action === "cancel") {
            cancel("Setup cancelled.")
            process.exit(0)
        }

        return "retry"
    }
}

async function configureLlm(existing: LlmConfig | undefined): Promise<LlmConfig> {
    let previous = existing

    while (true) {
        log.info("Get an OpenRouter key here: https://openrouter.ai/keys")
        log.info("OpenRouter has free models and works with OpenAI, Anthropic, Google, and more.")

        const currentKey = previous?.apiKey ?? ""
        const entered = ensure(
            await password({
                message: currentKey
                    ? `OpenRouter API key (leave blank to keep ${maskSecret(currentKey)})`
                    : "OpenRouter API key",
                validate: (value) =>
                    currentKey || value?.trim()
                        ? undefined
                        : "API key is required",
            }),
        )
        const apiKey = String(entered ?? "").trim() || currentKey

        const model = await chooseModel(previous)
        const candidate: LlmConfig = { apiKey, model }

        if ((await verifyLlm(candidate)) === "ok") return candidate
        previous = candidate
    }
}

async function configureFirecrawl(existing: string | undefined): Promise<string | undefined> {
    const configure = ensure(
        await confirm({
            message: existing
                ? `Keep or replace your Firecrawl key (${maskSecret(existing)})?`
                : "Add web search/scrape with Firecrawl? (optional)",
            initialValue: !!existing,
        }),
    )

    if (!configure) return existing

    const entered = ensure(
        await password({
            message: existing
                ? "Firecrawl API key (leave blank to keep current)"
                : "Firecrawl API key (leave blank to skip)",
        }),
    )

    const key = String(entered ?? "").trim() || existing
    if (key) log.success("Firecrawl key saved.")
    else log.info("Skipped Firecrawl. fetch_url still works without it.")
    return key
}

async function telegramApi<T>(
    token: string,
    method: string,
    params?: Record<string, string>,
): Promise<T> {
    const url = new URL(`https://api.telegram.org/bot${token}/${method}`)
    for (const [key, value] of Object.entries(params ?? {})) {
        url.searchParams.set(key, value)
    }

    const response = await fetch(url, {
        signal: AbortSignal.timeout(20_000),
    })
    const body = (await response.json().catch(() => null)) as
        | TelegramApiResponse<T>
        | null

    if (!response.ok || !body?.ok) {
        throw new Error(
            body?.description ?? `Telegram API error (${response.status})`,
        )
    }

    return body.result as T
}

async function getBotInfo(token: string): Promise<BotInfo> {
    return telegramApi<BotInfo>(token, "getMe")
}

async function waitForOwner(
    token: string,
    botUsername: string,
): Promise<TelegramUser | null> {
    const progress = spinner()
    progress.start(
        `Open https://t.me/${botUsername} and send /start. Waiting up to 2 minutes…`,
    )

    const deadline = Date.now() + 120_000
    let offset = 0

    while (Date.now() < deadline) {
        let updates: TelegramUpdate[]
        try {
            updates = await telegramApi<TelegramUpdate[]>(
                token,
                "getUpdates",
                {
                    timeout: "10",
                    allowed_updates: JSON.stringify(["message"]),
                    offset: String(offset),
                },
            )
        } catch (error) {
            progress.error("Could not receive Telegram updates")
            log.error(errorMessage(error))
            if (errorMessage(error).includes("409")) {
                log.warn(
                    "Another program is polling this bot. Stop it, then run setup again.",
                )
            }
            return null
        }

        for (const update of updates) {
            offset = update.update_id + 1
            const from = update.message?.from
            if (from && !from.is_bot) {
                const name = from.username
                    ? `@${from.username}`
                    : from.first_name ?? "your account"
                progress.stop(`Found ${name}.`)
                return from
            }
        }
    }

    progress.error("Timed out waiting for /start.")
    return null
}

async function setupTelegram(
    existing?: TelegramConfig,
): Promise<TelegramConfig | undefined> {
    log.info(
        "Create a bot with @BotFather in Telegram: send /newbot, then copy the token.",
    )

    let token = existing?.botToken ?? ""
    let bot: BotInfo | undefined

    while (true) {
        const entered = ensure(
            await password({
                message: token
                    ? "Telegram bot token (leave blank to keep current)"
                    : "Telegram bot token",
                validate: (value) =>
                    token || value?.trim()
                        ? undefined
                        : "Bot token is required",
            }),
        )
        token = String(entered ?? "").trim() || token

        if (!token) {
            log.warn("No bot token provided.")
            return existing
        }

        const progress = spinner()
        progress.start("Checking bot token…")
        try {
            bot = await getBotInfo(token)
            progress.stop(`Connected to @${bot.username}.`)
            break
        } catch (error) {
            progress.error("Telegram rejected that token.")
            log.error(errorMessage(error))
            const retry = ensure(
                await confirm({
                    message: "Try another token?",
                    initialValue: true,
                }),
            )
            if (!retry) return existing
            token = ""
        }
    }

    if (existing?.ownerId && token === existing.botToken) {
        const keep = ensure(
            await confirm({
                message: `Keep the current owner (Telegram ID ${existing.ownerId})?`,
                initialValue: true,
            }),
        )
        if (keep) return { botToken: token, ownerId: existing.ownerId }
    }

    const owner = await waitForOwner(token, bot!.username)

    if (owner) {
        const name = owner.username
            ? `@${owner.username}`
            : owner.first_name ?? "your account"
        const use = ensure(
            await confirm({
                message: `Use ${name} (ID ${owner.id}) as the owner?`,
                initialValue: true,
            }),
        )
        if (use) return { botToken: token, ownerId: String(owner.id) }
    }

    log.warn("Could not detect your Telegram account automatically.")
    const manual = ensure(
        await confirm({
            message: "Enter your numeric Telegram user ID manually instead?",
            initialValue: true,
        }),
    )
    if (!manual) return existing

    const id = ensure(
        await text({
            message:
                "Numeric Telegram user ID (send /start to @userinfobot to find it)",
            validate: (value) =>
                /^\d+$/.test(String(value ?? "").trim())
                    ? undefined
                    : "Enter numbers only",
        }),
    )

    return { botToken: token, ownerId: String(id).trim() }
}

async function configureTelegram(
    existing: TelegramConfig | undefined,
): Promise<TelegramConfig | undefined> {
    if (existing) {
        const reconfigure = ensure(
            await confirm({
                message: `Telegram is connected (owner ID ${existing.ownerId}). Reconfigure it?`,
                initialValue: false,
            }),
        )
        if (!reconfigure) return existing
    } else {
        const connect = ensure(
            await confirm({
                message:
                    "Connect Telegram now so you can use TermiClaw from your phone? (optional)",
                initialValue: true,
            }),
        )
        if (!connect) return undefined
    }

    return setupTelegram(existing)
}

export async function runSetup(): Promise<TermiClawConfig> {
    if (!isInteractive()) {
        throw new ConfigError(
            "Setup needs an interactive terminal. Set OPENROUTER_API_KEY instead — see .env.example.",
        )
    }

    intro("TermiClaw setup")
    log.info(
        `Bring your own key. It stays on this machine at ${getConfigPath()} and is never shared.`,
    )

    let existing: TermiClawConfig | null = null
    try {
        existing = loadConfig()
    } catch (error) {
        log.warn(errorMessage(error))
    }

    const llm = await configureLlm(existing?.llm)
    const firecrawl = await configureFirecrawl(
        existing?.web?.firecrawlApiKey,
    )
    const telegram = await configureTelegram(existing?.telegram)

    const config: TermiClawConfig = {
        version: 1,
        llm,
        web: firecrawl ? { firecrawlApiKey: firecrawl } : undefined,
        telegram,
    }

    const file = saveConfig(config)
    log.success(
        `OpenRouter · ${llm.model} · key ${maskSecret(llm.apiKey)}`,
    )
    outro(
        `Saved to ${file}\nStart TermiClaw with \`bun run start\`.`,
    )
    return config
}

/**
 * Ensure an LLM is configured, launching the wizard if needed. Used by the
 * Telegram command and by the wakeup menu.
 */
export async function ensureLlmConfig(): Promise<void> {
    try {
        getLlmConfig()
        return
    } catch (error) {
        if (!(error instanceof ConfigError)) throw error
    }

    if (!isInteractive()) {
        throw new ConfigError(
            "No LLM configured. Run `bun run setup` in a terminal or set OPENROUTER_API_KEY.",
        )
    }

    log.warn("No LLM configured yet. Starting setup…")
    await runSetup()
}

/**
 * Ensure Telegram is configured. If the user already has an LLM config, only
 * the Telegram section is prompted and the rest of the config is preserved.
 */
export async function ensureTelegramConfig(): Promise<TelegramConfig | null> {
    const current = getTelegramConfig()
    if (current) return current

    if (!isInteractive()) {
        throw new ConfigError(
            "Telegram is not configured. Run `bun run setup` in a terminal or set TELEGRAM_BOT_TOKEN and TELEGRAM_OWNER_ID.",
        )
    }

    log.warn("Telegram is not configured yet.")
    const telegram = await setupTelegram()
    if (!telegram) return null

    let existing: TermiClawConfig | null = null
    try {
        existing = loadConfig()
    } catch {
        // Start a fresh file if the old one is unreadable.
    }

    saveConfig({
        ...(existing ?? { version: 1 }),
        version: 1,
        telegram,
    })
    log.success("Telegram settings saved.")
    return telegram
}
