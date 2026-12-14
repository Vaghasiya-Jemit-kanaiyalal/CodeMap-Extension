import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type {
	ArchitectureLayer,
	GraphEdgeData,
	GraphNodeData,
	GraphPayload,
} from '../core/types';
import {
	collectSourceFiles,
	toPosixPath,
	type WorkspaceSourceFile,
} from '../core/workspaceFiles';
import {
	getStaticStringValue,
	parseSourceAst,
	walkAst,
	type AstNode,
} from './astUtils';

interface ParsedFileMetadata {
	file: WorkspaceSourceFile;
	importSpecifiers: string[];
	apiCalls: string[];
	routes: string[];
	exportsCount: number;
	hasJsxOrReact: boolean;
	hasExpressRouter: boolean;
	hasDbClient: boolean;
}

const RESOLVE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'];
const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'all', 'use']);

/**
 * Resolves a relative or alias import specifier against the workspace file set.
 */
export function resolveImportTarget(
	fromRelativePath: string,
	specifier: string,
	knownFiles: Set<string>
): string | null {
	const cleanSpec = specifier.split('?')[0].split('#')[0];
	let candidateBase: string | null = null;

	if (cleanSpec.startsWith('./') || cleanSpec.startsWith('../')) {
		const fromDir = path.posix.dirname(fromRelativePath);
		candidateBase = path.posix.normalize(path.posix.join(fromDir, cleanSpec));
	} else if (cleanSpec.startsWith('@/') || cleanSpec.startsWith('~/')) {
		const stripped = cleanSpec.slice(2);
		candidateBase = knownFiles.has(`src/${stripped}`) || !knownFiles.has(stripped)
			? `src/${stripped}`
			: stripped;
	}

	if (!candidateBase) {
		return null;
	}

	const candidates = [candidateBase];
	for (const ext of RESOLVE_EXTENSIONS) {
		candidates.push(`${candidateBase}${ext}`);
	}
	for (const ext of RESOLVE_EXTENSIONS) {
		candidates.push(path.posix.join(candidateBase, `index${ext}`));
	}

	for (const candidate of candidates) {
		const normalized = toPosixPath(candidate);
		if (knownFiles.has(normalized)) {
			return normalized;
		}
	}

	return null;
}

/**
 * Derives Next.js file-based API route paths if the file matches pages/api or app/api.
 */
function deriveFileBasedRoute(relativePath: string): string | null {
	const pagesMatch = relativePath.match(/(?:^|\/)pages(\/api\/.+)\.[^.]+$/);
	if (pagesMatch) {
		return pagesMatch[1].replace(/\/index$/, '') || '/api';
	}

	const appMatch = relativePath.match(/(?:^|\/)app(\/api\/.+)\/route\.[^.]+$/);
	if (appMatch) {
		return appMatch[1];
	}

	return null;
}

/**
 * Classifies a parsed file into Client, API, Logic, or Data architectural layer.
 */
export function classifyArchitectureLayer(meta: ParsedFileMetadata): ArchitectureLayer {
	const lower = meta.file.relativePath.toLowerCase();

	if (
		/(^|\/)(models?|schemas?|prisma|db|database|repositories|entities|drizzle)(\/|$)/.test(lower) ||
		meta.hasDbClient
	) {
		if (!meta.hasExpressRouter && !/(^|\/)(routes?|api)(\/|$)/.test(lower)) {
			return 'data';
		}
	}

	if (
		meta.routes.length > 0 ||
		/(^|\/)(pages\/api|app\/api|routes?|api)(\/|$)/.test(lower) ||
		meta.hasExpressRouter
	) {
		return 'api';
	}

	if (
		lower.endsWith('.tsx') ||
		lower.endsWith('.jsx') ||
		/(^|\/)(components?|pages|views?|hooks?|ui|client|frontend)(\/|$)/.test(lower) ||
		meta.hasJsxOrReact
	) {
		return 'client';
	}

	return 'logic';
}

async function analyzeFileAst(file: WorkspaceSourceFile, code: string): Promise<ParsedFileMetadata> {
	const importSpecifiers: string[] = [];
	const apiCalls: string[] = [];
	const routes: string[] = [];
	let exportsCount = 0;
	let hasJsxOrReact = false;
	let hasExpressRouter = false;
	let hasDbClient = false;

	const fileRoute = deriveFileBasedRoute(file.relativePath);
	if (fileRoute) {
		routes.push(fileRoute);
	}

	const ast = await parseSourceAst(code, file.relativePath);
	if (!ast) {
		return {
			file,
			importSpecifiers,
			apiCalls,
			routes,
			exportsCount,
			hasJsxOrReact,
			hasExpressRouter,
			hasDbClient,
		};
	}

	walkAst(ast, (node: AstNode) => {
		switch (node.type) {
			case 'ImportDeclaration': {
				const source = getStaticStringValue(node.source);
				if (source) {
					importSpecifiers.push(source);
					if (source === 'react' || source.startsWith('react/') || source.startsWith('next/')) {
						hasJsxOrReact = true;
					}
					if (/^(mongoose|prisma|@prisma\/client|pg|mysql2|sqlite3|drizzle-orm|typeorm|sequelize)$/.test(source)) {
						hasDbClient = true;
					}
					if (/^(express|fastify|hono|koa)$/.test(source)) {
						hasExpressRouter = true;
					}
				}
				break;
			}
			case 'ExportNamedDeclaration':
			case 'ExportDefaultDeclaration':
			case 'ExportAllDeclaration': {
				exportsCount += 1;
				const reExportSource = getStaticStringValue(node.source);
				if (reExportSource) {
					importSpecifiers.push(reExportSource);
				}
				break;
			}
			case 'JSXElement':
			case 'JSXFragment': {
				hasJsxOrReact = true;
				break;
			}
			case 'CallExpression': {
				const callee = node.callee as AstNode | undefined;
				const args = Array.isArray(node.arguments) ? node.arguments : [];

				// Dynamic import('...')
				if (callee?.type === 'Import' && args.length > 0) {
					const dynSource = getStaticStringValue(args[0]);
					if (dynSource) {
						importSpecifiers.push(dynSource);
					}
				}

				// CommonJS require('...')
				if (callee?.type === 'Identifier' && callee.name === 'require' && args.length > 0) {
					const reqSource = getStaticStringValue(args[0]);
					if (reqSource) {
						importSpecifiers.push(reqSource);
					}
				}

				// fetch('/api/...')
				if (callee?.type === 'Identifier' && callee.name === 'fetch' && args.length > 0) {
					const url = getStaticStringValue(args[0]);
					if (url && url.startsWith('/api/')) {
						apiCalls.push(url);
					}
				}

				// axios.get('/api/...') or router.post('/login', ...)
				if (callee?.type === 'MemberExpression') {
					const obj = callee.object as AstNode | undefined;
					const prop = callee.property as AstNode | undefined;
					const methodName = prop?.type === 'Identifier' && typeof prop.name === 'string'
						? prop.name.toLowerCase()
						: '';

					if (obj?.type === 'Identifier' && obj.name === 'axios' && args.length > 0) {
						const url = getStaticStringValue(args[0]);
						if (url && url.startsWith('/api/')) {
							apiCalls.push(url);
						}
					}

					if (
						obj?.type === 'Identifier' &&
						/^(app|router|route)$/i.test(String(obj.name ?? '')) &&
						HTTP_METHODS.has(methodName) &&
						args.length >= 2
					) {
						const routePath = getStaticStringValue(args[0]);
						if (routePath && routePath.startsWith('/')) {
							hasExpressRouter = true;
							routes.push(routePath);
						}
					}
				}
				break;
			}
		}
	});

	return {
		file,
		importSpecifiers,
		apiCalls,
		routes,
		exportsCount,
		hasJsxOrReact,
		hasExpressRouter,
		hasDbClient,
	};
}

/**
 * Scans the workspace JS/TS files and builds the layered static architecture map.
 */
export async function buildStaticArchitectureMap(
	workspaceRoot: string,
	workspaceName: string
): Promise<GraphPayload> {
	const files = await collectSourceFiles(workspaceRoot);
	const knownFiles = new Set(files.map((f) => f.relativePath));

	const analyzed: ParsedFileMetadata[] = await Promise.all(
		files.map(async (file) => {
			try {
				const code = await fs.readFile(file.absolutePath, 'utf8');
				return analyzeFileAst(file, code);
			} catch {
				return analyzeFileAst(file, '');
			}
		})
	);

	// Index routes -> file relativePath for client fetch('/api/...') edge matching
	const routeIndex = new Map<string, string>();
	for (const meta of analyzed) {
		for (const route of meta.routes) {
			if (!routeIndex.has(route)) {
				routeIndex.set(route, meta.file.relativePath);
			}
		}
	}

	const edges: GraphEdgeData[] = [];
	const edgeKeys = new Set<string>();

	const addEdge = (source: string, target: string, label?: string) => {
		if (source === target) {
			return;
		}
		const key = `${source}=>${target}`;
		if (edgeKeys.has(key)) {
			return;
		}
		edgeKeys.add(key);
		edges.push({
			id: `e-${edges.length + 1}`,
			source,
			target,
			label,
		});
	};

	for (const meta of analyzed) {
		for (const spec of meta.importSpecifiers) {
			const target = resolveImportTarget(meta.file.relativePath, spec, knownFiles);
			if (target) {
				addEdge(meta.file.relativePath, target);
			}
		}

		for (const apiUrl of meta.apiCalls) {
			const cleanUrl = apiUrl.split('?')[0];
			const target = routeIndex.get(cleanUrl);
			if (target) {
				addEdge(meta.file.relativePath, target, cleanUrl);
			}
		}
	}

	const nodes: GraphNodeData[] = analyzed.map((meta) => ({
		id: meta.file.relativePath,
		label: path.posix.basename(meta.file.relativePath),
		relativePath: meta.file.relativePath,
		layer: classifyArchitectureLayer(meta),
		importsCount: meta.importSpecifiers.length,
		exportsCount: meta.exportsCount,
		routes: meta.routes.length > 0 ? meta.routes : undefined,
	}));

	return {
		workspaceName,
		nodes,
		edges,
		isPlaceholder: false,
	};
}
