import fs from "fs";
import path from "path";

export type ActionType = 'file_create'
    | 'file_modify'
    | 'file_delete'
    | 'folder_create'
    | 'code_analysis'
    | 'tool_execute';

export type ActionStatus = 'pending' | 'executed' | 'approved' | 'rejected';

export interface ActionLog {
    id: string;
    timestamp: Date;
    type: ActionType;
    path: string;
    details: {
        before?: string;
        after?: string;
        toolName?: string;
        toolResult?: string;
        error?: string;
        command?: string;
    };
    status: ActionStatus;
    userApproved?: boolean;
}

export interface AgentConfig {
    codebasePath: string;
    maxFileSizeToRead: number;
    excludePatterns: string[];
    tools: {
        allowShellExecution: boolean;
        allowFileModification: boolean;
        allowFileCreation: boolean;
        allowFolderCreation: boolean;
    };
}

export function assertSafeWorkspaceRoot(dir: string = process.cwd()): string {
    const resolved = path.resolve(dir);
    let realPath = resolved;
    try {
        realPath = fs.realpathSync(resolved);
    } catch {
        // Fall back to the resolved path if the directory cannot be canonicalized.
    }

    if (realPath === path.parse(realPath).root) {
        throw new Error(
            `Refusing to run from the filesystem root (${realPath}). cd into a project folder first.`,
        );
    }

    return resolved;
}

export const defaultAgentConfig = (): AgentConfig => ({
    codebasePath: assertSafeWorkspaceRoot(),
    maxFileSizeToRead: 1024 * 1024,
    excludePatterns: [
        'node_modules',
        '.git',
        'dist',
        'build',
        '.next',
        '*.log',
        '.env*',
    ],
    tools: {
        allowShellExecution: true,
        allowFileModification: true,
        allowFileCreation: true,
        allowFolderCreation: true,
    },
});

export function isMutationType(t: ActionType): boolean {
    return (
        t === 'file_create' ||
        t === 'file_modify' ||
        t === 'file_delete' ||
        t === 'folder_create' ||
        t === 'tool_execute'
    );
}