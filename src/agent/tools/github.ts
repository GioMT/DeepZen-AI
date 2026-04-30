import * as vscode from 'vscode';
import { execFile } from 'child_process';

function getCwd(): string | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function runGh(args: string[], cwd: string): Promise<{ stdout: string; stderr: string; code: number }> {
    return new Promise((resolve) => {
        execFile('gh', args, { cwd, timeout: 30000, maxBuffer: 1024 * 512 }, (error, stdout, stderr) => {
            resolve({ stdout: stdout || '', stderr: stderr || '', code: error ? (typeof error.code === 'number' ? error.code : 1) : 0 });
        });
    });
}

// Uses GitHub CLI (gh) — must be installed and authenticated

export const githubCreatePrDef = {
    type: 'function' as const,
    function: {
        name: 'github_create_pr',
        description: 'Create a GitHub Pull Request from the current branch. Requires GitHub CLI (gh) to be installed.',
        parameters: {
            type: 'object',
            properties: {
                title: { type: 'string', description: 'PR title' },
                body: { type: 'string', description: 'PR description (markdown supported)' },
                base: { type: 'string', description: 'Base branch to merge into (default: main)' },
                draft: { type: 'boolean', description: 'Create as draft PR (default: false)' },
            },
            required: ['title'],
        },
    },
};

export async function githubCreatePr(args: {
    title: string; body?: string; base?: string; draft?: boolean;
}): Promise<string> {
    const cwd = getCwd();
    if (!cwd) return 'Error: No workspace open.';

    const base = args.base || 'main';
    const ghArgs = ['pr', 'create', '--title', args.title, '--base', base];
    if (args.body) ghArgs.push('--body', args.body);
    else ghArgs.push('--body', '');
    if (args.draft) ghArgs.push('--draft');

    const result = await runGh(ghArgs, cwd);

    if (result.code !== 0) {
        if (result.stderr.includes('not found') || result.stderr.includes('not recognized')) {
            return 'Error: GitHub CLI (gh) not installed. Install it: https://cli.github.com/';
        }
        return `Error creating PR: ${result.stderr}`;
    }

    return `✅ PR created!\n${result.stdout}`;
}

export const githubCreateIssueDef = {
    type: 'function' as const,
    function: {
        name: 'github_create_issue',
        description: 'Create a GitHub Issue. Requires GitHub CLI (gh) to be installed.',
        parameters: {
            type: 'object',
            properties: {
                title: { type: 'string', description: 'Issue title' },
                body: { type: 'string', description: 'Issue body (markdown supported)' },
                labels: { type: 'array', items: { type: 'string' }, description: 'Labels to add' },
            },
            required: ['title'],
        },
    },
};

export async function githubCreateIssue(args: {
    title: string; body?: string; labels?: string[];
}): Promise<string> {
    const cwd = getCwd();
    if (!cwd) return 'Error: No workspace open.';

    const ghArgs = ['issue', 'create', '--title', args.title];
    if (args.body) ghArgs.push('--body', args.body);
    if (args.labels?.length) ghArgs.push('--label', args.labels.join(','));

    const result = await runGh(ghArgs, cwd);

    if (result.code !== 0) return `Error creating issue: ${result.stderr}`;
    return `✅ Issue created!\n${result.stdout}`;
}

export const githubListPrsDef = {
    type: 'function' as const,
    function: {
        name: 'github_list_prs',
        description: 'List open Pull Requests for the current repository.',
        parameters: {
            type: 'object',
            properties: {
                state: { type: 'string', enum: ['open', 'closed', 'merged', 'all'], description: 'PR state filter (default: open)' },
                limit: { type: 'number', description: 'Max PRs to show (default: 10)' },
            },
        },
    },
};

export async function githubListPrs(args: { state?: string; limit?: number }): Promise<string> {
    const cwd = getCwd();
    if (!cwd) return 'Error: No workspace open.';

    const state = args.state || 'open';
    const limit = args.limit || 10;
    const result = await runGh(['pr', 'list', '--state', state, '--limit', String(limit)], cwd);

    if (result.code !== 0) return `Error: ${result.stderr}`;
    return result.stdout || 'No PRs found.';
}
