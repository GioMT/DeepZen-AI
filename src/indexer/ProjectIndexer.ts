import * as vscode from 'vscode';

interface FileEntry {
    path: string;
    language: string;
    size: number;
    exports: string[];       // exported symbols
    imports: string[];       // imported modules
    summary: string;         // one-line description
}

/**
 * Indexes the project for fast context retrieval.
 * Builds an in-memory map of files, exports, imports, and summaries
 * so the AI always knows your project structure without reading every file.
 */
export class ProjectIndexer {
    private index: Map<string, FileEntry> = new Map();
    private lastIndexTime = 0;
    private indexing = false;
    private readonly MAX_FILES = 500;
    private readonly MAX_FILE_SIZE = 100_000; // 100KB

    /**
     * Build or refresh the project index.
     * Scans all source files and extracts key metadata.
     */
    async buildIndex(): Promise<void> {
        if (this.indexing) return;
        this.indexing = true;

        try {
            const root = vscode.workspace.workspaceFolders?.[0]?.uri;
            if (!root) return;

            // Find all source files
            const files = await vscode.workspace.findFiles(
                '**/*.{ts,tsx,js,jsx,py,go,rs,java,cpp,c,h,vue,svelte,css,scss,html,json,yaml,yml,toml,md}',
                '**/node_modules/**,**/.git/**,**/out/**,**/dist/**,**/build/**,**/__pycache__/**,**/vendor/**',
                this.MAX_FILES
            );

            this.index.clear();

            for (const file of files) {
                try {
                    const stat = await vscode.workspace.fs.stat(file);
                    if (stat.size > this.MAX_FILE_SIZE) continue;

                    const relPath = vscode.workspace.asRelativePath(file);
                    const bytes = await vscode.workspace.fs.readFile(file);
                    const content = Buffer.from(bytes).toString('utf-8');
                    const lang = this.detectLanguage(relPath);

                    const entry: FileEntry = {
                        path: relPath,
                        language: lang,
                        size: stat.size,
                        exports: this.extractExports(content, lang),
                        imports: this.extractImports(content, lang),
                        summary: this.generateSummary(content, relPath),
                    };

                    this.index.set(relPath, entry);
                } catch { /* skip unreadable files */ }
            }

            this.lastIndexTime = Date.now();
        } finally {
            this.indexing = false;
        }
    }

    /**
     * Get a compact project map suitable for AI prompts.
     * Token-efficient: ~2-5 tokens per file.
     */
    getProjectMap(): string {
        if (this.index.size === 0) return '(Project not indexed yet)';

        const lines: string[] = [`Project: ${this.index.size} files indexed`];
        const byDir = new Map<string, FileEntry[]>();

        for (const entry of this.index.values()) {
            const dir = entry.path.includes('/') ? entry.path.split('/').slice(0, -1).join('/') : '.';
            if (!byDir.has(dir)) byDir.set(dir, []);
            byDir.get(dir)!.push(entry);
        }

        for (const [dir, files] of Array.from(byDir.entries()).sort()) {
            lines.push(`\n📁 ${dir}/`);
            for (const f of files.sort((a, b) => a.path.localeCompare(b.path))) {
                const name = f.path.split('/').pop();
                const exports = f.exports.length > 0 ? ` → exports: ${f.exports.slice(0, 5).join(', ')}` : '';
                lines.push(`  📄 ${name} (${f.language})${exports}`);
            }
        }

        return lines.join('\n');
    }

    /**
     * Find files most relevant to a query (keyword matching).
     */
    findRelevantFiles(query: string, maxResults: number = 10): FileEntry[] {
        const keywords = query.toLowerCase().split(/\s+/).filter(k => k.length > 2);
        const scored: Array<{ entry: FileEntry; score: number }> = [];

        for (const entry of this.index.values()) {
            let score = 0;
            const haystack = `${entry.path} ${entry.exports.join(' ')} ${entry.imports.join(' ')} ${entry.summary}`.toLowerCase();

            for (const kw of keywords) {
                if (haystack.includes(kw)) score += 1;
                if (entry.path.toLowerCase().includes(kw)) score += 2; // path matches worth more
                if (entry.exports.some(e => e.toLowerCase().includes(kw))) score += 3; // export matches worth most
            }

            if (score > 0) scored.push({ entry, score });
        }

        return scored
            .sort((a, b) => b.score - a.score)
            .slice(0, maxResults)
            .map(s => s.entry);
    }

    /**
     * Check if index needs refresh (older than 5 minutes).
     */
    needsRefresh(): boolean {
        return Date.now() - this.lastIndexTime > 5 * 60 * 1000;
    }

    get fileCount(): number { return this.index.size; }

    // ── Private Helpers ────────────────────────────────

    private detectLanguage(path: string): string {
        const ext = path.split('.').pop()?.toLowerCase() || '';
        const map: Record<string, string> = {
            ts: 'typescript', tsx: 'typescriptreact', js: 'javascript', jsx: 'javascriptreact',
            py: 'python', go: 'go', rs: 'rust', java: 'java', cpp: 'cpp', c: 'c',
            vue: 'vue', svelte: 'svelte', css: 'css', scss: 'scss', html: 'html',
            json: 'json', yaml: 'yaml', yml: 'yaml', toml: 'toml', md: 'markdown',
        };
        return map[ext] || ext;
    }

    private extractExports(content: string, lang: string): string[] {
        const exports: string[] = [];
        const lines = content.split('\n');

        for (const line of lines) {
            // TypeScript/JavaScript
            if (/^export\s+(default\s+)?(function|class|const|let|var|interface|type|enum)\s+(\w+)/.test(line)) {
                const match = line.match(/^export\s+(?:default\s+)?(?:function|class|const|let|var|interface|type|enum)\s+(\w+)/);
                if (match) exports.push(match[1]);
            }
            // Python
            if (lang === 'python' && /^(def|class)\s+(\w+)/.test(line)) {
                const match = line.match(/^(def|class)\s+(\w+)/);
                if (match && !match[2].startsWith('_')) exports.push(match[2]);
            }
            // Go
            if (lang === 'go' && /^func\s+([A-Z]\w*)/.test(line)) {
                const match = line.match(/^func\s+([A-Z]\w*)/);
                if (match) exports.push(match[1]);
            }

            if (exports.length >= 20) break; // cap
        }

        return exports;
    }

    private extractImports(content: string, lang: string): string[] {
        const imports: string[] = [];
        const lines = content.split('\n');

        for (const line of lines) {
            // JS/TS imports
            const jsMatch = line.match(/^import\s+.*?from\s+['"](.+?)['"]/);
            if (jsMatch) imports.push(jsMatch[1]);

            // Python imports
            const pyMatch = line.match(/^(?:from\s+(\S+)\s+import|import\s+(\S+))/);
            if (pyMatch) imports.push(pyMatch[1] || pyMatch[2]);

            if (imports.length >= 20) break;
        }

        return imports;
    }

    private generateSummary(content: string, path: string): string {
        const lines = content.split('\n').filter(l => l.trim());
        if (lines.length === 0) return 'empty file';

        // Check for file-level doc comment
        for (let i = 0; i < Math.min(5, lines.length); i++) {
            if (lines[i].includes('/**') || lines[i].includes('"""') || lines[i].includes("'''")) {
                const comment = lines.slice(i, i + 3).join(' ').replace(/[/*\\"']/g, '').trim();
                if (comment.length > 10) return comment.slice(0, 100);
            }
        }

        return `${lines.length} lines`;
    }
}
