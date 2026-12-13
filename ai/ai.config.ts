import { createOpenRouter } from "@openrouter/ai-sdk-provider"
import type { LanguageModel } from "ai"
import { getLlmConfig, type LlmConfig } from "../config"

/**
 * A concrete model instance. Excludes the string model-ID variant of
 * `LanguageModel` so middleware helpers such as `wrapLanguageModel` accept it.
 */
export type ConfiguredModel = Exclude<LanguageModel, string>

/**
 * Build an OpenRouter model from an explicit config. This is used by the setup
 * wizard to verify a key before anything is saved.
 */
export function createModel(config: LlmConfig): ConfiguredModel {
    return createOpenRouter({ apiKey: config.apiKey })(config.model)
}

/** The configured model used by Agent, Ask, Plan, and Telegram. */
export function getAgentModel(): ConfiguredModel {
    return createModel(getLlmConfig())
}
