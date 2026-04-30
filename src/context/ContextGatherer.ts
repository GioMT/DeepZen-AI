import * as vscode from 'vscode';
import { exec } from 'child_process';
import { ProjectIndexer } from '../indexer/ProjectIndexer';

export interface GatheredContext {
    activeFile?: { path: string; content: string; language: string; cursorLine?: number };
    selection?: { text: string; startLine: number; endLine: number };
    diagnostics?: string[];
    gitDiff?: string;
    projectStructure?: string;
    recentFiles?: string[];
}

function runCmd(cmd: string, cwd: string): Promise<string> {
    return new Promise((resolve) => {
        exec(cmd, { cwd, timeout: 5000, maxBuffer: 1024 * 256 }, (_, stdout) => {
            resolve(stdout || '');
        });
    });
}

export class ContextGatherer {
    private indexer = new ProjectIndexer();
    async gather(options?: {
        includeFile?: boolean;
        includeSelection?: boolean;
        includeDiagnostics?: boolean;
        includeGitDiff?: boolean;
        includeStructure?: boolean;
    }): Promise<GatheredContext> {
        const opts = {
            includeFile: true, includeSelection: true,
            includeDiagnostics: true, includeGitDiff: true,
            includeStructure: true, ...options,
        };

        const ctx: GatheredContext = {};
        const tasks: Promise<void>[] = [];

        if (opts.includeFile) tasks.push(this.gatherActiveFile(ctx));
        if (opts.includeSelection) this.gatherSelection(ctx);
        if (opts.includeDiagnostics) this.gatherDiagnostics(ctx);
        if (opts.includeGitDiff) tasks.push(this.gatherGitDiff(ctx));
        if (opts.includeStructure) tasks.push(this.gatherProjectStructure(ctx));
        tasks.push(this.gatherRecentFiles(ctx));

        await Promise.all(tasks);
        return ctx;
    }

    formatForPrompt(ctx: GatheredContext): string {
        const parts: string[] = [];

        if (ctx.activeFile) {
            const lines = ctx.activeFile.content.split('\n');
            if (ctx.activeFile.cursorLine !== undefined && lines.length > 120) {
                const start = Math.max(0, ctx.activeFile.cursorLine - 50);
                const end = Math.min(lines.length, ctx.activeFile.cursorLine + 50);
                const snippet = lines.slice(start, end).map((l, i) => `${start + i + 1} | ${l}`).join('\n');
                parts.push(`## Current File: ${ctx.activeFile.path} (${ctx.activeFile.language})\nCursor at line ${ctx.activeFile.cursorLine + 1}\n\`\`\`\n${snippet}\n\`\`\``);
            } else if (lines.length <= 120) {
                parts.push(`## Current File: ${ctx.activeFile.path} (${ctx.activeFile.language})\n\`\`\`\n${ctx.activeFile.content}\n\`\`\``);
            } else {
                const snippet = lines.slice(0, 100).join('\n');
                parts.push(`## Current File: ${ctx.activeFile.path} (${ctx.activeFile.language}, ${lines.length} lines)\n\`\`\`\n${snippet}\n... (truncated)\n\`\`\``);
            }
        }

        if (ctx.selection) {
            parts.push(`## Selected Code (lines ${ctx.selection.startLine}-${ctx.selection.endLine})\n\`\`\`\n${ctx.selection.text}\n\`\`\``);
        }

        if (ctx.diagnostics && ctx.diagnostics.length > 0) {
            parts.push(`## Editor Diagnostics\n${ctx.diagnostics.join('\n')}`);
        }

        if (ctx.gitDiff) {
            const truncated = ctx.gitDiff.length > 1000 ? ctx.gitDiff.slice(0, 1000) + '\n... (truncated)' : ctx.gitDiff;
            parts.push(`## Uncommitted Changes\n\`\`\`diff\n${truncated}\n\`\`\``);
        }

        if (ctx.projectStructure) {
            parts.push(`## Project Structure\n${ctx.projectStructure}`);
        }

        if (ctx.recentFiles && ctx.recentFiles.length > 0) {
            parts.push(`## Recently Opened Files\n${ctx.recentFiles.join('\n')}`);
        }

        return parts.join('\n\n');
    }

    private async gatherActiveFile(ctx: GatheredContext): Promise<void> {
        const editor = vscode.window.activeTextEditor;
        if (!editor) return;
        const doc = editor.document;
        ctx.activeFile = {
            path: vscode.workspace.asRelativePath(doc.uri),
            content: doc.getText(),
            language: doc.languageId,
            cursorLine: editor.selection.active.line,
        };
    }

    private gatherSelection(ctx: GatheredContext): void {
        const editor = vscode.window.activeTextEditor;
        if (!editor || editor.selection.isEmpty) return;
        ctx.selection = {
            text: editor.document.getText(editor.selection),
            startLine: editor.selection.start.line + 1,
            endLine: editor.selection.end.line + 1,
        };
    }

    private gatherDiagnostics(ctx: GatheredContext): void {
        const editor = vscode.window.activeTextEditor;
        if (!editor) return;
        const diagnostics = vscode.languages.getDiagnostics(editor.document.uri);
        if (diagnostics.length === 0) return;
        ctx.diagnostics = diagnostics
            .filter(d => d.severity <= vscode.DiagnosticSeverity.Warning)
            .slice(0, 10)
            .map(d => {
                const sev = d.severity === vscode.DiagnosticSeverity.Error ? 'ERROR' : 'WARN';
                return `${sev} line ${d.range.start.line + 1}: ${d.message}`;
            });
    }

    private async gatherGitDiff(ctx: GatheredContext): Promise<void> {
        const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        if (!cwd) return;
        const suppressStderr = process.platform === 'win32' ? '2>NUL' : '2>/dev/null';
        const diff = await runCmd(`git diff --stat ${suppressStderr}`, cwd);
        if (diff.trim()) ctx.gitDiff = diff;
    }

    private async gatherProjectStructure(ctx: GatheredContext): Promise<void> {
        try {
            // Use ProjectIndexer for richer context (exports, imports, summaries)
            if (this.indexer.needsRefresh() || this.indexer.fileCount === 0) {
                await this.indexer.buildIndex();
            }

            if (this.indexer.fileCount > 0) {
                ctx.projectStructure = this.indexer.getProjectMap();
            } else {
                // Fallback to simple file listing
                const files = await vscode.workspace.findFiles(
                    '**/*',
                    '**/node_modules/**,**/.git/**,**/out/**,**/dist/**,**/build/**',
                    60
                );
                const paths = files
                    .map(f => vscode.workspace.asRelativePath(f))
                    .sort()
                    .join('\n');
                if (paths) ctx.projectStructure = paths;
            }
        } catch { /* ignore errors */ }
    }

    private async gatherRecentFiles(ctx: GatheredContext): Promise<void> {
        const tabs = vscode.window.tabGroups.all
            .flatMap(g => g.tabs)
            .filter(t => t.input instanceof vscode.TabInputText)
            .slice(0, 8)
            .map(t => vscode.workspace.asRelativePath((t.input as vscode.TabInputText).uri));
        if (tabs.length > 0) ctx.recentFiles = tabs;
    }
}
