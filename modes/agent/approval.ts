import { select, isCancel } from "@clack/prompts"
import chalk from "chalk";
import type { ActionTracker } from "./action-tracker";
import type { ActionLog } from "./types";
import {
    composeBeforeAfter,
    formatPatch,
    getPatchStats,
    renderChangeSummary,
    renderDiffPatch,
    renderFileHeader,
    type ChangeOperation,
    type ChangeSummaryItem,
    type DiffStats,
} from "./diff-view";

interface ReviewGroup {
    label: string;
    actionIds: string[];
    path?: string[];
    patch: string | null;
    operation: ChangeOperation;
    stats?: DiffStats;
}

function groupPending(pending: ActionLog[]): ReviewGroup[] {
    const byPath = new Map<string, ActionLog[]>();
    const shells: ActionLog[] = [];

    for (const a of pending) {
        if (a.type === "tool_execute") {
            shells.push(a);
            continue;
        }
        const key = a.path;
        if (!byPath.has(key)) byPath.set(key, []);
        byPath.get(key)!.push(a);
    }

    const groups: ReviewGroup[] = [];

    const pathEntries = [...byPath.entries()].sort(([a], [b]) =>
        a.localeCompare(b),
    );
    for (const [p, acts] of pathEntries) {
        const sorted = acts.sort(
            (x, y) => x.timestamp.getTime() - y.timestamp.getTime(),
        );
        const ids = sorted.map((x) => x.id);

        if (sorted.every((x) => x.type === "folder_create")) {
            groups.push({
                label: `Create folder: ${p}`,
                actionIds: ids,
                patch: null,
                operation: "folder",
            });
            continue;
        }

        const { before, after } = composeBeforeAfter(sorted);
        const patch = formatPatch(p, before, after);
        const kinds = [...new Set(sorted.map((x) => x.type))].join(", ");
        const operation: ChangeOperation = sorted.some((x) => x.type === "file_delete")
            ? "deleted"
            : sorted[0]?.type === "file_create"
                ? "added"
                : "modified";
        groups.push({
            label: `${p} (${kinds})`,
            actionIds: ids,
            path: [p],
            patch,
            operation,
            stats: getPatchStats(patch),
        });
    }

    for (const s of shells) {
        groups.push({
            label: `Shell: ${s.details.command ?? "(no command)"}`,
            actionIds: [s.id],
            patch: null,
            operation: "shell",
        });
    }

    return groups;
}

function renderReviewSummary(groups: ReviewGroup[]): string {
    const items: ChangeSummaryItem[] = groups.map((g) => ({
        label:
            g.operation === "shell"
                ? g.label.replace(/^Shell:\s*/, "")
                : (g.path?.[0] ?? g.label),
        operation: g.operation,
        additions: g.stats?.additions ?? 0,
        deletions: g.stats?.deletions ?? 0,
    }));
    return renderChangeSummary(items);
}

export async function runApprovalFlow(tracker: ActionTracker): Promise<boolean> {
    const pending = tracker.getPendingMutations();

    if (pending.length === 0) {
        console.log(chalk.dim('\n No staged file, folder, or shell changes to review. \n'))
        return false;
    }

    const groups = groupPending(pending);
    console.log("\n" + renderReviewSummary(groups) + "\n");

    const choice = await select({
        message: "Apply changes?",
        options: [
            { value: 'all', label: "Approve and apply all" },
            { value: 'select', label: "Review one by one" },
            { value: 'cancel', label: "Cancel" }
        ]
    })

    if (isCancel(choice) || choice === "cancel") {
        for (const a of pending) tracker.updateStatus(a.id, "rejected", false)
        return false;
    }

    if (choice === "all") {
        for (const a of pending) tracker.updateStatus(a.id, "approved", true);
        return true;
    }

    for (const g of groups) {
        while (true) {
            const options = [
                { value: 'accept', label: "Accept" },
                { value: 'reject', label: "Reject" },
                ...(g.patch
                    ? [{ value: 'diff', label: "Show diff", hint: "View the patch" }]
                    : []),
            ];
            const opt = await select({
                message: chalk.bold(g.label),
                options,
            })
            if (isCancel(opt)) {
                for (const a of pending) tracker.updateStatus(a.id, 'rejected', false);
                return false;
            }
            if (opt === "diff") {
                if (g.patch) {
                    console.log(
                        "\n" +
                        renderFileHeader(g.path?.[0] ?? g.label, g.operation, g.stats) +
                        "\n" +
                        renderDiffPatch(g.patch) +
                        "\n"
                    );
                }
                continue;
            }
            for (const id of g.actionIds) {
                tracker.updateStatus(id,
                    opt === "accept" ? "approved" : "rejected",
                    opt === "accept");
            }
            break;
        }
    }
    return tracker.getActions().some((a) => a.status === 'approved');
}