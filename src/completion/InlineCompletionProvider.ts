import * as vscode from 'vscode';
import { CloudClient, MODEL_REGISTRY } from '../api/CloudClient';

const DEBOUNCE_MS = 200;  // Reduced from 300ms
const MAX_PREFIX_LINES = 50;
const MAX_SUFFIX_LINES = 20;
const CACHE_SIZE = 50;

// ── LRU Completion Cache ───────────────────────────────
class CompletionCache {
    private cache = new Map<string, { text: string; time: number }>();
    private maxSize: number;

    constructor(maxSize: number = CACHE_SIZE) {
        this.maxSize = maxSize;
    }

    get(key: string): string | null {
        const entry = this.cache.get(key);
        if (!entry) return null;
        // Expire after 60 seconds
        if (Date.now() - entry.time > 60_000) {
            this.cache.delete(key);
            return null;
        }
        return entry.text;
    }

    set(key: string, text: string) {
        if (this.cache.size >= this.maxSize) {
            // Delete oldest entry
            const oldest = this.cache.keys().next().value;
            if (oldest) this.cache.delete(oldest);
        }
        this.cache.set(key, { text, time: Date.now() });
    }

    makeKey(prefix: string): string {
        // Use last 200 chars as cache key for fast lookup
        return prefix.slice(-200);
    }
}

// ── Inline Completion Provider ─────────────────────────

export class InlineCompletionProvider implements vscode.InlineCompletionItemProvider {
    private client: CloudClient;
    private cache = new CompletionCache();
    private lastRequestId = 0;
    private debounceTimer: ReturnType<typeof setTimeout> | null = null;
    private pendingRequest: AbortController | null = null;

    constructor(client: CloudClient) {
        this.client = client;
    }

    async provideInlineCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position,
        context: vscode.InlineCompletionContext,
        token: vscode.CancellationToken
    ): Promise<vscode.InlineCompletionItem[] | null> {
        // Check if autocomplete is enabled
        const config = vscode.workspace.getConfiguration('aiCoder');
        if (!config.get<boolean>('inlineCompletionEnabled', true)) return null;

        // Skip non-automatic triggers
        if (context.triggerKind !== vscode.InlineCompletionTriggerKind.Automatic) return null;

        // Skip very short lines or empty lines
        const currentLine = document.lineAt(position.line).text.trimStart();
        if (currentLine.length < 3) return null;

        // Skip comments
        if (currentLine.startsWith('//') || currentLine.startsWith('#') || currentLine.startsWith('*')) return null;

        // Debounce — cancel previous request
        const requestId = ++this.lastRequestId;
        if (this.pendingRequest) {
            this.pendingRequest.abort();
            this.pendingRequest = null;
        }

        await new Promise<void>((resolve) => {
            if (this.debounceTimer) clearTimeout(this.debounceTimer);
            this.debounceTimer = setTimeout(resolve, DEBOUNCE_MS);
        });

        if (requestId !== this.lastRequestId || token.isCancellationRequested) return null;

        // Gather context
        const prefixRange = new vscode.Range(
            new vscode.Position(Math.max(0, position.line - MAX_PREFIX_LINES), 0),
            position
        );
        const suffixRange = new vscode.Range(
            position,
            new vscode.Position(
                Math.min(document.lineCount - 1, position.line + MAX_SUFFIX_LINES),
                document.lineAt(Math.min(document.lineCount - 1, position.line + MAX_SUFFIX_LINES)).text.length
            )
        );

        const prefix = document.getText(prefixRange);
        const suffix = document.getText(suffixRange);

        // Check cache first (instant!)
        const cacheKey = this.cache.makeKey(prefix);
        const cached = this.cache.get(cacheKey);
        if (cached) {
            return [new vscode.InlineCompletionItem(cached, new vscode.Range(position, position))];
        }

        if (token.isCancellationRequested) return null;

        try {
            let completion = '';

            // Try DeepSeek FIM first (fastest for code completion)
            const dsConfig = MODEL_REGISTRY['deepseek-v4-pro'];
            if (dsConfig?.supportsFIM) {
                try {
                    completion = await this.client.fillInMiddle(prefix, suffix, 200);
                } catch {
                    // Fallback to Qwen chat completion
                    completion = await this.chatCompletion(prefix, suffix, document.languageId);
                }
            } else {
                completion = await this.chatCompletion(prefix, suffix, document.languageId);
            }

            if (!completion || token.isCancellationRequested) return null;

            completion = this.cleanCompletion(completion);

            if (!completion.trim()) return null;

            // Cache the result
            this.cache.set(cacheKey, completion);

            return [new vscode.InlineCompletionItem(completion, new vscode.Range(position, position))];
        } catch {
            return null;
        }
    }

    private async chatCompletion(prefix: string, suffix: string, language: string): Promise<string> {
        const messages = [
            {
                role: 'system' as const,
                content: `Complete the code at <CURSOR>. Output ONLY the code to insert. No explanations, no backticks. Language: ${language}`,
            },
            {
                role: 'user' as const,
                content: `${prefix}<CURSOR>${suffix.slice(0, 500)}`,
            },
        ];

        let result = '';
        for await (const chunk of this.client.chatStream(messages, 'qwen-3.6-27b')) {
            result += chunk;
            if (result.length > 300) break;
        }
        return result;
    }

    private cleanCompletion(text: string): string {
        text = text.replace(/^```[\w]*\n?/, '').replace(/\n?```$/, '');
        const lines = text.split('\n');
        if (lines.length > 8) text = lines.slice(0, 8).join('\n');
        return text;
    }
}
