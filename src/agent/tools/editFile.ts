import * as vscode from 'vscode';
import * as path from 'path';
import * as os from 'os';

export const editFileDef = {
    type: 'function' as const,
    function: {
        name: 'edit_file',
        description: 'Edit a file by replacing old_text with new_text (shows diff preview for approval). If old_text is empty, creates a new file.',
        parameters: {
            type: 'object',
            properties: {
                file_path: { type: 'string', description: 'Relative path to the file' },
                old_text: { type: 'string', description: 'Exact text to find and replace (empty to create new file)' },
                new_text: { type: 'string', description: 'Replacement text or full content for new file' },
            },
            required: ['file_path', 'new_text'],
        },
    },
};

export async function editFile(args: { file_path: string; old_text?: string; new_text: string }): Promise<string> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    if (!root) return 'Error: No workspace folder open.';

    const uri = vscode.Uri.joinPath(root, args.file_path);
    const config = vscode.workspace.getConfiguration('aiCoder');
    const showDiff = config.get<boolean>('confirmAgentActions', true);

    try {
        if (!args.old_text) {
            // === Create new file ===
            if (showDiff) {
                // Show diff: empty → new content
                const emptyUri = vscode.Uri.parse('untitled:' + args.file_path + '.before');
                const newUri = await writeTempFile(args.file_path, args.new_text);
                await vscode.commands.executeCommand('vscode.diff', emptyUri, newUri, `New: ${args.file_path}`);

                const choice = await vscode.window.showInformationMessage(
                    `Create new file: ${args.file_path}?`, 'Apply', 'Reject'
                );
                if (choice !== 'Apply') return '🚫 User rejected file creation.';
            }

            await vscode.workspace.fs.writeFile(uri, Buffer.from(args.new_text, 'utf-8'));
            const doc = await vscode.workspace.openTextDocument(uri);
            await vscode.window.showTextDocument(doc, { preview: false });
            return `✅ Created: ${args.file_path} (${args.new_text.split('\n').length} lines)`;
        }

        // === Edit existing file ===
        const bytes = await vscode.workspace.fs.readFile(uri);
        const original = Buffer.from(bytes).toString('utf-8');

        if (!original.includes(args.old_text)) {
            return `Error: old_text not found in ${args.file_path}. Ensure exact match including whitespace.`;
        }

        const occurrences = original.split(args.old_text).length - 1;
        if (occurrences > 1) {
            return `Error: Found ${occurrences} occurrences. Add more surrounding context for a unique match.`;
        }

        const updated = original.replace(args.old_text, args.new_text);

        if (showDiff) {
            // Write original and updated to temp files for diff view
            const origUri = await writeTempFile(args.file_path + '.original', original);
            const newUri = await writeTempFile(args.file_path + '.updated', updated);

            await vscode.commands.executeCommand('vscode.diff', origUri, newUri,
                `${args.file_path}: Review Changes`
            );

            const choice = await vscode.window.showInformationMessage(
                `Apply changes to ${args.file_path}?`,
                'Apply', 'Reject'
            );

            if (choice !== 'Apply') return '🚫 User rejected the edit.';
        }

        await vscode.workspace.fs.writeFile(uri, Buffer.from(updated, 'utf-8'));

        // Open the file
        const doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc, { preview: false });

        const linesChanged = args.new_text.split('\n').length - args.old_text.split('\n').length;
        const desc = linesChanged > 0 ? `+${linesChanged} lines` : linesChanged < 0 ? `${linesChanged} lines` : 'modified';
        return `✅ Updated ${args.file_path} (${desc})`;

    } catch (e: any) {
        return `Error editing ${args.file_path}: ${e.message}`;
    }
}

async function writeTempFile(name: string, content: string): Promise<vscode.Uri> {
    const safeName = name.replace(/[/\\]/g, '_');
    const tmpPath = path.join(os.tmpdir(), `ai-coder-diff-${safeName}`);
    const uri = vscode.Uri.file(tmpPath);
    await vscode.workspace.fs.writeFile(uri, Buffer.from(content, 'utf-8'));
    return uri;
}
