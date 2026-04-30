import * as vscode from 'vscode';
import { exec } from 'child_process';

function getCwd(): string | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function run(cmd: string, cwd: string): Promise<{ stdout: string; stderr: string; code: number }> {
    return new Promise((resolve) => {
        exec(cmd, { cwd, timeout: 60000, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
            resolve({ stdout: stdout || '', stderr: stderr || '', code: error?.code || 0 });
        });
    });
}

export const runTestsDef = {
    type: 'function' as const,
    function: {
        name: 'run_tests',
        description: 'Run test suites. Auto-detects the test framework (Jest, Vitest, pytest, go test, etc.) or accepts a custom command.',
        parameters: {
            type: 'object',
            properties: {
                file_path: { type: 'string', description: 'Specific test file to run (optional, runs all tests if omitted)' },
                custom_command: { type: 'string', description: 'Custom test command override (optional)' },
                grep: { type: 'string', description: 'Filter tests by name pattern (optional)' },
            },
        },
    },
};

export async function runTests(args: { file_path?: string; custom_command?: string; grep?: string }): Promise<string> {
    const cwd = getCwd();
    if (!cwd) return 'Error: No workspace open.';

    if (args.custom_command) {
        const result = await run(args.custom_command, cwd);
        return formatTestOutput(result.stdout + result.stderr, result.code);
    }

    // Auto-detect test framework
    const fs = vscode.workspace.fs;
    const root = vscode.workspace.workspaceFolders![0].uri;

    let cmd = '';
    const file = args.file_path || '';
    const grep = args.grep ? `--grep "${args.grep}"` : '';

    try {
        // Check for package.json (Node.js)
        const pkgBytes = await fs.readFile(vscode.Uri.joinPath(root, 'package.json'));
        const pkg = JSON.parse(Buffer.from(pkgBytes).toString());

        if (pkg.devDependencies?.vitest || pkg.dependencies?.vitest) {
            cmd = `npx vitest run ${file} ${grep} --reporter=verbose`.trim();
        } else if (pkg.devDependencies?.jest || pkg.dependencies?.jest) {
            cmd = `npx jest ${file} ${grep} --verbose --no-coverage`.trim();
        } else if (pkg.scripts?.test) {
            cmd = `npm test -- ${file} ${grep}`.trim();
        }
    } catch { /* not a Node project */ }

    if (!cmd) {
        // Check for Python
        try {
            await fs.stat(vscode.Uri.joinPath(root, 'pytest.ini'));
            cmd = `python -m pytest ${file} -v`.trim();
        } catch {
            try {
                await fs.stat(vscode.Uri.joinPath(root, 'pyproject.toml'));
                cmd = `python -m pytest ${file} -v`.trim();
            } catch { /* not pytest */ }
        }
    }

    if (!cmd) {
        // Check for Go
        try {
            await fs.stat(vscode.Uri.joinPath(root, 'go.mod'));
            cmd = file ? `go test -v ./${file}` : 'go test -v ./...';
        } catch { /* not Go */ }
    }

    if (!cmd) return 'Could not detect test framework. Use custom_command parameter.';

    const result = await run(cmd, cwd);
    return formatTestOutput(result.stdout + result.stderr, result.code);
}

function formatTestOutput(output: string, code: number): string {
    const status = code === 0 ? '✅ ALL TESTS PASSED' : '❌ SOME TESTS FAILED';
    const truncated = output.length > 5000
        ? output.slice(0, 2500) + '\n... (truncated) ...\n' + output.slice(-2000)
        : output;
    return `${status} (exit code: ${code})\n\n${truncated}`;
}

export const generateTestsDef = {
    type: 'function' as const,
    function: {
        name: 'generate_tests',
        description: 'Read a source file and return instructions for the AI to generate unit tests. The AI should then use edit_file to create the test file.',
        parameters: {
            type: 'object',
            properties: {
                source_file: { type: 'string', description: 'Path to the source file to generate tests for' },
                test_framework: { type: 'string', description: 'Test framework to use (jest, vitest, pytest, go). Auto-detected if omitted.' },
            },
            required: ['source_file'],
        },
    },
};

export async function generateTests(args: { source_file: string; test_framework?: string }): Promise<string> {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    if (!root) return 'Error: No workspace open.';

    try {
        const uri = vscode.Uri.joinPath(root, args.source_file);
        const content = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf-8');

        const ext = args.source_file.split('.').pop() || '';
        let framework = args.test_framework || '';
        let testFile = '';

        if (!framework) {
            if (['ts', 'tsx', 'js', 'jsx'].includes(ext)) { framework = 'vitest'; }
            else if (ext === 'py') { framework = 'pytest'; }
            else if (ext === 'go') { framework = 'go'; }
        }

        // Determine test file path
        if (framework === 'vitest' || framework === 'jest') {
            testFile = args.source_file.replace(/\.(ts|tsx|js|jsx)$/, '.test.$1');
        } else if (framework === 'pytest') {
            const parts = args.source_file.split('/');
            parts[parts.length - 1] = 'test_' + parts[parts.length - 1];
            testFile = parts.join('/');
        } else if (framework === 'go') {
            testFile = args.source_file.replace('.go', '_test.go');
        }

        return `GENERATE_TESTS_FOR:\nFile: ${args.source_file}\nFramework: ${framework}\nTest file: ${testFile}\n\nSource code:\n\`\`\`\n${content.slice(0, 4000)}\n\`\`\`\n\n(Agent: analyze the source code and generate comprehensive unit tests. Use edit_file to create ${testFile}. Cover: normal cases, edge cases, error cases.)`;
    } catch (e: any) {
        return `Error reading ${args.source_file}: ${e.message}`;
    }
}
