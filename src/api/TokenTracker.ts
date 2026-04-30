import { UsageStats } from './types';
import { MODEL_REGISTRY } from './models';

// ── Token Tracker ──────────────────────────────────────

export class TokenTracker {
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
