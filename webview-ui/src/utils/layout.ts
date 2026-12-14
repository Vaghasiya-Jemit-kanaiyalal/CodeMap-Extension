import { MarkerType, type Edge, type Node } from '@xyflow/react';
import type {
  ArchitectureLayer,
  GraphNodeData,
  GraphPayload,
  SecurityFinding,
  SecuritySeverity,
  TraceEvent,
} from '../types/graph';

const LAYER_ORDER: ArchitectureLayer[] = ['client', 'api', 'logic', 'data'];

const COLUMN_X_STEP = 315;
const ROW_Y_STEP = 145;
const START_X = 60;
const START_Y = 70;

export interface FlowDecorations {
  searchQuery: string;
  findingsByFile: Map<string, SecurityFinding[]>;
  activeTraceSteps: TraceEvent[];
  currentStepIndex: number;
}

function getHighestSeverity(findings: SecurityFinding[]): SecuritySeverity | undefined {
  if (findings.some((f) => f.severity === 'critical')) {
    return 'critical';
  }
  if (findings.some((f) => f.severity === 'high')) {
    return 'high';
  }
  if (findings.some((f) => f.severity === 'medium')) {
    return 'medium';
  }
  return undefined;
}

/**
 * Converts a GraphPayload into positioned React Flow nodes and edges with
 * optional search filtering, security overlays, and live/replayed trace highlights.
 */
export function buildLayeredFlowElements(
  payload: GraphPayload,
  decorations: FlowDecorations
): {
  nodes: Node<GraphNodeData>[];
  edges: Edge[];
} {
  const query = decorations.searchQuery.trim().toLowerCase();
  const filteredNodes = query
    ? payload.nodes.filter(
        (n) =>
          n.label.toLowerCase().includes(query) ||
          n.relativePath.toLowerCase().includes(query) ||
          n.layer.toLowerCase().includes(query)
      )
    : payload.nodes;

  const visibleIds = new Set(filteredNodes.map((n) => n.id));

  // Trace state up to currentStepIndex
  const visitedSteps =
    decorations.currentStepIndex >= 0
      ? decorations.activeTraceSteps.slice(0, decorations.currentStepIndex + 1)
      : [];
  const currentStep =
    decorations.currentStepIndex >= 0
      ? decorations.activeTraceSteps[decorations.currentStepIndex]
      : undefined;

  const visitedFiles = new Set(visitedSteps.map((s) => s.file));
  const tracedTransitions = new Set<string>();
  for (let i = 1; i < visitedSteps.length; i += 1) {
    tracedTransitions.add(`${visitedSteps[i - 1].file}=>${visitedSteps[i].file}`);
  }

  const buckets = new Map<ArchitectureLayer, GraphNodeData[]>();
  for (const layer of LAYER_ORDER) {
    buckets.set(layer, []);
  }

  for (const node of filteredNodes) {
    const list = buckets.get(node.layer) ?? buckets.get('logic')!;
    list.push(node);
  }

  const nodes: Node<GraphNodeData>[] = [];
  LAYER_ORDER.forEach((layer, colIndex) => {
    const layerNodes = buckets.get(layer) ?? [];
    layerNodes.forEach((nodeData, rowIndex) => {
      const fileFindings = decorations.findingsByFile.get(nodeData.relativePath) ?? [];
      const isTraceCurrent = currentStep?.file === nodeData.relativePath;
      const isTraceVisited = visitedFiles.has(nodeData.relativePath);

      nodes.push({
        id: nodeData.id,
        type: 'fileNode',
        position: {
          x: START_X + colIndex * COLUMN_X_STEP,
          y: START_Y + rowIndex * ROW_Y_STEP,
        },
        data: {
          ...nodeData,
          securityCount: fileFindings.length,
          highestSeverity: getHighestSeverity(fileFindings),
          isTraceCurrent,
          isTraceVisited,
          activeTraceStage: isTraceCurrent ? currentStep?.stage : undefined,
        },
      });
    });
  });

  const edges: Edge[] = payload.edges
    .filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target))
    .map((edge) => {
      const isTracedEdge =
        tracedTransitions.has(`${edge.source}=>${edge.target}`) ||
        (visitedFiles.has(edge.source) && visitedFiles.has(edge.target));
      const strokeColor = isTracedEdge ? '#34d399' : '#64748b';

      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.label,
        type: 'smoothstep',
        animated: isTracedEdge,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: strokeColor,
        },
        style: {
          stroke: strokeColor,
          strokeWidth: isTracedEdge ? 2.5 : 1.75,
        },
        labelStyle: {
          fill: isTracedEdge ? '#a7f3d0' : '#94a3b8',
          fontSize: 11,
          fontWeight: 500,
        },
        labelBgStyle: {
          fill: '#0f172a',
          fillOpacity: 0.9,
        },
        labelBgPadding: [4, 2] as [number, number],
      };
    });

  return { nodes, edges };
}
