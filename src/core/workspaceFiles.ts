import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export const IGNORED_DIRECTORIES = new Set([
	'node_modules',
	'.git',
	'dist',
	'build',
	'.next',
	'out',
	'.codemap',
	'coverage',
	'.turbo',
	'.cache',
	'.vscode-test',
]);

export const SUPPORTED_SOURCE_EXTENSIONS = new Set([
	'.ts',
	'.tsx',
	'.js',
	'.jsx',
	'.mjs',
	'.cjs',
]);

export interface WorkspaceSourceFile {
	absolutePath: string;
	relativePath: string;
}

/**
 * Normalizes path separators to POSIX forward slashes for consistent graph IDs.
 */
export function toPosixPath(filePath: string): string {
	return filePath.split(path.sep).join('/');
}

/**
 * Resolves a relative path safely within the workspace root, rejecting path traversal.
 */
export function resolveSafeWorkspacePath(
	workspaceRoot: string,
	relativePath: string
): string | null {
	const rootResolved = path.resolve(workspaceRoot);
	const targetResolved = path.resolve(rootResolved, relativePath);
	const rel = path.relative(rootResolved, targetResolved);
	if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
		return null;
	}
	return targetResolved;
}

/**
 * Recursively collects JS/TS source files inside a workspace root.
 */
export async function collectSourceFiles(
	workspaceRoot: string,
	maxFiles = 400
): Promise<WorkspaceSourceFile[]> {
	const results: WorkspaceSourceFile[] = [];

	async function walk(currentDir: string): Promise<void> {
		if (results.length >= maxFiles) {
			return;
		}

		let entries;
		try {
			entries = await fs.readdir(currentDir, { withFileTypes: true });
		} catch {
			return;
		}

		entries.sort((a, b) => a.name.localeCompare(b.name));

		for (const entry of entries) {
			if (results.length >= maxFiles) {
				return;
			}
			if (entry.isDirectory()) {
				if (IGNORED_DIRECTORIES.has(entry.name)) {
					continue;
				}
				await walk(path.join(currentDir, entry.name));
				continue;
			}

			if (!entry.isFile()) {
				continue;
			}

			const ext = path.extname(entry.name).toLowerCase();
			if (!SUPPORTED_SOURCE_EXTENSIONS.has(ext) || entry.name.endsWith('.d.ts')) {
				continue;
			}

			const absolutePath = path.join(currentDir, entry.name);
			const relativePath = toPosixPath(path.relative(workspaceRoot, absolutePath));
			results.push({ absolutePath, relativePath });
		}
	}

	await walk(workspaceRoot);
	return results;
}
