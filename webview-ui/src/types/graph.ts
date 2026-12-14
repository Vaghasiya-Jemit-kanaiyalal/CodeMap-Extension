export type ArchitectureLayer = 'client' | 'api' | 'logic' | 'data';

export type TraceStage = 'entry' | 'transform' | 'db' | 'response' | 'error';

export type SecuritySeverity = 'critical' | 'high' | 'medium';

export interface GraphNodeData extends Record<string, unknown> {
  id: string;
  label: string;
  relativePath: string;
  layer: ArchitectureLayer;
  importsCount: number;
  exportsCount: number;
  routes?: string[];
  securityCount?: number;
  highestSeverity?: SecuritySeverity;
  isTraceCurrent?: boolean;
  isTraceVisited?: boolean;
  activeTraceStage?: TraceStage;
}

export interface GraphEdgeData {
  id: string;
  source: string;
  target: string;
  label?: string;
}

export interface GraphPayload {
  workspaceName: string;
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  isPlaceholder?: boolean;
}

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

export interface SecurityScanResult {
  scannedFiles: number;
  findings: SecurityFinding[];
  scannedAt: string;
}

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
      payload: {
        active: boolean;
        port?: number;
        wsUrl?: string;
        httpUrl?: string;
        error?: string;
      };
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

export type WebviewToExtensionMessage =
  | { type: 'webview:ready' }
  | { type: 'graph:refresh' }
  | { type: 'node:openFile'; payload: { relativePath: string; line?: number } }
  | { type: 'ai:explain'; payload: { relativePath: string; forceRefresh?: boolean } }
  | { type: 'trace:start' }
  | { type: 'trace:stop' }
  | { type: 'trace:simulate' }
  | { type: 'security:scan' };
