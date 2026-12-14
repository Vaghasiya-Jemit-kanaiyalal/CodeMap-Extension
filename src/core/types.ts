/**
 * Architectural layers for the CodeMap dependency graph.
 */
export type ArchitectureLayer = 'client' | 'api' | 'logic' | 'data';

/**
 * Payload carried by each file node in the graph.
 */
export interface GraphNodeData {
	id: string;
	label: string;
	relativePath: string;
	layer: ArchitectureLayer;
	importsCount: number;
	exportsCount: number;
	routes?: string[];
}

/**
 * Directed edge representing an import or API call relationship between two files.
 */
export interface GraphEdgeData {
	id: string;
	source: string;
	target: string;
	label?: string;
}

/**
 * Complete static graph snapshot sent from the Extension Host to the Webview.
 */
export interface GraphPayload {
	workspaceName: string;
	nodes: GraphNodeData[];
	edges: GraphEdgeData[];
	isPlaceholder?: boolean;
}

/**
 * Plain-English AI explanation for a single file, cached in .codemap/cache.json.
 */
export interface FileExplanation {
	relativePath: string;
	contentHash: string;
	summary: string;
	inputsOutputs: string[];
	deleteImpact: string;
	provider: string;
	cached: boolean;
	updatedAt: string;
}

/**
 * Stage of data movement within a live runtime trace.
 */
export type TraceStage = 'entry' | 'transform' | 'db' | 'response' | 'error';

/**
 * Single runtime execution / data lineage event emitted by an instrumented app.
 */
export interface TraceEvent {
	id: string;
	traceId: string;
	timestamp: number;
	file: string;
	stage: TraceStage;
	label: string;
	route?: string;
	payloadPreview?: string;
}

/**
 * Severity levels for local AST + regex security findings.
 */
export type SecuritySeverity = 'critical' | 'high' | 'medium';

/**
 * Single security or data-leak finding detected by the local scanner.
 */
export interface SecurityFinding {
	id: string;
	file: string;
	line: number;
	column: number;
	severity: SecuritySeverity;
	ruleId: string;
	title: string;
	description: string;
	fixHint: string;
	snippet?: string;
}

/**
 * Aggregated result from a lazy security & leak scan.
 */
export interface SecurityScanResult {
	scannedFiles: number;
	findings: SecurityFinding[];
	scannedAt: string;
}

/**
 * Messages sent from the Extension Host to the Webview.
 */
export type ExtensionToWebviewMessage =
	| {
			type: 'graph:init';
			payload: GraphPayload;
	  }
	| {
			type: 'ai:explainResult';
			payload: FileExplanation;
	  }
	| {
			type: 'ai:explainError';
			payload: { relativePath: string; message: string };
	  }
	| {
			type: 'trace:status';
			payload: { active: boolean; port?: number; wsUrl?: string; httpUrl?: string; error?: string };
	  }
	| {
			type: 'trace:event';
			payload: TraceEvent;
	  }
	| {
			type: 'security:result';
			payload: SecurityScanResult;
	  }
	| {
			type: 'status:info';
			payload: { message: string };
	  };

/**
 * Messages sent from the Webview to the Extension Host.
 */
export type WebviewToExtensionMessage =
	| { type: 'webview:ready' }
	| { type: 'graph:refresh' }
	| { type: 'node:openFile'; payload: { relativePath: string; line?: number } }
	| { type: 'ai:explain'; payload: { relativePath: string; forceRefresh?: boolean } }
	| { type: 'trace:start' }
	| { type: 'trace:stop' }
	| { type: 'trace:simulate' }
	| { type: 'security:scan' };
