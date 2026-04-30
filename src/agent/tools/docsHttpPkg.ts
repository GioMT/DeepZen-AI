import * as vscode from 'vscode';
import { exec } from 'child_process';

function getCwd(): string | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function run(cmd: string, cwd: string): Promise<{ stdout: string; stderr: string; code: number }> {
    return new Promise((resolve) => {
        exec(cmd, { cwd, timeout: 30000, maxBuffer: 1024 * 512 }, (error, stdout, stderr) => {
            resolve({ stdout: stdout || '', stderr: stderr || '', code: error?.code || 0 });
        });
    });
}

// ── generate_docs ──────────────────────────────────────

export const generateDocsDef = {
    type: 'function' as const,
    function: {
        name: 'generate_docs',
        description: 'Read a source file and return its content for the AI to generate documentation (JSDoc, docstrings, README sections). The AI should then use edit_file to apply the docs.',
        parameters: {
            type: 'object',
            properties: {
                source_file: { type: 'string', description: 'File to document' },
                doc_type: {
                    type: 'string',
                    enum: ['inline', 'readme', 'changelog'],
                    description: '"inline" for JSDoc/docstrings, "readme" for README section, "changelog" for CHANGELOG entry',
                },
            },
            required: ['source_file', 'doc_type'],
        },
    },
};

export async function generateDocs(args: { source_file: string; doc_type: string }): Promise<string> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    if (!root) return 'Error: No workspace open.';

    try {
        const uri = vscode.Uri.joinPath(root, args.source_file);
        const content = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf-8');

        return `GENERATE_DOCS:\nFile: ${args.source_file}\nType: ${args.doc_type}\n\nSource:\n\`\`\`\n${content.slice(0, 5000)}\n\`\`\`\n\n(Agent: generate ${args.doc_type} documentation. For "inline": add JSDoc/docstrings to all exports. For "readme": generate a README section. For "changelog": generate a CHANGELOG entry. Use edit_file to apply.)`;
    } catch (e: any) {
        return `Error: ${e.message}`;
    }
}

// ── http_request ───────────────────────────────────────

export const httpRequestDef = {
    type: 'function' as const,
    function: {
        name: 'http_request',
        description: 'Send an HTTP request to test APIs. Returns status, headers, and body.',
        parameters: {
            type: 'object',
            properties: {
                url: { type: 'string', description: 'Request URL' },
                method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], description: 'HTTP method (default: GET)' },
                headers: { type: 'object', description: 'Request headers as key-value pairs' },
                body: { type: 'string', description: 'Request body (JSON string)' },
            },
            required: ['url'],
        },
    },
};

export async function httpRequest(args: {
    url: string; method?: string; headers?: Record<string, string>; body?: string;
}): Promise<string> {
    try {
        const resp = await fetch(args.url, {
            method: args.method || 'GET',
            headers: {
                'Content-Type': 'application/json',
                ...(args.headers || {}),
            },
            body: args.body || undefined,
        });

        const responseHeaders: Record<string, string> = {};
        resp.headers.forEach((value, key) => { responseHeaders[key] = value; });
        let body: string;
        const contentType = resp.headers.get('content-type') || '';

        if (contentType.includes('json')) {
            body = JSON.stringify(await resp.json(), null, 2);
        } else {
            body = await resp.text();
        }

        // Truncate large responses
        if (body.length > 5000) {
            body = body.slice(0, 5000) + '\n... (truncated)';
        }

        return `Status: ${resp.status} ${resp.statusText}\nHeaders: ${JSON.stringify(responseHeaders, null, 2)}\n\nBody:\n${body}`;
    } catch (e: any) {
        return `Error: ${e.message}`;
    }
}

// ── install_package ────────────────────────────────────

export const installPackageDef = {
    type: 'function' as const,
    function: {
        name: 'install_package',
        description: 'Install a package using the appropriate package manager (npm, yarn, pip, go get).',
        parameters: {
            type: 'object',
            properties: {
                name: { type: 'string', description: 'Package name to install' },
                dev: { type: 'boolean', description: 'Install as dev dependency (default: false)' },
                manager: { type: 'string', enum: ['npm', 'yarn', 'pnpm', 'pip', 'go'], description: 'Package manager (auto-detected if omitted)' },
            },
            required: ['name'],
        },
    },
};

export async function installPackage(args: { name: string; dev?: boolean; manager?: string }): Promise<string> {
    const cwd = getCwd();
    if (!cwd) return 'Error: No workspace open.';

    let cmd = '';
    const dev = args.dev || false;

    if (args.manager) {
        switch (args.manager) {
            case 'npm': cmd = `npm install ${dev ? '-D' : ''} ${args.name}`; break;
            case 'yarn': cmd = `yarn add ${dev ? '-D' : ''} ${args.name}`; break;
            case 'pnpm': cmd = `pnpm add ${dev ? '-D' : ''} ${args.name}`; break;
            case 'pip': cmd = `pip install ${args.name}`; break;
            case 'go': cmd = `go get ${args.name}`; break;
        }
    } else {
        // Auto-detect
        const fs = vscode.workspace.fs;
        const root = vscode.workspace.workspaceFolders![0].uri;

        try { await fs.stat(vscode.Uri.joinPath(root, 'yarn.lock')); cmd = `yarn add ${dev ? '-D' : ''} ${args.name}`; }
        catch {
            try { await fs.stat(vscode.Uri.joinPath(root, 'pnpm-lock.yaml')); cmd = `pnpm add ${dev ? '-D' : ''} ${args.name}`; }
            catch {
                try { await fs.stat(vscode.Uri.joinPath(root, 'package.json')); cmd = `npm install ${dev ? '-D' : ''} ${args.name}`; }
                catch {
                    try { await fs.stat(vscode.Uri.joinPath(root, 'requirements.txt')); cmd = `pip install ${args.name}`; }
                    catch {
                        try { await fs.stat(vscode.Uri.joinPath(root, 'go.mod')); cmd = `go get ${args.name}`; }
                        catch { return 'Could not detect package manager. Specify the manager parameter.'; }
                    }
                }
            }
        }
    }

    const result = await run(cmd, cwd);
    if (result.code !== 0) return `Error installing: ${result.stderr}`;
    return `✅ Installed ${args.name}\n${result.stdout}`;
}
