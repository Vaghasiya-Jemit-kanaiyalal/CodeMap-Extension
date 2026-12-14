import * as assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { WebSocket } from 'ws';
import type { TraceEvent } from '../core/types';
import { resolveSafeWorkspacePath } from '../core/workspaceFiles';
import { explainFileOnDemand } from '../features/aiExplainer';
import { LiveTracerServer } from '../features/liveTracer';
import { runSecurityAndLeakScan } from '../features/securityScanner';
import { buildStaticArchitectureMap } from '../features/staticMapper';

async function createTempWorkspace(
	files: Record<string, string>
): Promise<string> {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codemap-test-'));
	for (const [rel, content] of Object.entries(files)) {
		const full = path.join(dir, rel);
		await fs.mkdir(path.dirname(full), { recursive: true });
		await fs.writeFile(full, content, 'utf8');
	}
	return dir;
}

describe('CodeMap modular feature suite', () => {
	it('blocks path traversal outside workspace root', () => {
		const root = path.resolve('/tmp/workspace-root');
		assert.equal(resolveSafeWorkspacePath(root, '../secret.txt'), null);
		assert.equal(resolveSafeWorkspacePath(root, '../../etc/passwd'), null);
		assert.ok(resolveSafeWorkspacePath(root, 'src/index.ts')?.endsWith('index.ts'));
	});

	it('maps static AST dependencies and classifies architectural layers', async () => {
		const ws = await createTempWorkspace({
			'src/components/LoginForm.tsx': `
				import React from 'react';
				export function LoginForm() {
					return fetch('/api/login', { method: 'POST' });
				}
			`,
			'src/routes/api/login.ts': `
				import express from 'express';
				import { verifyUser } from '../../services/authService';
				const router = express.Router();
				router.post('/api/login', verifyUser);
				export default router;
			`,
			'src/services/authService.ts': `
				import { User } from '../models/User';
				export function verifyUser() { return User.findOne(); }
			`,
			'src/models/User.ts': `
				import mongoose from 'mongoose';
				export const User = mongoose.model('User', {});
			`,
		});

		try {
			const graph = await buildStaticArchitectureMap(ws, 'demo-app');
			assert.equal(graph.nodes.length, 4);
			const byPath = new Map(graph.nodes.map((n) => [n.relativePath, n.layer]));
			assert.equal(byPath.get('src/components/LoginForm.tsx'), 'client');
			assert.equal(byPath.get('src/routes/api/login.ts'), 'api');
			assert.equal(byPath.get('src/services/authService.ts'), 'logic');
			assert.equal(byPath.get('src/models/User.ts'), 'data');

			assert.ok(
				graph.edges.some(
					(e) =>
						e.source === 'src/components/LoginForm.tsx' &&
						e.target === 'src/routes/api/login.ts'
				)
			);
			assert.ok(
				graph.edges.some(
					(e) =>
						e.source === 'src/routes/api/login.ts' &&
						e.target === 'src/services/authService.ts'
				)
			);
			assert.ok(
				graph.edges.some(
					(e) =>
						e.source === 'src/services/authService.ts' &&
						e.target === 'src/models/User.ts'
				)
			);
		} finally {
			await fs.rm(ws, { recursive: true, force: true });
		}
	});

	it('detects secrets, exposed .env, res.json leaks, and unprotected write routes', async () => {
		const ws = await createTempWorkspace({
			'.env': 'JWT_SECRET=supersecret\n',
			'.gitignore': 'node_modules\n',
			'src/routes/orders.ts': `
				import express from 'express';
				const router = express.Router();
				const jwtSecret = 'hardcoded_super_secret_123';
				const dbUri = '${'postgres://'}admin:secretpass@db.example.com:5432/app';

				function requireAuth(req, res, next) { next(); }

				router.post('/api/orders', (req, res) => {
					return res.json({ id: 1, password: 'leaked', token: 'abc' });
				});

				router.post('/api/admin', requireAuth, (req, res) => {
					return res.json({ ok: true });
				});
			`,
		});

		try {
			const scan = await runSecurityAndLeakScan(ws);
			const ruleIds = new Set(scan.findings.map((f) => f.ruleId));

			assert.ok(ruleIds.has('env-not-gitignored'), 'should flag .env missing from .gitignore');
			assert.ok(ruleIds.has('hardcoded-secret-variable'), 'should flag hardcoded jwtSecret');
			assert.ok(ruleIds.has('hardcoded-secret-pattern'), 'should flag hardcoded DB URI');
			assert.ok(ruleIds.has('sensitive-response-leak'), 'should flag password/token in res.json');
			assert.ok(ruleIds.has('unprotected-write-route'), 'should flag unprotected POST /api/orders');
			assert.ok(
				!scan.findings.some((f) => f.title.includes('/api/admin')),
				'should not flag protected POST /api/admin'
			);
		} finally {
			await fs.rm(ws, { recursive: true, force: true });
		}
	});

	it('caches single-file AI explanations in .codemap/cache.json', async () => {
		const ws = await createTempWorkspace({
			'src/auth.ts': 'export function login(email: string) { return Boolean(email); }\n',
		});

		let llmCalls = 0;
		const mockOllama = http.createServer((_req, res) => {
			llmCalls += 1;
			res.writeHead(200, { 'Content-Type': 'application/json' });
			res.end(
				JSON.stringify({
					response: JSON.stringify({
						summary: 'Validates login email presence.',
						inputsOutputs: ['email: string -> boolean'],
						deleteImpact: 'Login route fails to validate users.',
					}),
				})
			);
		});

		await new Promise<void>((resolve) => mockOllama.listen(0, '127.0.0.1', () => resolve()));
		const addr = mockOllama.address();
		const port = typeof addr === 'object' && addr ? addr.port : 0;

		try {
			const first = await explainFileOnDemand({
				workspaceRoot: ws,
				relativePath: 'src/auth.ts',
				incomingFiles: ['src/routes/login.ts'],
				outgoingFiles: [],
				config: { ollamaUrl: `http://127.0.0.1:${port}`, ollamaModel: 'llama3.2' },
			});
			assert.equal(first.cached, false);
			assert.equal(llmCalls, 1);

			const second = await explainFileOnDemand({
				workspaceRoot: ws,
				relativePath: 'src/auth.ts',
				incomingFiles: ['src/routes/login.ts'],
				outgoingFiles: [],
				config: { ollamaUrl: `http://127.0.0.1:${port}`, ollamaModel: 'llama3.2' },
			});
			assert.equal(second.cached, true);
			assert.equal(llmCalls, 1, 'second call should hit .codemap/cache.json');
		} finally {
			await new Promise<void>((resolve) => mockOllama.close(() => resolve()));
			await fs.rm(ws, { recursive: true, force: true });
		}
	});

	it('streams live traces over WebSocket and HTTP /trace and enforces body limit', async () => {
		const received: TraceEvent[] = [];
		const tracer = new LiveTracerServer((ev) => received.push(ev));
		tracer.updateContext('/tmp/app', [
			{
				id: 'src/LoginForm.tsx',
				label: 'LoginForm.tsx',
				relativePath: 'src/LoginForm.tsx',
				layer: 'client',
				importsCount: 1,
				exportsCount: 1,
			},
			{
				id: 'src/api/login.ts',
				label: 'login.ts',
				relativePath: 'src/api/login.ts',
				layer: 'api',
				importsCount: 1,
				exportsCount: 1,
				routes: ['/api/login'],
			},
		]);

		const info = await tracer.start(0);
		assert.equal(info.active, true);
		assert.ok(info.wsUrl && info.httpUrl);

		try {
			// HTTP POST trace matching route -> file
			const httpRes = await fetch(info.httpUrl, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					route: '/api/login',
					stage: 'entry',
					label: 'POST /api/login',
					payload: { email: 'user@test.dev' },
				}),
			});
			assert.equal(httpRes.status, 200);

			// WebSocket trace matching filename
			await new Promise<void>((resolve, reject) => {
				const socket = new WebSocket(info.wsUrl!);
				socket.on('open', () => {
					socket.send(
						JSON.stringify({
							file: 'LoginForm.tsx',
							stage: 'transform',
							label: 'Form submitted',
						})
					);
					setTimeout(() => {
						socket.close();
						resolve();
					}, 60);
				});
				socket.on('error', reject);
			});

			assert.equal(received.length, 2);
			assert.equal(received[0].file, 'src/api/login.ts');
			assert.equal(received[1].file, 'src/LoginForm.tsx');

			// Oversized payload protection (413)
			const largeRes = await fetch(info.httpUrl, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ data: 'x'.repeat(70_000) }),
			});
			assert.equal(largeRes.status, 413);
		} finally {
			await tracer.stop();
		}
	});

	it('passes CodeMap self-security scan on the extension codebase itself', async () => {
		const repoRoot = path.resolve(__dirname, '..', '..');
		const result = await runSecurityAndLeakScan(repoRoot);
		assert.equal(
			result.findings.length,
			0,
			`Unexpected security findings in CodeMap: ${JSON.stringify(result.findings, null, 2)}`
		);
	});
});
