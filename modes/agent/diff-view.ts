import chalk from "chalk";
import { createTwoFilesPatch } from "diff";
import type { ActionLog } from "./types";

export type ChangeOperation = "added" | "modified" | "deleted" | "folder" | "shell";

export interface DiffStats {
    additions: number;
    deletions: number;
}

export interface ChangeSummaryItem {
    label: string;
    operation: ChangeOperation;
    additions: number;
    deletions: number;
}

export function formatPatch(filePath: string, before: string, after: string): string {
    return createTwoFilesPatch(filePath, filePath, before, after, "", "", { context: 3 })
}

export function composeBeforeAfter(sorted: ActionLog[]): { before: string, after: string } {
    const first = sorted[0]!;
    const last = sorted[sorted.length - 1]!;
    if (last.type === "file_delete")
        return { before: last.details.before ?? "", after: "" };
    const before =
        first.type === "file_create" ? "" : (first.details.before ?? "");
    const after = last.details.after ?? "";
    return { before, after };
}

function operationBadge(operation: ChangeOperation): string {
    switch (operation) {
        case "added":
            return chalk.green.bold("A");
        case "modified":
            return chalk.yellow.bold("M");
        case "deleted":
            return chalk.red.bold("D");
        case "folder":
            return chalk.cyan.bold("+");
        case "shell":
            return chalk.magenta.bold("$");
    }
}

function formatStats(stats: DiffStats): string {
    const parts: string[] = [];
    if (stats.additions > 0) parts.push(chalk.green(`+${stats.additions}`));
    if (stats.deletions > 0) parts.push(chalk.red(`-${stats.deletions}`));
    return parts.join(" ");
}

export function getPatchStats(patch: string): DiffStats {
    let inHunk = false;
    let additions = 0;
    let deletions = 0;
    for (const line of patch.split("\n")) {
        if (line.startsWith("@@")) {
            inHunk = true;
            continue;
        }
        if (!inHunk) continue;
        if (line.startsWith("+")) additions++;
        else if (line.startsWith("-")) deletions++;
    }
    return { additions, deletions };
}

export function renderFileHeader(
    filePath: string,
    operation: ChangeOperation,
    stats?: DiffStats,
): string {
    const badge = operationBadge(operation);
    const statsText = stats ? formatStats(stats) : "";
    return `  ${badge}  ${chalk.bold(filePath)}${statsText ? `  ${statsText}` : ""}`;
}

export function renderChangeSummary(items: ChangeSummaryItem[]): string {
    const lines: string[] = [];
    const totalAdd = items.reduce((sum, item) => sum + item.additions, 0);
    const totalDel = items.reduce((sum, item) => sum + item.deletions, 0);
    const totals = formatStats({ additions: totalAdd, deletions: totalDel });

    lines.push(`  ${chalk.bold("Changes to review")}${totals ? `  ${totals}` : ""}`);

    const maxLabel = items.reduce((max, item) => Math.max(max, item.label.length), 0);
    lines.push(chalk.dim(`  ${"─".repeat(Math.min(72, Math.max(24, maxLabel + 12)))}`));

    for (const item of items) {
        const stats = formatStats(item);
        lines.push(
            `  ${operationBadge(item.operation)}  ${item.label.padEnd(maxLabel)}${stats ? `  ${stats}` : ""}`.trimEnd(),
        );
    }

    return lines.join("\n");
}

export function renderDiffPatch(patch: string, options: { maxLines?: number } = {}): string {
    const maxLines = options.maxLines ?? 300;
    const source = patch.split("\n");
    while (source.length > 0 && source[source.length - 1] === "") source.pop();

    const out: string[] = [];
    let inHunk = false;
    let oldLine = 0;
    let newLine = 0;
    let omitted = 0;

    for (const raw of source) {
        if (raw.startsWith("@@")) {
            const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
            if (header) {
                oldLine = Number(header[1]);
                newLine = Number(header[2]);
            }
            inHunk = true;
            if (out.length < maxLines) {
                out.push(`  ${chalk.cyan.bold(raw)}`);
            } else {
                omitted++;
            }
            continue;
        }

        if (!inHunk || raw.startsWith("===") || raw.startsWith("--- ") || raw.startsWith("+++ ")) {
            continue;
        }

        let rendered: string;
        if (raw.startsWith("+")) {
            const number = String(newLine).padStart(4);
            newLine++;
            const gutter = `${"    "} ${number} ${chalk.gray("│")} `;
            rendered = `${chalk.dim(gutter)}${chalk.green("+")}${chalk.green(raw.slice(1))}`;
        } else if (raw.startsWith("-")) {
            const number = String(oldLine).padStart(4);
            oldLine++;
            const gutter = `${number} ${"    "} ${chalk.gray("│")} `;
            rendered = `${chalk.dim(gutter)}${chalk.red("-")}${chalk.red(raw.slice(1))}`;
        } else if (raw.startsWith("\\")) {
            rendered = `  ${chalk.dim(raw)}`;
        } else {
            const oldNumber = String(oldLine).padStart(4);
            const newNumber = String(newLine).padStart(4);
            oldLine++;
            newLine++;
            const content = raw.startsWith(" ") ? raw.slice(1) : raw;
            const gutter = `${oldNumber} ${newNumber} ${chalk.gray("│")} `;
            rendered = `${chalk.dim(gutter)} ${chalk.dim(content)}`;
        }

        if (out.length < maxLines) {
            out.push(`  ${rendered}`);
        } else {
            omitted++;
        }
    }

    if (omitted > 0) {
        out.push(chalk.dim(`  … ${omitted} more diff line${omitted === 1 ? "" : "s"} omitted`));
    }

    return out.join("\n");
}
