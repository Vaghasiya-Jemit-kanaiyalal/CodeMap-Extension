import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { SecurityFinding, SecurityScanResult } from '../core/types';
import { collectSourceFiles } from '../core/workspaceFiles';
import { parseSourceAst } from './astUtils';
import { scanAstSecurityRules, scanRegexSecrets } from './security/rules';

const ENV_CANDIDATES = ['.env', '.env.local', '.env.development', '.env.production'];

async function checkEnvGitignore(workspaceRoot: string): Promise<SecurityFinding[]> {
	const existingEnvFiles: string[] = [];
	for (const envName of ENV_CANDIDATES) {
		try {
			await fs.access(path.join(workspaceRoot, envName));
			existingEnvFiles.push(envName);
		} catch {
			// File does not exist
		}
	}

	if (existingEnvFiles.length === 0) {
		return [];
	}

	let gitignoreContent = '';
	let hasGitignore = true;
	try {
		gitignoreContent = await fs.readFile(path.join(workspaceRoot, '.gitignore'), 'utf8');
	} catch {
		hasGitignore = false;
	}

	const lines = gitignoreContent
		.split(/\r?\n/)
		.map((l) => l.trim())
		.filter((l) => l && !l.startsWith('#'));

	const findings: SecurityFinding[] = [];
	for (const envFile of existingEnvFiles) {
		const isCovered = lines.some(
			(rule) =>
				rule === envFile ||
				rule === '.env*' ||
				rule === '*.env' ||
				(envFile === '.env' && rule === '.env') ||
				(envFile.startsWith('.env.') && (rule === '.env.*' || rule === '.env*'))
		);

		if (!hasGitignore || !isCovered) {
			findings.push({
				id: `env-gitignore:${envFile}`,
				file: envFile,
				line: 1,
				column: 1,
				severity: 'critical',
				ruleId: 'env-not-gitignored',
				title: `${envFile} is missing from .gitignore`,
				description: hasGitignore
					? `${envFile} exists in the workspace root but is not ignored by .gitignore.`
					: `${envFile} exists in the workspace root and no .gitignore file was found.`,
				fixHint: `Add "${envFile}" (or ".env*") to .gitignore immediately to prevent leaking secrets to Git.`,
			});
		}
	}

	return findings;
}

/**
 * Runs a fast, local AST + Regex security & leak scan across the workspace.
 * Only called lazily on user button click.
 */
export async function runSecurityAndLeakScan(
	workspaceRoot: string
): Promise<SecurityScanResult> {
	const files = await collectSourceFiles(workspaceRoot);
	const findings: SecurityFinding[] = [];
	const seenIds = new Set<string>();

	const pushUnique = (item: SecurityFinding) => {
		if (!seenIds.has(item.id)) {
			seenIds.add(item.id);
			findings.push(item);
		}
	};

	const envFindings = await checkEnvGitignore(workspaceRoot);
	envFindings.forEach(pushUnique);

	await Promise.all(
		files.map(async (file) => {
			let code = '';
			try {
				code = await fs.readFile(file.absolutePath, 'utf8');
			} catch {
				return;
			}

			scanRegexSecrets(file.relativePath, code).forEach(pushUnique);

			const ast = await parseSourceAst(code, file.relativePath);
			if (ast) {
				scanAstSecurityRules(file.relativePath, code, ast).forEach(pushUnique);
			}
		})
	);

	const severityRank = { critical: 0, high: 1, medium: 2 };
	findings.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

	return {
		scannedFiles: files.length,
		findings,
		scannedAt: new Date().toISOString(),
	};
}
