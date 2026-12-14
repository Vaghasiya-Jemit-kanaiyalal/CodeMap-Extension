import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { AlertTriangle, FileCode2, Radio } from 'lucide-react';
import { memo } from 'react';
import type { ArchitectureLayer, GraphNodeData } from '../types/graph';

const LAYER_STYLES: Record<
  ArchitectureLayer,
  { badge: string; border: string; label: string }
> = {
  client: {
    badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    border: 'border-sky-500/40 hover:border-sky-400',
    label: 'Client',
  },
  api: {
    badge: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    border: 'border-violet-500/40 hover:border-violet-400',
    label: 'API Route',
  },
  logic: {
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    border: 'border-emerald-500/40 hover:border-emerald-400',
    label: 'Logic',
  },
  data: {
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    border: 'border-amber-500/40 hover:border-amber-400',
    label: 'Data / DB',
  },
};

function FileNodeComponent({ data, selected }: NodeProps<Node<GraphNodeData>>) {
  const style = LAYER_STYLES[data.layer] ?? LAYER_STYLES.logic;
  const hasSecurityAlert = (data.securityCount ?? 0) > 0;

  let containerBorder = style.border;
  if (hasSecurityAlert) {
    containerBorder = 'border-rose-500 bg-rose-950/25 shadow-rose-950/50';
  } else if (data.isTraceCurrent) {
    containerBorder = 'border-emerald-400 ring-2 ring-emerald-400/70 shadow-emerald-950/60';
  } else if (data.isTraceVisited) {
    containerBorder = 'border-cyan-400/70 ring-1 ring-cyan-400/40';
  }

  return (
    <div
      className={`min-w-[225px] max-w-[255px] rounded-xl border bg-slate-900/95 px-3.5 py-2.5 shadow-lg transition-all ${containerBorder} ${
        selected ? 'ring-2 ring-sky-400/80' : ''
      }`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-2.5 !w-2.5 !border-slate-900 !bg-slate-400"
      />

      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 truncate">
          <FileCode2
            className={`h-3.5 w-3.5 shrink-0 ${
              hasSecurityAlert
                ? 'text-rose-400'
                : data.isTraceCurrent
                  ? 'text-emerald-400'
                  : 'text-slate-400'
            }`}
          />
          <span className="truncate text-xs font-semibold text-slate-100">
            {data.label}
          </span>
        </div>
        <span
          className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${style.badge}`}
        >
          {style.label}
        </span>
      </div>

      <div className="truncate font-mono text-[10px] text-slate-400" title={data.relativePath}>
        {data.relativePath}
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-1.5 text-[10px] text-slate-400">
        <div className="flex items-center gap-2.5">
          <span>In: {data.importsCount}</span>
          <span>Out: {data.exportsCount}</span>
        </div>

        <div className="flex items-center gap-1.5">
          {data.isTraceCurrent && (
            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 font-medium uppercase text-emerald-300">
              <Radio className="h-2.5 w-2.5 animate-pulse" />
              {data.activeTraceStage ?? 'live'}
            </span>
          )}
          {hasSecurityAlert && (
            <span className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-1.5 py-0.5 font-semibold text-rose-300">
              <AlertTriangle className="h-2.5 w-2.5" />
              {data.securityCount}
            </span>
          )}
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-slate-900 !bg-slate-400"
      />
    </div>
  );
}

export const FileNode = memo(FileNodeComponent);
