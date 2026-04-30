import * as vscode from 'vscode';
import { CloudClient, Message, MODEL_REGISTRY } from '../api/CloudClient';
import { SmartRouter } from '../api/SmartRouter';
import { AgentEngine, AgentOutput } from '../agent/AgentEngine';
import { ContextGatherer } from '../context/ContextGatherer';

export class ChatViewProvider implements vscode.WebviewViewProvider {
    public static readonly viewType = 'aiCoderChat';
    private view?: vscode.WebviewView;
    private chatHistory: Message[] = [];
    private router: SmartRouter;
    private contextGatherer: ContextGatherer;

    constructor(
        private readonly extensionUri: vscode.Uri,
        private readonly client: CloudClient,
        private readonly agent: AgentEngine,
        router: SmartRouter,
    ) {
        this.router = router;
        this.contextGatherer = new ContextGatherer();

        this.agent.setOutputHandler((output: AgentOutput) => {
            this.postMessage({ type: output.type, text: output.text, model: output.model });
        });
    }

    resolveWebviewView(webviewView: vscode.WebviewView) {
        this.view = webviewView;
        webviewView.webview.options = { enableScripts: true, localResourceRoots: [this.extensionUri] };
        webviewView.webview.html = this.getHtmlContent(webviewView.webview);

        webviewView.webview.onDidReceiveMessage(async (msg: any) => {
            switch (msg.type) {
                case 'chat': await this.handleChat(msg.text, msg.images); break;
                case 'agent': await this.handleAgent(msg.text, msg.images); break;
                case 'cancel': this.agent.cancel(); break;
                case 'switchModel': this.client.setModel(msg.model); break;
                case 'getStats': this.sendStats(); break;
            }
        });
    }

    private async handleChat(text: string, images?: string[]) {
        const routing = this.router.selectModel(text);
        const cleanText = this.router.cleanMessage(text);
        this.postMessage({ type: 'routing', text: routing.reason, model: routing.model });

        // Auto-context injection for chat mode (#9)
        const config = vscode.workspace.getConfiguration('aiCoder');
        let contextEnrichedText = cleanText;
        if (config.get<boolean>('autoContextInjection', true)) {
            try {
                const ctx = await this.contextGatherer.gather({
                    includeFile: true, includeSelection: true,
                    includeDiagnostics: true, includeGitDiff: false,
                    includeStructure: false,
                });
                const contextStr = this.contextGatherer.formatForPrompt(ctx);
                if (contextStr) {
                    contextEnrichedText = `${cleanText}\n\n---\n## Context\n${contextStr}`;
                }
            } catch { /* context gathering is best-effort */ }
        }

        // Build message with optional images
        let userMsg: Message;
        if (images && images.length > 0) {
            userMsg = CloudClient.createMultiImageMessage(
                contextEnrichedText,
                images.map(img => ({ base64: img, mime: 'image/png' }))
            );
        } else {
            userMsg = { role: 'user', content: contextEnrichedText };
        }

        this.chatHistory.push(userMsg);
        this.postMessage({ type: 'streamStart', model: routing.model });

        let fullResponse = '';
        try {
            for await (const chunk of this.client.chatStream(this.chatHistory, routing.model)) {
                fullResponse += chunk;
                this.postMessage({ type: 'stream', text: chunk });
            }
        } catch (error: any) {
            this.postMessage({ type: 'stream', text: `\n\n❌ Error: ${error.message}` });
        }

        this.chatHistory.push({ role: 'assistant', content: fullResponse });
        this.postMessage({ type: 'streamEnd', text: fullResponse });
        this.sendStats();
    }

    private async handleAgent(text: string, images?: string[]) {
        this.agent.reset();
        await this.agent.run(text, images);
        this.sendStats();
    }

    private sendStats() {
        const stats = this.client.tracker.getStats();
        const total = this.client.tracker.getTotalCost();
        this.postMessage({ type: 'stats', text: JSON.stringify({ models: stats, totalCost: total }) });
    }

    resetChat() {
        this.chatHistory = [];
        this.agent.reset();
        this.client.tracker.reset();
        this.postMessage({ type: 'reset' });
    }

    sendToChat(text: string, mode: 'chat' | 'agent' = 'chat') {
        this.postMessage({ type: 'inject', text, mode });
    }

    private postMessage(msg: any) { this.view?.webview.postMessage(msg); }

    private getHtmlContent(webview: vscode.Webview): string {
        // Local vendor URIs (works offline, CSP-compliant)
        const markedUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this.extensionUri, 'media', 'vendor', 'marked.min.js')
        );
        const hljsUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this.extensionUri, 'media', 'vendor', 'highlight.min.js')
        );
        const hljsCssUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this.extensionUri, 'media', 'vendor', 'github-dark.min.css')
        );
        const nonce = getNonce();

        return /*html*/`<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src ${webview.cspSource} data:;">
    <!-- Marked.js v4 for Markdown rendering (local bundle) -->
    <script nonce="${nonce}" src="${markedUri}"></script>
    <!-- Highlight.js for syntax highlighting (local bundle) -->
    <link rel="stylesheet" href="${hljsCssUri}">
    <script nonce="${nonce}" src="${hljsUri}"></script>
    <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
            font-family: var(--vscode-font-family, system-ui);
            color: var(--vscode-foreground);
            background: var(--vscode-sideBar-background);
            display: flex; flex-direction: column;
            height: 100vh; padding: 8px;
            font-size: 13px;
        }

        /* Header */
        #header {
            display: flex; align-items: center; justify-content: space-between;
            padding: 4px 0; border-bottom: 1px solid var(--vscode-panel-border);
            margin-bottom: 6px; flex-shrink: 0;
        }
        #header select {
            background: var(--vscode-input-background);
            color: var(--vscode-input-foreground);
            border: 1px solid var(--vscode-input-border);
            border-radius: 3px; padding: 2px 6px; font-size: 11px;
        }
        #cost-badge {
            font-size: 10px; padding: 2px 6px;
            background: var(--vscode-badge-background);
            color: var(--vscode-badge-foreground);
            border-radius: 8px;
        }

        /* Messages */
        #messages { flex: 1; overflow-y: auto; padding-bottom: 8px; scroll-behavior: smooth; }

        .msg {
            margin: 4px 0; padding: 8px 10px;
            border-radius: 8px; line-height: 1.6;
            word-wrap: break-word; overflow-wrap: break-word;
        }
        .msg.user {
            background: var(--vscode-button-background);
            color: var(--vscode-button-foreground);
            margin-left: 15%; border-radius: 8px 8px 2px 8px;
        }
        .msg.assistant {
            background: var(--vscode-editor-inactiveSelectionBackground);
            border-radius: 8px 8px 8px 2px;
        }
        /* Markdown inside assistant messages */
        .msg.assistant h1, .msg.assistant h2, .msg.assistant h3 {
            margin: 8px 0 4px; font-size: 1.1em;
            border-bottom: 1px solid var(--vscode-panel-border);
            padding-bottom: 2px;
        }
        .msg.assistant h3 { font-size: 1em; border: none; }
        .msg.assistant p { margin: 4px 0; }
        .msg.assistant ul, .msg.assistant ol { margin: 4px 0 4px 16px; }
        .msg.assistant code {
            background: var(--vscode-textCodeBlock-background);
            padding: 1px 4px; border-radius: 3px;
            font-family: var(--vscode-editor-font-family, monospace);
            font-size: 12px;
        }
        .msg.assistant pre {
            background: var(--vscode-textCodeBlock-background);
            padding: 8px; border-radius: 4px;
            overflow-x: auto; margin: 6px 0;
        }
        .msg.assistant pre code {
            padding: 0; background: none;
        }
        .msg.assistant blockquote {
            border-left: 3px solid var(--vscode-terminal-ansiCyan);
            padding-left: 8px; margin: 4px 0;
            color: var(--vscode-descriptionForeground);
        }
        .msg.assistant table {
            border-collapse: collapse; margin: 6px 0; font-size: 12px;
        }
        .msg.assistant th, .msg.assistant td {
            border: 1px solid var(--vscode-panel-border);
            padding: 3px 8px;
        }
        .msg.assistant a { color: var(--vscode-textLink-foreground); }

        .msg.tool_call {
            font-family: var(--vscode-editor-font-family, monospace);
            font-size: 11px; padding: 3px 8px;
            background: var(--vscode-textCodeBlock-background);
            border-left: 3px solid var(--vscode-terminal-ansiYellow);
            color: var(--vscode-terminal-ansiYellow);
        }
        .msg.tool_result {
            font-family: var(--vscode-editor-font-family, monospace);
            font-size: 11px; padding: 3px 8px;
            background: var(--vscode-textCodeBlock-background);
            border-left: 3px solid var(--vscode-terminal-ansiGreen);
            max-height: 120px; overflow-y: auto; white-space: pre-wrap;
        }
        .msg.status { font-size: 11px; padding: 2px 8px; color: var(--vscode-descriptionForeground); font-style: italic; }
        .msg.routing { font-size: 11px; padding: 2px 8px; color: var(--vscode-terminal-ansiCyan); border-left: 3px solid var(--vscode-terminal-ansiCyan); }
        .msg.context { font-size: 11px; padding: 2px 8px; color: var(--vscode-terminal-ansiBlue); }
        .msg.cost { font-size: 11px; padding: 2px 8px; color: var(--vscode-terminal-ansiMagenta); }

        .model-tag {
            font-size: 9px; padding: 1px 4px;
            background: var(--vscode-badge-background);
            color: var(--vscode-badge-foreground);
            border-radius: 4px; margin-right: 6px;
        }

        /* Image thumbnails */
        .msg img, .image-preview img {
            max-width: 100%; max-height: 200px;
            border-radius: 4px; margin: 4px 0;
            cursor: pointer;
        }
        .image-preview {
            display: flex; gap: 4px; flex-wrap: wrap;
            padding: 4px 0;
        }
        .image-preview .thumb {
            position: relative; display: inline-block;
        }
        .image-preview .thumb img {
            max-height: 60px; border-radius: 4px;
            border: 1px solid var(--vscode-panel-border);
        }
        .image-preview .remove-img {
            position: absolute; top: -4px; right: -4px;
            background: var(--vscode-errorForeground);
            color: white; border: none; border-radius: 50%;
            width: 16px; height: 16px; font-size: 10px;
            cursor: pointer; line-height: 16px; text-align: center;
        }

        /* Input */
        #input-area {
            flex-shrink: 0; border-top: 1px solid var(--vscode-panel-border);
            padding-top: 6px;
        }
        #image-preview-area { display: flex; gap: 4px; flex-wrap: wrap; margin-bottom: 4px; }
        #input-area textarea {
            width: 100%; padding: 8px; resize: none;
            background: var(--vscode-input-background);
            color: var(--vscode-input-foreground);
            border: 1px solid var(--vscode-input-border);
            border-radius: 6px; font-family: inherit;
            font-size: 13px; min-height: 50px; max-height: 130px;
        }
        #input-area textarea:focus { outline: 1px solid var(--vscode-focusBorder); }
        #btn-row { display: flex; gap: 3px; margin-top: 4px; }
        #btn-row button {
            flex: 1; padding: 5px 6px; border: none;
            border-radius: 4px; cursor: pointer;
            font-size: 11px; font-weight: 500;
        }
        .btn-primary { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
        .btn-secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
        .btn-danger { background: var(--vscode-errorForeground); color: white; }
        .btn-attach { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); max-width: 36px; }
        button:hover { opacity: 0.85; }
        #hint { font-size: 9px; color: var(--vscode-descriptionForeground); margin-top: 3px; text-align: center; }
    </style>
</head>
<body>
    <div id="header">
        <select id="model-select">
            <option value="qwen-3.6-27b">⚡ Qwen 3.6</option>
            <option value="deepseek-v4-pro">🧠 DeepSeek V4</option>
            <option value="glm-5.1">🏆 GLM 5.1</option>
        </select>
        <span id="cost-badge">$0.0000</span>
    </div>

    <div id="messages"></div>

    <div id="input-area">
        <div id="image-preview-area"></div>
        <textarea id="input" placeholder="Ask anything or describe a task... (paste images with Ctrl+V)" rows="3"></textarea>
        <div id="btn-row">
            <button class="btn-primary" id="btn-chat">💬 Chat</button>
            <button class="btn-secondary" id="btn-agent">🤖 Agent</button>
            <button class="btn-attach" id="btn-attach" title="Attach image">📎</button>
            <button class="btn-danger" id="btn-cancel" style="display:none;">⏹</button>
        </div>
        <div id="hint">Enter=Chat · Ctrl+Enter=Agent · Ctrl+V=Paste image · /glm /deepseek /qwen=force model</div>
    </div>

    <!-- Hidden file input for image attach -->
    <input type="file" id="file-input" accept="image/*" multiple style="display:none;">

    <script nonce="${nonce}">
        const vscode = acquireVsCodeApi();
        const messagesEl = document.getElementById('messages');
        const inputEl = document.getElementById('input');
        const imagePreviewArea = document.getElementById('image-preview-area');
        const fileInput = document.getElementById('file-input');
        let streamEl = null;
        let attachedImages = []; // base64 strings

        // ── Markdown Setup ─────────────────────────────
        if (typeof marked !== 'undefined') {
            marked.setOptions({
                highlight: function(code, lang) {
                    if (typeof hljs !== 'undefined' && lang && hljs.getLanguage(lang)) {
                        return hljs.highlight(code, { language: lang }).value;
                    }
                    return code;
                },
                breaks: true,
                gfm: true,
            });
        }

        function renderMarkdown(text) {
            if (typeof marked !== 'undefined') {
                try { return marked.parse(text); } catch { return escapeHtml(text); }
            }
            return escapeHtml(text);
        }

        function escapeHtml(text) {
            return text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
        }

        // ── Message Display ────────────────────────────
        function addMsg(text, cls, model, isMarkdown) {
            const div = document.createElement('div');
            div.className = 'msg ' + cls;

            if (model) {
                const tag = document.createElement('span');
                tag.className = 'model-tag';
                tag.textContent = model;
                div.appendChild(tag);
            }

            if (isMarkdown && (cls === 'assistant')) {
                const content = document.createElement('div');
                content.innerHTML = renderMarkdown(text);
                div.appendChild(content);
            } else {
                const content = document.createTextNode(text);
                div.appendChild(content);
            }

            messagesEl.appendChild(div);
            messagesEl.scrollTop = messagesEl.scrollHeight;
            return div;
        }

        function addImageMsg(images) {
            const div = document.createElement('div');
            div.className = 'msg user';
            images.forEach(b64 => {
                const img = document.createElement('img');
                img.src = 'data:image/png;base64,' + b64;
                div.appendChild(img);
            });
            messagesEl.appendChild(div);
        }

        // ── Image Handling ─────────────────────────────
        function addImagePreview(base64) {
            attachedImages.push(base64);
            const thumb = document.createElement('div');
            thumb.className = 'thumb';
            const img = document.createElement('img');
            img.src = 'data:image/png;base64,' + base64;
            const btn = document.createElement('button');
            btn.className = 'remove-img';
            btn.textContent = '×';
            btn.onclick = () => {
                const idx = attachedImages.indexOf(base64);
                if (idx > -1) attachedImages.splice(idx, 1);
                thumb.remove();
            };
            thumb.appendChild(img);
            thumb.appendChild(btn);
            imagePreviewArea.appendChild(thumb);
        }

        // Paste image from clipboard
        inputEl.addEventListener('paste', (e) => {
            const items = e.clipboardData?.items;
            if (!items) return;
            for (const item of items) {
                if (item.type.startsWith('image/')) {
                    e.preventDefault();
                    const blob = item.getAsFile();
                    const reader = new FileReader();
                    reader.onload = () => {
                        const b64 = reader.result.split(',')[1];
                        addImagePreview(b64);
                    };
                    reader.readAsDataURL(blob);
                }
            }
        });

        // File attach button
        document.getElementById('btn-attach').addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', (e) => {
            for (const file of e.target.files) {
                const reader = new FileReader();
                reader.onload = () => {
                    const b64 = reader.result.split(',')[1];
                    addImagePreview(b64);
                };
                reader.readAsDataURL(file);
            }
            fileInput.value = '';
        });

        // ── Send ───────────────────────────────────────
        function setAgentMode(running) {
            document.getElementById('btn-chat').style.display = running ? 'none' : '';
            document.getElementById('btn-agent').style.display = running ? 'none' : '';
            document.getElementById('btn-attach').style.display = running ? 'none' : '';
            document.getElementById('btn-cancel').style.display = running ? '' : 'none';
        }

        function send(mode) {
            const text = inputEl.value.trim();
            if (!text && attachedImages.length === 0) return;

            addMsg(text || '(image)', 'user');
            if (attachedImages.length > 0) addImageMsg(attachedImages);

            vscode.postMessage({ type: mode, text, images: attachedImages });

            inputEl.value = '';
            attachedImages = [];
            imagePreviewArea.innerHTML = '';
            if (mode === 'agent') setAgentMode(true);
        }

        document.getElementById('btn-chat').addEventListener('click', () => send('chat'));
        document.getElementById('btn-agent').addEventListener('click', () => send('agent'));
        document.getElementById('btn-cancel').addEventListener('click', () => {
            vscode.postMessage({ type: 'cancel' });
            setAgentMode(false);
        });

        inputEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey) { e.preventDefault(); send('chat'); }
            if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); send('agent'); }
        });

        document.getElementById('model-select').addEventListener('change', (e) => {
            vscode.postMessage({ type: 'switchModel', model: e.target.value });
        });

        // ── Receive from extension ─────────────────────
        window.addEventListener('message', (event) => {
            const msg = event.data;
            switch (msg.type) {
                case 'streamStart':
                    streamEl = addMsg('', 'assistant', msg.model, false);
                    streamEl._fullText = '';
                    break;
                case 'stream':
                    if (streamEl) {
                        streamEl._fullText = (streamEl._fullText || '') + msg.text;
                        // Re-render markdown on each chunk
                        const modelTag = streamEl.querySelector('.model-tag');
                        const html = renderMarkdown(streamEl._fullText);
                        streamEl.innerHTML = '';
                        if (modelTag) streamEl.appendChild(modelTag);
                        const content = document.createElement('div');
                        content.innerHTML = html;
                        streamEl.appendChild(content);
                        messagesEl.scrollTop = messagesEl.scrollHeight;
                    }
                    break;
                case 'streamEnd':
                    streamEl = null;
                    break;
                case 'assistant':
                    addMsg(msg.text, 'assistant', msg.model, true);
                    break;
                case 'tool_call': addMsg(msg.text, 'tool_call'); break;
                case 'tool_result': addMsg(msg.text, 'tool_result'); break;
                case 'status':
                    addMsg(msg.text, 'status');
                    if (msg.text.includes('✅') || msg.text.includes('❌') || msg.text.includes('🛑'))
                        setAgentMode(false);
                    break;
                case 'routing': addMsg(msg.text, 'routing'); break;
                case 'context': addMsg(msg.text, 'context'); break;
                case 'cost': addMsg(msg.text, 'cost'); break;
                case 'stats':
                    try {
                        const data = JSON.parse(msg.text);
                        document.getElementById('cost-badge').textContent = '$' + data.totalCost.toFixed(4);
                    } catch {}
                    break;
                case 'reset':
                    messagesEl.innerHTML = '';
                    document.getElementById('cost-badge').textContent = '$0.0000';
                    setAgentMode(false);
                    break;
                case 'inject':
                    inputEl.value = msg.text;
                    send(msg.mode || 'chat');
                    break;
            }
        });
    </script>
</body>
</html>`;
    }
}

function getNonce(): string {
    let text = '';
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    for (let i = 0; i < 32; i++) {
        text += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return text;
}
