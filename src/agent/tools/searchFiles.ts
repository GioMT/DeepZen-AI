import * as vscode from 'vscode';

export const searchFilesDef = {
    type: 'function' as const,
    function: {
        name: 'search_files',
        description: 'Search for files by name pattern (glob) or search for text content within files (grep). Returns matching files and lines.',
        parameters: {
            type: 'object',
            properties: {
                query: { type: 'string', description: 'Search query — file glob pattern or text to search for' },
                type: {
                    type: 'string',
                    enum: ['filename', 'content'],
                    description: '"filename" to find files by name, "content" to search inside files',
                },
                include_pattern: { type: 'string', description: 'Glob to limit search scope, e.g., "**/*.ts" (optional)' },
            },
            required: ['query', 'type'],
        },
    },
};

export async function searchFiles(args: {
    query: string; type: 'filename' | 'content'; include_pattern?: string;
}): Promise<string> {
    if (args.type === 'filename') {
        const pattern = args.include_pattern || `**/*${args.query}*`;
        const files = await vscode.workspace.findFiles(pattern, '**/node_modules/**', 30);
        if (files.length === 0) return 'No files found matching the pattern.';
        return files.map(f => vscode.workspace.asRelativePath(f)).join('\n');
    }

    // Content search — cross-platform using VS Code API
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    if (!root) return 'Error: No workspace folder open.';

    try {
        const includeGlob = args.include_pattern || '**/*.*';
        const files = await vscode.workspace.findFiles(
            includeGlob,
            '**/node_modules/**,**/.git/**,**/out/**,**/dist/**',
            200
        );

        const results: string[] = [];
        for (const file of files) {
            if (results.length >= 40) break;
            try {
                const bytes = await vscode.workspace.fs.readFile(file);
                const content = Buffer.from(bytes).toString('utf-8');
                const lines = content.split('\n');
                const relPath = vscode.workspace.asRelativePath(file);

                for (let i = 0; i < lines.length; i++) {
                    if (lines[i].includes(args.query)) {
                        results.push(`./${relPath}:${i + 1}:${lines[i]}`);
                        if (results.length >= 40) break;
                    }
                }
            } catch { /* skip unreadable files */ }
        }

        return results.length > 0 ? results.join('\n') : 'No matches found.';
    } catch (e: any) {
        return `Error searching: ${e.message}`;
    }
}
