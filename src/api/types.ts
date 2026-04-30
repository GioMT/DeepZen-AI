// ── Shared Types ───────────────────────────────────────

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

export interface UsageStats {
    model: string;
    inputTokens: number;
    outputTokens: number;
    estimatedCost: number;
    requestCount: number;
    cachedTokens: number;
}
