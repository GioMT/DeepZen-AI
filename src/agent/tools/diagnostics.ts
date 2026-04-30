import * as vscode from 'vscode';

export const getDiagnosticsDef = {
    type: 'function' as const,
    function: {
        name: 'get_diagnostics',
        description: 'Get current errors and warnings from the editor (TypeScript, ESLint, etc.). Optionally filter by file path.',
        parameters: {
            type: 'object',
            properties: {
                file_path: { type: 'string', description: 'Filter diagnostics to a specific file (optional)' },
                severity: {
                    type: 'string',
                    enum: ['error', 'warning', 'all'],
                    description: 'Filter by severity (default: all)',
                },
            },
        },
    },
};

export async function getDiagnostics(args: { file_path?: string; severity?: string }): Promise<string> {
    const allDiagnostics = vscode.languages.getDiagnostics();
    const results: string[] = [];

    for (const [uri, diagnostics] of allDiagnostics) {
        const relPath = vscode.workspace.asRelativePath(uri);

        // Filter by file path
        if (args.file_path && !relPath.includes(args.file_path)) continue;

        for (const diag of diagnostics) {
            // Filter by severity
            if (args.severity === 'error' && diag.severity !== vscode.DiagnosticSeverity.Error) continue;
            if (args.severity === 'warning' && diag.severity !== vscode.DiagnosticSeverity.Warning) continue;

            const sev = diag.severity === vscode.DiagnosticSeverity.Error ? '❌ ERROR'
                : diag.severity === vscode.DiagnosticSeverity.Warning ? '⚠️ WARN'
                : 'ℹ️ INFO';

            results.push(`${sev} ${relPath}:${diag.range.start.line + 1} — ${diag.message}`);
        }
    }

    if (results.length === 0) return '✅ No diagnostics found. Code looks clean!';
    return results.slice(0, 50).join('\n') + (results.length > 50 ? `\n... (${results.length - 50} more)` : '');
}
