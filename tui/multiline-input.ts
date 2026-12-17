import chalk from "chalk";
import { stdin as input, stdout as output } from "node:process";
import { createInterface } from "node:readline/promises";

const ESC = "\x1b";
const BRACKETED_PASTE_START = `${ESC}[200~`;
const BRACKETED_PASTE_END = `${ESC}[201~`;
const CURSOR_MARKER = "\u0000";
const ESC_TIMEOUT_MS = 50;
const MAX_VISIBLE_LINES = 12;

interface MultilineOptions {
    message: string;
    placeholder?: string;
}

type EscapeKey = "submit" | "newline" | "up" | "down" | "left" | "right" | "home" | "end" | "delete" | "ignore";

interface ParsedEscape {
    key: EscapeKey;
    length: number;
}

function normalizePasted(text: string): string {
    return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function wrapLine(line: string, width: number): string[] {
    if (line.length === 0) return [""];
    const out: string[] = [];
    let current = "";
    for (const ch of line) {
        if (current.length >= width) {
            out.push(current);
            current = "";
        }
        current += ch;
    }
    out.push(current);
    return out;
}

function isCtrlModifier(modifierParam: string): boolean {
    const mod = Number(modifierParam);
    if (!Number.isFinite(mod) || mod < 1) return false;
    // xterm/kitty modifier is 1 + bitmask (shift=1, alt=2, ctrl=4, ...)
    return ((mod - 1) & 4) !== 0;
}

function parseEscapeSequence(pending: string): ParsedEscape | null {
    // Kitty keyboard protocol: CSI 13[;<mod>[:event]]u
    const kittyEnter = /^\x1b\[13(?:;(\d+)(?::\d+)?)?u/.exec(pending);
    if (kittyEnter) {
        const mod = kittyEnter[1];
        return {
            key: mod && isCtrlModifier(mod) ? "submit" : "newline",
            length: kittyEnter[0].length,
        };
    }

    // xterm modifyOtherKeys / fixterms: CSI 27;<mod>;13[~u]
    const xtermEnter = /^\x1b\[27;(\d+);13[~u]/.exec(pending);
    if (xtermEnter) {
        return {
            key: isCtrlModifier(xtermEnter[1]!) ? "submit" : "newline",
            length: xtermEnter[0].length,
        };
    }

    // Alt+Enter: sent by terminals that don't support keyboard protocols,
    // including Zed's integrated terminal and VTE/GNOME Terminal.
    if (pending.startsWith(`${ESC}\r`) || pending.startsWith(`${ESC}\n`)) {
        return { key: "submit", length: 2 };
    }

    const fixed: Record<string, EscapeKey> = {
        [`${ESC}[A`]: "up",
        [`${ESC}[B`]: "down",
        [`${ESC}[C`]: "right",
        [`${ESC}[D`]: "left",
        [`${ESC}[H`]: "home",
        [`${ESC}[F`]: "end",
        [`${ESC}[1~`]: "home",
        [`${ESC}[4~`]: "end",
        [`${ESC}[7~`]: "home",
        [`${ESC}[8~`]: "end",
        [`${ESC}[3~`]: "delete",
        [`${ESC}OA`]: "up",
        [`${ESC}OB`]: "down",
        [`${ESC}OC`]: "right",
        [`${ESC}OD`]: "left",
        [`${ESC}OH`]: "home",
        [`${ESC}OF`]: "end",
    };

    for (const [sequence, key] of Object.entries(fixed)) {
        if (pending.startsWith(sequence)) {
            return { key, length: sequence.length };
        }
    }

    // Ignore any other complete CSI/SS3 sequence (e.g. function keys).
    const csi = /^\x1b\[[0-9;?]*[ -/]*[@-~]/.exec(pending);
    if (csi) return { key: "ignore", length: csi[0].length };

    const ss3 = /^\x1bO[A-Za-z]/.exec(pending);
    if (ss3) return { key: "ignore", length: ss3[0].length };

    return null;
}

function isIncompleteEscape(pending: string): boolean {
    if (pending === ESC) return true;
    if (/^\x1b\[[0-9;?]*[ -/]*$/.test(pending)) return true;
    if (pending === `${ESC}O`) return true;
    return false;
}

export async function multilineText(options: MultilineOptions): Promise<string | null> {
    const { message, placeholder } = options;

    if (!input.isTTY || !output.isTTY) {
        const rl = createInterface({ input, output });
        const answer = await rl.question(`${message} `);
        rl.close();
        return answer.trim() || null;
    }

    // Enable bracketed paste, Kitty keyboard protocol and xterm modifyOtherKeys
    // so Ctrl+Enter can be distinguished from plain Enter.
    output.write(`${ESC}[?2004h`);
    output.write(`${ESC}[>1u`);
    output.write(`${ESC}[>4;2m`);
    output.write(`${ESC}[?25l`);
    input.setRawMode(true);
    input.setEncoding("utf8");
    // @clack/prompts leaves stdin paused after closing; resume so data events fire.
    input.resume();

    let buffer = "";
    let cursor = 0;
    let pasteMode = false;
    let pending = "";
    let escTimer: ReturnType<typeof setTimeout> | null = null;
    let prevLineCount = 0;
    let finished = false;

    return new Promise<string | null>((resolve) => {
        function clearEscTimer(): void {
            if (escTimer) {
                clearTimeout(escTimer);
                escTimer = null;
            }
        }

        function getCursorLineCol(): { line: number; col: number; lines: string[] } {
            const lines = buffer.split("\n");
            const before = buffer.slice(0, cursor);
            const parts = before.split("\n");
            return {
                line: Math.max(0, parts.length - 1),
                col: (parts[parts.length - 1] ?? "").length,
                lines,
            };
        }

        function getLineStart(index: number): number {
            if (index <= 0) return 0;
            const before = buffer.slice(0, cursor);
            return before.lastIndexOf("\n", index) + 1;
        }

        function buildFrame(): string {
            const columns = Math.max(24, output.columns || 80);
            const contentWidth = Math.max(10, columns - 4);
            const { line: cursorLine, col: cursorCol, lines: rawLines } = getCursorLineCol();
            const frame: string[] = [];

            frame.push(`${chalk.cyan("◆")}  ${chalk.bold(message)}`);
            frame.push(chalk.gray("│"));

            if (buffer.length === 0 && placeholder) {
                const wrapped = wrapLine(placeholder, contentWidth);
                const first = wrapped[0] ?? "";
                frame.push(
                    `${chalk.gray("│")}  ${chalk.inverse(first[0] ?? " ")}${chalk.dim(first.slice(1))}`,
                );
                for (let i = 1; i < wrapped.length; i++) {
                    frame.push(`${chalk.gray("│")}  ${chalk.dim(wrapped[i]!)}`);
                }
            } else {
                const windowSize = Math.max(4, Math.min(MAX_VISIBLE_LINES, (output.rows || 24) - 10));
                const start = Math.max(
                    0,
                    Math.min(cursorLine - Math.floor(windowSize / 2), rawLines.length - windowSize),
                );
                const end = Math.min(rawLines.length, start + windowSize);

                if (start > 0) {
                    frame.push(
                        `${chalk.gray("│")}  ${chalk.dim(`… ${start} more line${start === 1 ? "" : "s"} above`)}`,
                    );
                }

                for (let i = start; i < end; i++) {
                    const rawLine = rawLines[i] ?? "";
                    const line =
                        i === cursorLine
                            ? rawLine.slice(0, cursorCol) + CURSOR_MARKER + rawLine.slice(cursorCol)
                            : rawLine;
                    for (const part of wrapLine(line, contentWidth)) {
                        frame.push(
                            `${chalk.gray("│")}  ${part.replace(CURSOR_MARKER, chalk.inverse(" "))}`,
                        );
                    }
                }

                if (end < rawLines.length) {
                    const remaining = rawLines.length - end;
                    frame.push(
                        `${chalk.gray("│")}  ${chalk.dim(`… ${remaining} more line${remaining === 1 ? "" : "s"} below`)}`,
                    );
                }
            }

            frame.push(chalk.gray("│"));
            const hints = ["Enter new line", "Ctrl+Enter / Alt+Enter submit", "Esc cancel"];
            if (rawLines.length > 1) hints.push(`Line ${cursorLine + 1}/${rawLines.length}`);
            frame.push(`${chalk.gray("└")}  ${chalk.dim(hints.join("  •  "))}`);
            return frame.join("\n");
        }

        function eraseFrame(): void {
            if (prevLineCount > 0) {
                output.write(`${ESC}[${prevLineCount}A${ESC}[J${ESC}[1G`);
                prevLineCount = 0;
            }
        }

        function drawFrame(): void {
            if (finished) return;
            eraseFrame();
            const frame = buildFrame();
            output.write(frame + "\n");
            prevLineCount = frame.split("\n").length;
        }

        function cleanup(): void {
            clearEscTimer();
            input.removeListener("data", onData);
            output.removeListener("resize", drawFrame);
            eraseFrame();
            output.write(`${ESC}[?25h`);
            output.write(`${ESC}[?2004l`);
            output.write(`${ESC}[<u`);
            output.write(`${ESC}[>4;0m`);
            input.setRawMode(false);
            input.pause();
        }

        function finish(result: string | null): void {
            if (finished) return;
            finished = true;
            cleanup();
            resolve(result);
        }

        function insertText(text: string): void {
            buffer = buffer.slice(0, cursor) + text + buffer.slice(cursor);
            cursor += text.length;
        }

        function moveVertical(direction: -1 | 1): void {
            const { line: cursorLine, col, lines } = getCursorLineCol();
            const targetLine = Math.max(0, Math.min(lines.length - 1, cursorLine + direction));
            let targetStart = 0;
            for (let i = 0; i < targetLine; i++) {
                targetStart += (lines[i]?.length ?? 0) + 1;
            }
            const targetLength = lines[targetLine]?.length ?? 0;
            cursor = targetStart + Math.min(col, targetLength);
        }

        function handleEscapeKey(key: EscapeKey): void {
            switch (key) {
                case "submit":
                    finish(buffer);
                    return;
                case "newline":
                    insertText("\n");
                    break;
                case "left":
                    cursor = Math.max(0, cursor - 1);
                    break;
                case "right":
                    cursor = Math.min(buffer.length, cursor + 1);
                    break;
                case "up":
                    moveVertical(-1);
                    break;
                case "down":
                    moveVertical(1);
                    break;
                case "home":
                    cursor = getLineStart(cursor);
                    break;
                case "end": {
                    const nextNewline = buffer.indexOf("\n", cursor);
                    cursor = nextNewline === -1 ? buffer.length : nextNewline;
                    break;
                }
                case "delete":
                    if (cursor < buffer.length) {
                        buffer = buffer.slice(0, cursor) + buffer.slice(cursor + 1);
                    }
                    break;
                case "ignore":
                    return;
            }
            drawFrame();
        }

        function scheduleEscTimeout(): void {
            clearEscTimer();
            escTimer = setTimeout(() => {
                escTimer = null;
                if (finished) return;
                if (pending.startsWith(ESC)) {
                    // Standalone Esc (or an unrecognized escape sequence).
                    pending = "";
                    finish(null);
                }
            }, ESC_TIMEOUT_MS);
        }

        function processPending(): void {
            while (pending.length > 0 && !finished) {
                if (pasteMode) {
                    const endIdx = pending.indexOf(BRACKETED_PASTE_END);
                    if (endIdx === -1) {
                        clearEscTimer();
                        return;
                    }
                    const pasted = pending.slice(0, endIdx);
                    pending = pending.slice(endIdx + BRACKETED_PASTE_END.length);
                    pasteMode = false;
                    insertText(normalizePasted(pasted));
                    drawFrame();
                    continue;
                }

                if (pending.startsWith(ESC)) {
                    if (pending.startsWith(BRACKETED_PASTE_START)) {
                        pending = pending.slice(BRACKETED_PASTE_START.length);
                        pasteMode = true;
                        clearEscTimer();
                        continue;
                    }

                    const parsed = parseEscapeSequence(pending);
                    if (parsed) {
                        pending = pending.slice(parsed.length);
                        clearEscTimer();
                        handleEscapeKey(parsed.key);
                        continue;
                    }

                    if (isIncompleteEscape(pending)) {
                        scheduleEscTimeout();
                        return;
                    }

                    // Unknown escape sequence: treat as Esc cancel.
                    pending = "";
                    finish(null);
                    return;
                }

                clearEscTimer();
                const ch = pending[0]!;

                if (ch === "\r") {
                    pending = pending.startsWith("\r\n") ? pending.slice(2) : pending.slice(1);
                    insertText("\n");
                    drawFrame();
                    continue;
                }

                if (ch === "\n") {
                    pending = pending.slice(1);
                    insertText("\n");
                    drawFrame();
                    continue;
                }

                if (ch === "\x7f" || ch === "\b") {
                    pending = pending.slice(1);
                    if (cursor > 0) {
                        buffer = buffer.slice(0, cursor - 1) + buffer.slice(cursor);
                        cursor--;
                        drawFrame();
                    }
                    continue;
                }

                if (ch === "\x03") {
                    pending = "";
                    finish(null);
                    return;
                }

                if (ch === "\t") {
                    pending = pending.slice(1);
                    insertText("\t");
                    drawFrame();
                    continue;
                }

                if (ch < " ") {
                    // Ignore other control characters.
                    pending = pending.slice(1);
                    continue;
                }

                let end = 1;
                while (end < pending.length) {
                    const next = pending[end]!;
                    if (
                        next === ESC ||
                        next === "\r" ||
                        next === "\n" ||
                        next === "\x7f" ||
                        next === "\b" ||
                        next === "\x03" ||
                        next === "\t" ||
                        next < " "
                    ) {
                        break;
                    }
                    end++;
                }
                insertText(pending.slice(0, end));
                pending = pending.slice(end);
                drawFrame();
            }
        }

        function onData(chunk: string): void {
            if (finished) return;
            pending += chunk;
            processPending();
        }

        input.on("data", onData);
        output.on("resize", drawFrame);
        drawFrame();
    });
}
