import * as vscode from 'vscode';
import { createSampleGraph } from './core/sampleGraph';
import type { GraphPayload, WebviewToExtensionMessage } from './core/types';
import { CodeMapPanel } from './core/webviewPanel';
import { resolveSafeWorkspacePath } from './core/workspaceFiles';
import { explainFileOnDemand, type AiExplainerConfig } from './features/aiExplainer';
import { buildSimulatedTraceEvents, LiveTracerServer } from './features/liveTracer';
import { runSecurityAndLeakScan } from './features/securityScanner';
import { buildStaticArchitectureMap } from './features/staticMapper';

interface WorkspaceContext {
	rootPath: string;
	name: string;
}

let activeTracer: LiveTracerServer | null = null;
let latestGraph: GraphPayload | null = null;

function getWorkspaceContext(): WorkspaceContext | null {
	const folder = vscode.workspace.workspaceFolders?.[0];
	if (!folder) {
		return null;
	}
	return {
		rootPath: folder.uri.fsPath,
		name: folder.name,
	};
}

function getAiConfig(): AiExplainerConfig {
	const cfg = vscode.workspace.getConfiguration('codemap');
	return {
		ollamaUrl: cfg.get<string>('ollamaUrl', 'http://localhost:11434'),
		ollamaModel: cfg.get<string>('ollamaModel', 'llama3.2'),
		apiEndpoint: cfg.get<string>('apiEndpoint', ''),
		apiKey: cfg.get<string>('apiKey', ''),
		apiModel: cfg.get<string>('apiModel', 'gpt-4o-mini'),
	};
}

async function loadWorkspaceGraph(): Promise<GraphPayload> {
	const ws = getWorkspaceContext();
	if (!ws) {
		const fallback = createSampleGraph('No Workspace Open');
		latestGraph = fallback;
		return fallback;
	}

	const scanned = await buildStaticArchitectureMap(ws.rootPath, ws.name);
	if (scanned.nodes.length === 0) {
		const fallback = createSampleGraph(`${ws.name} (Empty / Preview)`);
		latestGraph = fallback;
		return fallback;
	}

	latestGraph = scanned;
	activeTracer?.updateContext(ws.rootPath, scanned.nodes);
	return scanned;
}

async function openFileInEditor(relativePath: string, line?: number): Promise<void> {
	const ws = getWorkspaceContext();
	if (!ws) {
		vscode.window.showInformationMessage(
			`CodeMap: ${relativePath} (open a workspace folder to jump to files)`
		);
		return;
	}

	const safePath = resolveSafeWorkspacePath(ws.rootPath, relativePath);
	if (!safePath) {
		vscode.window.showWarningMessage(`CodeMap blocked invalid path: ${relativePath}`);
		return;
	}

	try {
		const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(safePath));
		const editor = await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
		if (typeof line === 'number' && line > 0) {
			const zeroLine = Math.min(line - 1, Math.max(0, doc.lineCount - 1));
			const pos = new vscode.Position(zeroLine, 0);
			editor.selection = new vscode.Selection(pos, pos);
			editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
		}
	} catch {
		vscode.window.showInformationMessage(`Could not open "${relativePath}" in editor.`);
	}
}

async function handleWebviewMessage(
	panel: CodeMapPanel,
	message: WebviewToExtensionMessage
): Promise<void> {
	switch (message.type) {
		case 'webview:ready':
		case 'graph:refresh': {
			const graph = await loadWorkspaceGraph();
			await panel.postMessage({ type: 'graph:init', payload: graph });
			if (activeTracer) {
				await panel.postMessage({ type: 'trace:status', payload: activeTracer.getInfo() });
			}
			break;
		}

		case 'node:openFile': {
			await openFileInEditor(message.payload.relativePath, message.payload.line);
			break;
		}

		case 'ai:explain': {
			const ws = getWorkspaceContext();
			if (!ws) {
				await panel.postMessage({
					type: 'ai:explainError',
					payload: {
						relativePath: message.payload.relativePath,
						message: 'Open a workspace folder to run AI file explanations.',
					},
				});
				return;
			}

			const edges = latestGraph?.edges ?? [];
			const incomingFiles = edges
				.filter((e) => e.target === message.payload.relativePath)
				.map((e) => e.source);
			const outgoingFiles = edges
				.filter((e) => e.source === message.payload.relativePath)
				.map((e) => e.target);

			try {
				const explanation = await explainFileOnDemand({
					workspaceRoot: ws.rootPath,
					relativePath: message.payload.relativePath,
					incomingFiles,
					outgoingFiles,
					forceRefresh: message.payload.forceRefresh,
					config: getAiConfig(),
				});
				await panel.postMessage({ type: 'ai:explainResult', payload: explanation });
			} catch (err) {
				const detail = err instanceof Error ? err.message : String(err);
				await panel.postMessage({
					type: 'ai:explainError',
					payload: { relativePath: message.payload.relativePath, message: detail },
				});
			}
			break;
		}

		case 'trace:start': {
			if (!activeTracer) {
				activeTracer = new LiveTracerServer((event) => {
					void panel.postMessage({ type: 'trace:event', payload: event });
				});
			}
			const ws = getWorkspaceContext();
			activeTracer.updateContext(ws?.rootPath ?? '', latestGraph?.nodes ?? []);

			const preferredPort = vscode.workspace.getConfiguration('codemap').get<number>('tracePort', 4545);
			const info = await activeTracer.start(preferredPort);
			await panel.postMessage({ type: 'trace:status', payload: info });
			break;
		}

		case 'trace:stop': {
			if (activeTracer) {
				await activeTracer.stop();
			}
			await panel.postMessage({ type: 'trace:status', payload: { active: false } });
			break;
		}

		case 'trace:simulate': {
			if (!activeTracer) {
				activeTracer = new LiveTracerServer((event) => {
					void panel.postMessage({ type: 'trace:event', payload: event });
				});
			}
			const ws = getWorkspaceContext();
			const nodes = latestGraph?.nodes ?? [];
			activeTracer.updateContext(ws?.rootPath ?? '', nodes);
			const sampleEvents = buildSimulatedTraceEvents(nodes);
			activeTracer.ingestPayload(sampleEvents);
			break;
		}

		case 'security:scan': {
			const ws = getWorkspaceContext();
			if (!ws) {
				await panel.postMessage({
					type: 'status:info',
					payload: { message: 'Open a workspace folder to scan for security & leak issues.' },
				});
				return;
			}
			const result = await runSecurityAndLeakScan(ws.rootPath);
			await panel.postMessage({ type: 'security:result', payload: result });
			break;
		}
	}
}

export function activate(context: vscode.ExtensionContext): void {
	const openCommand = vscode.commands.registerCommand('codemap.open', () => {
		const panel = CodeMapPanel.createOrShow(
			context.extensionUri,
			(msg) => {
				void handleWebviewMessage(panel, msg);
			},
			() => {
				if (activeTracer) {
					void activeTracer.stop();
					activeTracer = null;
				}
			}
		);
	});

	context.subscriptions.push(openCommand);
}

export async function deactivate(): Promise<void> {
	if (activeTracer) {
		await activeTracer.stop();
		activeTracer = null;
	}
}
