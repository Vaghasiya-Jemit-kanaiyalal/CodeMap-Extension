export interface AstLocation {
	start?: { line: number; column: number };
	end?: { line: number; column: number };
}

export interface AstNode {
	type: string;
	loc?: AstLocation | null;
	[key: string]: unknown;
}

interface BabelParserLike {
	parse: (
		input: string,
		options?: {
			sourceType?: 'script' | 'module' | 'unambiguous';
			errorRecovery?: boolean;
			plugins?: string[];
		}
	) => unknown;
}

let cachedParserPromise: Promise<BabelParserLike> | null = null;

function loadBabelParser(): Promise<BabelParserLike> {
	if (!cachedParserPromise) {
		cachedParserPromise = import('@babel/parser') as unknown as Promise<BabelParserLike>;
	}
	return cachedParserPromise;
}

/**
 * Parses JS/TS/JSX/TSX source code into a Babel AST with error recovery enabled.
 */
export async function parseSourceAst(code: string, filePath: string): Promise<AstNode | null> {
	const lower = filePath.toLowerCase();
	const plugins: string[] = ['decorators-legacy'];

	if (lower.endsWith('.ts') || lower.endsWith('.tsx')) {
		plugins.push('typescript');
	}
	if (lower.endsWith('.tsx') || lower.endsWith('.jsx') || lower.endsWith('.js')) {
		plugins.push('jsx');
	}

	try {
		const { parse } = await loadBabelParser();
		const ast = parse(code, {
			sourceType: 'unambiguous',
			errorRecovery: true,
			plugins,
		});
		return ast as unknown as AstNode;
	} catch {
		return null;
	}
}

/**
 * Iteratively traverses a Babel AST and invokes visitor on every AST node.
 */
export function walkAst(root: AstNode, visitor: (node: AstNode) => void): void {
	const stack: AstNode[] = [root];

	while (stack.length > 0) {
		const current = stack.pop();
		if (!current || typeof current !== 'object') {
			continue;
		}

		if (typeof current.type === 'string') {
			visitor(current);
		}

		for (const [key, value] of Object.entries(current)) {
			if (key === 'loc' || key === 'tokens' || key === 'comments' || key === 'extra') {
				continue;
			}
			if (Array.isArray(value)) {
				for (let i = value.length - 1; i >= 0; i -= 1) {
					const item = value[i];
					if (item && typeof item === 'object' && typeof (item as AstNode).type === 'string') {
						stack.push(item as AstNode);
					}
				}
			} else if (value && typeof value === 'object' && typeof (value as AstNode).type === 'string') {
				stack.push(value as AstNode);
			}
		}
	}
}

/**
 * Extracts a string literal value from StringLiteral or static TemplateLiteral AST nodes.
 */
export function getStaticStringValue(node: unknown): string | null {
	if (!node || typeof node !== 'object') {
		return null;
	}
	const ast = node as AstNode;
	if (ast.type === 'StringLiteral' && typeof ast.value === 'string') {
		return ast.value;
	}
	if (
		ast.type === 'TemplateLiteral' &&
		Array.isArray(ast.expressions) &&
		ast.expressions.length === 0 &&
		Array.isArray(ast.quasis) &&
		ast.quasis.length === 1
	) {
		const quasi = ast.quasis[0] as { value?: { cooked?: string; raw?: string } };
		return quasi.value?.cooked ?? quasi.value?.raw ?? null;
	}
	return null;
}
