import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { planSchema } from "./planner";

function assertStrictObjects(schema: Record<string, unknown>, path = "root"): void {
    if (schema.type === "object") {
        const properties = (schema.properties ?? {}) as Record<string, unknown>;
        const required = Array.isArray(schema.required) ? schema.required : [];
        for (const key of Object.keys(properties)) {
            expect(required, `${path}.${key} must be required`).toContain(key);
        }
        expect(schema.additionalProperties, `${path} must reject additional properties`).toBe(false);
        for (const [key, child] of Object.entries(properties)) {
            if (child && typeof child === "object") {
                assertStrictObjects(child as Record<string, unknown>, `${path}.${key}`);
            }
        }
    }

    if (schema.items && typeof schema.items === "object") {
        assertStrictObjects(schema.items as Record<string, unknown>, `${path}[]`);
    }
}

describe("planSchema", () => {
    test("is compatible with strict structured-output providers", () => {
        const jsonSchema = z.toJSONSchema(planSchema) as Record<string, unknown>;
        assertStrictObjects(jsonSchema);
    });

    test("accepts empty summary and hints placeholders", () => {
        const parsed = planSchema.parse({
            researchSummary: "",
            steps: [
                {
                    title: "Inspect project",
                    description: "Read the main files.",
                    hints: [],
                    complexity: "low",
                },
            ],
        });
        expect(parsed.steps).toHaveLength(1);
    });
});
