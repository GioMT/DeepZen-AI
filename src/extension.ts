import * as vscode from 'vscode';
import { CloudClient, MODEL_REGISTRY } from './api/CloudClient';
import { SmartRouter } from './api/SmartRouter';
import { AgentEngine } from './agent/AgentEngine';
import { ChatViewProvider } from './chat/ChatViewProvider';
import { InlineCompletionProvider } from './completion/InlineCompletionProvider';
import { ContextGatherer } from './context/ContextGatherer';

export function activate(context: vscode.ExtensionContext) {
    console.log('DeepZen AI extension activated');

    // ── Core Services ──────────────────────────────────
    const client = new CloudClient();
    const router = new SmartRouter(client);
    const agent = new AgentEngine(client, router);
    const contextGatherer = new ContextGatherer();

    // ── Sidebar Chat ───────────────────────────────────
    const chatProvider = new ChatViewProvider(context.extensionUri, client, agent, router);
    context.subscriptions.push(
        vscode.window.registerWebviewViewProvider(ChatViewProvider.viewType, chatProvider)
    );

    // ── Inline Completion (Copilot-style) ──────────────
    const inlineProvider = new InlineCompletionProvider(client);
    context.subscriptions.push(
        vscode.languages.registerInlineCompletionItemProvider(
            { pattern: '**' },
            inlineProvider
        )
    );

    // ── Status Bar: Model ──────────────────────────────
    const modelBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    modelBar.text = `$(hubot) ${MODEL_REGISTRY[client.currentModel]?.displayName || client.currentModel}`;
    modelBar.tooltip = 'DeepZen AI: Click to switch model';
    modelBar.command = 'aiCoder.switchModel';
    modelBar.show();
    context.subscriptions.push(modelBar);

    client.onModelChange((model) => {
        modelBar.text = `$(hubot) ${MODEL_REGISTRY[model]?.displayName || model}`;
    });

    // ── Status Bar: Cost ───────────────────────────────
    const costBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
    costBar.text = '$(pulse) $0.00';
    costBar.tooltip = 'DeepZen AI: Session cost estimate';
    costBar.command = 'aiCoder.showCostBreakdown';
    costBar.show();
    context.subscriptions.push(costBar);

    const costInterval = setInterval(() => {
        const total = client.tracker.getTotalCost();
        costBar.text = `$(pulse) $${total.toFixed(4)}`;
    }, 3000);
    context.subscriptions.push({ dispose: () => clearInterval(costInterval) });

    // ── Commands ───────────────────────────────────────

    // Switch Model
    context.subscriptions.push(
        vscode.commands.registerCommand('aiCoder.switchModel', async () => {
            const items = Object.entries(MODEL_REGISTRY).map(([id, cfg]) => ({
                label: `${cfg.displayName}`,
                description: `$${cfg.inputPricePer1M}/$${cfg.outputPricePer1M} per 1M tokens | ${cfg.contextWindow > 200000 ? '1M ctx' : '203K ctx'}`,
                detail: id === client.currentModel ? '$(check) Current model' : `Vision: ${cfg.supportsVision ? '✅' : '❌'} | FIM: ${cfg.supportsFIM ? '✅' : '❌'}`,
                id,
            }));

            const pick = await vscode.window.showQuickPick(items, { placeHolder: 'Select AI Model' });
            if (pick) {
                client.setModel(pick.id);
                vscode.window.showInformationMessage(`Switched to ${pick.label}`);
            }
        })
    );

    // New Chat
    context.subscriptions.push(
        vscode.commands.registerCommand('aiCoder.newChat', () => {
            chatProvider.resetChat();
            vscode.window.showInformationMessage('Chat and cost tracker reset.');
        })
    );

    // Agent Task (command palette)
    context.subscriptions.push(
        vscode.commands.registerCommand('aiCoder.agentTask', () => agent.startInteractive())
    );

    // Explain Selection
    context.subscriptions.push(
        vscode.commands.registerCommand('aiCoder.explainSelection', () => {
            const editor = vscode.window.activeTextEditor;
            if (!editor) return;
            const sel = editor.document.getText(editor.selection);
            const file = vscode.workspace.asRelativePath(editor.document.uri);
            chatProvider.sendToChat(`Explain this code from ${file}:\n\n\`\`\`${editor.document.languageId}\n${sel}\n\`\`\``, 'chat');
        })
    );

    // Fix Selection
    context.subscriptions.push(
        vscode.commands.registerCommand('aiCoder.fixSelection', () => {
            const editor = vscode.window.activeTextEditor;
            if (!editor) return;
            const sel = editor.document.getText(editor.selection);
            const file = vscode.workspace.asRelativePath(editor.document.uri);
            chatProvider.sendToChat(`Fix issues in this code from ${file} and apply changes:\n\n\`\`\`${editor.document.languageId}\n${sel}\n\`\`\``, 'agent');
        })
    );

    // Refactor Selection
    context.subscriptions.push(
        vscode.commands.registerCommand('aiCoder.refactorSelection', () => {
            const editor = vscode.window.activeTextEditor;
            if (!editor) return;
            const sel = editor.document.getText(editor.selection);
            const file = vscode.workspace.asRelativePath(editor.document.uri);
            chatProvider.sendToChat(`/deepseek Refactor this code from ${file} for readability and performance:\n\n\`\`\`${editor.document.languageId}\n${sel}\n\`\`\``, 'agent');
        })
    );

    // Generate Tests for current file
    context.subscriptions.push(
        vscode.commands.registerCommand('aiCoder.generateTests', () => {
            const editor = vscode.window.activeTextEditor;
            if (!editor) return;
            const file = vscode.workspace.asRelativePath(editor.document.uri);
            chatProvider.sendToChat(`Generate comprehensive unit tests for ${file}. Cover normal cases, edge cases, and error handling.`, 'agent');
        })
    );

    // Generate Docs for current file
    context.subscriptions.push(
        vscode.commands.registerCommand('aiCoder.generateDocs', () => {
            const editor = vscode.window.activeTextEditor;
            if (!editor) return;
            const file = vscode.workspace.asRelativePath(editor.document.uri);
            chatProvider.sendToChat(`Generate inline documentation (JSDoc/docstrings) for all exports in ${file}.`, 'agent');
        })
    );

    // Git: Smart Commit (diff → AI message → commit)
    context.subscriptions.push(
        vscode.commands.registerCommand('aiCoder.smartCommit', () => {
            chatProvider.sendToChat('Check git status, generate a commit message from the diff, and commit the changes.', 'agent');
        })
    );

    // Git: Create PR
    context.subscriptions.push(
        vscode.commands.registerCommand('aiCoder.createPr', () => {
            chatProvider.sendToChat('/glm Review the recent commits, generate a PR title and description, then create a GitHub Pull Request.', 'agent');
        })
    );

    // Cost Breakdown
    context.subscriptions.push(
        vscode.commands.registerCommand('aiCoder.showCostBreakdown', async () => {
            const stats = client.tracker.getStats();
            const total = client.tracker.getTotalCost();

            let msg = `Session Cost: $${total.toFixed(4)}\n\n`;
            for (const s of stats) {
                msg += `${s.model}: ${s.requestCount} requests, ~${s.inputTokens + s.outputTokens} tokens, $${s.estimatedCost.toFixed(4)}\n`;
            }
            if (stats.length === 0) msg += 'No API calls yet.';

            vscode.window.showInformationMessage(msg, { modal: true });
        })
    );

    // Toggle Inline Completion
    context.subscriptions.push(
        vscode.commands.registerCommand('aiCoder.toggleInlineCompletion', () => {
            const config = vscode.workspace.getConfiguration('aiCoder');
            const current = config.get<boolean>('inlineCompletionEnabled', true);
            config.update('inlineCompletionEnabled', !current, vscode.ConfigurationTarget.Global);
            vscode.window.showInformationMessage(`Inline completion ${!current ? 'enabled' : 'disabled'}`);
        })
    );
}

export function deactivate() {
    console.log('DeepZen AI deactivated');
}
