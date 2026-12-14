import * as crypto from 'node:crypto';
import * as http from 'node:http';
import * as path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import type { GraphNodeData, TraceEvent, TraceStage } from '../core/types';
import { toPosixPath } from '../core/workspaceFiles';

export interface IncomingRawTrace {
	traceId?: string;
	file?: string;
	route?: string;
	stage?: string;
	label?: string;
	payload?: unknown;
	payloadPreview?: string;
	timestamp?: number;
}

export interface TraceServerInfo {
	active: boolean;
	port?: number;
	wsUrl?: string;
	httpUrl?: string;
}

const VALID_STAGES = new Set<TraceStage>(['entry', 'transform', 'db', 'response', 'error']);
const MAX_HTTP_BODY_BYTES = 64 * 1024;
const MAX_PREVIEW_CHARS = 220;

function formatPayloadPreview(payload: unknown, rawPreview?: string): string | undefined {
	const candidate =
		typeof rawPreview === 'string' && rawPreview.trim()
			? rawPreview.trim()
			: payload !== undefined
				? safeStringify(payload)
				: undefined;

	if (!candidate) {
		return undefined;
	}

	return candidate.length > MAX_PREVIEW_CHARS
		? `${candidate.slice(0, MAX_PREVIEW_CHARS)}...`
		: candidate;
}

function safeStringify(value: unknown): string {
	if (typeof value === 'string') {
		return value;
	}
	try {
		return JSON.stringify(value);
	} catch {
		return String(value);
	}
}

/**
 * Matches an incoming file path or route string against known workspace graph nodes.
 */
export function matchNodePath(
	rawFile: string | undefined,
	rawRoute: string | undefined,
	workspaceRoot: string,
	nodes: GraphNodeData[]
): string {
	if (rawFile) {
		const normalized = toPosixPath(rawFile.trim());
		const rootPosix = toPosixPath(path.resolve(workspaceRoot));
		const stripped = normalized.startsWith(`${rootPosix}/`)
			? normalized.slice(rootPosix.length + 1)
			: normalized.replace(/^\.\//, '');

		const exact = nodes.find((n) => n.relativePath === stripped);
		if (exact) {
			return exact.relativePath;
		}

		const suffixMatch = nodes.find(
			(n) => stripped.endsWith(`/${n.relativePath}`) || n.relativePath.endsWith(`/${stripped}`)
		);
		if (suffixMatch) {
			return suffixMatch.relativePath;
		}

		const baseName = path.posix.basename(stripped);
		const nameMatch = nodes.find((n) => n.label === baseName);
		if (nameMatch) {
			return nameMatch.relativePath;
		}

		return stripped;
	}

	if (rawRoute) {
		const routeClean = rawRoute.split('?')[0].trim();
		const routeNode = nodes.find((n) => n.routes?.includes(routeClean));
		if (routeNode) {
			return routeNode.relativePath;
		}
		return routeClean;
	}

	return 'unknown';
}

/**
 * Lazy-loaded local WebSocket + HTTP /trace server bound exclusively to 127.0.0.1.
 */
export class LiveTracerServer {
	private httpServer: http.Server | null = null;
	private wss: WebSocketServer | null = null;
	private activePort: number | undefined;
	private nodesSnapshot: GraphNodeData[] = [];
	private workspaceRoot = '';
	private readonly onEvent: (event: TraceEvent) => void;

	public constructor(onEvent: (event: TraceEvent) => void) {
		this.onEvent = onEvent;
	}

	public updateContext(workspaceRoot: string, nodes: GraphNodeData[]): void {
		this.workspaceRoot = workspaceRoot;
		this.nodesSnapshot = nodes;
	}

	public getInfo(): TraceServerInfo {
		if (!this.httpServer || this.activePort === undefined) {
			return { active: false };
		}
		return {
			active: true,
			port: this.activePort,
			wsUrl: `ws://127.0.0.1:${this.activePort}`,
			httpUrl: `http://127.0.0.1:${this.activePort}/trace`,
		};
	}

	public async start(preferredPort = 4545): Promise<TraceServerInfo> {
		if (this.httpServer && this.activePort !== undefined) {
			return this.getInfo();
		}

		const server = http.createServer((req, res) => {
			this.handleHttpRequest(req, res);
		});

		const wss = new WebSocketServer({ server });
		wss.on('connection', (socket: WebSocket) => {
			socket.on('message', (data) => {
				try {
					const parsed = JSON.parse(data.toString('utf8')) as IncomingRawTrace | IncomingRawTrace[];
					this.ingestPayload(parsed);
				} catch {
					// Ignore malformed trace frames
				}
			});
		});

		const listenOn = (port: number): Promise<number> =>
			new Promise((resolve, reject) => {
				server.once('error', reject);
				server.listen(port, '127.0.0.1', () => {
					server.removeListener('error', reject);
					const addr = server.address();
					if (addr && typeof addr === 'object') {
						resolve(addr.port);
					} else {
						resolve(port);
					}
				});
			});

		try {
			this.activePort = await listenOn(preferredPort);
		} catch {
			this.activePort = await listenOn(0);
		}

		this.httpServer = server;
		this.wss = wss;
		return this.getInfo();
	}

	public async stop(): Promise<void> {
		const wss = this.wss;
		const server = this.httpServer;
		this.wss = null;
		this.httpServer = null;
		this.activePort = undefined;

		if (wss) {
			for (const client of wss.clients) {
				client.terminate();
			}
			await new Promise<void>((resolve) => wss.close(() => resolve()));
		}

		if (server) {
			await new Promise<void>((resolve) => server.close(() => resolve()));
		}
	}

	/**
	 * Normalizes and dispatches one or more trace events directly into the extension.
	 */
	public ingestPayload(input: IncomingRawTrace | IncomingRawTrace[]): TraceEvent[] {
		const items = Array.isArray(input) ? input : [input];
		const fallbackTraceId = `trace-${Date.now()}`;
		const normalizedEvents: TraceEvent[] = [];

		for (const item of items) {
			if (!item || typeof item !== 'object') {
				continue;
			}
			const stage: TraceStage =
				typeof item.stage === 'string' && VALID_STAGES.has(item.stage as TraceStage)
					? (item.stage as TraceStage)
					: 'transform';

			const event: TraceEvent = {
				id: crypto.randomUUID(),
				traceId: typeof item.traceId === 'string' && item.traceId ? item.traceId : fallbackTraceId,
				timestamp: typeof item.timestamp === 'number' ? item.timestamp : Date.now(),
				file: matchNodePath(item.file, item.route, this.workspaceRoot, this.nodesSnapshot),
				stage,
				label:
					typeof item.label === 'string' && item.label.trim()
						? item.label.trim()
						: `${stage} execution`,
				route: typeof item.route === 'string' ? item.route : undefined,
				payloadPreview: formatPayloadPreview(item.payload, item.payloadPreview),
			};

			normalizedEvents.push(event);
			this.onEvent(event);
		}

		return normalizedEvents;
	}

	private handleHttpRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
		res.setHeader('Access-Control-Allow-Origin', '*');
		res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
		res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

		if (req.method === 'OPTIONS') {
			res.writeHead(204);
			res.end();
			return;
		}

		if (req.method === 'GET' && req.url === '/health') {
			res.writeHead(200, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify({ ok: true, service: 'codemap-live-tracer' }));
			return;
		}

		if (req.method !== 'POST' || req.url !== '/trace') {
			res.writeHead(404, { 'Content-Type': 'application/json' });
			res.end(JSON.stringify({ error: 'POST /trace expected' }));
			return;
		}

		let body = '';
		let tooLarge = false;

		req.on('data', (chunk: Buffer) => {
			if (tooLarge) {
				return;
			}
			body += chunk.toString('utf8');
			if (Buffer.byteLength(body, 'utf8') > MAX_HTTP_BODY_BYTES) {
				tooLarge = true;
				res.writeHead(413, { 'Content-Type': 'application/json' });
				res.end(JSON.stringify({ error: 'Payload too large' }));
				req.destroy();
			}
		});

		req.on('end', () => {
			if (tooLarge) {
				return;
			}
			try {
				const parsed = JSON.parse(body) as IncomingRawTrace | IncomingRawTrace[];
				const accepted = this.ingestPayload(parsed);
				res.writeHead(200, { 'Content-Type': 'application/json' });
				res.end(JSON.stringify({ accepted: accepted.length }));
			} catch {
				res.writeHead(400, { 'Content-Type': 'application/json' });
				res.end(JSON.stringify({ error: 'Invalid JSON body' }));
			}
		});
	}
}

/**
 * Generates a realistic 4-step Data Lineage demo trace across the current graph's layers.
 */
export function buildSimulatedTraceEvents(nodes: GraphNodeData[]): IncomingRawTrace[] {
	const traceId = `sim-${Date.now()}`;
	const clientNode = nodes.find((n) => n.layer === 'client')?.relativePath ?? 'src/components/LoginForm.tsx';
	const apiNode = nodes.find((n) => n.layer === 'api')?.relativePath ?? 'src/routes/api/login.ts';
	const logicNode = nodes.find((n) => n.layer === 'logic')?.relativePath ?? 'src/services/authService.ts';
	const dataNode = nodes.find((n) => n.layer === 'data')?.relativePath ?? 'src/models/User.ts';
	const now = Date.now();

	return [
		{
			traceId,
			timestamp: now,
			file: clientNode,
			stage: 'entry',
			label: 'Form Submit -> POST /api/login',
			route: '/api/login',
			payloadPreview: '{ email: "dev@codemap.local", rememberMe: true }',
		},
		{
			traceId,
			timestamp: now + 120,
			file: apiNode,
			stage: 'transform',
			label: 'Validate request & invoke service',
			route: '/api/login',
			payloadPreview: '{ validatedEmail: "dev@codemap.local" }',
		},
		{
			traceId,
			timestamp: now + 240,
			file: logicNode,
			stage: 'transform',
			label: 'Verify credentials & sign session',
			payloadPreview: '{ userLookupKey: "dev@codemap.local" }',
		},
		{
			traceId,
			timestamp: now + 360,
			file: dataNode,
			stage: 'db',
			label: 'Query User record (SELECT / findOne)',
			payloadPreview: '{ id: "usr_42", role: "member" }',
		},
		{
			traceId,
			timestamp: now + 480,
			file: apiNode,
			stage: 'response',
			label: 'HTTP 200 JSON response sent',
			route: '/api/login',
			payloadPreview: '{ ok: true, user: { id: "usr_42", role: "member" } }',
		},
	];
}
