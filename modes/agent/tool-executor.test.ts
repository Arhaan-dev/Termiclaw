import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ActionTracker } from "./action-tracker";
import { ToolExecutor } from "./tool-executor";
import { defaultAgentConfig, type AgentConfig } from "./types";

let workspace: string;
let tracker: ActionTracker;
let executor: ToolExecutor;

function config(): AgentConfig {
    return { ...defaultAgentConfig(), codebasePath: workspace };
}

function approveAll() {
    for (const action of tracker.getPendingMutations()) {
        tracker.updateStatus(action.id, "approved", true);
    }
}

beforeEach(() => {
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), "termiclaw-workspace-"));
    tracker = new ActionTracker();
    executor = new ToolExecutor(tracker, config());
});

afterEach(() => {
    fs.rmSync(workspace, { recursive: true, force: true });
});

describe("ToolExecutor", () => {
    test("stages and applies a file deletion", () => {
        fs.writeFileSync(path.join(workspace, "old.txt"), "bye", "utf8");

        executor.deleteFile("old.txt");
        expect(executor.getEffectiveText("old.txt")).toBeUndefined();

        approveAll();
        const { errors } = executor.applyApprovedFromTracker();

        expect(errors).toEqual([]);
        expect(fs.existsSync(path.join(workspace, "old.txt"))).toBe(false);
    });

    test("reads back staged modifications", () => {
        fs.writeFileSync(path.join(workspace, "note.txt"), "before", "utf8");

        executor.modifyFile("note.txt", "after");

        expect(executor.readFile("note.txt")).toBe("after");
        expect(fs.readFileSync(path.join(workspace, "note.txt"), "utf8")).toBe(
            "before",
        );
    });

    test("searches file contents without crashing", () => {
        fs.writeFileSync(path.join(workspace, "a.ts"), "const needle = 1\n", "utf8");
        fs.writeFileSync(path.join(workspace, "b.ts"), "const other = 2\n", "utf8");

        expect(executor.searchFiles(".", "*.ts", "needle")).toBe("a.ts");
    });

    test("refuses paths outside the workspace", () => {
        expect(() => executor.readFile("../outside.txt")).toThrow(
            /escapes workspace/,
        );
    });
});
