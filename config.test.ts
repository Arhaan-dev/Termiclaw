import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
    ConfigError,
    DEFAULT_MODEL,
    getConfigPath,
    getLlmConfig,
    getTelegramConfig,
    loadConfig,
    loadEffectiveConfig,
    redact,
    saveConfig,
    type TermiClawConfig,
} from "./config";

const ENV_KEYS = [
    "TERMICLAW_CONFIG",
    "OPENROUTER_API_KEY",
    "OPENROUTER_DEFAULT_MODEL",
    "FIRECRAWL_API_KEY",
    "TELEGRAM_BOT_TOKEN",
    "TELEGRAM_OWNER_ID",
];

const savedEnv = new Map<string, string | undefined>();
let tempDir: string;

function setEnv(key: string, value: string) {
    process.env[key] = value;
}

function clearEnv() {
    for (const key of ENV_KEYS) {
        if (!savedEnv.has(key)) savedEnv.set(key, process.env[key]);
        delete process.env[key];
    }
}

beforeEach(() => {
    clearEnv();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "termiclaw-test-"));
    process.env.TERMICLAW_CONFIG = path.join(tempDir, "config.json");
});

afterEach(() => {
    for (const [key, value] of savedEnv) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
    savedEnv.clear();
    fs.rmSync(tempDir, { recursive: true, force: true });
});

function sampleConfig(): TermiClawConfig {
    return {
        version: 1,
        llm: {
            apiKey: "sk-or-v1-test-secret-key",
            model: "openrouter/auto",
        },
        web: { firecrawlApiKey: "fc-test-secret-key" },
        telegram: { botToken: "123456:abcdefghijklmnopqrstuvwxyz", ownerId: "42" },
    };
}

describe("config file", () => {
    test("ignores a missing config file when no env vars are set", () => {
        expect(loadConfig()).toBeNull();
        expect(loadEffectiveConfig()).toBeNull();
        expect(getConfigPath()).toBe(path.join(tempDir, "config.json"));
    });

    test("saves and loads a config round trip", () => {
        const config = sampleConfig();
        const file = saveConfig(config);

        expect(file).toBe(path.join(tempDir, "config.json"));
        expect(loadConfig()).toEqual(config);
    });

    test("writes the config with 0600 and the directory with 0700", () => {
        saveConfig(sampleConfig());

        if (process.platform === "win32") return;

        const fileMode = fs.statSync(getConfigPath()).mode & 0o777;
        const dirMode = fs.statSync(tempDir).mode & 0o777;
        expect(fileMode).toBe(0o600);
        expect(dirMode).toBe(0o700);
    });

    test("rejects invalid JSON and empty configs with actionable errors", () => {
        fs.writeFileSync(getConfigPath(), "{not json", { mode: 0o600 });
        expect(() => loadConfig()).toThrow(ConfigError);
        expect(() => loadConfig()).toThrow("bun run setup");

        fs.writeFileSync(getConfigPath(), JSON.stringify({ version: 1 }), {
            mode: 0o600,
        });
        expect(() => loadConfig()).toThrow(/empty or incomplete/);
    });
});

describe("environment fallback", () => {
    test("uses OPENROUTER_API_KEY when no config file exists", () => {
        setEnv("OPENROUTER_API_KEY", "sk-or-env-key");
        setEnv("OPENROUTER_DEFAULT_MODEL", "openrouter/auto");

        expect(loadEffectiveConfig()?.llm).toEqual({
            apiKey: "sk-or-env-key",
            model: "openrouter/auto",
        });
    });

    test("falls back to the default model when only a key is set", () => {
        setEnv("OPENROUTER_API_KEY", "sk-or-env-key");
        expect(getLlmConfig().model).toBe(DEFAULT_MODEL);
    });

    test("the config file wins over the environment", () => {
        saveConfig(sampleConfig());
        setEnv("OPENROUTER_API_KEY", "sk-or-env-key");
        setEnv("OPENROUTER_DEFAULT_MODEL", "some/other-model");

        const llm = getLlmConfig();
        expect(llm.apiKey).toBe("sk-or-v1-test-secret-key");
        expect(llm.model).toBe("openrouter/auto");
    });

    test("environment variables fill in missing Telegram settings", () => {
        setEnv("TELEGRAM_BOT_TOKEN", "123:env-token");
        setEnv("TELEGRAM_OWNER_ID", "99");

        expect(getTelegramConfig()).toEqual({
            botToken: "123:env-token",
            ownerId: "99",
        });
    });
});

describe("validation and redaction", () => {
    test("throws a helpful error when nothing is configured", () => {
        expect(() => getLlmConfig()).toThrow(ConfigError);
        expect(() => getLlmConfig()).toThrow("No LLM configured");
    });

    test("rejects a config that is missing the API key", () => {
        saveConfig({
            version: 1,
            llm: { apiKey: "", model: "openrouter/auto" },
        });

        expect(() => getLlmConfig()).toThrow(/No OpenRouter API key/);
    });

    test("redacts configured secrets and common key shapes", () => {
        saveConfig(sampleConfig());

        const message = [
            "key=sk-or-v1-test-secret-key",
            "bot=123456:abcdefghijklmnopqrstuvwxyz",
            "firecrawl=fc-test-secret-key",
            "shape=sk-abcdefghijkl",
            "gemini=AIzaabcdefghijklmnopqrstuvwxyz",
        ].join("\n");

        const safe = redact(message);

        expect(safe).not.toContain("sk-or-v1-test-secret-key");
        expect(safe).not.toContain("123456:abcdefghijklmnopqrstuvwxyz");
        expect(safe).not.toContain("fc-test-secret-key");
        expect(safe).not.toContain("sk-abcdefghijkl");
        expect(safe).not.toContain("AIzaabcdefghijklmnopqrstuvwxyz");
        expect(safe).toContain("[redacted]");
    });
});
