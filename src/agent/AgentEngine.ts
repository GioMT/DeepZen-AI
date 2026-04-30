import * as vscode from 'vscode';
import { CloudClient, Message, ToolCall } from '../api/CloudClient';
import { SmartRouter } from '../api/SmartRouter';
import { ContextGatherer } from '../context/ContextGatherer';

// ── Tool Imports ───────────────────────────────────────
import { readFileDef, readFile } from './tools/readFile';
import { editFileDef, editFile } from './tools/editFile';
import { terminalExecDef, runCommand } from './tools/terminalExec';
import { searchFilesDef, searchFiles } from './tools/searchFiles';
import { listDirDef, listDirectory } from './tools/listDirectory';
import { getDiagnosticsDef, getDiagnostics } from './tools/diagnostics';
import {
    gitStatusDef, gitStatus, gitDiffDef, gitDiff, gitLogDef, gitLog,
    gitCommitDef, gitCommit, gitPushDef, gitPush, gitPullDef, gitPull,
    gitBranchDef, gitBranch, gitStashDef, gitStash,
    generateCommitMsgDef, generateCommitMsg,
} from './tools/git';
import { githubCreatePrDef, githubCreatePr, githubCreateIssueDef, githubCreateIssue, githubListPrsDef, githubListPrs } from './tools/github';
import { runTestsDef, runTests, generateTestsDef, generateTests } from './tools/testing';
import { generateDocsDef, generateDocs, httpRequestDef, httpRequest, installPackageDef, installPackage } from './tools/docsHttpPkg';

// ── System Prompt ──────────────────────────────────────

const SYSTEM_PROMPT = `You are an expert AI coding agent integrated into VS Code. You have powerful tools to read, edit, search, and manage code autonomously.

## Your Capabilities
- **File Operations**: Read, edit, create, search, and browse files
- **Terminal**: Run any shell command (build, test, lint, etc.)
- **Git**: Full version control — status, diff, commit, push, pull, branch, stash
- **GitHub**: Create PRs, issues, and list PRs
- **Testing**: Run and generate unit tests (auto-detects framework)
- **Documentation**: Generate JSDoc/docstrings, README sections, changelogs
- **HTTP**: Test APIs with GET/POST/PUT/DELETE requests
- **Packages**: Install dependencies (npm, yarn, pip, go)
- **Diagnostics**: Read editor errors and warnings
- **AI Commit Messages**: Generate conventional commit messages from diffs

## Workflow
1. **UNDERSTAND**: Read files and explore the project structure first
2. **PLAN**: Explain your approach before making changes
3. **IMPLEMENT**: Make precise, targeted edits with exact text matching
4. **VERIFY**: Run tests and check diagnostics after changes
5. **COMMIT**: Generate a commit message and commit (if appropriate)

## Rules
- Always read a file before editing it
- Use exact old_text matches in edit_file — include enough context for uniqueness
- After editing, check diagnostics for errors you may have introduced
- For git operations, always check git_status first
- Use generate_commit_msg before git_commit for quality messages
- If something fails, read the error and try a different approach
- Ask the user if you're unsure about destructive operations`;

// ── Tool Registry ──────────────────────────────────────

const ALL_TOOL_DEFS = [
    // Core
    readFileDef, editFileDef, terminalExecDef, searchFilesDef, listDirDef, getDiagnosticsDef,
    // Git
    gitStatusDef, gitDiffDef, gitLogDef, gitCommitDef, gitPushDef, gitPullDef, gitBranchDef, gitStashDef, generateCommitMsgDef,
    // GitHub
    githubCreatePrDef, githubCreateIssueDef, githubListPrsDef,
    // Testing & Docs
    runTestsDef, generateTestsDef, generateDocsDef,
    // HTTP & Packages
    httpRequestDef, installPackageDef,
];

type ToolExecutor = (args: any) => Promise<string>;

const TOOL_EXECUTORS: Record<string, ToolExecutor> = {
    // Core
    'read_file': readFile,
    'edit_file': editFile,
    'run_command': runCommand,
    'search_files': searchFiles,
    'list_directory': listDirectory,
    'get_diagnostics': getDiagnostics,
    // Git
    'git_status': async () => gitStatus(),
    'git_diff': gitDiff,
    'git_log': gitLog,
    'git_commit': gitCommit,
    'git_push': gitPush,
    'git_pull': gitPull,
    'git_branch': gitBranch,
    'git_stash': gitStash,
    'generate_commit_msg': async () => generateCommitMsg(),
    // GitHub
    'github_create_pr': githubCreatePr,
    'github_create_issue': githubCreateIssue,
    'github_list_prs': githubListPrs,
    // Testing & Docs
    'run_tests': runTests,
    'generate_tests': generateTests,
    'generate_docs': generateDocs,
    // HTTP & Packages
    'http_request': httpRequest,
    'install_package': installPackage,
};

const DESTRUCTIVE_TOOLS = new Set([
    'edit_file', 'run_command', 'git_commit', 'git_push', 'git_pull',
    'git_branch', 'git_stash', 'github_create_pr', 'github_create_issue',
    'install_package',
]);

// ── Output Handler ─────────────────────────────────────

export type OutputType = 'assistant' | 'tool_call' | 'tool_result' | 'status' | 'routing' | 'cost' | 'context';

export interface AgentOutput {
    type: OutputType;
    text: string;
    model?: string;
}

// ── Agent Engine ───────────────────────────────────────

export class AgentEngine {
    private client: CloudClient;
    private router: SmartRouter;
    private contextGatherer: ContextGatherer;
    private messages: Message[] = [];
    private outputHandler?: (output: AgentOutput) => void;
    private isRunning = false;
    private cancelRequested = false;
    private allowAllActions = false;

    constructor(client: CloudClient, router: SmartRouter) {
        this.client = client;
        this.router = router;
        this.contextGatherer = new ContextGatherer();
    }

    setOutputHandler(handler: (output: AgentOutput) => void) {
        this.outputHandler = handler;
    }

    private emit(type: OutputType, text: string, model?: string) {
        this.outputHandler?.({ type, text, model });
    }

    get running(): boolean { return this.isRunning; }
    cancel() { this.cancelRequested = true; }

    reset() {
        this.messages = [];
        this.isRunning = false;
        this.cancelRequested = false;
        this.allowAllActions = false;
    }

    // ── Main Agent Loop ────────────────────────────────

    async run(userMessage: string, images?: string[]): Promise<void> {
        if (this.isRunning) {
            this.emit('status', '⚠️ Agent already running.');
            return;
        }

        this.isRunning = true;
        this.cancelRequested = false;

        try {
            // Initialize conversation
            if (this.messages.length === 0) {
                this.messages.push({ role: 'system', content: SYSTEM_PROMPT });
            }

            // Smart routing
            const routing = this.router.selectModel(userMessage);
            const cleanedMessage = this.router.cleanMessage(userMessage);
            this.emit('routing', `🧭 ${routing.reason}`, routing.model);

            // Auto context injection
            this.emit('status', '📋 Gathering context...');
            const ctx = await this.contextGatherer.gather();
            const contextStr = this.contextGatherer.formatForPrompt(ctx);

            let enrichedMessage = cleanedMessage;
            if (contextStr) {
                enrichedMessage = `${cleanedMessage}\n\n---\n## Auto-gathered Context\n${contextStr}`;
                this.emit('context', `📋 Context: ${ctx.activeFile?.path || 'no file'}, ${ctx.diagnostics?.length || 0} diagnostics, ${ctx.gitDiff ? 'has changes' : 'clean'}`, undefined);
            }

            // Build user message — with images if provided
            if (images && images.length > 0) {
                this.messages.push(CloudClient.createMultiImageMessage(
                    enrichedMessage,
                    images.map(b64 => ({ base64: b64, mime: 'image/png' }))
                ));
            } else {
                this.messages.push({ role: 'user', content: enrichedMessage });
            }

            const MAX_ITERATIONS = 30;
            let iteration = 0;

            while (iteration < MAX_ITERATIONS && !this.cancelRequested) {
                iteration++;
                this.emit('status', `⏳ Step ${iteration}/${MAX_ITERATIONS}...`);

                let response: Message;
                try {
                    response = await this.client.chat(this.messages, ALL_TOOL_DEFS, routing.model);
                } catch (error: any) {
                    this.emit('status', `❌ ${error.message}`);
                    if (routing.model !== 'qwen-3.6-27b') {
                        this.emit('status', '🔄 Falling back to Qwen 3.6...');
                        try {
                            response = await this.client.chat(this.messages, ALL_TOOL_DEFS, 'qwen-3.6-27b');
                        } catch { break; }
                    } else { break; }
                }

                this.messages.push(response);

                if (response.content) {
                    this.emit('assistant', response.content as string, routing.model);
                }

                if (!response.tool_calls || response.tool_calls.length === 0) break;

                for (const toolCall of response.tool_calls) {
                    if (this.cancelRequested) {
                        this.emit('status', '🛑 Cancelled.');
                        break;
                    }
                    const result = await this.executeTool(toolCall);
                    this.messages.push({ role: 'tool', content: result, tool_call_id: toolCall.id });
                }
            }

            if (iteration >= MAX_ITERATIONS) {
                this.emit('status', '⚠️ Max iterations reached.');
            }

            const totalCost = this.client.tracker.getTotalCost();
            if (totalCost > 0) {
                this.emit('cost', `💰 Session: ~$${totalCost.toFixed(4)}`);
            }
            this.emit('status', '✅ Done.');
        } finally {
            this.isRunning = false;
        }
    }

    // ── Tool Execution ─────────────────────────────────

    private async executeTool(toolCall: ToolCall): Promise<string> {
        const { name, arguments: argsStr } = toolCall.function;
        const executor = TOOL_EXECUTORS[name];
        if (!executor) return `Error: Unknown tool "${name}"`;

        let args: any;
        try { args = JSON.parse(argsStr); } catch { return `Error: Invalid JSON for ${name}`; }

        this.emit('tool_call', `🔧 ${name}(${this.formatArgs(name, args)})`, undefined);

        // Confirmation for destructive tools
        if (DESTRUCTIVE_TOOLS.has(name) && !this.allowAllActions) {
            const config = vscode.workspace.getConfiguration('aiCoder');
            if (config.get<boolean>('confirmAgentActions', true)) {
                const choice = await vscode.window.showWarningMessage(
                    `Agent: ${name}\n${JSON.stringify(args, null, 2).slice(0, 400)}`,
                    { modal: false }, 'Allow', 'Deny', 'Allow All'
                );
                if (choice === 'Deny') return 'User denied this action.';
                if (choice === 'Allow All') this.allowAllActions = true;
                if (!choice) return 'Action cancelled.';
            }
        }

        try {
            const result = await executor(args);
            const display = result.length > 600
                ? result.slice(0, 300) + '\n...\n' + result.slice(-250)
                : result;
            this.emit('tool_result', display, undefined);
            return result;
        } catch (error: any) {
            const msg = `Error: ${error.message}`;
            this.emit('tool_result', msg, undefined);
            return msg;
        }
    }

    private formatArgs(name: string, args: any): string {
        switch (name) {
            case 'read_file': return `"${args.file_path}"`;
            case 'edit_file': return args.old_text ? `"${args.file_path}", replace` : `"${args.file_path}", create`;
            case 'run_command': return `"${args.command}"`;
            case 'git_commit': return `"${args.message}"`;
            case 'git_branch': return `${args.action} "${args.name || ''}"`;
            case 'http_request': return `${args.method || 'GET'} ${args.url}`;
            default: return JSON.stringify(args).slice(0, 80);
        }
    }

    async startInteractive(): Promise<void> {
        const task = await vscode.window.showInputBox({
            prompt: 'Describe the coding task',
            placeHolder: 'e.g., Add email validation, write tests, and create a PR',
        });
        if (task) { this.reset(); await this.run(task); }
    }
}
