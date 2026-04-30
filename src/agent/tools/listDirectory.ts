import * as vscode from 'vscode';

export const listDirDef = {
    type: 'function' as const,
    function: {
        name: 'list_directory',
        description: 'List files and subdirectories in a directory. Use to explore project structure.',
        parameters: {
            type: 'object',
            properties: {
                dir_path: { type: 'string', description: 'Relative path to directory (use "." for workspace root)' },
                recursive: { type: 'boolean', description: 'List recursively up to 2 levels deep (default: false)' },
            },
            required: ['dir_path'],
        },
    },
};

export async function listDirectory(args: { dir_path: string; recursive?: boolean }): Promise<string> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    if (!root) return 'Error: No workspace folder open.';

    const targetUri = args.dir_path === '.' ? root : vscode.Uri.joinPath(root, args.dir_path);

    try {
        const entries = await vscode.workspace.fs.readDirectory(targetUri);
        const sorted = entries.sort((a, b) => {
            // Directories first, then files
            if (a[1] !== b[1]) return b[1] === vscode.FileType.Directory ? 1 : -1;
            return a[0].localeCompare(b[0]);
        });

        const lines: string[] = [];
        for (const [name, type] of sorted) {
            if (name.startsWith('.') && name !== '.env') continue; // skip hidden except .env
            if (name === 'node_modules' || name === '__pycache__') continue;

            const icon = type === vscode.FileType.Directory ? '📁' : '📄';
            lines.push(`${icon} ${name}`);

            // One level of recursion
            if (args.recursive && type === vscode.FileType.Directory) {
                try {
                    const subUri = vscode.Uri.joinPath(targetUri, name);
                    const subEntries = await vscode.workspace.fs.readDirectory(subUri);
                    for (const [subName, subType] of subEntries.slice(0, 15)) {
                        if (subName.startsWith('.')) continue;
                        const subIcon = subType === vscode.FileType.Directory ? '📁' : '📄';
                        lines.push(`  ${subIcon} ${name}/${subName}`);
                    }
                    if (subEntries.length > 15) lines.push(`  ... (${subEntries.length - 15} more)`);
                } catch { /* skip unreadable dirs */ }
            }
        }

        return lines.join('\n') || '(empty directory)';
    } catch (e: any) {
        return `Error listing ${args.dir_path}: ${e.message}`;
    }
}
