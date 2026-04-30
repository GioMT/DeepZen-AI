import * as vscode from 'vscode';
import { CloudClient, MODEL_REGISTRY } from './CloudClient';

// ── Complexity Detection ───────────────────────────────

export type TaskComplexity = 'low' | 'medium' | 'high';

interface ComplexitySignals {
    messageLength: number;
    mentionsMultipleFiles: boolean;
    mentionsRefactor: boolean;
    mentionsDebug: boolean;
    mentionsArchitecture: boolean;
    mentionsAgent: boolean;
    codeBlockCount: number;
    questionComplexity: 'simple' | 'compound' | 'complex';
}

const HIGH_COMPLEXITY_KEYWORDS = [
    'architect', 'redesign', 'migration', 'rewrite from scratch',
    'complex bug', 'race condition', 'memory leak', 'performance bottleneck',
    'security vulnerability', 'system design', 'entire codebase',
    'agent', '/hard', '/agent', '/glm',
];

const MEDIUM_COMPLEXITY_KEYWORDS = [
    'refactor', 'debug', 'fix', 'optimize', 'multi-file',
    'implement feature', 'add tests', 'api integration',
    '/debug', '/refactor', '/deepseek',
];

function detectComplexity(userMessage: string): TaskComplexity {
    const lower = userMessage.toLowerCase();

    // Explicit model routing via commands
    if (lower.startsWith('/glm') || lower.startsWith('/hard')) return 'high';
    if (lower.startsWith('/deepseek') || lower.startsWith('/medium')) return 'medium';
    if (lower.startsWith('/qwen') || lower.startsWith('/quick')) return 'low';

    // Keyword-based detection
    const highScore = HIGH_COMPLEXITY_KEYWORDS.filter(k => lower.includes(k)).length;
    const medScore = MEDIUM_COMPLEXITY_KEYWORDS.filter(k => lower.includes(k)).length;

    // Message length heuristic
    const lengthScore = userMessage.length > 500 ? 2 : userMessage.length > 200 ? 1 : 0;

    // Code block count
    const codeBlocks = (userMessage.match(/```/g) || []).length / 2;
    const codeScore = codeBlocks > 2 ? 2 : codeBlocks > 0 ? 1 : 0;

    const totalScore = highScore * 3 + medScore * 2 + lengthScore + codeScore;

    if (totalScore >= 5) return 'high';
    if (totalScore >= 2) return 'medium';
    return 'low';
}

// ── Smart Router ───────────────────────────────────────

export class SmartRouter {
    constructor(private client: CloudClient) {}

    /**
     * Select the best model based on task complexity.
     * 
     * Routing strategy:
     *   low    → Qwen 3.6-27B     ($0.20/$0.50 per 1M) — fast, cheap, great for most tasks
     *   medium → DeepSeek V4-Pro   ($0.60/$1.50 per 1M) — strong reasoning, good for debugging
     *   high   → GLM 5.1           ($1.05/$3.50 per 1M) — #1 SWE-bench, hardest tasks only
     */
    selectModel(userMessage: string): { model: string; complexity: TaskComplexity; reason: string } {
        const config = vscode.workspace.getConfiguration('aiCoder');
        const smartRouting = config.get<boolean>('smartRouting', true);

        // If smart routing is disabled, use the default model
        if (!smartRouting) {
            return {
                model: this.client.currentModel,
                complexity: 'medium',
                reason: 'Smart routing disabled — using default model',
            };
        }

        const complexity = detectComplexity(userMessage);

        switch (complexity) {
            case 'high':
                return {
                    model: 'glm-5.1',
                    complexity,
                    reason: 'Complex task detected → GLM 5.1 (strongest model, SWE-bench #1)',
                };
            case 'medium':
                return {
                    model: 'deepseek-v4-pro',
                    complexity,
                    reason: 'Moderate task → DeepSeek V4-Pro (strong reasoning, 1M context)',
                };
            case 'low':
            default:
                return {
                    model: 'qwen-3.6-27b',
                    complexity,
                    reason: 'Standard task → Qwen 3.6-27B (fast, cost-effective)',
                };
        }
    }

    /**
     * Get the estimated cost for a request to a specific model.
     */
    estimateCost(model: string, inputTokens: number, outputTokens: number): number {
        const cfg = MODEL_REGISTRY[model];
        if (!cfg) return 0;
        return (
            (inputTokens / 1_000_000) * cfg.inputPricePer1M +
            (outputTokens / 1_000_000) * cfg.outputPricePer1M
        );
    }

    /**
     * Strip routing commands from message before sending to model.
     */
    cleanMessage(message: string): string {
        return message
            .replace(/^\/(glm|deepseek|qwen|hard|medium|quick)\s*/i, '')
            .trim();
    }
}
