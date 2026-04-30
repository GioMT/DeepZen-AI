import * as vscode from 'vscode';
import { ContentPart, Message, ModelConfig } from './types';
import { MODEL_REGISTRY } from './models';
import { generateGLMToken } from './auth';
import { TokenTracker } from './TokenTracker';
import { fetchWithRetry, estimateTokens, trimMessagesToFit } from './httpUtils';

// Re-export for backward compatibility with existing consumers
export type { ContentPart, Message, ToolCall, ModelConfig, UsageStats } from './types';
export { MODEL_REGISTRY } from './models';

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
