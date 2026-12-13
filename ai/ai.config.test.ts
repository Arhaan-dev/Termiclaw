import { expect, test } from "bun:test";
import { createModel } from "./ai.config";

test("builds an OpenRouter model without touching the network", () => {
    expect(
        createModel({
            apiKey: "sk-or-test",
            model: "openrouter/auto",
        }),
    ).toBeDefined();
});
