import * as vscode from 'vscode';
import { exec } from 'child_process';

export const terminalExecDef = {
    type: 'function' as const,
    function: {
        name: 'run_command',
        description: 'Execute a shell command in the workspace directory and return stdout/stderr. Use for running tests, installing packages, building, git operations, etc. Timeout: 30 seconds.',
        parameters: {
            type: 'object',
            properties: {
                command: { type: 'string', description: 'Shell command to execute' },
            },
            required: ['command'],
        },
    },
};

export async function runCommand(args: { command: string }): Promise<string> {
    const cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!cwd) return 'Error: No workspace folder open.';

    // Security: block obviously dangerous commands
    const blocked = ['rm -rf /', 'mkfs', 'dd if=', ':(){', 'fork bomb'];
    if (blocked.some(b => args.command.includes(b))) {
        return 'Error: Command blocked for safety.';
    }

    return new Promise((resolve) => {
        exec(
            args.command,
            {
                cwd,
                timeout: 30000,
                maxBuffer: 1024 * 1024, // 1MB
                env: { ...process.env, FORCE_COLOR: '0' },
            },
            (error, stdout, stderr) => {
                let output = '';
                if (stdout) output += stdout;
                if (stderr) output += (output ? '\n--- STDERR ---\n' : '') + stderr;
                if (error && error.killed) output += '\n⚠️ Command timed out (30s limit).';
                else if (error) output += `\nExit code: ${error.code}`;
                
                // Truncate very long output
                if (output.length > 10000) {
                    output = output.slice(0, 5000) + '\n\n... (truncated) ...\n\n' + output.slice(-3000);
                }

                resolve(output || '(no output)');
            }
        );
    });
}
