import { describe, expect, test } from "bun:test";
import { SPINNER_VERBS, pickSpinnerVerb, startSpinner } from "./spinner";

describe("spinner verbs", () => {
    test("includes all configured verbs with meanings", () => {
        expect(SPINNER_VERBS).toHaveLength(30);
        for (const verb of SPINNER_VERBS) {
            expect(verb.word.length).toBeGreaterThan(0);
            expect(verb.meaning.length).toBeGreaterThan(0);
        }
    });

    test("picks a valid verb and avoids immediate repeats", () => {
        const first = pickSpinnerVerb();
        const second = pickSpinnerVerb();
        expect(SPINNER_VERBS).toContain(first);
        expect(SPINNER_VERBS).toContain(second);
        expect(second.word).not.toBe(first.word);
    });

    test("spinner can be stopped safely in non-TTY output", () => {
        const spinner = startSpinner();
        expect(() => {
            spinner.clear();
            spinner.stop();
            spinner.stop();
        }).not.toThrow();
    });
});
