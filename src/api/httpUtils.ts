import { Message } from './types';

// ── Retry with Backoff ─────────────────────────────────

export async function fetchWithRetry(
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

export function estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
}

export function trimMessagesToFit(messages: Message[], maxTokens: number): Message[] {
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
