import fs from "fs";
import path from "path";
import { homedir } from "os";

export interface LlmConfig {
    apiKey: string;
    model: string;
}

export interface TelegramConfig {
    botToken: string;
    ownerId: string;
}

export interface TermiClawConfig {
    version: 1;
    llm?: LlmConfig;
    web?: {
        firecrawlApiKey?: string;
    };
    telegram?: TelegramConfig;
}

export class ConfigError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "ConfigError";
    }
}

export const DEFAULT_MODEL = "openrouter/auto";

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function normalizeLlm(raw: unknown): LlmConfig | undefined {
    if (!isRecord(raw)) return undefined;

    return {
        apiKey: text(raw.apiKey) ?? "",
        model: text(raw.model) ?? DEFAULT_MODEL,
    };
}

function normalizeTelegram(raw: unknown): TelegramConfig | undefined {
    if (!isRecord(raw)) return undefined;

    const botToken = text(raw.botToken);
    const ownerId = text(raw.ownerId);
    if (!botToken || !ownerId) return undefined;

    return { botToken, ownerId };
}

function normalizeConfig(raw: unknown): TermiClawConfig {
    if (!isRecord(raw)) {
        throw new ConfigError(
            "Config file is not a JSON object. Run `bun run setup` to recreate it.",
        );
    }

    const llm = normalizeLlm(raw.llm);
    const telegram = normalizeTelegram(raw.telegram);

    const web = isRecord(raw.web) && text(raw.web.firecrawlApiKey)
        ? { firecrawlApiKey: text(raw.web.firecrawlApiKey)! }
        : undefined;

    if (!llm && !telegram && !web) {
        throw new ConfigError(
            "Config file is empty or incomplete. Run `bun run setup` to configure TermiClaw.",
        );
    }

    return { version: 1, llm, telegram, web };
}

function envLlm(): LlmConfig | undefined {
    const apiKey = text(process.env.OPENROUTER_API_KEY);
    if (!apiKey) return undefined;

    return {
        apiKey,
        model: text(process.env.OPENROUTER_DEFAULT_MODEL) ?? DEFAULT_MODEL,
    };
}

function envTelegram(): TelegramConfig | undefined {
    const botToken = text(process.env.TELEGRAM_BOT_TOKEN);
    const ownerId = text(process.env.TELEGRAM_OWNER_ID);
    if (!botToken || !ownerId) return undefined;
    return { botToken, ownerId };
}

function envConfig(): TermiClawConfig | null {
    const llm = envLlm();
    const telegram = envTelegram();
    const firecrawlApiKey = text(process.env.FIRECRAWL_API_KEY);
    const web = firecrawlApiKey ? { firecrawlApiKey } : undefined;

    if (!llm && !telegram && !web) return null;
    return { version: 1, llm, telegram, web };
}

function mergeLlm(
    fileLlm: LlmConfig | undefined,
    env: LlmConfig | undefined,
): LlmConfig | undefined {
    if (!fileLlm) return env;

    return {
        apiKey: fileLlm.apiKey || env?.apiKey || "",
        model: fileLlm.model || env?.model || DEFAULT_MODEL,
    };
}

function mergeTelegram(
    fileTelegram: TelegramConfig | undefined,
    env: TelegramConfig | undefined,
): TelegramConfig | undefined {
    if (!fileTelegram) return env;
    if (!env) return fileTelegram;

    return {
        botToken: fileTelegram.botToken || env.botToken,
        ownerId: fileTelegram.ownerId || env.ownerId,
    };
}

export function getConfigPath(): string {
    const override = text(process.env.TERMICLAW_CONFIG);
    return override ?? path.join(homedir(), ".termiclaw", "config.json");
}

export function loadConfig(): TermiClawConfig | null {
    const file = getConfigPath();
    if (!fs.existsSync(file)) return null;

    let raw: unknown;
    try {
        raw = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
        throw new ConfigError(
            `Could not read ${file}. Run \`bun run setup\` to recreate it.`,
        );
    }

    return normalizeConfig(raw);
}

/**
 * Load config from disk and fill in any missing values from environment
 * variables. The config file wins when both are present.
 */
export function loadEffectiveConfig(): TermiClawConfig | null {
    const file = loadConfig();
    const env = envConfig();

    if (!file) return env;

    const llm = mergeLlm(file.llm, env?.llm);
    const telegram = mergeTelegram(file.telegram, env?.telegram);
    const web = file.web?.firecrawlApiKey ? file.web : env?.web;

    if (!llm && !telegram && !web) return null;
    return { version: 1, llm, telegram, web };
}

export function saveConfig(config: TermiClawConfig): string {
    const file = getConfigPath();
    const dir = path.dirname(file);
    const tmp = `${file}.${process.pid}.tmp`;

    const dirExisted = fs.existsSync(dir);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (!dirExisted) {
        try {
            fs.chmodSync(dir, 0o700);
        } catch {
            // chmod is best-effort on platforms that do not support POSIX modes.
        }
    }

    fs.writeFileSync(tmp, JSON.stringify(config, null, 2) + "\n", {
        mode: 0o600,
    });
    try {
        fs.chmodSync(tmp, 0o600);
    } catch {
        // ignored
    }

    fs.renameSync(tmp, file);
    try {
        fs.chmodSync(file, 0o600);
    } catch {
        // ignored
    }

    return file;
}

export function getLlmConfig(): LlmConfig {
    const llm = loadEffectiveConfig()?.llm;

    if (!llm) {
        throw new ConfigError(
            "No LLM configured yet. Run `bun run setup` or set OPENROUTER_API_KEY.",
        );
    }

    if (!llm.apiKey) {
        throw new ConfigError(
            "No OpenRouter API key configured. Run `bun run setup`.",
        );
    }

    if (!llm.model) {
        throw new ConfigError("No model configured. Run `bun run setup`.");
    }

    return llm;
}

export function isConfigured(): boolean {
    try {
        getLlmConfig();
        return true;
    } catch {
        return false;
    }
}

export function getTelegramConfig(): TelegramConfig | null {
    const telegram = loadEffectiveConfig()?.telegram;
    if (!telegram) return null;
    if (!telegram.botToken || !/^\d+$/.test(telegram.ownerId)) return null;
    return telegram;
}

export function getFirecrawlApiKey(): string | null {
    return loadEffectiveConfig()?.web?.firecrawlApiKey ?? null;
}

export function maskSecret(value: string | undefined | null): string {
    if (!value) return "(not set)";
    if (value.length <= 8) return "••••••••";
    return `${value.slice(0, 3)}…${value.slice(-4)}`;
}

const SECRET_PATTERNS = [
    /\b\d{8,12}:[A-Za-z0-9_-]{30,}\b/g,
    /\bsk-[A-Za-z0-9_-]{8,}\b/g,
    /\bgsk_[A-Za-z0-9_-]{8,}\b/g,
    /\bAIza[A-Za-z0-9_-]{20,}\b/g,
    /\bfc-[A-Za-z0-9_-]{8,}\b/g,
];

/**
 * Remove known secrets and common API-key shapes from text before printing
 * it to a terminal, Telegram, or an error message.
 */
export function redact(input: string): string {
    let out = input;

    try {
        const config = loadEffectiveConfig();
        const secrets = [
            config?.llm?.apiKey,
            config?.web?.firecrawlApiKey,
            config?.telegram?.botToken,
        ].filter((value): value is string => !!value);

        for (const secret of secrets) {
            out = out.split(secret).join("[redacted]");
        }
    } catch {
        // If config is broken, regex redaction below still helps.
    }

    for (const pattern of SECRET_PATTERNS) {
        out = out.replace(pattern, "[redacted]");
    }

    return out;
}
