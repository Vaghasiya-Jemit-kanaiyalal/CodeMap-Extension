import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
} from '@xyflow/react';
import { useEffect } from 'react';
import type { GraphNodeData } from '../types/graph';
import { FileNode } from './FileNode';

const nodeTypes = {
  fileNode: FileNode,
};

interface CanvasProps {
  initialNodes: Node<GraphNodeData>[];
  initialEdges: Edge[];
  onNodeClick: (nodeData: GraphNodeData) => void;
  onNodeDoubleClick: (nodeData: GraphNodeData) => void;
  children?: React.ReactNode;
}

export function Canvas({
  initialNodes,
  initialEdges,
  onNodeClick,
  onNodeDoubleClick,
  children,
}: CanvasProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<GraphNodeData>>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initialEdges);

  useEffect(() => {
    setNodes(initialNodes);
    setEdges(initialEdges);
  }, [initialNodes, initialEdges, setNodes, setEdges]);

  return (
    <div className="relative h-full w-full flex-1 bg-slate-950">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={(_event, node) => onNodeClick(node.data)}
        onNodeDoubleClick={(_event, node) => onNodeDoubleClick(node.data)}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        forceColorMode="dark"
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1}
          color="#1e293b"
        />
        <Controls />
        <MiniMap
          pannable
          zoomable
          nodeColor={(n) => {
            const d = n.data as GraphNodeData | undefined;
            if ((d?.securityCount ?? 0) > 0) {
              return '#f43f5e';
            }
            if (d?.isTraceCurrent) {
              return '#34d399';
            }
            return '#38bdf8';
          }}
          maskColor="rgba(2, 6, 23, 0.75)"
          className="!border !border-slate-800 !bg-slate-900"
        />
      </ReactFlow>

      <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800/90 bg-slate-900/90 px-2.5 py-1.5 text-[10px] text-slate-300">
        <span className="text-sky-300">Client</span>
        <span className="text-slate-600">&rarr;</span>
        <span className="text-violet-300">API Routes</span>
        <span className="text-slate-600">&rarr;</span>
        <span className="text-emerald-300">Logic</span>
        <span className="text-slate-600">&rarr;</span>
        <span className="text-amber-300">Data / DB</span>
        <span className="ml-2 text-slate-500">&middot; Click node to inspect</span>
      </div>

      {children}
    </div>
  );
}
