import * as vscode from 'vscode';

export const readFileDef = {
    type: 'function' as const,
    function: {
        name: 'read_file',
        description: 'Read the contents of a file in the workspace. Use line_start/line_end to read specific sections.',
        parameters: {
            type: 'object',
            properties: {
                file_path: { type: 'string', description: 'Relative path to the file from workspace root' },
                line_start: { type: 'number', description: 'Start line number (1-indexed, optional)' },
                line_end: { type: 'number', description: 'End line number (inclusive, optional)' },
            },
            required: ['file_path'],
        },
    },
};

export async function readFile(args: { file_path: string; line_start?: number; line_end?: number }): Promise<string> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    if (!root) return 'Error: No workspace folder open.';

    try {
        const uri = vscode.Uri.joinPath(root, args.file_path);
        const bytes = await vscode.workspace.fs.readFile(uri);
        const content = Buffer.from(bytes).toString('utf-8');
        const lines = content.split('\n');

        if (args.line_start !== undefined) {
            const start = Math.max(0, (args.line_start || 1) - 1);
            const end = Math.min(lines.length, args.line_end || lines.length);
            return lines
                .slice(start, end)
                .map((l, i) => `${start + i + 1} | ${l}`)
                .join('\n');
        }

        // For large files, return with line numbers and truncate
        if (lines.length > 300) {
            const numbered = lines.slice(0, 300).map((l, i) => `${i + 1} | ${l}`).join('\n');
            return `${numbered}\n\n... (${lines.length - 300} more lines, use line_start/line_end to read more)`;
        }

        return lines.map((l, i) => `${i + 1} | ${l}`).join('\n');
    } catch (e: any) {
        return `Error reading ${args.file_path}: ${e.message}`;
    }
}
