import { afterEach, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { assertSafeWorkspaceRoot } from "./types";

const tempDirs: string[] = [];

afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

describe("assertSafeWorkspaceRoot", () => {
    test("refuses the filesystem root", () => {
        const root = path.parse(process.cwd()).root;
        expect(() => assertSafeWorkspaceRoot(root)).toThrow(/filesystem root/i);
    });

    test("accepts a normal project directory", () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "termiclaw-safety-"));
        tempDirs.push(dir);
        expect(assertSafeWorkspaceRoot(dir)).toBe(path.resolve(dir));
    });

    test("refuses a symlink that resolves to the filesystem root", () => {
        if (process.platform === "win32") return;
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "termiclaw-safety-"));
        tempDirs.push(dir);
        const link = path.join(dir, "root-link");
        fs.symlinkSync(path.parse(process.cwd()).root, link, "dir");
        expect(() => assertSafeWorkspaceRoot(link)).toThrow(/filesystem root/i);
    });
});
