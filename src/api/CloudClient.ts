import * as vscode from 'vscode';
import * as crypto from 'crypto';

// ── Types ──────────────────────────────────────────────

export type ContentPart =
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string; detail?: 'low' | 'high' | 'auto' } };

export interface Message {
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: string | ContentPart[];
    tool_calls?: ToolCall[];
    tool_call_id?: string;
}

export interface ToolCall {
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
}

export interface ModelConfig {
    id: string;
    displayName: string;
    endpoint: string;
    apiKeyConfigName: string;
    modelId: string;
    maxTokens: number;
    contextWindow: number;
    inputPricePer1M: number;
    outputPricePer1M: number;
    supportsVision: boolean;
    supportsFIM: boolean;
    authType: 'bearer' | 'jwt';
    cachingSupported: boolean;
}

// ── Model Registry ─────────────────────────────────────

export const MODEL_REGISTRY: Record<string, ModelConfig> = {
    'qwen-3.6-27b': {
        id: 'qwen-3.6-27b',
        displayName: 'Qwen 3.6 27B',
        endpoint: 'https://api.together.xyz/v1',
        apiKeyConfigName: 'aiCoder.qwenApiKey',
        modelId: 'Qwen/Qwen3.6-27B',
        maxTokens: 8192,
        contextWindow: 131072,
        inputPricePer1M: 0.20,
        outputPricePer1M: 0.50,
        supportsVision: true,
        supportsFIM: false,
        authType: 'bearer',
        cachingSupported: false,
    },
    'deepseek-v4-pro': {
        id: 'deepseek-v4-pro',
        displayName: 'DeepSeek V4 Pro',
        endpoint: 'https://api.deepseek.com/v1',
        apiKeyConfigName: 'aiCoder.deepseekApiKey',
        modelId: 'deepseek-v4-pro',
        maxTokens: 16384,
        contextWindow: 1048576,
        inputPricePer1M: 0.60,
        outputPricePer1M: 1.50,
        supportsVision: true,
        supportsFIM: true,
        authType: 'bearer',
        cachingSupported: true,
    },
    'glm-5.1': {
        id: 'glm-5.1',
        displayName: 'GLM 5.1',
        endpoint: 'https://api.z.ai/api/paas/v4',
        apiKeyConfigName: 'aiCoder.glmApiKey',
        modelId: 'glm-5.1',
        maxTokens: 8192,
        contextWindow: 203000,
        inputPricePer1M: 1.05,
        outputPricePer1M: 3.50,
        supportsVision: true,
        supportsFIM: false,
        authType: 'jwt',
        cachingSupported: false,
    },
};

// ── GLM JWT Auth ───────────────────────────────────────

function generateGLMToken(apiKey: string): string {
    const [id, secret] = apiKey.split('.');
    if (!id || !secret) {
        throw new Error('Invalid GLM API key format. Expected "id.secret"');
    }

    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({
        alg: 'HS256', typ: 'JWT', sign_type: 'SIGN',
    })).toString('base64url');

    const payload = Buffer.from(JSON.stringify({
        api_key: id,
        exp: now + 3600,    // 1 hour expiry
        timestamp: now,
    })).toString('base64url');

    const signature = crypto
        .createHmac('sha256', Buffer.from(secret, 'utf-8'))
        .update(`${header}.${payload}`)
        .digest('base64url');

    return `${header}.${payload}.${signature}`;
}

// ── Token Tracker ──────────────────────────────────────

export interface UsageStats {
    model: string;
    inputTokens: number;
    outputTokens: number;
    estimatedCost: number;
    requestCount: number;
    cachedTokens: number;
}

class TokenTracker {
    private stats: Map<string, UsageStats> = new Map();

    track(model: string, inputTokens: number, outputTokens: number, cachedTokens: number = 0) {
        const config = MODEL_REGISTRY[model];
        if (!config) return;

        const existing = this.stats.get(model) || {
            model, inputTokens: 0, outputTokens: 0,
            estimatedCost: 0, requestCount: 0, cachedTokens: 0,
        };

        existing.inputTokens += inputTokens;
        existing.outputTokens += outputTokens;
        existing.cachedTokens += cachedTokens;
        existing.requestCount += 1;

        // Cached tokens cost ~10% of normal input price
        const effectiveInput = inputTokens - cachedTokens;
        existing.estimatedCost +=
            (effectiveInput / 1_000_000) * config.inputPricePer1M +
            (cachedTokens / 1_000_000) * config.inputPricePer1M * 0.1 +
            (outputTokens / 1_000_000) * config.outputPricePer1M;

        this.stats.set(model, existing);
    }

    getStats(): UsageStats[] { return Array.from(this.stats.values()); }
    getTotalCost(): number { return this.getStats().reduce((sum, s) => sum + s.estimatedCost, 0); }
    reset() { this.stats.clear(); }
}

// ── Retry with Backoff ─────────────────────────────────

async function fetchWithRetry(
    url: string,
    options: RequestInit,
    maxRetries: number = 3
): Promise<Response> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
        try {
            const resp = await fetch(url, options);

            // Don't retry client errors (400, 401, 403, 404) — only server/rate limit errors
            if (resp.ok || (resp.status >= 400 && resp.status < 500 && resp.status !== 429)) {
                return resp;
            }

            // Rate limit — wait for Retry-After or exponential backoff
            if (resp.status === 429) {
                const retryAfter = parseInt(resp.headers.get('retry-after') || '0');
                const delay = retryAfter > 0 ? retryAfter * 1000 : Math.pow(2, attempt) * 1000;
                await new Promise(r => setTimeout(r, delay));
                continue;
            }

            // Server error — retry with backoff
            const delay = Math.pow(2, attempt) * 1000;
            await new Promise(r => setTimeout(r, delay));
            lastError = new Error(`HTTP ${resp.status}: ${await resp.text()}`);
        } catch (e: any) {
            lastError = e;
            const delay = Math.pow(2, attempt) * 1000;
            await new Promise(r => setTimeout(r, delay));
        }
    }

    throw lastError || new Error('Request failed after retries (no response from server)');
}

// ── Token Budget Manager ───────────────────────────────

function estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
}

function trimMessagesToFit(messages: Message[], maxTokens: number): Message[] {
    // Always keep system prompt and last 2 user/assistant messages
    if (messages.length <= 3) return messages;

    const system = messages.filter(m => m.role === 'system');
    const rest = messages.filter(m => m.role !== 'system');

    let totalTokens = system.reduce((sum, m) => {
        const content = typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
        return sum + estimateTokens(content);
    }, 0);

    // Add messages from the end until we hit the budget
    const kept: Message[] = [];
    for (let i = rest.length - 1; i >= 0; i--) {
        const content = typeof rest[i].content === 'string'
            ? rest[i].content as string
            : JSON.stringify(rest[i].content);
        const tokens = estimateTokens(content);

        if (totalTokens + tokens > maxTokens * 0.8) break;  // leave 20% for response
        totalTokens += tokens;
        kept.unshift(rest[i]);
    }

    return [...system, ...kept];
}

// ── Cloud Client ───────────────────────────────────────

export class CloudClient {
    currentModel: string;
    readonly tracker = new TokenTracker();

    private _onModelChange = new vscode.EventEmitter<string>();
    readonly onModelChange = this._onModelChange.event;

    constructor() {
        const config = vscode.workspace.getConfiguration('aiCoder');
        this.currentModel = config.get('defaultModel', 'qwen-3.6-27b');
    }

    setModel(model: string) {
        if (!MODEL_REGISTRY[model]) {
            vscode.window.showErrorMessage(`Unknown model: ${model}`);
            return;
        }
        this.currentModel = model;
        this._onModelChange.fire(model);
    }

    getModelConfig(model?: string): ModelConfig {
        return MODEL_REGISTRY[model || this.currentModel];
    }

    private getAuthHeader(model?: string): string {
        const config = vscode.workspace.getConfiguration();
        const modelConfig = this.getModelConfig(model);
        const key = config.get<string>(modelConfig.apiKeyConfigName, '');

        if (!key) {
            vscode.window.showWarningMessage(
                `No API key for ${modelConfig.displayName}. Set it in Settings > DeepZen AI.`
            );
            return '';
        }

        // GLM 5.1 uses JWT auth
        if (modelConfig.authType === 'jwt') {
            return `Bearer ${generateGLMToken(key)}`;
        }

        return `Bearer ${key}`;
    }

    // ── Non-streaming chat (with vision + caching + retry) ──

    async chat(
        messages: Message[],
        tools?: any[],
        model?: string
    ): Promise<Message> {
        const m = model || this.currentModel;
        const cfg = this.getModelConfig(m);

        // Trim messages to fit context window
        const trimmed = trimMessagesToFit(messages, cfg.contextWindow);

        const body: any = {
            model: cfg.modelId,
            messages: trimmed.map(msg => ({
                role: msg.role,
                content: msg.content,
                ...(msg.tool_calls ? { tool_calls: msg.tool_calls } : {}),
                ...(msg.tool_call_id ? { tool_call_id: msg.tool_call_id } : {}),
            })),
            temperature: 0.3,
            max_tokens: cfg.maxTokens,
        };

        if (tools && tools.length > 0) {
            body.tools = tools;
            body.tool_choice = 'auto';
        }

        const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            'Authorization': this.getAuthHeader(m),
        };

        // Enable prompt caching for DeepSeek
        if (cfg.cachingSupported) {
            headers['X-DeepSeek-Cache'] = 'enable';
        }

        const resp = await fetchWithRetry(`${cfg.endpoint}/chat/completions`, {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
        });

        if (!resp.ok) {
            const errText = await resp.text();
            const isBalanceError = resp.status === 402 || 
                                 errText.toLowerCase().includes('balance') || 
                                 errText.toLowerCase().includes('insufficient') ||
                                 errText.toLowerCase().includes('credit');

            if (isBalanceError) {
                throw new Error(`${cfg.displayName}: Insufficient balance. Please check your account at ${cfg.id === 'glm-5.1' ? 'z.ai or open.bigmodel.cn' : 'your provider'} and top up.`);
            }
            throw new Error(`${cfg.displayName} API error ${resp.status}: ${errText}`);
        }

        const data: any = await resp.json();

        // Track usage including cache hits
        if (data.usage) {
            this.tracker.track(
                m,
                data.usage.prompt_tokens || 0,
                data.usage.completion_tokens || 0,
                data.usage.prompt_cache_hit_tokens || 0
            );
        }

        const choice = data.choices[0].message;
        return {
            role: 'assistant',
            content: choice.content || '',
            tool_calls: choice.tool_calls,
        };
    }

    // ── Streaming chat ──────────────────────────────────

    async *chatStream(
        messages: Message[],
        model?: string
    ): AsyncGenerator<string> {
        const m = model || this.currentModel;
        const cfg = this.getModelConfig(m);
        const trimmed = trimMessagesToFit(messages, cfg.contextWindow);

        const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            'Authorization': this.getAuthHeader(m),
        };

        if (cfg.cachingSupported) {
            headers['X-DeepSeek-Cache'] = 'enable';
        }

        const resp = await fetchWithRetry(`${cfg.endpoint}/chat/completions`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                model: cfg.modelId,
                messages: trimmed,
                temperature: 0.3,
                max_tokens: cfg.maxTokens,
                stream: true,
            }),
        });

        if (!resp.ok) {
            const errText = await resp.text(); // Read body even for stream error to diagnose
            const isBalanceError = resp.status === 402 || 
                                 errText.toLowerCase().includes('balance') || 
                                 errText.toLowerCase().includes('insufficient');

            if (isBalanceError) {
                throw new Error(`${cfg.displayName}: Insufficient balance. Please check your account and top up.`);
            }
            throw new Error(`${cfg.displayName} stream error: ${resp.status} - ${errText}`);
        }

        const reader = resp.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let totalOutput = 0;

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });

            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
                if (line.startsWith('data: ') && line !== 'data: [DONE]') {
                    try {
                        const json = JSON.parse(line.slice(6));
                        const delta = json.choices?.[0]?.delta?.content;
                        if (delta) {
                            totalOutput += delta.length;
                            yield delta;
                        }
                    } catch { /* skip malformed */ }
                }
            }
        }

        // Estimate input tokens from messages for cost tracking
        const inputEstimate = trimmed.reduce((sum, m) => {
            const text = typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
            return sum + estimateTokens(text);
        }, 0);
        this.tracker.track(m, inputEstimate, Math.ceil(totalOutput / 4));
    }

    // ── Fill-in-Middle (DeepSeek FIM for autocomplete) ──

    async fillInMiddle(
        prefix: string,
        suffix: string,
        maxTokens: number = 256
    ): Promise<string> {
        const cfg = this.getModelConfig('deepseek-v4-pro');
        const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            'Authorization': this.getAuthHeader('deepseek-v4-pro'),
        };

        const resp = await fetchWithRetry(`${cfg.endpoint}/completions`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                model: 'deepseek-v4-pro',
                prompt: prefix,
                suffix: suffix,
                max_tokens: maxTokens,
                temperature: 0.1,
                stop: ['\n\n', '```'],
            }),
        });

        if (!resp.ok) return '';

        const data: any = await resp.json();
        const text = data.choices?.[0]?.text || '';

        if (data.usage) {
            this.tracker.track('deepseek-v4-pro', data.usage.prompt_tokens || 0, data.usage.completion_tokens || 0);
        }

        return text;
    }

    // ── Helper: Create image message ────────────────────

    static createImageMessage(text: string, imageBase64: string, mimeType: string = 'image/png'): Message {
        return {
            role: 'user',
            content: [
                { type: 'text', text },
                {
                    type: 'image_url',
                    image_url: {
                        url: `data:${mimeType};base64,${imageBase64}`,
                        detail: 'high',
                    },
                },
            ],
        };
    }

    static createMultiImageMessage(text: string, images: Array<{ base64: string; mime: string }>): Message {
        const parts: ContentPart[] = [{ type: 'text', text }];
        for (const img of images) {
            parts.push({
                type: 'image_url',
                image_url: {
                    url: `data:${img.mime};base64,${img.base64}`,
                    detail: 'high',
                },
            });
        }
        return { role: 'user', content: parts };
    }
}
