import type { SecurityFinding } from '../../core/types';
import { getStaticStringValue, walkAst, type AstNode } from '../astUtils';

const SECRET_TOKEN_PATTERNS: Array<{ name: string; regex: RegExp; hint: string }> = [
	{
		name: 'AWS Access Key ID',
		regex: /\bAKIA[0-9A-Z]{16}\b/,
		hint: 'Move AWS credentials to environment variables or IAM roles.',
	},
	{
		name: 'OpenAI / Stripe Secret Key',
		regex: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b|\bsk-[A-Za-z0-9_-]{24,}\b/,
		hint: 'Store API keys in .env and access them via process.env.',
	},
	{
		name: 'GitHub Personal Access Token',
		regex: /\b(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{24,}\b|\bgithub_pat_[A-Za-z0-9_]{24,}\b/,
		hint: 'Revoke the exposed token and load it from environment secrets.',
	},
	{
		name: 'Google API Key',
		regex: /\bAIza[0-9A-Za-z_-]{30,}\b/,
		hint: 'Restrict the key and store it in environment configuration.',
	},
	{
		name: 'Database Connection URI with Credentials',
		regex: /\b(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql|redis):\/\/[^\s'"`]+:[^\s'"`]+@[^\s'"`]+/,
		hint: 'Remove hardcoded credentials from source code and read DATABASE_URL from process.env.',
	},
];

const SENSITIVE_VAR_NAME_RE =
	/^(?:api_?key|secret_?key|jwt_?secret|private_?key|auth_?token|access_?token|db_?password|database_?password|password)$/i;

const PLACEHOLDER_SECRET_RE =
	/^(?:changeme|placeholder|example|test|dummy|your[-_ ].+|process\.env|\*+|x+)$/i;

const SENSITIVE_RESPONSE_FIELDS = new Set([
	'password',
	'passwordhash',
	'hashedpassword',
	'salt',
	'secret',
	'privatekey',
	'apikey',
	'token',
	'accesstoken',
	'refreshtoken',
	'ssn',
	'creditcard',
]);

const WRITE_METHODS = new Set(['post', 'put', 'patch', 'delete']);
const PUBLIC_AUTH_ROUTES_RE = /^\/(?:api\/)?(?:login|signin|sign-in|register|signup|sign-up|logout|health)\b/i;

function getLoc(node: AstNode): { line: number; column: number } {
	return {
		line: node.loc?.start?.line ?? 1,
		column: (node.loc?.start?.column ?? 0) + 1,
	};
}

function getPropertyName(keyNode: AstNode | undefined): string | null {
	if (!keyNode) {
		return null;
	}
	if (keyNode.type === 'Identifier' && typeof keyNode.name === 'string') {
		return keyNode.name;
	}
	return getStaticStringValue(keyNode);
}

/**
 * Scans raw lines for well-known secret tokens and DB URIs with embedded passwords.
 */
export function scanRegexSecrets(relativePath: string, code: string): SecurityFinding[] {
	const findings: SecurityFinding[] = [];
	const lines = code.split(/\r?\n/);

	lines.forEach((lineText, index) => {
		const trimmed = lineText.trim();
		if (trimmed.startsWith('//') || trimmed.startsWith('*')) {
			return;
		}
		for (const pattern of SECRET_TOKEN_PATTERNS) {
			const match = pattern.regex.exec(lineText);
			if (match) {
				findings.push({
					id: `${relativePath}:regex:${index + 1}:${pattern.name}`,
					file: relativePath,
					line: index + 1,
					column: match.index + 1,
					severity: 'critical',
					ruleId: 'hardcoded-secret-pattern',
					title: `Hardcoded ${pattern.name}`,
					description: `Detected a literal ${pattern.name} in source code.`,
					fixHint: pattern.hint,
					snippet: trimmed.slice(0, 120),
				});
			}
		}
	});

	return findings;
}

/**
 * Inspects AST nodes for hardcoded secret variables, sensitive response payloads,
 * and unprotected Express/Next.js write routes.
 */
export function scanAstSecurityRules(
	relativePath: string,
	code: string,
	ast: AstNode
): SecurityFinding[] {
	const findings: SecurityFinding[] = [];

	// 1. Hardcoded secret assignments in AST (VariableDeclarator / ObjectProperty)
	walkAst(ast, (node) => {
		if (node.type === 'VariableDeclarator') {
			const id = node.id as AstNode | undefined;
			const init = node.init as AstNode | undefined;
			if (id?.type === 'Identifier' && typeof id.name === 'string' && SENSITIVE_VAR_NAME_RE.test(id.name)) {
				const literal = getStaticStringValue(init);
				if (literal && literal.length >= 6 && !PLACEHOLDER_SECRET_RE.test(literal)) {
					const loc = getLoc(node);
					findings.push({
						id: `${relativePath}:ast-secret:${loc.line}:${id.name}`,
						file: relativePath,
						line: loc.line,
						column: loc.column,
						severity: 'critical',
						ruleId: 'hardcoded-secret-variable',
						title: `Hardcoded secret in "${id.name}"`,
						description: `Variable "${id.name}" is initialized with a hardcoded string literal.`,
						fixHint: `Read "${id.name}" from process.env instead of hardcoding it.`,
					});
				}
			}
		}

		if (node.type === 'ObjectProperty') {
			const propName = getPropertyName(node.key as AstNode | undefined);
			if (propName && SENSITIVE_VAR_NAME_RE.test(propName)) {
				const literal = getStaticStringValue(node.value);
				if (literal && literal.length >= 6 && !PLACEHOLDER_SECRET_RE.test(literal)) {
					const loc = getLoc(node);
					findings.push({
						id: `${relativePath}:ast-prop-secret:${loc.line}:${propName}`,
						file: relativePath,
						line: loc.line,
						column: loc.column,
						severity: 'critical',
						ruleId: 'hardcoded-secret-property',
						title: `Hardcoded secret property "${propName}"`,
						description: `Object property "${propName}" contains a hardcoded secret string.`,
						fixHint: `Replace the literal with process.env.${propName.toUpperCase()}.`,
					});
				}
			}
		}
	});

	// 2. Sensitive fields returned in res.json(...) / NextResponse.json(...) / res.send(...)
	walkAst(ast, (node) => {
		if (node.type !== 'CallExpression') {
			return;
		}
		const callee = node.callee as AstNode | undefined;
		if (callee?.type !== 'MemberExpression') {
			return;
		}
		const prop = callee.property as AstNode | undefined;
		const method = prop?.type === 'Identifier' && typeof prop.name === 'string' ? prop.name : '';
		if (method !== 'json' && method !== 'send') {
			return;
		}

		const args = Array.isArray(node.arguments) ? node.arguments : [];
		if (args.length === 0) {
			return;
		}

		const responseArg = args[0] as AstNode;
		walkAst(responseArg, (inner) => {
			if (inner.type === 'ObjectProperty') {
				const keyName = getPropertyName(inner.key as AstNode | undefined);
				if (keyName && SENSITIVE_RESPONSE_FIELDS.has(keyName.toLowerCase())) {
					const loc = getLoc(inner);
					const isPasswordOrKey = /password|hash|salt|secret|private|api|ssn|credit/i.test(keyName);
					findings.push({
						id: `${relativePath}:resp-leak:${loc.line}:${keyName}`,
						file: relativePath,
						line: loc.line,
						column: loc.column,
						severity: isPasswordOrKey ? 'critical' : 'high',
						ruleId: 'sensitive-response-leak',
						title: `Sensitive field "${keyName}" in ${method}() response`,
						description: `Response payload directly includes "${keyName}", risking credential or token leakage.`,
						fixHint:
							keyName.toLowerCase().includes('token')
								? 'Prefer HttpOnly Secure cookies or explicitly scope returned token fields.'
								: `Exclude "${keyName}" via an explicit DTO/projection before sending the response.`,
					});
				}
			}
		});
	});

	// 3. Unprotected Express / Router write routes missing middleware
	walkAst(ast, (node) => {
		if (node.type !== 'CallExpression') {
			return;
		}
		const callee = node.callee as AstNode | undefined;
		if (callee?.type !== 'MemberExpression') {
			return;
		}
		const obj = callee.object as AstNode | undefined;
		const prop = callee.property as AstNode | undefined;
		const objName = obj?.type === 'Identifier' ? String(obj.name ?? '') : '';
		const method = prop?.type === 'Identifier' ? String(prop.name ?? '').toLowerCase() : '';

		if (!/^(app|router|route)$/i.test(objName) || !WRITE_METHODS.has(method)) {
			return;
		}

		const args = Array.isArray(node.arguments) ? node.arguments : [];
		if (args.length < 2) {
			return;
		}

		const routePath = getStaticStringValue(args[0]);
		if (!routePath || PUBLIC_AUTH_ROUTES_RE.test(routePath)) {
			return;
		}

		const handlerArgs = args.slice(1);
		if (handlerArgs.length === 1) {
			const loc = getLoc(node);
			findings.push({
				id: `${relativePath}:unauth-route:${loc.line}:${method}:${routePath}`,
				file: relativePath,
				line: loc.line,
				column: loc.column,
				severity: 'high',
				ruleId: 'unprotected-write-route',
				title: `Unprotected ${method.toUpperCase()} "${routePath}"`,
				description: `Write route "${method.toUpperCase()} ${routePath}" has no auth middleware before its handler.`,
				fixHint: `Add authentication/authorization middleware, e.g. ${objName}.${method}('${routePath}', requireAuth, handler).`,
			});
		}
	});

	// 4. Unprotected Next.js App Router write handler (app/api/.../route.ts)
	if (/(?:^|\/)app\/api\/.+\/route\.[^.]+$/i.test(relativePath)) {
		const hasAuthCheck = /\b(auth|getServerSession|verifyToken|jwt|cookies|authorization)\b/i.test(code);
		if (!hasAuthCheck) {
			walkAst(ast, (node) => {
				if (node.type !== 'ExportNamedDeclaration') {
					return;
				}
				const decl = node.declaration as AstNode | undefined;
				const fnId = decl?.id as AstNode | undefined;
				const fnName = fnId?.type === 'Identifier' ? String(fnId.name ?? '') : '';
				if (/^(POST|PUT|PATCH|DELETE)$/.test(fnName)) {
					const loc = getLoc(node);
					findings.push({
						id: `${relativePath}:next-unauth:${loc.line}:${fnName}`,
						file: relativePath,
						line: loc.line,
						column: loc.column,
						severity: 'high',
						ruleId: 'unprotected-next-write-handler',
						title: `Next.js ${fnName} handler lacks auth check`,
						description: `Exported ${fnName} API route has no detectable session, JWT, or authorization check.`,
						fixHint: 'Verify user session or Authorization token at the top of the handler and return 401 when missing.',
					});
				}
			});
		}
	}

	return findings;
}
