import * as vscode from 'vscode';
import * as path from 'path';
import * as os from 'os';

interface PendingEdit {
    filePath: string;
    originalContent: string;
    updatedContent: string;
    description: string;
}

/**
 * Collects multiple file edits and presents them in a unified diff view.
 * User can review all changes at once before accepting or rejecting.
 */
export class UnifiedDiffManager {
    private pendingEdits: PendingEdit[] = [];
    private isCollecting = false;

    /**
     * Start collecting edits (batch mode).
     * Call this before an agent run to collect all edits.
     */
    startBatch() {
        this.pendingEdits = [];
        this.isCollecting = true;
    }

    /**
     * Check if we're in batch collection mode.
     */
    get collecting(): boolean {
        return this.isCollecting;
    }

    /**
     * Add a pending edit to the batch.
     */
    addEdit(filePath: string, originalContent: string, updatedContent: string, description: string) {
        // Replace if same file already has a pending edit
        const existing = this.pendingEdits.findIndex(e => e.filePath === filePath);
        if (existing >= 0) {
            this.pendingEdits[existing].updatedContent = updatedContent;
            this.pendingEdits[existing].description = description;
        } else {
            this.pendingEdits.push({ filePath, originalContent, updatedContent, description });
        }
    }

    /**
     * Show all pending edits in a unified diff view.
     * Returns true if user accepted, false if rejected.
     */
    async showUnifiedDiff(): Promise<boolean> {
        this.isCollecting = false;

        if (this.pendingEdits.length === 0) return true;

        const root = vscode.workspace.workspaceFolders?.[0]?.uri;
        if (!root) return false;

        // Build summary
        const summary = this.pendingEdits.map((e, i) =>
            `${i + 1}. ${e.filePath} — ${e.description}`
        ).join('\n');

        // Show summary and ask for review
        const reviewChoice = await vscode.window.showInformationMessage(
            `Agent wants to modify ${this.pendingEdits.length} file(s):\n\n${summary}`,
            { modal: true },
            'Review Changes',
            'Accept All',
            'Reject All'
        );

        if (reviewChoice === 'Reject All' || !reviewChoice) {
            this.pendingEdits = [];
            return false;
        }

        if (reviewChoice === 'Review Changes') {
            // Show each diff
            for (const edit of this.pendingEdits) {
                const origUri = await this.writeTempFile(`${edit.filePath}.original`, edit.originalContent);
                const newUri = await this.writeTempFile(`${edit.filePath}.updated`, edit.updatedContent);

                await vscode.commands.executeCommand('vscode.diff', origUri, newUri,
                    `📝 ${edit.filePath}: ${edit.description}`
                );

                const choice = await vscode.window.showInformationMessage(
                    `Apply changes to ${edit.filePath}?`,
                    'Apply', 'Skip', 'Reject All Remaining'
                );

                if (choice === 'Reject All Remaining') {
                    this.pendingEdits = [];
                    return false;
                }

                if (choice === 'Skip') continue;

                // Apply this edit
                const fileUri = vscode.Uri.joinPath(root, edit.filePath);
                await vscode.workspace.fs.writeFile(fileUri, Buffer.from(edit.updatedContent, 'utf-8'));
            }

            this.pendingEdits = [];
            return true;
        }

        // Accept All
        for (const edit of this.pendingEdits) {
            const fileUri = vscode.Uri.joinPath(root, edit.filePath);
            await vscode.workspace.fs.writeFile(fileUri, Buffer.from(edit.updatedContent, 'utf-8'));
        }

        // Open the first modified file
        if (this.pendingEdits.length > 0) {
            const firstFile = vscode.Uri.joinPath(root, this.pendingEdits[0].filePath);
            const doc = await vscode.workspace.openTextDocument(firstFile);
            await vscode.window.showTextDocument(doc, { preview: false });
        }

        this.pendingEdits = [];
        return true;
    }

    /**
     * Get count of pending edits.
     */
    get pendingCount(): number {
        return this.pendingEdits.length;
    }

    /**
     * Cancel batch mode without applying.
     */
    cancel() {
        this.pendingEdits = [];
        this.isCollecting = false;
    }

    private async writeTempFile(name: string, content: string): Promise<vscode.Uri> {
        const safeName = name.replace(/[\/\\]/g, '_');
        const tmpPath = path.join(os.tmpdir(), `ai-coder-unified-${safeName}`);
        const uri = vscode.Uri.file(tmpPath);
        await vscode.workspace.fs.writeFile(uri, Buffer.from(content, 'utf-8'));
        return uri;
    }
}
