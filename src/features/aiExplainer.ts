import * as crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { FileExplanation } from '../core/types';
import { resolveSafeWorkspacePath } from '../core/workspaceFiles';

export interface AiExplainerConfig {
	ollamaUrl: string;
	ollamaModel: string;
	apiEndpoint?: string;
	apiKey?: string;
	apiModel?: string;
}

export interface ExplainFileInput {
	workspaceRoot: string;
	relativePath: string;
	incomingFiles: string[];
	outgoingFiles: string[];
	forceRefresh?: boolean;
	config: AiExplainerConfig;
}

type ExplanationDraft = Pick<FileExplanation, 'summary' | 'inputsOutputs' | 'deleteImpact'>;

const MAX_CODE_CHARS = 12_000;

function hashContent(content: string): string {
	return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function getCacheFilePath(workspaceRoot: string): string {
	return path.join(workspaceRoot, '.codemap', 'cache.json');
}

export async function readExplanationCache(
	workspaceRoot: string
): Promise<Record<string, FileExplanation>> {
	try {
		const raw = await fs.readFile(getCacheFilePath(workspaceRoot), 'utf8');
		const parsed = JSON.parse(raw) as unknown;
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
			return parsed as Record<string, FileExplanation>;
		}
		return {};
	} catch {
		return {};
	}
}

export async function writeExplanationCache(
	workspaceRoot: string,
	cache: Record<string, FileExplanation>
): Promise<void> {
	const cachePath = getCacheFilePath(workspaceRoot);
	await fs.mkdir(path.dirname(cachePath), { recursive: true });
	await fs.writeFile(cachePath, JSON.stringify(cache, null, 2), 'utf8');
}

function buildExplainPrompt(
	relativePath: string,
	code: string,
	incomingFiles: string[],
	outgoingFiles: string[]
): string {
	const truncated =
		code.length > MAX_CODE_CHARS
			? `${code.slice(0, MAX_CODE_CHARS)}\n// ... [truncated at ${MAX_CODE_CHARS} chars]`
			: code;

	return [
		'You are CodeMap, an architecture assistant explaining a single source file in plain English.',
		'Respond ONLY with valid JSON matching this schema:',
		'{"summary":"2-3 sentence explanation of what this file does","inputsOutputs":["bullet 1","bullet 2"],"deleteImpact":"1-2 sentences on what breaks if this file is deleted"}',
		'',
		`File: ${relativePath}`,
		`Imported/called by: ${incomingFiles.length > 0 ? incomingFiles.join(', ') : 'none detected'}`,
		`Imports/calls: ${outgoingFiles.length > 0 ? outgoingFiles.join(', ') : 'none detected'}`,
		'',
		'Code:',
		'```',
		truncated,
		'```',
	].join('\n');
}

function parseLlmJsonResponse(rawText: string): ExplanationDraft {
	const cleaned = rawText
		.trim()
		.replace(/^```(?:json)?\s*/i, '')
		.replace(/\s*```$/i, '')
		.trim();

	try {
		const parsed = JSON.parse(cleaned) as Partial<ExplanationDraft>;
		const summary =
			typeof parsed.summary === 'string' && parsed.summary.trim()
				? parsed.summary.trim()
				: rawText.trim();
		const inputsOutputs = Array.isArray(parsed.inputsOutputs)
			? parsed.inputsOutputs.map((item) => String(item).trim()).filter(Boolean)
			: [];
		const deleteImpact =
			typeof parsed.deleteImpact === 'string' && parsed.deleteImpact.trim()
				? parsed.deleteImpact.trim()
				: 'Files importing or routing to this module will fail to compile or respond.';

		return { summary, inputsOutputs, deleteImpact };
	} catch {
		return {
			summary: rawText.trim() || 'No summary returned by model.',
			inputsOutputs: [],
			deleteImpact: 'Inspect incoming references in the graph before removing this file.',
		};
	}
}

async function callOllama(
	ollamaUrl: string,
	model: string,
	prompt: string
): Promise<string> {
	const base = ollamaUrl.replace(/\/+$/, '');
	const response = await fetch(`${base}/api/generate`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({
			model,
			prompt,
			stream: false,
			format: 'json',
		}),
		signal: AbortSignal.timeout(30_000),
	});

	if (!response.ok) {
		throw new Error(`Ollama returned HTTP ${response.status}`);
	}

	const data = (await response.json()) as { response?: string };
	if (!data.response) {
		throw new Error('Ollama returned an empty response.');
	}
	return data.response;
}

async function callOpenAiCompatible(
	endpoint: string,
	apiKey: string,
	model: string,
	prompt: string
): Promise<string> {
	const response = await fetch(endpoint, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${apiKey}`,
		},
		body: JSON.stringify({
			model,
			messages: [{ role: 'user', content: prompt }],
			temperature: 0.2,
		}),
		signal: AbortSignal.timeout(30_000),
	});

	if (!response.ok) {
		throw new Error(`API provider returned HTTP ${response.status}`);
	}

	const data = (await response.json()) as {
		choices?: Array<{ message?: { content?: string } }>;
	};
	const content = data.choices?.[0]?.message?.content;
	if (!content) {
		throw new Error('API provider returned an empty completion.');
	}
	return content;
}

/**
 * Lazily explains a single file using local Ollama or an optional API key,
 * persisting results in <workspace>/.codemap/cache.json keyed by content hash.
 */
export async function explainFileOnDemand(input: ExplainFileInput): Promise<FileExplanation> {
	const safePath = resolveSafeWorkspacePath(input.workspaceRoot, input.relativePath);
	if (!safePath) {
		throw new Error('Invalid file path outside workspace.');
	}

	const code = await fs.readFile(safePath, 'utf8');
	const contentHash = hashContent(code);

	const cache = await readExplanationCache(input.workspaceRoot);
	const cachedEntry = cache[input.relativePath];
	if (!input.forceRefresh && cachedEntry && cachedEntry.contentHash === contentHash) {
		return { ...cachedEntry, cached: true };
	}

	const prompt = buildExplainPrompt(
		input.relativePath,
		code,
		input.incomingFiles,
		input.outgoingFiles
	);

	let rawOutput: string;
	let providerLabel: string;

	const apiKey = input.config.apiKey?.trim();
	const apiEndpoint = input.config.apiEndpoint?.trim();
	if (apiKey && apiEndpoint) {
		const apiModel = input.config.apiModel?.trim() || 'gpt-4o-mini';
		rawOutput = await callOpenAiCompatible(apiEndpoint, apiKey, apiModel, prompt);
		providerLabel = `API (${apiModel})`;
	} else {
		try {
			rawOutput = await callOllama(input.config.ollamaUrl, input.config.ollamaModel, prompt);
			providerLabel = `Ollama (${input.config.ollamaModel})`;
		} catch (err) {
			const detail = err instanceof Error ? err.message : String(err);
			throw new Error(
				`Could not reach local Ollama at ${input.config.ollamaUrl} (${detail}). Start Ollama ("ollama serve") or configure "codemap.apiKey" & "codemap.apiEndpoint" in Settings.`
			);
		}
	}

	const parsed = parseLlmJsonResponse(rawOutput);
	const explanation: FileExplanation = {
		relativePath: input.relativePath,
		contentHash,
		summary: parsed.summary,
		inputsOutputs: parsed.inputsOutputs,
		deleteImpact: parsed.deleteImpact,
		provider: providerLabel,
		cached: false,
		updatedAt: new Date().toISOString(),
	};

	cache[input.relativePath] = explanation;
	await writeExplanationCache(input.workspaceRoot, cache);

	return explanation;
}
