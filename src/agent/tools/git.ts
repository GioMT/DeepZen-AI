import * as vscode from 'vscode';
import { execFile } from 'child_process';

// ── Helper ─────────────────────────────────────────────

function runGit(args: string[], cwd: string): Promise<{ stdout: string; stderr: string; code: number }> {
    return new Promise((resolve) => {
        execFile('git', args, { cwd, timeout: 15000, maxBuffer: 1024 * 512 }, (error, stdout, stderr) => {
            resolve({ stdout: stdout || '', stderr: stderr || '', code: error ? (typeof error.code === 'number' ? error.code : 1) : 0 });
        });
    });
}

function getCwd(): string | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

// ── git_status ─────────────────────────────────────────

export const gitStatusDef = {
    type: 'function' as const,
    function: {
        name: 'git_status',
        description: 'Show the current git status: staged, modified, untracked files, and current branch.',
        parameters: { type: 'object', properties: {} },
    },
};

export async function gitStatus(): Promise<string> {
    const cwd = getCwd();
    if (!cwd) return 'Error: No workspace open.';

    const [status, branch] = await Promise.all([
        runGit(['status', '--porcelain'], cwd),
        runGit(['branch', '--show-current'], cwd),
    ]);

    if (status.code !== 0) return `Error: ${status.stderr}`;

    const lines = status.stdout.trim().split('\n').filter(Boolean);
    const staged = lines.filter(l => /^[MADRC]/.test(l));
    const modified = lines.filter(l => /^.[MADRC]/.test(l));
    const untracked = lines.filter(l => l.startsWith('??'));

    let result = `Branch: ${branch.stdout.trim()}\n`;
    result += `Staged: ${staged.length} | Modified: ${modified.length} | Untracked: ${untracked.length}\n`;
    if (lines.length > 0) result += '\n' + status.stdout;
    else result += '\n✅ Working tree clean.';

    return result;
}

// ── git_diff ───────────────────────────────────────────

export const gitDiffDef = {
    type: 'function' as const,
    function: {
        name: 'git_diff',
        description: 'Show git diff of uncommitted changes. Can diff specific files or staged changes.',
        parameters: {
            type: 'object',
            properties: {
                file_path: { type: 'string', description: 'Specific file to diff (optional, diffs all if omitted)' },
                staged: { type: 'boolean', description: 'Show staged (cached) changes instead of unstaged (default: false)' },
            },
        },
    },
};

export async function gitDiff(args: { file_path?: string; staged?: boolean }): Promise<string> {
    const cwd = getCwd();
    if (!cwd) return 'Error: No workspace open.';

    const gitArgs = ['diff'];
    if (args.staged) gitArgs.push('--cached');
    if (args.file_path) gitArgs.push('--', args.file_path);
    const result = await runGit(gitArgs, cwd);

    if (result.code !== 0) return `Error: ${result.stderr}`;
    return result.stdout || 'No differences found.';
}

// ── git_log ────────────────────────────────────────────

export const gitLogDef = {
    type: 'function' as const,
    function: {
        name: 'git_log',
        description: 'Show recent git commit history.',
        parameters: {
            type: 'object',
            properties: {
                count: { type: 'number', description: 'Number of commits to show (default: 10)' },
                file_path: { type: 'string', description: 'Show history for a specific file (optional)' },
                oneline: { type: 'boolean', description: 'Compact one-line format (default: true)' },
            },
        },
    },
};

export async function gitLog(args: { count?: number; file_path?: string; oneline?: boolean }): Promise<string> {
    const cwd = getCwd();
    if (!cwd) return 'Error: No workspace open.';

    const n = args.count || 10;
    const gitArgs = ['log', `-${n}`, args.oneline !== false ? '--oneline' : '--format=medium'];
    if (args.file_path) gitArgs.push('--', args.file_path);
    const result = await runGit(gitArgs, cwd);

    if (result.code !== 0) return `Error: ${result.stderr}`;
    return result.stdout || 'No commits found.';
}

// ── git_commit ─────────────────────────────────────────

export const gitCommitDef = {
    type: 'function' as const,
    function: {
        name: 'git_commit',
        description: 'Stage all changes and commit with a message. Use generate_commit_msg first to create a good message.',
        parameters: {
            type: 'object',
            properties: {
                message: { type: 'string', description: 'Commit message' },
                files: { type: 'array', items: { type: 'string' }, description: 'Specific files to stage (optional, stages all if omitted)' },
            },
            required: ['message'],
        },
    },
};

export async function gitCommit(args: { message: string; files?: string[] }): Promise<string> {
    const cwd = getCwd();
    if (!cwd) return 'Error: No workspace open.';

    // Stage files
    if (args.files && args.files.length > 0) {
        const add = await runGit(['add', ...args.files], cwd);
        if (add.code !== 0) return `Error staging files: ${add.stderr}`;
    } else {
        const add = await runGit(['add', '-A'], cwd);
        if (add.code !== 0) return `Error staging: ${add.stderr}`;
    }

    // Commit — message is passed as a separate argument, safe from injection
    const commit = await runGit(['commit', '-m', args.message], cwd);

    if (commit.code !== 0) return `Error committing: ${commit.stderr}`;
    return `✅ Committed: ${args.message}\n${commit.stdout}`;
}

// ── git_push ───────────────────────────────────────────

export const gitPushDef = {
    type: 'function' as const,
    function: {
        name: 'git_push',
        description: 'Push commits to the remote repository.',
        parameters: {
            type: 'object',
            properties: {
                remote: { type: 'string', description: 'Remote name (default: origin)' },
                branch: { type: 'string', description: 'Branch name (optional, pushes current branch)' },
                set_upstream: { type: 'boolean', description: 'Set upstream tracking (default: false, auto-set for new branches)' },
            },
        },
    },
};

export async function gitPush(args: { remote?: string; branch?: string; set_upstream?: boolean }): Promise<string> {
    const cwd = getCwd();
    if (!cwd) return 'Error: No workspace open.';

    const remote = args.remote || 'origin';
    const gitArgs = ['push'];
    if (args.set_upstream) gitArgs.push('-u');
    gitArgs.push(remote);
    if (args.branch) gitArgs.push(args.branch);

    let result = await runGit(gitArgs, cwd);

    // Auto-set upstream if push fails because no upstream is set
    if (result.code !== 0 && result.stderr.includes('has no upstream branch')) {
        const currentBranch = await runGit(['branch', '--show-current'], cwd);
        result = await runGit(['push', '-u', remote, currentBranch.stdout.trim()], cwd);
    }

    if (result.code !== 0) return `Error pushing: ${result.stderr}`;
    return `✅ Pushed to ${remote}\n${result.stdout}${result.stderr}`;
}

// ── git_pull ───────────────────────────────────────────

export const gitPullDef = {
    type: 'function' as const,
    function: {
        name: 'git_pull',
        description: 'Pull latest changes from the remote repository.',
        parameters: {
            type: 'object',
            properties: {
                remote: { type: 'string', description: 'Remote name (default: origin)' },
                rebase: { type: 'boolean', description: 'Use rebase instead of merge (default: false)' },
            },
        },
    },
};

export async function gitPull(args: { remote?: string; rebase?: boolean }): Promise<string> {
    const cwd = getCwd();
    if (!cwd) return 'Error: No workspace open.';

    const remote = args.remote || 'origin';
    const gitArgs = ['pull'];
    if (args.rebase) gitArgs.push('--rebase');
    gitArgs.push(remote);
    const result = await runGit(gitArgs, cwd);

    if (result.code !== 0) return `Error pulling: ${result.stderr}`;
    return `✅ Pulled from ${remote}\n${result.stdout}`;
}

// ── git_branch ─────────────────────────────────────────

export const gitBranchDef = {
    type: 'function' as const,
    function: {
        name: 'git_branch',
        description: 'List, create, or switch git branches.',
        parameters: {
            type: 'object',
            properties: {
                action: {
                    type: 'string',
                    enum: ['list', 'create', 'switch', 'delete'],
                    description: 'Branch action',
                },
                name: { type: 'string', description: 'Branch name (required for create/switch/delete)' },
            },
            required: ['action'],
        },
    },
};

export async function gitBranch(args: { action: string; name?: string }): Promise<string> {
    const cwd = getCwd();
    if (!cwd) return 'Error: No workspace open.';

    switch (args.action) {
        case 'list': {
            const result = await runGit(['branch', '-a'], cwd);
            return result.stdout || 'No branches found.';
        }
        case 'create': {
            if (!args.name) return 'Error: Branch name required.';
            const result = await runGit(['checkout', '-b', args.name], cwd);
            if (result.code !== 0) return `Error: ${result.stderr}`;
            return `✅ Created and switched to branch: ${args.name}`;
        }
        case 'switch': {
            if (!args.name) return 'Error: Branch name required.';
            const result = await runGit(['checkout', args.name], cwd);
            if (result.code !== 0) return `Error: ${result.stderr}`;
            return `✅ Switched to branch: ${args.name}`;
        }
        case 'delete': {
            if (!args.name) return 'Error: Branch name required.';
            const result = await runGit(['branch', '-d', args.name], cwd);
            if (result.code !== 0) return `Error: ${result.stderr}`;
            return `✅ Deleted branch: ${args.name}`;
        }
        default:
            return `Unknown action: ${args.action}`;
    }
}

// ── git_stash ──────────────────────────────────────────

export const gitStashDef = {
    type: 'function' as const,
    function: {
        name: 'git_stash',
        description: 'Stash or restore uncommitted changes.',
        parameters: {
            type: 'object',
            properties: {
                action: {
                    type: 'string',
                    enum: ['save', 'pop', 'list', 'drop'],
                    description: 'Stash action',
                },
                message: { type: 'string', description: 'Stash message (for save action)' },
            },
            required: ['action'],
        },
    },
};

export async function gitStash(args: { action: string; message?: string }): Promise<string> {
    const cwd = getCwd();
    if (!cwd) return 'Error: No workspace open.';

    switch (args.action) {
        case 'save': {
            const gitArgs = ['stash', 'push'];
            if (args.message) gitArgs.push('-m', args.message);
            const result = await runGit(gitArgs, cwd);
            if (result.code !== 0) return `Error: ${result.stderr}`;
            return `✅ Stashed changes. ${result.stdout}`;
        }
        case 'pop': {
            const result = await runGit(['stash', 'pop'], cwd);
            if (result.code !== 0) return `Error: ${result.stderr}`;
            return `✅ Restored stash. ${result.stdout}`;
        }
        case 'list': {
            const result = await runGit(['stash', 'list'], cwd);
            return result.stdout || 'No stashes found.';
        }
        case 'drop': {
            const result = await runGit(['stash', 'drop'], cwd);
            if (result.code !== 0) return `Error: ${result.stderr}`;
            return `✅ Dropped stash. ${result.stdout}`;
        }
        default:
            return `Unknown action: ${args.action}`;
    }
}

// ── generate_commit_msg (AI-powered) ───────────────────

export const generateCommitMsgDef = {
    type: 'function' as const,
    function: {
        name: 'generate_commit_msg',
        description: 'Generate a meaningful commit message from the current git diff. Returns a conventional commit format message. Run this before git_commit.',
        parameters: { type: 'object', properties: {} },
    },
};

export async function generateCommitMsg(): Promise<string> {
    const cwd = getCwd();
    if (!cwd) return 'Error: No workspace open.';

    const diff = await runGit(['diff', '--cached', '--stat'], cwd);
    const diffContent = await runGit(['diff', '--cached'], cwd);

    if (!diffContent.stdout.trim()) {
        // Try unstaged diff if nothing is staged
        const unstaged = await runGit(['diff', '--stat'], cwd);
        if (!unstaged.stdout.trim()) return 'No changes to commit. Stage files first.';
        return `NEEDS_AI_GENERATION:\n${unstaged.stdout}\n---\n(Agent: generate a conventional commit message from this diff summary. Format: type(scope): description)`;
    }

    // Return diff for the AI to generate a message from
    const truncatedDiff = diffContent.stdout.length > 3000
        ? diffContent.stdout.slice(0, 3000) + '\n... (truncated)'
        : diffContent.stdout;

    return `NEEDS_AI_GENERATION:\nFiles changed:\n${diff.stdout}\n\nDiff:\n${truncatedDiff}\n---\n(Agent: generate a conventional commit message. Format: type(scope): description. Types: feat, fix, refactor, docs, test, chore, style, perf)`;
}
